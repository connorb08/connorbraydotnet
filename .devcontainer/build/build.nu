#!/usr/bin/env nu

# Build the devenv image: Debian, the apt packages from packages.toml, and the
# mise binary. The default CLI tools are not baked in; ../tools/install.sh
# installs them when the container starts.
#
# devsy builds the workspace's own image from ../devcontainer.json. Use this to
# push the image and its build cache to ECR, or to test a Dockerfile change.
#
# The BuildKit cache is read from the remote registry's --cache-tag tag and
# only written with --write-cache. A missing cache or login is just a cache
# miss.
#
# Examples:
#   ./build.nu                     # build and load devenv:latest into docker
#   ./build.nu --push --login      # also push to ECR (docker login first)
#   ./build.nu --no-cache -t v2    # clean build tagged v2
#   ./build.nu --push --write-cache   # push and refresh the remote cache (CI)
def main [
    --push (-p)                     # Also push <registry>/devenv:<tag>
    --registry (-r): string         # Registry to push to (default: ECR)
    --tag (-t): string = "latest"   # Image tag
    --cache-registry: string        # Registry holding the build cache (default: ECR)
    --cache-tag: string = "buildcache" # Registry tag that holds the build cache
    --no-cache                      # Do not read the build cache
    --write-cache                   # Also update the remote build cache
    --no-load                       # Do not load the result into docker as devenv:<tag>
    --login                         # `docker login` to ECR first (token lives only for this run)
    --progress: string = "auto"     # buildx progress output: auto, plain, tty, quiet, rawjson
    --dry-run                       # Print the resolved bake definition and exit
] {
    cd $env.FILE_PWD

    let remote = "065897469619.dkr.ecr.us-east-2.amazonaws.com"
    let registry = $registry | default $remote
    let cache_registry = $cache_registry | default $remote

    let targets = (if $no_load { [] } else { [image] }) ++ (if $push { [push] } else { [] })
    if ($targets | is-empty) {
        error make { msg: "--no-load without --push builds nothing" }
    }

    let docker_config = build-docker-config

    let bake_env = {
        DOCKER_CONFIG: $docker_config
        REGISTRY: $registry
        TAG: $tag
        CACHE_REGISTRY: $cache_registry
        CACHE_TAG: $cache_tag
        READ_CACHE: (not $no_cache | into string)
        WRITE_CACHE: ($write_cache | into string)
    }

    let cache_mode = if $no_cache { "off" } else if $write_cache { "read-write" } else { "read-only" }
    print $"(ansi green)devenv(ansi reset) tag=($tag) targets=($targets | str join ',') cache=($cache_registry):($cache_tag) \(($cache_mode)\)"

    # The temp config can hold ECR tokens from --login: remove it even on failure.
    let failure = try {
        with-env $bake_env {
            if $dry_run {
                ^docker buildx bake --print ...$targets
            } else {
                if $login {
                    ecr-login $registry
                    if $cache_registry != $registry { ecr-login $cache_registry }
                }
                let args = if $no_cache { [--no-cache] } else { [] }
                # One bake run builds the image once for both targets.
                ^docker buildx bake --progress $progress ...$args ...$targets
            }
        }
        null
    } catch {|err| $err }
    rm -rf $docker_config
    if $failure != null { $failure.raw }
}

# A temp DOCKER_CONFIG for this run: a copy of yours without devsy's credential
# store. Its helper (docker-credential-devsy) can hang instead of answering,
# and docker asks it before every pull, so the build stalls at "resolve image
# config ... DeadlineExceeded". Without it, Docker Hub pulls are anonymous and
# --login stores the ECR token in the temp config. The buildx state is linked
# so the current builder stays selected.
def build-docker-config [] {
    let src = $env.DOCKER_CONFIG? | default ($env.HOME | path join .docker)
    let dir = mktemp --directory --tmpdir devenv-docker.XXXXXX
    let src_config = $src | path join config.json
    let config = if ($src_config | path exists) { open --raw $src_config | from json } else { {} }
    let config = if ($config.credsStore? == "devsy") { $config | reject credsStore } else { $config }
    $config | to json | save ($dir | path join config.json)
    # Builder state, and the CLI plugins docker finds through DOCKER_CONFIG
    # (Rancher Desktop installs buildx in ~/.docker/cli-plugins).
    for entry in [buildx cli-plugins] {
        if ($src | path join $entry | path exists) {
            ^ln -s ($src | path join $entry) ($dir | path join $entry)
        }
    }
    $dir
}

# `docker login` to an ECR registry; other registries are left alone.
def ecr-login [registry: string] {
    let ecr = $registry | parse --regex '^\d+\.dkr\.ecr\.(?<region>[^.]+)\.amazonaws\.com$'
    if ($ecr | is-empty) {
        return
    }
    ^aws ecr get-login-password --region $ecr.0.region
        | ^docker login --username AWS --password-stdin $registry
}
