#!/usr/bin/env bash
# The host gopass config may contain host-specific absolute store paths (e.g. /Users/...).
# Generate a container-local copy that points at the container's store path instead,
# and configure Docker to use gopass as its credential store when available.

set -euo pipefail

src="$HOME/.config/gopass/config"
dest="$HOME/.config/gopass-container.conf"

[ -f "$src" ] || exit 0
sed -E "s#^([[:space:]]*path = ).*/stores/root\$#\\1$HOME/.local/share/gopass/stores/root#" "$src" > "$dest"
GOPASS_CONFIG="$dest" gopass config age.agent-enabled true

if command -v docker-credential-gopass >/dev/null 2>&1; then
  docker_cfg_dir="${DOCKER_CONFIG:-$HOME/.config/docker}"
  docker_cfg="$docker_cfg_dir/config.json"
  mkdir -p "$docker_cfg_dir"
  python3 - "$docker_cfg" <<'PY'
import json
import os
import sys

path = sys.argv[1]
data = {}
if os.path.isfile(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        data = {}

if data.get("credsStore") != "gopass":
    data["credsStore"] = "gopass"
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
PY
fi
