#!/usr/bin/env bash
# Launcher and workspace manager for Devsy (devcontainer workspaces).
#
# Starts the workspace synchronously so devcontainer lifecycle scripts
# (onCreateCommand, postCreateCommand, postStartCommand) run to completion with
# visible output, configures SSH/GPG forwarding, and makes attaching any IDE
# a single command.
#
# Run `./devsy.sh --help` for commands and environment overrides.

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_NAME="$(basename -- "$SCRIPT_DIR")"

WORKSPACE_ID="${DEVSY_WORKSPACE_ID:-devenv}"
WORKSPACE_FOLDER="${DEVSY_WORKSPACE_FOLDER:-/workspace/${WORKSPACE_NAME}}"
PROVIDER="${DEVSY_PROVIDER:-orbstack}"
SSH_HOST_ALIAS="${DEVSY_SSH_HOST_ALIAS:-$WORKSPACE_ID}"
SSH_TUNNEL="${DEVSY_SSH_TUNNEL:-false}"
SSH_GPG_FORWARDING="${DEVSY_SSH_GPG_FORWARDING:-true}"
DETACH="${DEVSY_DETACH:-true}"
DEFAULT_IDE="${DEVSY_IDE:-}"
DOTFILES="${DEVSY_DOTFILES:-${HOME}/.dotfiles}"
DOTFILES_TARGET_PATH="${DEVSY_DOTFILES_TARGET_PATH:-/home/dev/.dotfiles}"
DOTFILES_SCRIPT="${DEVSY_DOTFILES_SCRIPT:-install.sh}"

die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

require_devsy() {
  if ! command -v devsy >/dev/null 2>&1; then
    die "'devsy' CLI not found in PATH. Install it from https://devsy.sh"
  fi
}

is_truthy() {
  case "${1:-}" in
    1|true|TRUE|yes|YES|on|ON) return 0 ;;
    *) return 1 ;;
  esac
}

has_flag() {
  local needle="$1"
  shift
  local arg
  for arg in "$@"; do
    case "$arg" in
      "$needle"|"$needle"=*) return 0 ;;
    esac
  done
  return 1
}

workspace_exists() {
  devsy workspace status "$WORKSPACE_ID" --container-status=false >/dev/null 2>&1
}

show_help() {
  cat <<EOF
devsy.sh — Devsy workspace launcher for ${WORKSPACE_NAME}

Usage:
  ./devsy.sh [command] [args...]

Commands:
  up [flags...]              Start the workspace and run devcontainer lifecycle
                             scripts in the foreground (default command).
  ide [name] [flags...]      Ensure the workspace is up and attach an IDE
  attach, open               (interactive picker if no name is given).
    ide list                 List all Devsy-supported IDEs.
    ide set <name>           Save the default IDE for this workspace.
    ide default              Attach using Devsy's saved default IDE.
  ssh, shell, sh [flags...]  Open an interactive SSH session in the workspace.
  hooks [scope]              Re-run lifecycle scripts inside a running workspace
  lifecycle [scope]          (scopes: post-start [default], on-create,
                             post-create, all).
  recreate [flags...]        Recreate the container and re-run lifecycle hooks.
  reset [flags...]           Reset the workspace (container + sources).
  logs [setup|container]     Show container logs or follow setup/lifecycle logs.
  exec [--] <cmd...>         Run a command inside the workspace.
  status [flags...]          Show workspace configuration and runtime status.
  stop [flags...]            Stop the workspace (preserves state/volumes).
  down, delete, rm [flags]   Delete the workspace.
  help, -h, --help           Show this help message.

Environment variables (defaults):
  DEVSY_WORKSPACE_ID      Workspace ID              (${WORKSPACE_ID})
  DEVSY_PROVIDER          Devsy provider            (${PROVIDER})
  DEVSY_IDE               Default IDE for up/ide    (${DEFAULT_IDE:-<none>})
  DEVSY_SSH_HOST_ALIAS    SSH alias (<name>.devsy)  (${SSH_HOST_ALIAS})
  DEVSY_WORKSPACE_FOLDER  Container workspace path  (${WORKSPACE_FOLDER})
  DEVSY_SSH_TUNNEL        Use local TCP SSH tunnel  (${SSH_TUNNEL})
  DEVSY_SSH_GPG_FORWARDING Forward host gpg-agent   (${SSH_GPG_FORWARDING})
  DEVSY_DOTFILES          Dotfiles path or Git URL  (${DOTFILES:-<none>})
  DEVSY_DOTFILES_TARGET_PATH Container dotfiles path (${DOTFILES_TARGET_PATH})
  DEVSY_DOTFILES_SCRIPT   Dotfiles install script   (${DOTFILES_SCRIPT})

Examples:
  ./devsy.sh                      # Start workspace and run lifecycle hooks
  ./devsy.sh ide                  # Pick and attach an IDE interactively
  ./devsy.sh ide vscode           # Attach VS Code (starts workspace if needed)
  ./devsy.sh ide antigravity      # Attach Google Antigravity
  ./devsy.sh ide cursor           # Attach Cursor
  ./devsy.sh ide set vscode       # Remember VS Code as default for this workspace
  ./devsy.sh up --ide zed         # Start workspace and immediately open Zed
  ./devsy.sh ssh                  # Open an SSH shell inside the workspace
  ./devsy.sh hooks                # Re-run postStart lifecycle scripts
  ./devsy.sh hooks all            # Re-run onCreate, postCreate, and postStart
  ./devsy.sh logs setup           # Follow devcontainer setup/lifecycle logs
EOF
}

