#!/usr/bin/env bash

set -Eeuo pipefail

error_handler() {
  local exit_code=$?
  local line_no=$1
  local command=$2
  echo "Error in ${BASH_SOURCE[1]:-$0} at line ${line_no}: '${command}' exited with status ${exit_code}" >&2
}

trap 'error_handler ${LINENO} "${BASH_COMMAND}"' ERR

hist_dir="${XDG_STATE_HOME:-$HOME/.local/state}/bash"
mkdir -p "$hist_dir"
chmod 700 "$hist_dir"
touch "$hist_dir/history"
chmod 600 "$hist_dir/history"

mise_installs_dir="${MISE_INSTALLS_DIR:-$HOME/.local/share/mise/installs}"
if [[ -d "$mise_installs_dir" && ! -w "$mise_installs_dir" ]]; then
  sudo chown -R "$(id -u):$(id -g)" "$mise_installs_dir"
fi

# Docker creates the volume mount point's missing parents (~/.local,
# ~/.local/share/mise) as root, which stops mise from creating downloads/ and
# shims/ next to installs/. Take ownership of each one, but not recursively.
mise_parent="$(dirname "$mise_installs_dir")"
while [[ "$mise_parent" == "$HOME"/* ]]; do
  [[ -O "$mise_parent" ]] || sudo chown "$(id -u):$(id -g)" "$mise_parent"
  mise_parent="$(dirname "$mise_parent")"
done

# Default tools (and personal ones) before postCreateCommand, which needs pre-commit.
bash "$(dirname "$0")/../tools/install.sh"
