#!/usr/bin/env ruby
# Compiles workspace/resources.yaml + workspace/{agents,skills,workflows}/*.md
# into gateway/agentgateway-config.yaml with automatic Resource + Role RBAC
# and per-role upstream token injection (e.g., list:read -> LIST_READ_KEY,
# list:write -> LIST_WRITE_KEY).
#
# Usage: ruby scripts/compile-gateway-policy.rb [workspace_dir] [output_yaml]

require "yaml"
require "set"

workspace_dir = ARGV[0] || "workspace"
output_path   = ARGV[1] || "gateway/agentgateway-config.yaml"

# Built-in non-removable resources (always exist, cannot be deleted)
BUILTIN_RESOURCES = {
  "memory" => {
    "type"  => "builtin",
    "roles" => {
      "read"  => { "priority" => 10, "tools" => %w[read_memory search_memory] },
      "write" => { "priority" => 20, "inherits" => ["read"], "tools" => %w[save_memory append_daily_note] },
    },
  },
  "artifacts" => {
    "type"  => "builtin",
    "roles" => {
      "read"  => { "priority" => 10, "tools" => %w[list_artifacts] },
      "write" => { "priority" => 20, "inherits" => ["read"], "tools" => %w[save_artifact] },
    },
  },
}.freeze

def parse_frontmatter(path)
  text = File.read(path).gsub("\r\n", "\n")
  return {} unless text.start_with?("---\n")
  parts = text.split("---\n", 3)
  return {} if parts.length < 3
  YAML.safe_load(parts[1]) || {}
end

def parse_perm(raw, src)
  parts = raw.to_s.strip.split(":", 2)
  abort "Invalid permission '#{raw}' in #{src} (expected '<resource>:<role>', e.g. 'todo:read')" if parts.length != 2 || parts.any?(&:empty?)
  [parts[0].strip, parts[1].strip]
end

resources_file = File.join(workspace_dir, "resources.yaml")
abort "Missing #{resources_file}" unless File.exist?(resources_file)
raw_res = (YAML.safe_load(File.read(resources_file)) || {})["resources"] || {}

# Merge built-ins (immutable) + custom MCP resources
resources = BUILTIN_RESOURCES.dup
raw_res.each do |name, spec|
  next if BUILTIN_RESOURCES.key?(name)
  spec["type"] ||= "mcp"
  spec["roles"] ||= { "read" => { "priority" => 10, "tools" => ["*"] } }
  resources[name] = spec
end

# Load skills
skills = {}
Dir.glob(File.join(workspace_dir, "skills", "*.md")).sort.each do |f|
  fm = parse_frontmatter(f)
  name = fm["name"] || File.basename(f, ".md")
  skills[name] = { "fm" => fm, "file" => f }
end

# Load workflows -> permissions inherited by step agents
workflow_perms_for_agent = Hash.new { |h, k| h[k] = [] }
Dir.glob(File.join(workspace_dir, "workflows", "*.md")).sort.each do |f|
  fm = parse_frontmatter(f)
  perms = Array(fm["permissions"]).map(&:to_s)
  next if perms.empty?
  Array(fm["steps"]).each do |step|
    step_name = step.is_a?(Hash) ? step["agent"].to_s : step.to_s
    next if step_name.empty?
    workflow_perms_for_agent[step_name].concat(perms)
  end
end

# Helper: determine whether an MCP resource has distinct upstream auth across roles
def distinct_role_auth?(res_spec)
  auths = res_spec["roles"].values.map { |r| [r["auth_header"] || "Authorization", r["auth_value"].to_s] }.uniq
  auths.length > 1
end

def target_name_for(res_name, role_name, res_spec)
  # Gateway API SectionName requires lowercase letters, digits, '-' and '.' ('_' is reserved)
  raw = distinct_role_auth?(res_spec) ? "#{res_name}-#{role_name}" : res_name
  raw.downcase.gsub(/[^a-z0-9.-]/, "-")
end

def collect_role_tools(res_spec, role_names)
  tools = Set.new
  visited = Set.new
  visit = lambda do |rn|
    return if visited.include?(rn)
    visited.add(rn)
    rs = res_spec["roles"][rn]
    return unless rs
    Array(rs["tools"]).each { |t| tools.add(t.to_s) }
    Array(rs["inherits"]).each { |parent| visit.call(parent.to_s) }
  end
  role_names.each { |rn| visit.call(rn) }
  tools.to_a.sort
end

# Resolve per-agent effective Resource -> Winning Role
cel_rules = []
used_targets = {} # target_name => { host:, auth_header:, auth_value: }