workspace_up() {
  local mode="$1"
  shift

  if [[ ! -f "${SCRIPT_DIR}/.devcontainer/devcontainer.json" ]]; then
    printf 'Warning: %s/.devcontainer/devcontainer.json not found.\n' "$SCRIPT_DIR" >&2
  fi

  local -a args=(
    workspace up "$SCRIPT_DIR"
    --id "$WORKSPACE_ID"
    --ssh-configure
  )

  if [[ -n "$PROVIDER" ]] && ! has_flag --provider "$@"; then
    args+=(--provider "$PROVIDER")
  fi

  if [[ -n "$SSH_HOST_ALIAS" ]] && ! has_flag --ssh-host-alias "$@" && ! workspace_exists; then
    args+=(--ssh-host-alias "$SSH_HOST_ALIAS")
  fi

  if [[ -n "$WORKSPACE_FOLDER" ]] && ! has_flag --workspace-folder "$@"; then
    args+=(--workspace-folder "$WORKSPACE_FOLDER")
  fi

  if is_truthy "$SSH_TUNNEL" && ! has_flag --ssh-tunnel "$@"; then
    args+=(--ssh-tunnel)
  fi

  if is_truthy "$SSH_GPG_FORWARDING" && ! has_flag --ssh-gpg-forwarding "$@"; then
    args+=(--ssh-gpg-forwarding)
  fi

  if [[ -n "$DOTFILES" ]] && ! has_flag --dotfiles "$@"; then
    local dotfiles_url="$DOTFILES"
    if [[ -d "$dotfiles_url/.git" ]] && command -v git >/dev/null 2>&1; then
      dotfiles_url="$(git -C "$dotfiles_url" remote get-url origin 2>/dev/null || true)"
    fi
    # Devsy runs `git clone` inside the container and prepends https:// if no scheme is present.
    if [[ "$dotfiles_url" =~ ^git@([^:]+):(.+)$ ]]; then
      dotfiles_url="ssh://git@${BASH_REMATCH[1]}/${BASH_REMATCH[2]}"
    fi
    if [[ "$dotfiles_url" == *"://"* ]]; then
      args+=(--dotfiles "$dotfiles_url")
      if [[ -n "$DOTFILES_TARGET_PATH" ]] && ! has_flag --dotfiles-target-path "$@"; then
        args+=(--dotfiles-target-path "$DOTFILES_TARGET_PATH")
      fi
      if [[ -n "$DOTFILES_SCRIPT" ]] && ! has_flag --dotfiles-script "$@"; then
        args+=(--dotfiles-script "$DOTFILES_SCRIPT")
      fi
    fi
  fi

  local is_detached=false
  if has_flag --detach "$@" || has_flag -d "$@"; then
    is_detached=true
  elif [[ "$mode" == "up" ]] && is_truthy "$DETACH" && ! has_flag --interactive-post-start "$@"; then
    args+=(--detach)
    is_detached=true
  fi

  # Devsy's default waitFor is updateContentCommand, which lets postStartCommand
  # finish asynchronously after `up` returns. Attach the terminal when a TTY is
  # present so postStartCommand runs synchronously in the foreground.
  if [[ "$is_detached" == false ]] \
    && [[ -t 0 && -t 1 ]] \
    && ! has_flag --interactive-post-start "$@" \
    && ! has_flag --skip-post-start "$@" \
    && ! has_flag --prebuild "$@" \
    && ! has_flag --recovery "$@"; then
    args+=(--interactive-post-start)
  fi

  if [[ "$mode" == "up" ]]; then
    if ! has_flag --ide "$@" && ! has_flag --ide-launch "$@"; then
      if [[ -n "$DEFAULT_IDE" ]]; then
        args+=(--ide "$DEFAULT_IDE")
      else
        # Provision and run lifecycle hooks without unexpectedly opening a GUI IDE.
        args+=(--ide-launch skip)
      fi
    fi
  fi

  # Run from SCRIPT_DIR so relative paths in devcontainer.json runArgs
  # (such as --env-file=.devcontainer/container.env) resolve reliably.
  (
    cd -- "$SCRIPT_DIR"
    devsy "${args[@]}" "$@"
  )

  if [[ "$mode" == "up" && "$is_detached" == false ]]; then
    printf '\nWorkspace "%s" is ready.\n' "$WORKSPACE_ID"
    printf '  SSH:   ssh %s.devsy   (or: ./devsy.sh ssh)\n' "$SSH_HOST_ALIAS"
    printf '  IDE:   ./devsy.sh ide [vscode|antigravity|cursor|zed|...]\n'
    printf '  Hooks: ./devsy.sh hooks\n'
  fi
}

