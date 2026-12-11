import { vault } from "../secrets.server";
import { listMarkdownEntries, loadResourceRegistry } from "../workspace.server";
import {
	buildAgentAbility as buildSharedAgentAbility,
	checkAgentPermission as checkSharedAgentPermission,
	type AgentAbilityContext,
	type AgentGrantSummary,
	type AppAbility,
} from "@agent-stack/auth";
import {
	normalizeWorkflowSteps,
	workflowPermissionsByAgent,
	type AgentSpec,
	type CaslAction,
	type Resource,
	type SkillSpec,
	type WorkflowSpec,
} from "@agent-stack/resources";

export type { AgentAbilityContext, AgentGrantSummary, AppAbility };

export function loadWorkspaceSpecsForAuth(): {
	agents: AgentSpec[];
	skills: Record<string, SkillSpec>;
	workflows: WorkflowSpec[];
} {
	const agents: AgentSpec[] = listMarkdownEntries("agents").map((a) => ({
		name: a.name,
		skills: Array.isArray(a.frontmatter.skills) ? a.frontmatter.skills.map(String) : [],
		permissions: Array.isArray(a.frontmatter.permissions)
			? a.frontmatter.permissions.map(String)
			: [],
		mcp_token_env:
			typeof a.frontmatter.mcp_token_env === "string"
				? a.frontmatter.mcp_token_env
				: undefined,
		body: a.body,
	}));

	const skills: Record<string, SkillSpec> = {};
	for (const s of listMarkdownEntries("skills")) {
		skills[s.name] = {
			name: s.name,
			permissions: Array.isArray(s.frontmatter.permissions)
				? s.frontmatter.permissions.map(String)
				: [],
			body: s.body,
		};
	}

	const workflows: WorkflowSpec[] = listMarkdownEntries("workflows").map((w) => ({
		name: w.name,
		steps: normalizeWorkflowSteps(w.frontmatter.steps),
		permissions: Array.isArray(w.frontmatter.permissions)
			? w.frontmatter.permissions.map(String)
			: [],
		body: w.body,
	}));

	return { agents, skills, workflows };
}

export function buildAgentAbility(
	agentName: string,
	registry: Map<string, Resource> = loadResourceRegistry(),
): AgentAbilityContext {
	const { agents, skills, workflows } = loadWorkspaceSpecsForAuth();
	const ag = agents.find((a) => a.name === agentName) || { name: agentName, body: "" };

	const inheritedPermissions =
		workflowPermissionsByAgent(workflows, skills).get(agentName) ?? [];

	return buildSharedAgentAbility({
		agent: ag,
		skills,
		inheritedPermissions,
		registry,
		secrets: vault,
		strict: false,
	});
}

export function checkAgentPermission(input: {
	agentName: string;
	action: CaslAction;
	resourceId: string;
	tool?: string;
}) {
	const ctx = buildAgentAbility(input.agentName);
	return checkSharedAgentPermission(ctx, input.action, input.resourceId, input.tool);
}
