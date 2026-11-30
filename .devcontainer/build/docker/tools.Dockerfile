# syntax=docker/dockerfile:1

# Installs the mise tools on the build host image; builder.Dockerfile packages
# them into OCI layers.

FROM ghcr.io/jdx/mise:debian AS tools

ARG ARCH

ENV DEBIAN_FRONTEND=noninteractive
ENV MISE_CACHE_DIR=/var/cache/mise

SHELL ["/bin/bash", "-e", "-u", "-o", "pipefail", "-c"]

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    <<EOS
    rm -f /etc/apt/apt.conf.d/docker-clean
    apt-get update
    apt-get install --yes --no-install-recommends \
        unzip xz-utils bzip2 zstd p7zip-full \
        build-essential pkg-config cmake ninja-build \
        autoconf automake libtool bison flex patch \
        libssl-dev zlib1g-dev libbz2-dev liblzma-dev \
        libffi-dev libreadline-dev libncurses-dev \
        libsqlite3-dev libyaml-dev libxml2-dev libxslt1-dev \
        libgmp-dev libgdbm-dev libnss3-dev uuid-dev \
        libgpgme-dev libassuan-dev libbtrfs-dev libdevmapper-dev \
        libicu76 libicu-dev libgssapi-krb5-2 python3 \
        python3-venv python3-pip tzdata \
        ca-certificates curl git gnupg \
        openssh-client jq file procps rsync
EOS

WORKDIR /install
ENV MISE_TRUSTED_CONFIG_PATHS=/install

COPY mise.toml ./
COPY mise/ mise/
COPY ./files ./files
RUN --mount=type=cache,id=mise-cache-${ARCH},target=/var/cache/mise,sharing=locked \
    mise install --locked
