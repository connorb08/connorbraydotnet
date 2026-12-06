[[ -o interactive ]] || return 0

if (( $+commands[mise] )); then
  eval "$(mise activate zsh)"
fi
