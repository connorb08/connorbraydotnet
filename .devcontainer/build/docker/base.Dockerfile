# syntax=docker/dockerfile:1

# The devenv image: Debian, the apt packages from packages.toml, and the mise
# binary. The default CLI tools are not baked in: ../tools/install.sh installs
# them into /usr/local/share/mise (a volume) when the container starts.

ARG MISE_VERSION=2026.12.6

FROM ghcr.io/jdx/mise:${MISE_VERSION}-debian AS mise

FROM debian:trixie-slim AS base

ENV MISE_SYSTEM_DATA_DIR="/usr/local/share/mise" \
    MISE_SYSTEM_INSTALLS_DIR="/usr/local/share/mise/installs" \
    MISE_SYSTEM_SHIMS_DIR="/usr/local/share/mise/shims" \
    MISE_SYSTEM_CONFIG_DIR="/etc/mise" \
    MISE_DATA_DIR="/home/dev/.local/share/mise" \
    MISE_INSTALLS_DIR="/home/dev/.local/share/mise/installs" \
    MISE_SHIMS_DIR="/home/dev/.local/share/mise/shims" \
    MISE_CONFIG_DIR="/home/dev/.config/mise" \
    MISE_STATE_DIR="/home/dev/.local/state/mise" \
    MISE_CACHE_DIR="/home/dev/.cache/mise" \
    MISE_TMP_DIR="/tmp/mise" \
    DOTNET_ROOT="/home/dev/.dotnet" \
    PATH="/home/dev/.dotnet:/home/dev/.dotnet/tools:/home/dev/.local/share/mise/shims:/usr/local/share/mise/shims:${PATH}"
# ~/.dotnet (mise's dotnet_root, holding every installed SDK) comes before the
# mise shims: C# Dev Kit resolves `dotnet` on PATH and, finding the shim, runs
# mise itself instead of the .NET host. global.json still picks the SDK.

SHELL ["/bin/bash", "-e", "-u", "-o", "pipefail", "-c"]

# The rest of the apt packages come from packages.toml (next step); only what
# the base setup below needs is installed here:
#   sudo, locales                    - configured below
#   zsh                              - files/etc/zsh/ overrides /etc/zsh/zshrc
#   golang-github-containers-common  - owns /etc/containers/policy.json, which
#     files/etc/ overrides, so it must be installed before that COPY or dpkg
#     hits a conffile prompt and fails the build.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    <<EOF
    rm -f /etc/apt/apt.conf.d/docker-clean
    apt-get update
    apt-get install --yes --no-install-recommends \
        sudo locales zsh golang-github-containers-common
EOF

COPY --from=mise /usr/local/bin/mise /usr/local/bin/mise

# apt packages declared in packages.toml. mise's dirs point at /tmp so the root
# build leaves nothing behind in /home/dev (which seeds the home volume).
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    --mount=type=bind,source=packages.toml,target=/tmp/devenv-packages/conf.d/packages.toml \
    <<EOF
    export MISE_SYSTEM_CONFIG_DIR=/tmp/devenv-packages \
        MISE_CONFIG_DIR=/tmp/mise-build/config \
        MISE_GLOBAL_CONFIG_FILE=/tmp/mise-build/config/config.toml \
        MISE_DATA_DIR=/tmp/mise-build/data \
        MISE_STATE_DIR=/tmp/mise-build/state \
        MISE_CACHE_DIR=/tmp/mise-build/cache
    mise bootstrap --only packages --yes
    rm -rf /tmp/mise-build
EOF

# Register mise-managed Docker CLI plugins system-wide
RUN install -d /usr/local/lib/docker/cli-plugins \
    && printf '#!/bin/sh\nexec mise x -- docker-compose "$@"\n' > /usr/local/lib/docker/cli-plugins/docker-compose \
    && printf '#!/bin/sh\nexec mise x -- docker-cli-plugin-docker-buildx "$@"\n' > /usr/local/lib/docker/cli-plugins/docker-buildx \
    && chmod +x /usr/local/lib/docker/cli-plugins/docker-compose /usr/local/lib/docker/cli-plugins/docker-buildx

# Remove the default secure_path so the user's PATH is preserved when using sudo.
RUN sed -i '/secure_path/d' /etc/sudoers

ARG USER_NAME
ARG USER_UID
ARG USER_GID

RUN <<EOF
    groupadd --gid $USER_GID $USER_NAME
    useradd --uid $USER_UID --gid $USER_GID --no-create-home $USER_NAME --home-dir /home/dev --shell /usr/bin/bash
    echo "$USER_NAME ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/$USER_NAME
    chmod 0440 /etc/sudoers.d/$USER_NAME
    echo 'export USER=$(id -un)' >> /etc/profile
EOF

# Immutable system files (as root, before USER $USER_NAME)
COPY files/etc/ /etc/
COPY files/usr/local/share/ /usr/local/share/
COPY --chmod=0755 files/usr/local/bin/ /usr/local/bin/
COPY --chmod=0755 files/docker/cli-plugins/ /usr/local/lib/docker/cli-plugins/

# Generate the en_US.UTF-8 locale.
RUN sed -i '/en_US.UTF-8/s/^# //g' /etc/locale.gen \
    && locale-gen

ENV LANG="en_US.UTF-8" \
    LANGUAGE="en_US:en" \
    LC_ALL="en_US.UTF-8"

# Directories and ownership. Pre-create standard $HOME subdirectories owned by
# $USER_NAME so nested bind mounts never create root-owned parent directories.
# /usr/local/share/mise holds the default tools (the devenv-mise-system volume,
# which takes this directory's ownership when Docker first creates it).
RUN install -d -o $USER_NAME -g $USER_NAME \
        /workspace \
        /usr/local/share/mise \
        /home/dev \
        /home/dev/.cache \
        /home/dev/.cache/zsh \
        /home/dev/.config \
        /home/dev/.config/atuin \
        /home/dev/.config/bashrc.d \
        /home/dev/.config/docker \
        /home/dev/.config/git \
        /home/dev/.config/mise \
        /home/dev/.config/nushell \
        /home/dev/.config/zshrc.d \
        /home/dev/.local/share \
        /home/dev/.local/share/atuin \
        /home/dev/.local/share/nushell \
        /home/dev/.local/share/nushell/vendor/autoload \
        /home/dev/.local/state \
        /home/dev/.local/state/bash \
        /home/dev/.local/state/zsh \
        /home/dev/.docker \
        /home/dev/.kube \
        /home/dev/.aws \
        /home/dev/.ssh \
        /home/dev/.gnupg \
        /home/dev/.claude \
        /home/dev/.gemini \
        /home/dev/.agents \
        /home/dev/.vscode-server \
    && chmod 700 /home/dev/.ssh /home/dev/.gnupg

# User home dotfiles and staged default configs
COPY --chown=$USER_NAME:$USER_NAME files/home/ /home/dev/
COPY --chown=$USER_NAME:$USER_NAME files/config-defaults/ /usr/local/share/devenv/config-defaults/

USER $USER_NAME
ENV USER=$USER_NAME

ENTRYPOINT [ "sleep", "infinity" ]

