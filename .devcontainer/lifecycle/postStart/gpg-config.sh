#!/usr/bin/env bash
# Configure ~/.gnupg when the host gpg-agent socket is forwarded into the
# container, so gpg uses the forwarded socket instead of starting a local agent.

set -euo pipefail

gnupg_dir="$HOME/.gnupg"
gpg_sock="$gnupg_dir/S.gpg-agent"
gpg_conf="$gnupg_dir/gpg.conf"

[[ -d "$gnupg_dir" ]] || exit 0
chmod 700 "$gnupg_dir"

if [[ -S "$gpg_sock" ]]; then
  if [[ ! -f "$gpg_conf" ]] || ! grep -qE '^[[:space:]]*no-autostart' "$gpg_conf"; then
    echo "no-autostart" >> "$gpg_conf"
  fi
fi
