[[ $- == *i* ]] || return 0
command -v fzf >/dev/null 2>&1 || return 0

export FZF_DEFAULT_OPTS="--height=45% --layout=reverse --border=rounded --info=inline-right"
# Leave Ctrl+R unbound in fzf so Atuin owns Ctrl+R history search.
export FZF_CTRL_R_COMMAND=""

if command -v fd >/dev/null 2>&1; then
  export FZF_DEFAULT_COMMAND="fd --type f --hidden --follow --exclude .git"
  export FZF_CTRL_T_COMMAND="$FZF_DEFAULT_COMMAND"
  export FZF_ALT_C_COMMAND="fd --type d --hidden --follow --exclude .git"
fi

if command -v bat >/dev/null 2>&1; then
  export FZF_CTRL_T_OPTS="--preview 'bat --color=always --style=numbers --line-range=:300 {} 2>/dev/null || ls -la {}'"
fi

if command -v eza >/dev/null 2>&1; then
  export FZF_ALT_C_OPTS="--preview 'eza --tree --level=2 --color=always --icons=auto {} 2>/dev/null || ls -la {}'"
fi

eval "$(fzf --bash)"
