# Enhanced CLI tool replacements (eza, fd, rg, bat, etc.) for interactive zsh shells.
# Enabled by default; set DEVENV_ENHANCED_SHELL=false to keep classic GNU tools.

[[ -o interactive ]] || return 0

case "${DEVENV_ENHANCED_SHELL:-true}" in
  0|false|FALSE|no|NO|off|OFF) return 0 ;;
esac

if (( $+commands[eza] )); then
  alias ls='eza --color=auto --group-directories-first'
  alias ll='eza -al --color=auto --group-directories-first --classify=auto'
  alias la='eza -a --color=auto --group-directories-first'
  alias lt='eza --tree --level=2 --color=auto --group-directories-first'
fi

(( $+commands[fd] ))    && alias find='fd'
(( $+commands[rg] ))    && alias grep='rg'

if (( $+commands[bat] )); then
  alias cat='bat --paging=never'
elif (( $+commands[batcat] )); then
  alias cat='batcat --paging=never'
fi

(( $+commands[delta] )) && alias diff='delta'
(( $+commands[dust] ))  && alias du='dust'
(( $+commands[procs] )) && alias ps='procs'
(( $+commands[btop] ))  && alias top='btop'
(( $+commands[sd] ))    && alias sed='sd'

if (( $+commands[zoxide] )); then
  eval "$(zoxide init zsh --cmd cd)"
fi