pick_ide() {
  local -a common_ides=(
    vscode
    antigravity
    cursor
    zed
    windsurf
    vscode-insiders
    rider
    intellij
    webstorm
    openvscode
  )

  if command -v fzf >/dev/null 2>&1; then
    local -a all_ides=()
    local line
    if command -v python3 >/dev/null 2>&1; then
      while IFS= read -r line; do
        [[ -n "$line" ]] && all_ides+=("$line")
      done < <(
        devsy ide list --result-format json 2>/dev/null \
          | python3 -c 'import json,sys; print("\n".join(x["name"] for x in json.load(sys.stdin) if x.get("name") and x["name"] != "none"))' 2>/dev/null \
          || true
      )
    fi
    if (( ${#all_ides[@]} == 0 )); then
      all_ides=("${common_ides[@]}")
    fi
    printf '%s\n' "${all_ides[@]}" | fzf --height=40% --reverse --prompt="Attach IDE > "
    return
  fi

  printf 'Select an IDE to attach (run "./devsy.sh ide list" for all):\n' >&2
  local choice
  PS3="IDE number: "
  select choice in "${common_ides[@]}"; do
    if [[ -n "${choice:-}" ]]; then
      printf '%s\n' "$choice"
      return 0
    fi
    printf 'Invalid selection. Try again.\n' >&2
  done
  return 1
}

cmd_ide() {
  local sub="${1:-}"
  case "$sub" in
    list|ls)
      shift
      devsy ide list "$@"
      return
      ;;
    set)
      shift
      local ide_name="${1:-}"
      [[ -n "$ide_name" ]] || die "Usage: ./devsy.sh ide set <ide> [flags...]"
      shift
      devsy workspace set-ide "$WORKSPACE_ID" "$ide_name" "$@"
      return
      ;;
    default)
      shift
      workspace_up ide --ide-launch auto "$@"
      return
      ;;
    -h|--help|help)
      show_help
      return
      ;;
  esac

  local target_ide=""
  if [[ -n "$sub" && "$sub" != -* ]]; then
    target_ide="$sub"
    shift
  elif [[ -n "$DEFAULT_IDE" && "$DEFAULT_IDE" != "none" ]]; then
    target_ide="$DEFAULT_IDE"
  elif [[ -t 0 && -t 1 ]]; then
    target_ide="$(pick_ide)" || die "No IDE selected."
  fi

  local -a ide_args=()
  if [[ -n "$target_ide" ]]; then
    ide_args+=(--ide "$target_ide")
  fi
  if ! has_flag --ide-launch "$@"; then
    ide_args+=(--ide-launch auto)
  fi

  workspace_up ide "${ide_args[@]}" "$@"
}

