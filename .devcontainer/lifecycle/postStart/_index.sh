#!/usr/bin/env bash

set -euo pipefail

dir="$(dirname "$0")"

# Install any default/personal mise tools that are missing first: the scripts
# below call gopass, vault, and others.
bash "$dir/../../tools/install.sh"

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
        _index.sh|sync-config.sh|shell-config.sh|dotfiles.sh) continue ;;
    esac
    bash "$script"
done

# Personal dotfiles go last so they override the defaults above; a broken
# checkout shouldn't stop the workspace from starting.
bash "$dir/dotfiles.sh" || echo "Warning: applying dotfiles failed; fix them, then run ./devsy.sh dotfiles" >&2
