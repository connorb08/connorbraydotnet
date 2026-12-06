export HISTFILE="${XDG_STATE_HOME:-$HOME/.local/state}/bash/history"
export HISTSIZE=500000
export HISTFILESIZE=10000000
export HISTCONTROL=erasedups:ignorespace
export HISTIGNORE="ls:ll:la:cd:pwd:exit:date:clear:history"
export HISTTIMEFORMAT="%F %T "
shopt -s cmdhist lithist histappend

__devenv_history_append() {
  local status=$?
  history -a
  return "$status"
}

if [[ "${PROMPT_COMMAND:-}" != *__devenv_history_append* ]]; then
  PROMPT_COMMAND="__devenv_history_append${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
fi
