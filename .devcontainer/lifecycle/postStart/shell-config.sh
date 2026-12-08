#!/usr/bin/env bash
# Configure the container user's default login shell (/etc/passwd) from
# DEVENV_SHELL so tmux, IDE terminals, Neovim, and login sessions all use it,
# and generate Nushell autoload scripts for installed CLI integrations.

set -euo pipefail

desired="${DEVENV_SHELL:-bash}"
shell_path="$(command -v "$desired" 2>/dev/null || true)"

if [[ -n "$shell_path" && -x "$shell_path" ]]; then
  if ! grep -qxF "$shell_path" /etc/shells 2>/dev/null; then
    printf '%s\n' "$shell_path" | sudo tee -a /etc/shells >/dev/null
  fi

  # Non-POSIX shells (fish, nu) break VS Code Remote-SSH and SSH automation
  # when set as the /etc/passwd login shell. Keep /etc/passwd on a POSIX shell
  # (/bin/bash) and configure tmux / IDE terminals to use the desired shell.
  user="$(id -un)"
  current_shell="$(getent passwd "$user" | cut -d: -f7)"
  case "$(basename "$shell_path")" in
    fish|nu)
      posix_shell="$(command -v bash 2>/dev/null || echo /bin/sh)"
      if [[ "$current_shell" != "$posix_shell" ]]; then
        sudo usermod --shell "$posix_shell" "$user"
      fi
      ;;
    *)
      if [[ "$current_shell" != "$shell_path" ]]; then
        sudo usermod --shell "$shell_path" "$user"
      fi
      ;;
  esac

  if command -v tmux >/dev/null 2>&1 && tmux list-sessions >/dev/null 2>&1; then
    tmux set-option -g default-shell "$shell_path"
    tmux set-environment -g SHELL "$shell_path"
  fi
else
  echo "Warning: configured shell '$desired' not found; keeping current login shell." >&2
fi

# Ensure ~/.zshrc exists so zsh never triggers a first-run prompt on existing volumes.
if [[ ! -f "$HOME/.zshrc" ]]; then
  printf '# Personal Zsh overrides (system defaults live in /etc/zsh/zshrc and ~/.config/zshrc.d/).\n' > "$HOME/.zshrc"
fi

# Seed Atuin's SQLite history DB from all existing shell history files on first run.
atuin_db="${XDG_DATA_HOME:-$HOME/.local/share}/atuin/history.db"
if command -v atuin >/dev/null 2>&1 && [[ ! -f "$atuin_db" && ! -f "$HOME/.atuin/data/history.db" ]]; then
  for bash_hist in "${XDG_STATE_HOME:-$HOME/.local/state}/bash/history" "$HOME/.bash_history"; do
    [[ -s "$bash_hist" ]] && HISTFILE="$bash_hist" atuin import bash >/dev/null 2>&1 || true
  done
  for zsh_hist in "${XDG_STATE_HOME:-$HOME/.local/state}/zsh/history" "$HOME/.zsh_history"; do
    [[ -s "$zsh_hist" ]] && HISTFILE="$zsh_hist" atuin import zsh >/dev/null 2>&1 || true
  done
  [[ -s "${XDG_DATA_HOME:-$HOME/.local/share}/fish/fish_history" ]] && atuin import fish >/dev/null 2>&1 || true
  [[ -s "${XDG_CONFIG_HOME:-$HOME/.config}/nushell/history.txt" ]] && atuin import nu >/dev/null 2>&1 || true
  [[ -s "${XDG_CONFIG_HOME:-$HOME/.config}/nushell/history.sqlite3" ]] && atuin import nu-hist-db >/dev/null 2>&1 || true
fi

# Pre-generate Nushell vendor autoload scripts (Nushell requires static files for `source`).
if command -v nu >/dev/null 2>&1; then
  nu_autoload="${XDG_DATA_HOME:-$HOME/.local/share}/nushell/vendor/autoload"
  mkdir -p "$nu_autoload"

  command -v mise >/dev/null 2>&1 && mise activate nu > "$nu_autoload/20-mise.nu"
  command -v starship >/dev/null 2>&1 && starship init nu > "$nu_autoload/50-starship.nu"
  command -v carapace >/dev/null 2>&1 && carapace _carapace nushell > "$nu_autoload/60-carapace.nu"
  command -v atuin >/dev/null 2>&1 && atuin init nu --disable-up-arrow > "$nu_autoload/90-atuin.nu"

  case "${DEVENV_ENHANCED_SHELL:-true}" in
    0|false|FALSE|no|NO|off|OFF)
      rm -f "$nu_autoload/55-zoxide.nu"
      ;;
    *)
      command -v zoxide >/dev/null 2>&1 && zoxide init nushell --cmd cd > "$nu_autoload/55-zoxide.nu"
      ;;
  esac
fi
