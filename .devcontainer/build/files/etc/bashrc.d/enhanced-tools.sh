# Enhanced CLI tool replacements (eza, fd, rg, bat, etc.) for interactive shells.
# Enabled by default; set DEVENV_ENHANCED_SHELL=false to keep classic GNU tools.
# Tip: prefix any command with `\` or `command` (e.g. `\grep`, `command find`)
# to temporarily invoke the original binary.

[[ $- == *i* ]] || return 0

case "${DEVENV_ENHANCED_SHELL:-true}" in
  0|false|FALSE|no|NO|off|OFF) return 0 ;;
esac

if command -v eza >/dev/null 2>&1; then
  alias ls='eza --color=auto --group-directories-first'
  alias ll='eza -al --color=auto --group-directories-first --classify=auto'
  alias la='eza -a --color=auto --group-directories-first'
  alias lt='eza --tree --level=2 --color=auto --group-directories-first'
fi

if command -v fd >/dev/null 2>&1; then
  alias find='fd'
fi

if command -v rg >/dev/null 2>&1; then
  alias grep='rg'
fi

if command -v bat >/dev/null 2>&1; then
  alias cat='bat --paging=never'
elif command -v batcat >/dev/null 2>&1; then
  alias cat='batcat --paging=never'
fi

if command -v delta >/dev/null 2>&1; then
  alias diff='delta'
fi

if command -v dust >/dev/null 2>&1; then
  alias du='dust'
fi

if command -v procs >/dev/null 2>&1; then
  alias ps='procs'
fi

if command -v btop >/dev/null 2>&1; then
  alias top='btop'
fi

if command -v sd >/dev/null 2>&1; then
  alias sed='sd'
fi

if command -v zoxide >/dev/null 2>&1; then
  eval "$(zoxide init bash --cmd cd)"
fi
