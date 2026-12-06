status is-interactive; or return
type -q fzf; or return

set -gx FZF_DEFAULT_OPTS "--height=45% --layout=reverse --border=rounded --info=inline-right"
# Leave Ctrl+R unbound in fzf so Atuin owns Ctrl+R history search.
set -gx FZF_CTRL_R_COMMAND ""

if type -q fd
    set -gx FZF_DEFAULT_COMMAND "fd --type f --hidden --follow --exclude .git"
    set -gx FZF_CTRL_T_COMMAND "$FZF_DEFAULT_COMMAND"
    set -gx FZF_ALT_C_COMMAND "fd --type d --hidden --follow --exclude .git"
end

if type -q bat
    set -gx FZF_CTRL_T_OPTS "--preview 'bat --color=always --style=numbers --line-range=:300 {} 2>/dev/null || ls -la {}'"
end

if type -q eza
    set -gx FZF_ALT_C_OPTS "--preview 'eza --tree --level=2 --color=always --icons=auto {} 2>/dev/null || ls -la {}'"
end

fzf --fish | source
