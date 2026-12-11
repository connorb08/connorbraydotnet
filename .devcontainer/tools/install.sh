#!/usr/bin/env bash
# Install the repo's default mise tools into the system dir, then the user's
# own tools. Runs from onCreateCommand and postStart; when everything is
# already installed it finishes in about a second.
#
#   install.sh           install missing defaults (locked), then personal tools
#   install.sh --lock    refresh mise.lock after editing conf.d/, then install
#   install.sh --system  defaults only
#
# Defaults: conf.d/*.toml + mise.lock in this directory (the container's
# MISE_SYSTEM_CONFIG_DIR), installed into /usr/local/share/mise (the
# devenv-mise-system volume). Personal tools: ~/.config/mise, installed into
# ~/.local/share/mise. See README.md.

set -Eeuo pipefail

TOOLS_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SYSTEM_DATA_DIR="${MISE_SYSTEM_DATA_DIR:-/usr/local/share/mise}"
export MISE_SYSTEM_CONFIG_DIR="$TOOLS_DIR"

lock=false
personal=true
for arg in "$@"; do
  case "$arg" in
    --lock) lock=true ;;
    --system) personal=false ;;
    -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "install.sh: unknown option '$arg' (see --help)" >&2; exit 2 ;;
  esac
done

command -v mise >/dev/null 2>&1 || { echo "install.sh: mise is not installed in this image" >&2; exit 1; }

# A new volume mounted over the system dir can start out root-owned.
if [[ ! -w "$SYSTEM_DATA_DIR" ]]; then
  sudo mkdir -p "$SYSTEM_DATA_DIR"
  sudo chown "$(id -u):$(id -g)" "$SYSTEM_DATA_DIR"
fi

# Run mise against the repo config only: no personal config (it may pin tools
# that aren't in mise.lock, which fails --locked), no project config from the
# current directory, and no personal installs (a matching copy there would
# count as installed, leaving the default out of the system dir).
empty_dir="$(mktemp -d)"
trap 'rm -rf "$empty_dir"' EXIT
defaults() {
  (cd / && env -u MISE_ENV \
    MISE_CONFIG_DIR="$empty_dir/config" \
    MISE_GLOBAL_CONFIG_FILE="$empty_dir/config/config.toml" \
    MISE_DATA_DIR="$empty_dir/data" \
    MISE_INSTALLS_DIR="$empty_dir/data/installs" \
    MISE_SHIMS_DIR="$empty_dir/data/shims" \
    mise "$@")
}

if [[ "$lock" == true ]]; then
  echo "==> mise: locking default tools (${TOOLS_DIR}/mise.lock)"
  defaults lock --global
fi

echo "==> mise: default tools -> ${SYSTEM_DATA_DIR}"
defaults install --system --locked

if [[ "$personal" == true ]]; then
  echo "==> mise: personal tools (~/.config/mise)"
  # A broken personal config shouldn't block the container's setup.
  (cd "$HOME" && mise install) \
    || echo "Warning: installing personal mise tools failed; the defaults are installed." >&2
fi