cmd_hooks() {
  local scope="${1:-post-start}"
  case "$scope" in
    post-start|postStart)
      devsy workspace exec "$WORKSPACE_ID" --skip-post-create -- \
        bash "${WORKSPACE_FOLDER}/.devcontainer/lifecycle/postStart/_index.sh"
      ;;
    on-create|onCreate)
      devsy workspace exec "$WORKSPACE_ID" --skip-post-create -- \
        bash "${WORKSPACE_FOLDER}/.devcontainer/lifecycle/onCreateCommand.sh"
      ;;
    post-create|postCreate)
      devsy workspace exec "$WORKSPACE_ID" --skip-post-create -- \
        bash "${WORKSPACE_FOLDER}/.devcontainer/lifecycle/postCreateCommand.sh"
      ;;
    all|--all)
      devsy workspace exec "$WORKSPACE_ID" --skip-post-create -- \
        bash -euo pipefail -c '
          ws="$1"
          bash "$ws/.devcontainer/lifecycle/onCreateCommand.sh"
          bash "$ws/.devcontainer/lifecycle/postCreateCommand.sh"
          bash "$ws/.devcontainer/lifecycle/postStart/_index.sh"
        ' _ "$WORKSPACE_FOLDER"
      ;;
    -h|--help|help)
      show_help
      ;;
    *)
      die "Unknown hooks scope '$scope'. Expected: post-start, on-create, post-create, or all."
      ;;
  esac
}

cmd_ssh() {
  local -a args=(workspace ssh "$WORKSPACE_ID")

  if is_truthy "$SSH_GPG_FORWARDING" && ! has_flag --ssh-gpg-forwarding "$@"; then
    args+=(--ssh-gpg-forwarding)
  fi

  if [[ -n "$WORKSPACE_FOLDER" ]] && ! has_flag --workdir "$@"; then
    args+=(--workdir "$WORKSPACE_FOLDER")
  fi

  exec devsy "${args[@]}" "$@"
}

cmd_exec() {
  if [[ $# -eq 0 ]]; then
    die "Usage: ./devsy.sh exec [--] <command> [args...]"
  fi

  if has_flag -- "$@"; then
    exec devsy workspace exec "$WORKSPACE_ID" "$@"
  else
    exec devsy workspace exec "$WORKSPACE_ID" -- "$@"
  fi
}

cmd_logs() {
  local target="${1:-container}"
  case "$target" in
    setup|lifecycle)
      shift
      if has_flag --list "$@" || has_flag --follow "$@" || has_flag -f "$@"; then
        devsy workspace logs "$WORKSPACE_ID" --source setup "$@"
      else
        devsy workspace logs "$WORKSPACE_ID" --source setup -f "$@"
      fi
      ;;
    container)
      shift || true
      devsy workspace logs "$WORKSPACE_ID" --source container "$@"
      ;;
    *)
      devsy workspace logs "$WORKSPACE_ID" "$@"
      ;;
  esac
}

cmd_status() {
  printf 'Workspace ID:     %s\n' "$WORKSPACE_ID"
  printf 'Provider:         %s\n' "$PROVIDER"
  printf 'SSH host:         %s.devsy\n' "$SSH_HOST_ALIAS"
  printf 'Workspace folder: %s\n' "$WORKSPACE_FOLDER"
  printf 'Default IDE:      %s\n' "${DEFAULT_IDE:-<devsy default>}"
  printf '\n'
  devsy workspace status "$WORKSPACE_ID" "$@"
}

main() {
  local cmd="${1:-up}"

  case "$cmd" in
    -h|--help|help)
      show_help
      return 0
      ;;
  esac

  require_devsy

  # Allow `./devsy.sh --ide vscode` or `./devsy.sh --recreate` shorthand for `up`.
  if [[ "$cmd" == -* ]]; then
    workspace_up up "$@"
    return
  fi

  shift || true

  case "$cmd" in
    up)
      workspace_up up "$@"
      ;;
    ide|attach|open)
      cmd_ide "$@"
      ;;
    ssh|shell|sh)
      cmd_ssh "$@"
      ;;
    hooks|lifecycle)
      cmd_hooks "$@"
      ;;
    recreate)
      workspace_up up --recreate "$@"
      ;;
    reset)
      workspace_up up --reset "$@"
      ;;
    exec)
      cmd_exec "$@"
      ;;
    logs)
      cmd_logs "$@"
      ;;
    status)
      cmd_status "$@"
      ;;
    stop)
      devsy workspace stop "$WORKSPACE_ID" "$@"
      ;;
    down|delete|rm)
      devsy workspace delete "$WORKSPACE_ID" "$@"
      ;;
    *)
      die "Unknown command '$cmd'. Run './devsy.sh --help' for usage."
      ;;
  esac
}

main "$@"
