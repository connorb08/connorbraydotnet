# System defaults for interactive Nushell sessions in devenv.

$env.config = (
    $env | get config? | default {}
    | upsert show_banner false
    | upsert history (
        $env | get config?.history? | default {}
        | upsert file_format "sqlite"
        | upsert max_size 500_000
        | upsert sync_on_enter true
        | upsert isolation false
    )
)

if $nu.is-interactive {
    let tty_res = (do -i { ^tty } | complete)
    if $tty_res.exit_code == 0 {
        $env.GPG_TTY = ($tty_res.stdout | str trim)
    }
}

$env.FZF_DEFAULT_OPTS = "--height=45% --layout=reverse --border=rounded --info=inline-right"
if (which fd | is-not-empty) {
    $env.FZF_DEFAULT_COMMAND = "fd --type f --hidden --follow --exclude .git"
    $env.FZF_CTRL_T_COMMAND = $env.FZF_DEFAULT_COMMAND
    $env.FZF_ALT_C_COMMAND = "fd --type d --hidden --follow --exclude .git"
}
if (which bat | is-not-empty) {
    $env.FZF_CTRL_T_OPTS = "--preview 'bat --color=always --style=numbers --line-range=:300 {} 2>/dev/null || ls -la {}'"
}
if (which eza | is-not-empty) {
    $env.FZF_ALT_C_OPTS = "--preview 'eza --tree --level=2 --color=always --icons=auto {} 2>/dev/null || ls -la {}'"
}

def _devenv_fzf_file_widget [] {
    if (which fzf | is-empty) { return }
    let preview = if (which bat | is-not-empty) {
        "bat --color=always --style=numbers --line-range=:300 {} 2>/dev/null || ls -la {}"
    } else {
        "ls -la {}"
    }
    let files = if (which fd | is-not-empty) {
        ^fd --type f --hidden --follow --exclude .git | ^fzf -m --preview $preview | complete
    } else {
        ^fzf -m --preview $preview | complete
    }
    if $files.exit_code == 0 {
        let picked = (
            $files.stdout
            | lines
            | where { |it| ($it | str trim | is-not-empty) }
            | each { |p| if ($p =~ '\s') { $p | to nuon } else { $p } }
            | str join " "
        )
        if ($picked | is-not-empty) {
            commandline edit --insert $"($picked) "
        }
    }
}

def --env _devenv_fzf_cd_widget [] {
    if (which fzf | is-empty) { return }
    let preview = if (which eza | is-not-empty) {
        "eza --tree --level=2 --color=always --icons=auto {} 2>/dev/null || ls -la {}"
    } else {
        "ls -la {}"
    }
    let res = if (which fd | is-not-empty) {
        ^fd --type d --hidden --follow --exclude .git | ^fzf +m --preview $preview | complete
    } else {
        ^fzf +m --preview $preview | complete
    }
    if $res.exit_code == 0 {
        let dir = ($res.stdout | str trim)
        if ($dir | is-not-empty) {
            cd $dir
        }
    }
}

if $nu.is-interactive and (which fzf | is-not-empty) {
    let modes = [emacs vi_normal vi_insert]
    $env.config = (
        $env.config
        | upsert keybindings (
            ($env.config | get keybindings? | default [])
            | append [
                {
                    name: fzf_files
                    modifier: control
                    keycode: char_t
                    mode: $modes
                    event: { send: executehostcommand cmd: "_devenv_fzf_file_widget" }
                }
                {
                    name: fzf_cd
                    modifier: alt
                    keycode: char_c
                    mode: $modes
                    event: { send: executehostcommand cmd: "_devenv_fzf_cd_widget" }
                }
            ]
        )
    )
}
