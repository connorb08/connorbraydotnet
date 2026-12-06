#!/usr/bin/env bash
# Wire read-only host ~/.gitconfig (mounted at /etc/devenv/host.gitconfig) into
# ~/.gitconfig via [include], while avoiding host-only credential helpers
# (such as macOS osxkeychain) that fail inside Linux.

set -euo pipefail

host_gitconfig="/etc/devenv/host.gitconfig"
user_gitconfig="$HOME/.gitconfig"

[[ -f "$host_gitconfig" ]] || exit 0

if [[ ! -f "$user_gitconfig" ]] || ! grep -Fq "$host_gitconfig" "$user_gitconfig"; then
  {
    echo "[include]"
    echo "    path = $host_gitconfig"
    if grep -qE 'helper[[:space:]]*=[[:space:]]*(osxkeychain|manager|wincred)' "$host_gitconfig"; then
      echo "[credential]"
      echo "    helper ="
    fi
  } >> "$user_gitconfig"
fi
