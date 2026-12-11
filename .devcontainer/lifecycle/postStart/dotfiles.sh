#!/usr/bin/env bash
# Apply the dotfiles checkout inside the container. postStart runs it on every
# start, so dotfiles are in place after create, recreate, and restart;
# `./devsy.sh dotfiles` runs it again after copying or pulling a new checkout.
#
# Usage: dotfiles.sh [dir] [script]
#   dir     the checkout (default: $DEVSY_DOTFILES_TARGET_PATH or ~/.dotfiles)
#   script  install script inside dir to run instead of auto-detecting
#
# Without a script it uses the first that applies:
#   1. a non-empty install.sh / install / bootstrap(.sh) / setup(.sh) script
#   2. mise dotfiles (`mise dot apply`) when the checkout's mise config
#      declares [dotfiles] or [dotfile_groups]
#   3. symlinks of the checkout's top-level dotfiles into $HOME

set -euo pipefail

dir="${1:-${DEVSY_DOTFILES_TARGET_PATH:-$HOME/.dotfiles}}"
script="${2:-}"

[[ -d "$dir" ]] || exit 0
cd "$dir"

if [[ -z "$script" ]]; then
  for candidate in install.sh install bootstrap.sh bootstrap script/bootstrap setup.sh setup script/setup; do
    # An empty placeholder script does not count.
    if [[ -s "$candidate" ]]; then
      script="$candidate"
      break
    fi
  done
fi

if [[ -n "$script" ]]; then
  [[ -f "$script" ]] || { echo "Dotfiles script '$script' not found in $dir" >&2; exit 1; }
  echo "Running dotfiles script $dir/$script"
  chmod +x "$script"
  exec "./$script"
fi

uses_mise_dotfiles() {
  command -v mise >/dev/null 2>&1 || return 1
  local -a configs=()
  local f
  for f in mise.toml .mise.toml mise/*.toml mise/conf.d/*.toml .mise/conf.d/*.toml .config/mise/*.toml .config/mise/conf.d/*.toml; do
    [[ -f "$f" ]] && configs+=("$f")
  done
  (( ${#configs[@]} > 0 )) && grep -qE '^\[(settings\.)?dotfile(s|_groups)([].]|$)' "${configs[@]}"
}

if uses_mise_dotfiles; then
  echo "Applying mise dotfiles from $dir"
  # Not interactive here, so mise can't ask to trust the checkout's config.
  mise trust --quiet "$dir"
  exec mise dotfiles apply
fi

echo "No install script or mise dotfiles config; linking dotfiles from $dir into $HOME"
shopt -s nullglob
for f in .[!.]* ..?*; do
  case "$f" in .git|.github|.gitignore|.gitmodules|.DS_Store) continue ;; esac
  ln -sfn "$dir/$f" "$HOME/$f"
done
