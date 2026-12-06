if [ -t 0 ]; then
    export GPG_TTY="$(tty)"
fi
