#!/usr/bin/env bash

set -euo pipefail

# export READ_CACHE=true
# export WRITE_CACHE=false

# base
docker buildx bake base

# then docker. can build and test locally
docker buildx bake docker

# make it so top layer is cached better / becomes bottom layer?

# then push to remote
export WRITE_CACHE=true
docker buildx bake base-cache registry
