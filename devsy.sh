#!/usr/bin/env bash
# Launcher for this repo's Devsy (devcontainer) workspace.
#
# Wraps `devsy workspace up` with this repo's defaults (provider, SSH alias,
# GPG forwarding, dotfiles) so starting, attaching an IDE, or re-running
# lifecycle hooks is a single command. Works with macOS's stock bash 3.2.
#
# Run `./devsy.sh help` for commands and environment overrides.

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_NAME="$(basename -- "$SCRIPT_DIR")"

die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
info() { printf '%s\n' "$*" >&2; }

# ----------------------------------------------------------------- config ---
#
# Settings come from (highest priority first):
#   1. DEVSY_* environment variables
#   2. $DEVSY_CONFIG_FILE                 (explicit override file)
#   3. .devcontainer/devsy.local.json     (this checkout; gitignored)
#   4. the defaults below
# The JSON files are deep-merged, so each only needs the keys it changes.
# See .devcontainer/devsy.example.json and devsy.schema.json (autocomplete).

REPO_CONFIG="${SCRIPT_DIR}/.devcontainer/devsy.local.json"
CONFIG_EXAMPLE="${SCRIPT_DIR}/.devcontainer/devsy.example.json"
LOADED_CONFIGS=""
CONFIG_UP_FLAGS=()
CONFIG_K8S_OPTIONS=()

# Merge the config files (lowest priority first) and print one
# "ENV_NAME<TAB>value" line per setting; "UP_FLAG" lines carry up.flags items
# and "K8S_OPTION" lines carry kubernetes.options as KEY=VALUE.
# shellcheck disable=SC2016
CONFIG_JQ='
  reduce .[] as $f ({}; . * $f) as $c
  | ($c | keys - ["$schema", "workspace", "ide", "up", "ssh", "dotfiles", "kubernetes"]) as $unknown
  | if ($unknown | length) > 0 then
      ("unknown top-level key(s): " + ($unknown | join(", ")) + "\n" | stderr) else . end
  | ($c.dotfiles
      | if type == "string" then {source: .}
        elif . == false then {source: "none"}
        elif type == "object" then .
        else {} end) as $d
  | ( ["DEVSY_WORKSPACE_ID",         $c.workspace.id],
      ["DEVSY_PROVIDER",             $c.workspace.provider],
      ["DEVSY_WORKSPACE_FOLDER",     $c.workspace.folder],
      ["DEVSY_SSH_HOST_ALIAS",       $c.workspace.sshHostAlias],
      ["DEVSY_IDE",                  $c.ide],
      ["DEVSY_DETACH",               $c.up.detach],
      ["DEVSY_SSH_TUNNEL",           $c.ssh.tunnel],
      ["DEVSY_SSH_GPG_FORWARDING",   $c.ssh.gpgForwarding],
      ["DEVSY_DOTFILES",             $d.source],
      ["DEVSY_DOTFILES_TARGET_PATH", $d.targetPath],
      ["DEVSY_DOTFILES_SCRIPT",      $d.script],
      ["DEVSY_K8S_CONTEXT",          $c.kubernetes.context],
      ["DEVSY_K8S_CONFIG",           $c.kubernetes.config],
      ["DEVSY_K8S_NAMESPACE",        $c.kubernetes.namespace],
      ["DEVSY_K8S_IMAGE",            $c.kubernetes.image],
      ["DEVSY_K8S_DOCKER",           $c.kubernetes.docker],
      (($c.up.flags // [])[] | ["UP_FLAG", .]),
      (($c.kubernetes.options // {}) | to_entries[]
        | ["K8S_OPTION", "\(.key)=\(.value | tostring)"])
    )
  | select(.[1] != null)
  | "\(.[0])\t\(.[1] | tostring)"
'

load_config() {
  local -a files=()
  local f out key val
  for f in "$REPO_CONFIG" "${DEVSY_CONFIG_FILE:-}"; do
    [[ -n "$f" && -f "$f" ]] && files+=("$f")
  done
  if [[ -n "${DEVSY_CONFIG_FILE:-}" && ! -f "$DEVSY_CONFIG_FILE" ]]; then
    die "DEVSY_CONFIG_FILE=$DEVSY_CONFIG_FILE not found."
  fi
  (( ${#files[@]} > 0 )) || return 0

  command -v jq >/dev/null 2>&1 \
    || die "jq is required to read ${files[*]} (brew install jq / apt install jq)."
  out="$(jq -rs "$CONFIG_JQ" "${files[@]}")" \
    || die "Could not parse config: ${files[*]}"

  while IFS=$'\t' read -r key val; do
    case "$key" in
      "") ;;
      UP_FLAG) CONFIG_UP_FLAGS+=("$val") ;;
      K8S_OPTION) CONFIG_K8S_OPTIONS+=("$val") ;;
      *) [[ -n "${!key+x}" ]] || printf -v "$key" '%s' "$val" ;; # env wins
    esac
  done <<<"$out"
  LOADED_CONFIGS="${files[*]}"
}

load_config

WORKSPACE_ID="${DEVSY_WORKSPACE_ID:-devenv}"
WORKSPACE_FOLDER="${DEVSY_WORKSPACE_FOLDER:-/workspace/${WORKSPACE_NAME}}"
PROVIDER="${DEVSY_PROVIDER:-docker-rancher}"
SSH_HOST_ALIAS="${DEVSY_SSH_HOST_ALIAS:-$WORKSPACE_ID}"
SSH_TUNNEL="${DEVSY_SSH_TUNNEL:-false}"
SSH_GPG_FORWARDING="${DEVSY_SSH_GPG_FORWARDING:-true}"
DETACH="${DEVSY_DETACH:-true}"
DEFAULT_IDE="${DEVSY_IDE:-}"
# Extra flags for every `devsy workspace up`: DEVSY_UP_FLAGS (space-separated)
# replaces the config file's up.flags array.
if [[ -n "${DEVSY_UP_FLAGS+x}" ]]; then
  read -r -a UP_FLAGS <<<"$DEVSY_UP_FLAGS"
else
  UP_FLAGS=(${CONFIG_UP_FLAGS[@]+"${CONFIG_UP_FLAGS[@]}"})
fi
# Unset means "use ~/.dotfiles if it exists"; set to empty or "none" to disable.
DOTFILES="${DEVSY_DOTFILES-${HOME}/.dotfiles}"
DOTFILES_EXPLICIT="${DEVSY_DOTFILES+1}"
DOTFILES_TARGET_PATH="${DEVSY_DOTFILES_TARGET_PATH:-/home/dev/.dotfiles}"
DOTFILES_SCRIPT="${DEVSY_DOTFILES_SCRIPT:-}" # empty = auto-detect

# Kubernetes provider settings, used only when PROVIDER is devsy's kubernetes
# provider. The image is the one ./.devcontainer/build/build.nu --push
# publishes; empty or "none" lets devsy build devcontainer.json in the cluster.
K8S_CONTEXT="${DEVSY_K8S_CONTEXT:-}"
K8S_CONFIG="${DEVSY_K8S_CONFIG:-}" # kubeconfig file; empty = from $KUBECONFIG
K8S_NAMESPACE="${DEVSY_K8S_NAMESPACE:-}"
K8S_IMAGE="${DEVSY_K8S_IMAGE-065897469619.dkr.ecr.us-east-2.amazonaws.com/devenv:latest}"
K8S_DOCKER="${DEVSY_K8S_DOCKER:-false}"
# Extra provider options (KEY=VALUE): DEVSY_K8S_OPTIONS (space-separated)
# replaces the config file's kubernetes.options.
if [[ -n "${DEVSY_K8S_OPTIONS+x}" ]]; then
  read -r -a K8S_OPTIONS <<<"$DEVSY_K8S_OPTIONS"
else
  K8S_OPTIONS=(${CONFIG_K8S_OPTIONS[@]+"${CONFIG_K8S_OPTIONS[@]}"})
fi
K8S_DIR="${SCRIPT_DIR}/.devcontainer/kubernetes"

LIFECYCLE_DIR="${WORKSPACE_FOLDER}/.devcontainer/lifecycle"

# ---------------------------------------------------------------- helpers ---

is_truthy() {
  case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes|on) return 0 ;;
    *) return 1 ;;
  esac
}

