if [[ -o interactive && -t 0 ]]; then
  export GPG_TTY=$TTY
fi
