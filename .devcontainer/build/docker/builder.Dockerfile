# syntax=docker/dockerfile:1

# Lays the mise layers (system packages, one layer per tool,
# /etc/mise/config.toml) on top of the base image and pushes the result.
#
# `mise oci push` pulls BASE_REF from the registry, reuses unchanged tool
# layers from CACHE_REF (the cache tag in the destination repository), and
# uploads only the blobs the registry is missing. Nothing is written locally.
# The cache tag is only updated when WRITE_CACHE=true.
#
# Named context (see docker-bake.hcl):
#   tools  - the tools.Dockerfile image (mise tools installed)
#
# Secret:
#   registry-auth  - docker-style config.json with credentials for the
#                    registry; may be `{"auths":{}}` for a local registry.
#
# This stage pushes as a side effect, so docker-bake.hcl excludes it from the
# build cache (no-cache-filter); mise's own layer reuse keeps it incremental.

FROM gcr.io/go-containerregistry/crane:v0.20.3 AS crane

FROM tools AS push

ARG ARCH
ARG BASE_REF
ARG IMAGE_REF
ARG CACHE_REF
ARG READ_CACHE=true
ARG WRITE_CACHE=false

COPY --from=crane /ko-app/crane /usr/local/bin/crane

# --network=host so a local registry on the docker host (localhost:5000) is
# reachable; loopback registries are plain HTTP to mise and crane.
RUN --network=host \
    --mount=type=secret,id=registry-auth,target=/run/registry-auth/config.json \
    --mount=type=cache,id=mise-cache-${ARCH},target=/var/cache/mise,sharing=locked \
    --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    <<EOF
    if [[ -f /run/registry-auth/config.json ]]; then
        export DOCKER_CONFIG=/run/registry-auth
        export REGISTRY_AUTH_FILE=/run/registry-auth/config.json
    fi

    # Without CACHE_REF (cache registry is not the destination), mise reuses
    # layers from the previous push of IMAGE_REF.
    args=(--from "$BASE_REF")
    if [[ "$READ_CACHE" != "true" ]]; then
        args+=(--no-cache)
    elif [[ -n "$CACHE_REF" ]]; then
        args+=(--cache-from "$CACHE_REF")
    fi
    mise oci push "${args[@]}" "$IMAGE_REF"

    # mise oci push overwrites MISE_DATA_DIR and MISE_CONFIG_DIR with the system
    # mount point and /etc/mise; restore the user dirs baked in base.Dockerfile.
    crane mutate \
        -e MISE_DATA_DIR=/home/dev/.local/share/mise \
        -e MISE_CONFIG_DIR=/home/dev/.config/mise \
        "$IMAGE_REF"

    if [[ "$WRITE_CACHE" == "true" && -n "$CACHE_REF" ]]; then
        crane tag "$IMAGE_REF" "${CACHE_REF##*:}"
    fi
EOF

# Cache-only push (bake target image-cache, `build.nu --push-cache`): point
# the cache tag at the already-pushed image, after the build has finished.
FROM debian:trixie-slim AS retag

ARG IMAGE_REF
ARG CACHE_TAG

COPY --from=crane /ko-app/crane /usr/local/bin/crane

RUN --network=host \
    --mount=type=secret,id=registry-auth,target=/run/registry-auth/config.json \
    <<EOF
    if [ -f /run/registry-auth/config.json ]; then
        export DOCKER_CONFIG=/run/registry-auth
    fi
    crane tag "$IMAGE_REF" "$CACHE_TAG"
EOF
