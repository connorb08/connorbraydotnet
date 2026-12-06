_devenv_enhanced=true
case "${DEVENV_ENHANCED_SHELL:-true}" in
  0|false|FALSE|no|NO|off|OFF) _devenv_enhanced=false ;;
esac

if [[ $- == *i* && ${TERM:-dumb} != dumb && ! ${NO_COLOR+x} ]]; then
  if [[ "$_devenv_enhanced" == true ]] && command -v eza >/dev/null 2>&1; then
    alias ls='eza --color=auto --group-directories-first'
    alias lt='eza --tree --level=2 --color=auto --group-directories-first'
  else
    alias ls='ls --color=auto --group-directories-first'
  fi
  if [[ "$_devenv_enhanced" != true ]] || ! command -v rg >/dev/null 2>&1; then
    alias grep='grep --color=auto'
  fi
fi

if [[ "$_devenv_enhanced" == true ]] && command -v eza >/dev/null 2>&1; then
  alias l='eza --color=auto --group-directories-first'
  alias lt='eza --tree --level=2 --color=auto --group-directories-first'
  alias ll='eza -aal --color=auto --group-directories-first --classify=auto'
  alias la='eza -a --color=auto --group-directories-first'
else
  alias ll='ls -alF'
  alias la='ls -A'
  alias l='ls -CF'
fi
unset _devenv_enhanced
