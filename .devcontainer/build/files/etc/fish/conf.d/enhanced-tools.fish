# Enhanced CLI tool replacements (eza, fd, rg, bat, etc.) for interactive fish shells.
# Enabled by default; set DEVENV_ENHANCED_SHELL=false to keep classic GNU tools.

status is-interactive; or return

switch "$DEVENV_ENHANCED_SHELL"
    case 0 false FALSE no NO off OFF
        return
end

if type -q eza
    alias ls='eza --color=auto --group-directories-first'
    alias ll='eza -al --color=auto --group-directories-first --classify=auto'
    alias la='eza -a --color=auto --group-directories-first'
    alias lt='eza --tree --level=2 --color=auto --group-directories-first'
end

type -q fd; and alias find='fd'
type -q rg; and alias grep='rg'

if type -q bat
    alias cat='bat --paging=never'
else if type -q batcat
    alias cat='batcat --paging=never'
end

type -q delta; and alias diff='delta'
type -q dust;  and alias du='dust'
type -q procs; and alias ps='procs'
type -q btop;  and alias top='btop'
type -q sd;    and alias sed='sd'

if type -q zoxide
    zoxide init fish --cmd cd | source
end