is_tty() { [[ -t 0 && -t 1 ]]; }

# has_flag FLAG ARGS... — true if FLAG (or FLAG=value) appears in ARGS.
has_flag() {
  local needle="$1" arg
  shift
  for arg in "$@"; do
    [[ "$arg" == "$needle" || "$arg" == "$needle="* ]] && return 0
  done
  return 1
}

# Single-quote a string for a POSIX remote shell.
shell_quote() {
  local s="${1//\'/\'\\\'\'}"
  printf "'%s'" "$s"
}

# Run a shell snippet inside the workspace (stdin is passed through).
ws_sh() {
  devsy workspace ssh "$WORKSPACE_ID" --command "bash -c $(shell_quote "$1") devsy.sh $(shell_quote "${2:-}") $(shell_quote "${3:-}")"
}

# --------------------------------------------------------------- dotfiles ---

# Turn a git remote / shorthand into a URL `git clone` accepts inside the
# container. Devsy prepends https:// when there is no scheme, so scp-style
# `git@host:path` must become `ssh://git@host/path`. Prints nothing if the
# value is not usable from inside the container.
normalize_git_url() {
  local url="$1"
  if [[ "$url" =~ ^[A-Za-z0-9._-]+@([^:/]+):(.+)$ ]]; then
    printf 'ssh://%s/%s\n' "${url%%:*}" "${BASH_REMATCH[2]}"
  elif [[ "$url" == *://* && "$url" != file://* ]]; then
    printf '%s\n' "$url"
  elif [[ "$url" =~ ^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+$ ]]; then
    printf 'https://github.com/%s\n' "${url%.git}" # GitHub owner/repo shorthand
  elif [[ "$url" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/.+ ]]; then
    printf '%s\n' "$url" # host.tld/path — devsy adds https://
  fi
}

# Sets DOTFILES_DIR (local checkout, if any) and DOTFILES_URL (cloneable URL,
# if any). Both empty means dotfiles are disabled or unavailable.
DOTFILES_DIR=""
DOTFILES_URL=""
resolve_dotfiles() {
  local src="$DOTFILES"
  case "$src" in ""|none|false|off|0) return 0 ;; esac
  [[ "$src" == "~"* ]] && src="${HOME}${src:1}"

  if [[ -d "$src" ]]; then
    DOTFILES_DIR="$(cd -- "$src" && pwd)"
    if command -v git >/dev/null 2>&1; then
      local origin
      origin="$(git -C "$DOTFILES_DIR" remote get-url origin 2>/dev/null || true)"
      [[ -n "$origin" ]] && DOTFILES_URL="$(normalize_git_url "$origin")"
    fi
    return 0
  fi

  case "$src" in
    /*|./*|../*) DOTFILES_URL="" ;; # a path that doesn't exist
    *) DOTFILES_URL="$(normalize_git_url "$src")" ;;
  esac
  if [[ -z "$DOTFILES_URL" && -n "$DOTFILES_EXPLICIT" ]]; then
    case "$src" in
      /*|./*|../*) warn "Dotfiles directory '$src' not found; skipping dotfiles." ;;
      *) warn "Dotfiles source '$DOTFILES' is not a directory or git URL; skipping dotfiles." ;;
    esac
  fi
}

# Apply the checkout inside the container with the same script postStart runs
# (.devcontainer/lifecycle/postStart/dotfiles.sh): an install script, mise
# dotfiles, or symlinks into $HOME.
apply_dotfiles() {
  ws_sh "exec bash $(shell_quote "${LIFECYCLE_DIR}/postStart/dotfiles.sh") \"\$1\" \"\$2\"" \
    "$DOTFILES_TARGET_PATH" "$DOTFILES_SCRIPT" </dev/null
}

# Clone the repo if it is missing, otherwise fast-forward it.
DOTFILES_FETCH='
set -eu
dir="$1"; url="$2"
case "$dir" in ""|/|"$HOME"|"$HOME"/) echo "Refusing to replace dotfiles target \"$dir\"" >&2; exit 1 ;; esac
if [ -d "$dir/.git" ]; then
  echo "Updating dotfiles in $dir"
  git -C "$dir" pull --ff-only
else
  echo "Cloning dotfiles $url -> $dir"
  rm -rf "$dir"
  git clone --depth 1 "$url" "$dir"
fi
'

# Copy the local checkout (including uncommitted changes) into the container.
DOTFILES_RECEIVE='
set -eu
dir="$1"
case "$dir" in ""|/|"$HOME"|"$HOME"/) echo "Refusing to replace dotfiles target \"$dir\"" >&2; exit 1 ;; esac
rm -rf "$dir"
mkdir -p "$dir"
tar -xf - -C "$dir"
echo "Copied local dotfiles to $dir"
'

# ./devsy.sh dotfiles [copy|pull] — (re)install dotfiles in a running workspace.
cmd_dotfiles() {
  local mode="${1:-auto}"
  resolve_dotfiles
  [[ -n "$DOTFILES_DIR$DOTFILES_URL" ]] \
    || die "No dotfiles configured. Set DEVSY_DOTFILES to a directory or git URL."

  case "$mode" in
    auto) [[ -n "$DOTFILES_DIR" ]] && mode=copy || mode=pull ;;
    copy|pull) ;;
    *) die "Usage: ./devsy.sh dotfiles [copy|pull]" ;;
  esac

  if [[ "$mode" == copy ]]; then
    [[ -n "$DOTFILES_DIR" ]] || die "DEVSY_DOTFILES is not a local directory; use 'pull'."
    info "Copying ${DOTFILES_DIR} -> ${WORKSPACE_ID}:${DOTFILES_TARGET_PATH}"
    COPYFILE_DISABLE=1 tar -C "$DOTFILES_DIR" -cf - . | ws_sh "$DOTFILES_RECEIVE" "$DOTFILES_TARGET_PATH"
  else
    [[ -n "$DOTFILES_URL" ]] || die "No cloneable git URL for dotfiles; use 'copy'."
    ws_sh "$DOTFILES_FETCH" "$DOTFILES_TARGET_PATH" "$DOTFILES_URL" </dev/null
  fi
  apply_dotfiles
}

# --------------------------------------------------------------- provider ---

PROVIDERS_JSON=""
providers_json() {
  if [[ -z "$PROVIDERS_JSON" ]]; then
    PROVIDERS_JSON="$(devsy provider list --result-format json 2>/dev/null || true)"
    [[ -n "$PROVIDERS_JSON" ]] || PROVIDERS_JSON='{}'
  fi
  printf '%s\n' "$PROVIDERS_JSON"
}

# True if PROVIDER is devsy's kubernetes provider: the built-in name, or a
# provider added from it under another name (devsy provider add kubernetes
# --name work-cluster).
is_kubernetes_provider() {
  [[ "$PROVIDER" == kubernetes ]] && return 0
  command -v jq >/dev/null 2>&1 || return 1
  providers_json | jq -e --arg p "$PROVIDER" \
    '.[$p].config.source.raw == "kubernetes"' >/dev/null 2>&1
}

# The kubernetes provider is built into devsy; add it on first use.
ensure_kubernetes_provider() {
  [[ "$PROVIDER" == kubernetes ]] || return 0
  command -v jq >/dev/null 2>&1 || return 0
  if ! providers_json | jq -e 'has("kubernetes")' >/dev/null 2>&1; then
    info "Adding devsy's kubernetes provider"
    devsy provider add kubernetes --use=false >/dev/null
    PROVIDERS_JSON=""
  fi
}

# A workspace keeps the provider it was created with, so switching
# workspace.provider for an existing ID would not move it.
check_workspace_provider() {
  command -v jq >/dev/null 2>&1 || return 0
  local current
  current="$(devsy workspace list --result-format json 2>/dev/null \
    | jq -r --arg id "$WORKSPACE_ID" '.[]? | select(.id == $id) | .provider.name // empty' 2>/dev/null || true)"
  if [[ -n "$current" && "$current" != "$PROVIDER" ]]; then
    die "Workspace \"$WORKSPACE_ID\" already runs on provider \"$current\", not \"$PROVIDER\". Set a different workspace.id for this one, or delete the existing one with ./devsy.sh down."
  fi
}

# Print the one kubeconfig file to hand devsy, or nothing to let it use the
# default. Devsy reads $KUBECONFIG as a single path, so for a list
# (a.yaml:b.yaml) pick the file that defines the context.
resolve_kubeconfig() {
  if [[ -n "$K8S_CONFIG" ]]; then
    [[ "$K8S_CONFIG" == "~"* ]] && printf '%s\n' "${HOME}${K8S_CONFIG:1}" || printf '%s\n' "$K8S_CONFIG"
    return 0
  fi
  [[ "${KUBECONFIG:-}" == *:* ]] || return 0

  local ctx="$K8S_CONTEXT" f first="" IFS=:
  [[ -n "$ctx" ]] || ctx="$(kubectl config current-context 2>/dev/null || true)"
  for f in $KUBECONFIG; do
    [[ -f "$f" ]] || continue
    [[ -n "$first" ]] || first="$f"
    [[ -n "$ctx" ]] || break
    if command -v kubectl >/dev/null 2>&1; then
      kubectl --kubeconfig "$f" config get-contexts "$ctx" >/dev/null 2>&1 && { printf '%s\n' "$f"; return 0; }
    elif grep -qE "^[[:space:]-]*name:[[:space:]]*[\"']?${ctx}[\"']?[[:space:]]*$" "$f"; then
      printf '%s\n' "$f"
      return 0
    fi
  done
  [[ -n "$ctx" && -n "$first" ]] && warn "Context '$ctx' not found in \$KUBECONFIG; using $first (set kubernetes.config)."
  [[ -n "$first" ]] && printf '%s\n' "$first"
  return 0
}

# Append the kubernetes provider's options to the caller's `args` (the
# workspace_up array). Takes the caller's flags so explicit ones win.
add_kubernetes_args() {
  ensure_kubernetes_provider

  local opt has_template=false
  [[ -n "$K8S_CONTEXT" ]] && args+=(--provider-option "KUBERNETES_CONTEXT=$K8S_CONTEXT")
  # Devsy saves it on the workspace, so ssh and IDE connections use it too.
  local kubeconfig
  kubeconfig="$(resolve_kubeconfig)"
  [[ -n "$kubeconfig" ]] && args+=(--provider-option "KUBERNETES_CONFIG=$kubeconfig")
  [[ -n "$K8S_NAMESPACE" ]] && args+=(--provider-option "KUBERNETES_NAMESPACE=$K8S_NAMESPACE")
  for opt in ${K8S_OPTIONS[@]+"${K8S_OPTIONS[@]}"} "$@"; do
    [[ "$opt" == POD_MANIFEST_TEMPLATE=* ]] && has_template=true
  done
  for opt in ${K8S_OPTIONS[@]+"${K8S_OPTIONS[@]}"}; do
    args+=(--provider-option "$opt")
  done

  # No host Docker socket in a pod, and devsy would try to upload a bind
  # mount's source: devcontainer.json takes the socket mount's type from this,
  # so it becomes an empty tmpfs. kubernetes.docker adds a daemon sidecar.
  export DEVENV_DOCKER_SOCK_MOUNT_TYPE="tmpfs"
  if is_truthy "$K8S_DOCKER"; then
    if [[ "$has_template" == true ]]; then
      warn "kubernetes.docker is on but POD_MANIFEST_TEMPLATE is set; copy the docker sidecar from ${K8S_DIR}/docker.pod.yaml into your template."
    else
      args+=(--provider-option "POD_MANIFEST_TEMPLATE=${K8S_DIR}/docker.pod.yaml")
    fi
    # devcontainer.json reads DOCKER_HOST from this via ${localEnv:...}: the
    # kubernetes provider resolves the config here on the host. (Devsy only
    # takes --devcontainer-overlay with the docker provider.)
    export DEVENV_DOCKER_HOST="tcp://127.0.0.1:2375"
  fi

  # Run the prebuilt image rather than building devcontainer.json in the
  # cluster (the Dockerfile relies on BuildKit features).
  case "$K8S_IMAGE" in
    ""|none) ;;
    *) has_flag --devcontainer-image "$@" || args+=(--devcontainer-image "$K8S_IMAGE") ;;
  esac
}

# --------------------------------------------------------------------- up ---

# workspace_up MODE [devsy flags...] — MODE is "up" (headless, may detach) or
# "ide" (always waits, launches an IDE).
workspace_up() {
  local mode="$1"
  shift

  # Configured flags go first so flags given on the command line override them.
  set -- ${UP_FLAGS[@]+"${UP_FLAGS[@]}"} "$@"

  if [[ ! -f "${SCRIPT_DIR}/.devcontainer/devcontainer.json" ]] && ! has_flag --devcontainer "$@"; then
    die "${SCRIPT_DIR}/.devcontainer/devcontainer.json not found."
  fi

  # Flags the caller passed always win over these defaults.
  local -a args=(workspace up "$SCRIPT_DIR" --id "$WORKSPACE_ID" --ssh-configure)
  [[ -n "$PROVIDER" ]] && ! has_flag --provider "$@" && args+=(--provider "$PROVIDER")
  ! has_flag --ssh-host-alias "$@" && args+=(--ssh-host-alias "$SSH_HOST_ALIAS")
  ! has_flag --workspace-folder "$@" && args+=(--workspace-folder "$WORKSPACE_FOLDER")
  is_truthy "$SSH_TUNNEL" && ! has_flag --ssh-tunnel "$@" && args+=(--ssh-tunnel)
  is_truthy "$SSH_GPG_FORWARDING" && ! has_flag --ssh-gpg-forwarding "$@" && args+=(--ssh-gpg-forwarding)

  has_flag --provider "$@" || check_workspace_provider
  ! has_flag --provider "$@" && is_kubernetes_provider && add_kubernetes_args "$@"

  # Dotfiles: devsy clones them on first create (it skips if already present;
  # use `./devsy.sh dotfiles` to update). A local dir without a remote is
  # copied in after `up` instead.
  local copy_dotfiles=false
  if ! has_flag --dotfiles "$@"; then
    resolve_dotfiles
    if [[ -n "$DOTFILES_URL" ]]; then
      args+=(--dotfiles "$DOTFILES_URL")
      ! has_flag --dotfiles-target-path "$@" && args+=(--dotfiles-target-path "$DOTFILES_TARGET_PATH")
      [[ -n "$DOTFILES_SCRIPT" ]] && ! has_flag --dotfiles-script "$@" && args+=(--dotfiles-script "$DOTFILES_SCRIPT")
    elif [[ -n "$DOTFILES_DIR" ]]; then
      copy_dotfiles=true
    fi
  fi

  local detached=false
  if has_flag --detach "$@" || has_flag -d "$@"; then
    detached=true
  elif [[ "$mode" == up ]] && is_truthy "$DETACH" && ! has_flag --interactive-post-start "$@"; then
    args+=(--detach)
    detached=true
  fi

  # Without this, postStartCommand keeps running in the background after `up`
  # returns. With a TTY, run it in the foreground so its output is visible.
  if [[ "$detached" == false ]] && is_tty \
    && ! has_flag --interactive-post-start "$@" && ! has_flag --skip-post-start "$@" \
    && ! has_flag --prebuild "$@" && ! has_flag --recovery "$@"; then
    args+=(--interactive-post-start)
  fi

  if [[ "$mode" == up ]] && ! has_flag --ide "$@" && ! has_flag --ide-launch "$@"; then
    if [[ -n "$DEFAULT_IDE" ]]; then
      args+=(--ide "$DEFAULT_IDE")
    else
      args+=(--ide-launch skip) # provision without popping open a GUI IDE
    fi
  fi

  # Run from SCRIPT_DIR so relative runArgs paths (e.g. --env-file) resolve.
  (cd -- "$SCRIPT_DIR" && devsy "${args[@]}" "$@")

  if [[ "$detached" == true ]]; then
    info ""
    info "Workspace \"$WORKSPACE_ID\" is provisioning in the background."
    info "  Progress: ./devsy.sh logs setup"
    [[ "$copy_dotfiles" == true ]] && info "  Dotfiles: ./devsy.sh dotfiles   (once it is up)"
    return 0
  fi

  # postStart applied whatever checkout the container already had. Send the
  # local checkout, or apply devsy's clone, which on first create can land
  # after postStart ran.
  if [[ "$copy_dotfiles" == true ]]; then
    cmd_dotfiles copy || warn "Dotfiles install failed; retry with ./devsy.sh dotfiles"
  elif [[ -n "$DOTFILES_URL" ]]; then
    apply_dotfiles || warn "Dotfiles install failed; retry with ./devsy.sh dotfiles"
  fi

  if [[ "$mode" == up ]]; then
    info ""
    info "Workspace \"$WORKSPACE_ID\" is ready."
    info "  SSH:      ssh ${SSH_HOST_ALIAS}.devsy   (or: ./devsy.sh ssh)"
    info "  IDE:      ./devsy.sh ide [vscode|cursor|zed|...]"
    info "  Hooks:    ./devsy.sh hooks"
    info "  Dotfiles: ./devsy.sh dotfiles"
  fi
}

# -------------------------------------------------------------------- ide ---

pick_ide() {
  local ides="vscode antigravity cursor zed windsurf vscode-insiders rider intellij webstorm openvscode"
  if command -v fzf >/dev/null 2>&1; then
    {
      if command -v jq >/dev/null 2>&1; then
        devsy ide list --result-format json 2>/dev/null \
          | jq -r '.[].name | select(. != "none")' 2>/dev/null || true
      fi
    } | { grep . || printf '%s\n' $ides; } \
      | fzf --height=40% --reverse --prompt="Attach IDE > "
    return
  fi

  local choice PS3="IDE number: "
  info 'Select an IDE (run "./devsy.sh ide list" for all):'
  # shellcheck disable=SC2086
  select choice in $ides; do
    [[ -n "${choice:-}" ]] && { printf '%s\n' "$choice"; return 0; }
    info "Invalid selection."
  done
  return 1
}

cmd_ide() {
  case "${1:-}" in
    list|ls) shift; exec devsy ide list "$@" ;;
    set)
      [[ -n "${2:-}" ]] || die "Usage: ./devsy.sh ide set <ide> [flags...]"
      shift; exec devsy workspace set-ide "$WORKSPACE_ID" "$@"
      ;;
    default) shift; workspace_up ide --ide-launch auto "$@"; return ;;
    -h|--help|help) show_help; return ;;
  esac

  local ide=""
  if [[ -n "${1:-}" && "$1" != -* ]]; then
    ide="$1"
    shift
  elif has_flag --ide "$@"; then
    : # caller chose via flag
  elif [[ -n "$DEFAULT_IDE" && "$DEFAULT_IDE" != none ]]; then
    ide="$DEFAULT_IDE"
  elif is_tty; then
    ide="$(pick_ide)" || true
    [[ -n "$ide" ]] || die "No IDE selected."
  fi

  has_flag --ide-launch "$@" || set -- --ide-launch auto "$@"
  [[ -n "$ide" ]] && set -- --ide "$ide" "$@"
  workspace_up ide "$@"
}

# ---------------------------------------------------------- other commands ---

cmd_hooks() {
  local scripts
  case "${1:-post-start}" in
    post-start|postStart) scripts="postStart/_index.sh" ;;
    on-create|onCreate) scripts="onCreateCommand.sh" ;;
    post-create|postCreate) scripts="postCreateCommand.sh" ;;
    all|--all) scripts="onCreateCommand.sh postCreateCommand.sh postStart/_index.sh" ;;
    -h|--help|help) show_help; return ;;
    *) die "Unknown hooks scope '$1'. Expected: post-start, on-create, post-create, or all." ;;
  esac

  local s
  for s in $scripts; do
    info "==> ${s}"
    devsy workspace exec "$WORKSPACE_ID" --skip-post-create -- bash "${LIFECYCLE_DIR}/${s}"
  done
}

cmd_ssh() {
  local -a args=(workspace ssh "$WORKSPACE_ID")
  is_truthy "$SSH_GPG_FORWARDING" && ! has_flag --ssh-gpg-forwarding "$@" && args+=(--ssh-gpg-forwarding)
  has_flag --workdir "$@" || args+=(--workdir "$WORKSPACE_FOLDER")
  exec devsy "${args[@]}" "$@"
}

cmd_exec() {
  (( $# > 0 )) || die "Usage: ./devsy.sh exec [devsy flags...] [--] <command> [args...]"
  has_flag -- "$@" || set -- -- "$@"
  exec devsy workspace exec "$WORKSPACE_ID" "$@"
}

cmd_logs() {
  case "${1:-container}" in
    setup|lifecycle)
      shift
      if has_flag --list "$@" || has_flag --follow "$@" || has_flag -f "$@"; then
        exec devsy workspace logs "$WORKSPACE_ID" --source setup "$@"
      fi
      exec devsy workspace logs "$WORKSPACE_ID" --source setup -f "$@"
      ;;
    container) shift || true; exec devsy workspace logs "$WORKSPACE_ID" --source container "$@" ;;
    *) exec devsy workspace logs "$WORKSPACE_ID" "$@" ;;
  esac
}

print_config() {
  resolve_dotfiles
  printf 'Config files:     %s\n' "${LOADED_CONFIGS:-<none> (./devsy.sh config init to create one)}"
  [[ -n "${DEVSY_CONFIG_FILE:-}" ]] && printf '  override file:  %s\n' "$DEVSY_CONFIG_FILE"
  printf 'Workspace ID:     %s\n' "$WORKSPACE_ID"
  printf 'Provider:         %s\n' "$PROVIDER"
  printf 'SSH host:         %s.devsy\n' "$SSH_HOST_ALIAS"
  printf 'Workspace folder: %s\n' "$WORKSPACE_FOLDER"
  printf 'Default IDE:      %s\n' "${DEFAULT_IDE:-<devsy default>}"
  printf 'Dotfiles:         %s\n' "${DOTFILES_URL:-${DOTFILES_DIR:-<none>}}"
  [[ -n "$DOTFILES_DIR" && -n "$DOTFILES_URL" ]] && printf '  local checkout: %s\n' "$DOTFILES_DIR"
  printf '  target:         %s\n' "$DOTFILES_TARGET_PATH"
  printf '  script:         %s\n' "${DOTFILES_SCRIPT:-<auto-detect>}"
  printf 'Detach up:        %s\n' "$DETACH"
  printf 'SSH tunnel:       %s\n' "$SSH_TUNNEL"
  printf 'GPG forwarding:   %s\n' "$SSH_GPG_FORWARDING"
  printf 'Extra up flags:   %s\n' "${UP_FLAGS[*]:-<none>}"
  if is_kubernetes_provider; then
    printf 'Kubernetes:\n'
    printf '  context:        %s\n' "${K8S_CONTEXT:-<kubeconfig current context>}"
    printf '  kubeconfig:     %s\n' "$(resolve_kubeconfig | grep . || echo '<$KUBECONFIG or ~/.kube/config>')"
    printf '  namespace:      %s\n' "${K8S_NAMESPACE:-<provider default (devsy)>}"
    printf '  image:          %s\n' "${K8S_IMAGE:-<built in the cluster>}"
    printf '  docker sidecar: %s\n' "$K8S_DOCKER"
    printf '  options:        %s\n' "${K8S_OPTIONS[*]:-<none>}"
  fi
}

cmd_status() {
  print_config
  printf '\n'
  exec devsy workspace status "$WORKSPACE_ID" "$@"
}

# ./devsy.sh config [show|init|edit|path]
cmd_config() {
  local action="${1:-show}" file="$REPO_CONFIG"
  case "$action" in
    show) print_config ;;
    path) printf '%s\n' "$file" ;;
    init|edit)
      if [[ ! -f "$file" ]]; then
        cp -- "$CONFIG_EXAMPLE" "$file"
        info "Created $file"
      elif [[ "$action" == init ]]; then
        info "$file already exists."
      fi
      if [[ "$action" == edit ]]; then
        exec "${VISUAL:-${EDITOR:-vi}}" "$file"
      fi
      ;;
    *) die "Usage: ./devsy.sh config [show|init|edit|path]" ;;
  esac
}

show_help() {
  cat <<EOF
devsy.sh — Devsy workspace launcher for ${WORKSPACE_NAME}

Usage: ./devsy.sh [command] [args...]

Commands:
  up [flags...]              Start the workspace (default command). Detaches
                             unless DEVSY_DETACH=false or --interactive-post-start.
  ide [name] [flags...]      Start the workspace and attach an IDE
  attach, open               (interactive picker if no name is given).
    ide list                 List all Devsy-supported IDEs.
    ide set <name>           Save the default IDE for this workspace.
    ide default              Attach using Devsy's saved default IDE.
  ssh, shell, sh [flags...]  Open an interactive SSH session in the workspace.
  dotfiles [copy|pull]       (Re)install dotfiles in the running workspace.
                             copy: send the local checkout (incl. uncommitted
                             changes); pull: clone/update from the git URL.
                             Default: copy for a local dir, else pull.
  config [show|init|edit|path]
                             Show effective settings, or create/edit
                             .devcontainer/devsy.local.json.
  hooks [scope]              Re-run lifecycle scripts in a running workspace
  lifecycle [scope]          (post-start [default], on-create, post-create, all).
  recreate [flags...]        Recreate the container and re-run lifecycle hooks,
                             streaming progress until setup finishes.
  reset [flags...]           Reset the workspace (container + sources), also
                             streaming progress until setup finishes.
  logs [setup|container]     Follow setup/lifecycle logs or show container logs.
  exec [--] <cmd...>         Run a command inside the workspace.
  status [flags...]          Show workspace configuration and runtime status.
  stop [flags...]            Stop the workspace (preserves state/volumes).
  down, delete, rm [flags]   Delete the workspace.
  help, -h, --help           Show this help.

Any extra flags are passed to devsy and override the defaults below.

Settings are read from JSON config files, deep-merged so each file only needs
the keys it changes (see .devcontainer/devsy.example.json). Earlier sources win:
  1. the DEVSY_* environment variables below
  2. \$DEVSY_CONFIG_FILE                (explicit override file)
  3. .devcontainer/devsy.local.json     (this checkout, gitignored)

Setting (env var / JSON key)                       Current value
  DEVSY_WORKSPACE_ID          workspace.id           ${WORKSPACE_ID}
  DEVSY_PROVIDER              workspace.provider     ${PROVIDER}
  DEVSY_WORKSPACE_FOLDER      workspace.folder       ${WORKSPACE_FOLDER}
  DEVSY_SSH_HOST_ALIAS        workspace.sshHostAlias ${SSH_HOST_ALIAS}
  DEVSY_IDE                   ide                    ${DEFAULT_IDE:-<none>}
  DEVSY_DETACH                up.detach              ${DETACH}
  DEVSY_UP_FLAGS              up.flags (array)       ${UP_FLAGS[*]:-<none>}
  DEVSY_SSH_TUNNEL            ssh.tunnel             ${SSH_TUNNEL}
  DEVSY_SSH_GPG_FORWARDING    ssh.gpgForwarding      ${SSH_GPG_FORWARDING}
  DEVSY_DOTFILES              dotfiles.source        ${DOTFILES:-<none>}
  DEVSY_DOTFILES_TARGET_PATH  dotfiles.targetPath    ${DOTFILES_TARGET_PATH}
  DEVSY_DOTFILES_SCRIPT       dotfiles.script        ${DOTFILES_SCRIPT:-<auto-detect>}
  DEVSY_K8S_CONTEXT           kubernetes.context     ${K8S_CONTEXT:-<current>}
  DEVSY_K8S_CONFIG            kubernetes.config      ${K8S_CONFIG:-<\$KUBECONFIG>}
  DEVSY_K8S_NAMESPACE         kubernetes.namespace   ${K8S_NAMESPACE:-<devsy>}
  DEVSY_K8S_IMAGE             kubernetes.image       ${K8S_IMAGE:-<build in cluster>}
  DEVSY_K8S_DOCKER            kubernetes.docker      ${K8S_DOCKER}
  DEVSY_K8S_OPTIONS           kubernetes.options     ${K8S_OPTIONS[*]:-<none>}

Dotfiles: a git URL (or a local checkout's origin remote) is cloned by devsy
when the container is created. Devsy won't re-clone an existing checkout, so
run './devsy.sh dotfiles' to pick up changes. A local directory with no remote
is copied in after an attached 'up', 'recreate', or 'reset'. The checkout is
applied again on every container start: its install script if it has one,
else 'mise dot apply' for mise dotfiles, else symlinks into \$HOME.

Kubernetes: set workspace.provider to "kubernetes" (added on first use) or to
a provider you added from it, and give it its own workspace.id. The pod runs
kubernetes.image, the image './.devcontainer/build/build.nu --push' publishes,
so the cluster must be able to pull it. kubernetes.docker adds a Docker daemon
sidecar (privileged) since a pod has no host Docker socket. kubernetes.options
passes any other provider option (STORAGE_CLASS, DISK_SIZE, RESOURCES, ...;
'devsy provider get kubernetes' lists them).

Examples:
  ./devsy.sh                      # Start workspace (detached)
  DEVSY_DETACH=false ./devsy.sh   # Start and stream lifecycle hooks
  ./devsy.sh ide vscode           # Attach VS Code (starts workspace if needed)
  ./devsy.sh up --ide zed         # Start workspace and open Zed
  ./devsy.sh ssh                  # SSH shell inside the workspace
  ./devsy.sh dotfiles             # Re-sync and install dotfiles
  ./devsy.sh config edit          # Edit this checkout's devsy.local.json
  DEVSY_DOTFILES=me/dotfiles ./devsy.sh recreate   # Use github.com/me/dotfiles
  ./devsy.sh hooks all            # Re-run onCreate, postCreate, postStart
  ./devsy.sh logs setup           # Follow setup/lifecycle logs
  DEVSY_PROVIDER=kubernetes DEVSY_WORKSPACE_ID=devenv-k8s ./devsy.sh
                                  # Start a workspace in the current kube context
EOF
}

main() {
  local cmd="${1:-up}"
  case "$cmd" in
    -h|--help|help) show_help; return 0 ;;
    config) shift; cmd_config "$@"; return ;;
  esac

  command -v devsy >/dev/null 2>&1 || die "'devsy' CLI not found in PATH. Install it from https://devsy.sh"

  # `./devsy.sh --recreate` etc. is shorthand for `up --recreate`.
  if [[ "$cmd" == -* ]]; then
    cmd=up
  else
    shift || true
  fi

  case "$cmd" in
    up)               workspace_up up "$@" ;;
    ide|attach|open)  cmd_ide "$@" ;;
    ssh|shell|sh)     cmd_ssh "$@" ;;
    dotfiles)         cmd_dotfiles "$@" ;;
    hooks|lifecycle)  cmd_hooks "$@" ;;
    # Rebuilds run attached: progress streams here and the command returns
    # once setup finishes (pass --detach to submit it in the background).
    recreate)         DETACH=false; workspace_up up --recreate "$@" ;;
    reset)            DETACH=false; workspace_up up --reset "$@" ;;
    exec)             cmd_exec "$@" ;;
    logs)             cmd_logs "$@" ;;
    status)           cmd_status "$@" ;;
    stop)             exec devsy workspace stop "$WORKSPACE_ID" "$@" ;;
    down|delete|rm)   exec devsy workspace delete "$WORKSPACE_ID" "$@" ;;
    *) die "Unknown command '$cmd'. Run './devsy.sh help' for usage." ;;
  esac
}

main "$@"
