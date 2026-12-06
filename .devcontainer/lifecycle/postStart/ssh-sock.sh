#!/usr/bin/env bash

set -euo pipefail

if [[ -z "${SSH_AUTH_SOCK:-}" || ! -S "$SSH_AUTH_SOCK" ]]; then
  exit 0
fi

if [[ ! -r "$SSH_AUTH_SOCK" || ! -w "$SSH_AUTH_SOCK" ]]; then
  if ! sudo setfacl -m "u:$(id -un):rw" "$SSH_AUTH_SOCK" 2>/dev/null; then
    sudo chmod 666 "$SSH_AUTH_SOCK"
  fi
fi
