if status is-interactive; and test -t 0
    set -gx GPG_TTY (tty)
end
