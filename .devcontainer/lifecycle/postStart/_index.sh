#!/usr/bin/env bash

set -euo pipefail

dir="$(dirname "$0")"

if [[ -f "$dir/sync-config.sh" ]]; then
    bash "$dir/sync-config.sh"
fi

if [[ -f "$dir/shell-config.sh" ]]; then
    bash "$dir/shell-config.sh"
    login_shell="$(getent passwd "$(id -un)" | cut -d: -f7)"
    [[ -n "$login_shell" ]] && export SHELL="$login_shell"
fi

for script in "$dir"/*.sh; do
    case "$(basename "$script")" in
        _index.sh|sync-config.sh|shell-config.sh) continue ;;
    esac
    bash "$script"
done
