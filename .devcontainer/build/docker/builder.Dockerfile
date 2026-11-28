FROM tools AS builder
# Share the mise cache (base image, tool layer cache) with `mise install` above,
# and the apt caches with the builder's own package install, so rebuilding the
# image does not re-download the base image or its [bootstrap.packages].
RUN --mount=type=cache,id=mise-cache-${ARCH},target=/var/cache/mise,sharing=locked \
    --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    mise oci build --output /output
