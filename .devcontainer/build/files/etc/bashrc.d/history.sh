[[ $- == *i* ]] || return 0

_bash_hist_dir="${XDG_STATE_HOME:-$HOME/.local/state}/bash"
mkdir -p "$_bash_hist_dir" 2>/dev/null || true
export HISTFILE="$_bash_hist_dir/history"
unset _bash_hist_dir

export HISTSIZE=500000
export HISTFILESIZE=10000000
export HISTCONTROL=erasedups:ignorespace
export HISTIGNORE="ls:ll:la:cd:pwd:exit:date:clear:history"
export HISTTIMEFORMAT="%F %T "

shopt -s histappend cmdhist lithist checkwinsize

# Prefix-filtered Up/Down arrow search (both normal and application cursor modes)
bind '"\e[A": history-search-backward'
bind '"\e[B": history-search-forward'
bind '"\eOA": history-search-backward'
bind '"\eOB": history-search-forward'
