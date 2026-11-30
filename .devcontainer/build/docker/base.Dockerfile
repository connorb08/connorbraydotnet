# syntax=docker/dockerfile:1

# Plain Debian system setup. Pushed as <REGISTRY>/devenv-base:<TAG>, which
# builder.Dockerfile passes to `mise oci push --from`.

FROM debian:trixie-slim AS base

ENV MISE_SYSTEM_DATA_DIR="/usr/local/share/mise" \
    MISE_SYSTEM_INSTALLS_DIR="/usr/local/share/mise/installs" \
    MISE_SYSTEM_SHIMS_DIR="/usr/local/share/mise/shims" \
    MISE_SYSTEM_CONFIG_DIR="/etc/mise" \
    MISE_TMP_DIR="/tmp/mise" \
    XDG_DATA_HOME="/share" \
    XDG_CONFIG_HOME="/config" \
    XDG_CACHE_HOME="/cache" \
    XDG_STATE_HOME="/state" \
    MISE_CONFIG_DIR="/config/mise" \
    MISE_STATE_DIR="/state/mise" \
    MISE_CACHE_DIR="/cache/mise" \
    MISE_DATA_DIR="/share/mise" \
    DOCKER_CONFIG="/config/docker" \
    MISE_DOWNLOADS_DIR="/cache/mise/downloads" \
    PATH="/usr/local/share/mise/shims:${PATH}"

SHELL ["/bin/bash", "-e", "-u", "-o", "pipefail", "-c"]

# The rest of the apt packages come from [bootstrap.packages] in the mise
# layers; only what the base setup below needs is installed here:
#   sudo, locales                    - configured below
#   golang-github-containers-common  - owns /etc/containers/policy.json, which
#     files/etc/ overrides. Installed in the mise layer instead, dpkg would hit
#     a conffile prompt on the existing file and fail the build.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    <<EOF
    rm -f /etc/apt/apt.conf.d/docker-clean
    apt-get update
    apt-get install --yes --no-install-recommends \
        sudo locales golang-github-containers-common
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
COPY --chmod=0755 files/docker/cli-plugins/ /usr/local/lib/docker/cli-plugins/

# Generate the en_US.UTF-8 locale.
RUN sed -i '/en_US.UTF-8/s/^# //g' /etc/locale.gen \
    && locale-gen

ENV LANG="en_US.UTF-8" \
    LANGUAGE="en_US:en" \
    LC_ALL="en_US.UTF-8"

# Directories, symlinks, and ownership. /usr/local/share/mise is the mise
# mount point; the tool layers on top are owned by [oci].user_id/group_id.
RUN install -d -o $USER_NAME -g $USER_NAME /cache /config /config/bashrc.d /config/docker /config/mise /share /share/dotnet-root /state /workspace /home/dev /usr/local/share/mise \
    && chown -R $USER_NAME:$USER_NAME /cache /config /share /state /workspace /home/dev /usr/local/share/mise \
    && ln -sT /config/docker /home/dev/.docker \
    && chown -h $USER_NAME:$USER_NAME /home/dev/.docker

# User home dotfiles and staged /config volume defaults
COPY --chown=$USER_NAME:$USER_NAME files/home/ /home/dev/
COPY --chown=$USER_NAME:$USER_NAME files/config-defaults/ /usr/local/share/devenv/config-defaults/

# Env, User, Entrypoint and WorkingDir are inherited by `mise oci build`.
USER $USER_NAME
ENV USER=$USER_NAME

ENTRYPOINT [ "sleep", "infinity" ]

