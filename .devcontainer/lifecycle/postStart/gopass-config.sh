#!/usr/bin/env bash
# The host gopass config contains host-specific absolute store paths (e.g. /Users/...).
# Generate a container-local copy that points at the mounted store instead.

set -euo pipefail

src=/config/gopass/config
dest=/config/gopass-container.conf

[ -f "$src" ] || exit 0
sed -E 's#^([[:space:]]*path = ).*/stores/root$#\1/share/gopass/stores/root#' "$src" > "$dest"
GOPASS_CONFIG="$dest" gopass config age.agent-enabled true