Dir.glob(File.join(workspace_dir, "agents", "*.md")).sort.each do |f|
  fm = parse_frontmatter(f)
  agent_name = fm["name"] || File.basename(f, ".md")

  all_perms = []
  all_perms.concat(Array(fm["permissions"]).map(&:to_s))
  all_perms.concat(workflow_perms_for_agent[agent_name])
  Array(fm["skills"]).each do |sk|
    sk_entry = skills[sk]
    abort "Agent '#{agent_name}' references unknown skill '#{sk}'" unless sk_entry
    all_perms.concat(Array(sk_entry["fm"]["permissions"]).map(&:to_s))
  end

  by_res = Hash.new { |h, k| h[k] = [] }
  all_perms.each do |raw|
    res_name, role_name = parse_perm(raw, f)
    res_spec = resources[res_name]
    abort "Agent '#{agent_name}' references unknown resource '#{res_name}' in '#{raw}'" unless res_spec
    abort "Agent '#{agent_name}' references unknown role '#{role_name}' on resource '#{res_name}'" unless res_spec["roles"].key?(role_name)
    by_res[res_name] << role_name
  end

  mcp_grants = {}
  by_res.each do |res_name, role_names|
    res_spec = resources[res_name]
    next unless res_spec["type"] == "mcp"

    # Escalation: pick highest-priority role (e.g. write beats read -> uses write token!)
    winning_role = role_names.max_by { |rn| [res_spec["roles"][rn]["priority"].to_i, rn] }
    winning_spec = res_spec["roles"][winning_role]
    tools = collect_role_tools(res_spec, role_names)

    tname = target_name_for(res_name, winning_role, res_spec)
    used_targets[tname] = {
      "name"        => tname,
      "host"        => res_spec["url"],
      "auth_header" => winning_spec["auth_header"] || "Authorization",
      "auth_value"  => winning_spec["auth_value"],
    }
    mcp_grants[res_name] = { "role" => winning_role, "target" => tname, "tools" => tools }
  end

  next if mcp_grants.empty?

  token_expr = if fm["mcp_token_env"] && !fm["mcp_token_env"].to_s.strip.empty?
    "Bearer ${#{fm["mcp_token_env"]}}"
  else
    "Bearer agent:#{agent_name}:${AGENT_TOKEN_SECRET}"
  end

  mcp_grants.keys.sort.each do |res_name|
    g = mcp_grants[res_name]
    tname = g["target"]
    tools = g["tools"]
    if tools.include?("*")
      cel_rules << %("authorization" in request.headers && request.headers["authorization"] == "#{token_expr}" && mcp.tool.target == "#{tname}")
    else
      tool_list = tools.map { |t| %("#{t}") }.join(", ")
      cel_rules << %("authorization" in request.headers && request.headers["authorization"] == "#{token_expr}" && mcp.tool.target == "#{tname}" && mcp.tool.name in [#{tool_list}])
    end
  end

  summary = mcp_grants.map { |r, g| "#{r}:#{g["role"]}(->#{g["target"]})" }.join(", ")
  puts "  - #{agent_name}: #{summary}"
end

# Also ensure every MCP resource defined in resources.yaml has its role target(s) registered
resources.each do |res_name, res_spec|
  next unless res_spec["type"] == "mcp"
  res_spec["roles"].each do |role_name, role_spec|
    tname = target_name_for(res_name, role_name, res_spec)
    used_targets[tname] ||= {
      "name"        => tname,
      "host"        => res_spec["url"],
      "auth_header" => role_spec["auth_header"] || "Authorization",
      "auth_value"  => role_spec["auth_value"],
    }
  end
end

targets = used_targets.keys.sort.map do |tname|
  t = used_targets[tname]
  entry = {
    "name" => t["name"],
    "mcp"  => { "host" => t["host"] },
  }
  if t["auth_value"] && !t["auth_value"].to_s.empty?
    entry["policies"] = {
      "requestHeaderModifier" => {
        "set" => { t["auth_header"] => t["auth_value"] },
      },
    }
  end
  entry
end

config = {
  "config" => {
    "adminAddr" => "0.0.0.0:15000",
  },
  "llm" => {
    "port" => 4000,
    "policies" => {
      "cors" => {
        "allowOrigins"     => ["http://localhost:15000", "http://127.0.0.1:15000"],
        "allowMethods"     => %w[GET POST OPTIONS],
        "allowHeaders"     => %w[authorization content-type],
        "allowCredentials" => true,
      },
    },
    "models" => [
      {
        "name"           => "openrouter/*",
        "provider"       => "openrouter",
        "params"         => { "apiKey" => "$OPENROUTER_API_KEY" },
        "transformation" => { "model" => 'llmRequest.model.stripPrefix("openrouter/")' },
      },
    ],
  },
  "mcp" => {
    "port" => 3000,
    "policies" => {
      "cors" => {
        "allowOrigins"     => ["http://localhost:15000", "http://127.0.0.1:15000"],
        "allowMethods"     => %w[GET POST DELETE OPTIONS],
        "allowHeaders"     => %w[authorization content-type mcp-protocol-version mcp-session-id cache-control],
        "exposeHeaders"    => ["Mcp-Session-Id"],
        "allowCredentials" => true,
      },
      "mcpAuthorization" => {
        "rules" => cel_rules,
      },
    },
    "targets" => targets,
  },
}

header = <<~HEADER
  # yaml-language-server: $schema=https://agentgateway.dev/schema/config
  #
  # AUTO-GENERATED by scripts/compile-gateway-policy.rb from:
  #   - workspace/resources.yaml (MCP resources & per-role tokens/tools)
  #   - workspace/{agents,skills,workflows}/*.md (`<resource>:<role>` permissions)
  #
  # Role escalation: when an agent inherits `foo:read` from a skill and declares
  # `foo:write` on itself, the higher-priority `write` role (and its upstream token)
  # wins automatically.

HEADER

File.write(output_path, header + YAML.dump(config).sub(/\A---\n/, ""))
puts "[compile-gateway-policy] Generated #{output_path} (#{targets.length} target(s), #{cel_rules.length} CEL rule(s))"
