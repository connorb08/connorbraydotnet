[[ -o interactive ]] || return 0

if (( $+commands[starship] )); then
  eval "$(starship init zsh)"
fi
