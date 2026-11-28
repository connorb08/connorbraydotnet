#!/usr/bin/env bash

set -euo pipefail

for script in "$(dirname "$0")"/*.sh; do
    [ "$script" = "$0" ] && continue
    bash "$script"
done
