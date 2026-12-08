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
