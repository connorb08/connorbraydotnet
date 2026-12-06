alias ..='cd ..'
alias ...='cd ../..'
alias inf="pulumi"

case "${DEVENV_ENHANCED_SHELL:-true}" in
  0|false|FALSE|no|NO|off|OFF) ;;
  *) command -v fd >/dev/null 2>&1 && alias find="fd" ;;
esac

bws() {
  BWS_ACCESS_TOKEN=$(source .devcontainer/.env 2>/dev/null; printf '%s' "${BWS_ACCESS_TOKEN:-}") command bws "$@"
}
