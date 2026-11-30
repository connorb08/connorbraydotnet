#!/usr/bin/env nu

# Build the devenv image: a plain Debian base with the `mise oci` layers
# (system packages, one layer per tool) pushed on top of it.
#
# Every image and build cache lives in a registry, never in local folders:
# the remote ECR registry by default, or a local registry container with
# --local. Build caches are read from the remote registry's --cache-tag tags
# (also for --local builds) and only written with --write-cache.
#
# Examples:
#   ./build.nu                     # build, push to ECR, load devenv:latest
#   ./build.nu --local             # same, against a local registry
#   ./build.nu --only image        # rebuild just the mise layers
#   ./build.nu --no-cache -t v2    # clean build tagged v2
#   ./build.nu --write-cache       # also refresh the remote cache tags (CI)
#   ./build.nu && ./build.nu --push-cache   # build, then push caches afterwards
def main [
    --local (-l)                    # Use a local registry container instead of ECR
    --registry (-r): string         # Registry host (default: ECR, or localhost:<port> with --local)
    --port: int = 5000              # Local registry port (with --local)
    --tag (-t): string = "latest"   # Image tag for devenv-base and devenv
    --cache-registry: string        # Registry holding the build caches (default: ECR, also with --local)
    --cache-tag: string = "buildcache" # Registry tag that holds the build caches
    --only: string                  # Run a single step: base, image, docker or cache
    --no-cache                      # Do not read the build caches
    --write-cache                   # Also update the cache tags during the build (off by default)
    --push-cache                    # Only push the build caches; run after a build (same as --only cache)
    --no-load                       # Do not load the result into docker as devenv:<tag>
    --login                         # `docker login` to ECR first (writes to your docker config)
    --progress: string = "auto"     # buildx progress output: auto, plain, tty, quiet, rawjson
    --dry-run                       # Print the resolved bake definition and exit
] {
    cd $env.FILE_PWD

    let only = if $push_cache { "cache" } else { $only }
    let steps = if $only == null {
        if $no_load { [base image] } else { [base image docker] }
    } else if $only in [base image docker cache] {
        [$only]
    } else {
        error make { msg: $"--only must be base, image, docker or cache \(got ($only)\)" }
    }

    let remote = "065897469619.dkr.ecr.us-east-2.amazonaws.com"
    let registry = if $registry != null {
        $registry
    } else if $local {
        $"localhost:($port)"
    } else {
        $remote
    }
    let cache_registry = $cache_registry | default $remote

    if $local and not $dry_run {
        ensure-local-registry $port
    }

    let bake_env = {
        REGISTRY: $registry
        TAG: $tag
        CACHE_REGISTRY: $cache_registry
        CACHE_TAG: $cache_tag
        READ_CACHE: (not $no_cache | into string)
        WRITE_CACHE: ($write_cache | into string)
        REGISTRY_AUTH_CONFIG: (if $dry_run { "{}" } else { registry-auth $registry $login })
    }

    let cache_mode = if $only == "cache" { "push" } else if $no_cache { "off" } else if $write_cache { "read-write" } else { "read-only" }
    print $"(ansi green)devenv(ansi reset) registry=($registry) tag=($tag) cache=($cache_registry):($cache_tag) \(($cache_mode)\) steps=($steps | str join ',')"

    with-env $bake_env {
        if $dry_run {
            ^docker buildx bake --print ...$steps
            return
        }
        # Each step needs the previous one pushed, so they run in order.
        for step in $steps {
            print $"(ansi cyan)==> ($step)(ansi reset)"
            let args = if $no_cache { [--no-cache] } else { [] }
            ^docker buildx bake --allow network.host --progress $progress ...$args $step
        }
    }
}

# Docker-style config.json with credentials for the in-build `mise oci push`.
def registry-auth [registry: string, login: bool]: nothing -> string {
    let ecr = $registry | parse --regex '^\d+\.dkr\.ecr\.(?<region>[^.]+)\.amazonaws\.com$'
    if ($ecr | is-empty) {
        # Local / loopback registries need no credentials.
        return ({ auths: {} } | to json --raw)
    }

    let password = ^aws ecr get-login-password --region $ecr.0.region | str trim
    if $login {
        $password | ^docker login --username AWS --password-stdin $registry
    }
    { auths: { $registry: { auth: ($"AWS:($password)" | encode base64) } } } | to json --raw
}

# Start (or reuse) the local registry container, reachable at
# localhost:<port> from the active buildx builder.
def ensure-local-registry [port: int] {
    let name = "devenv-registry"
    let builder = ^docker buildx inspect --bootstrap | lines | parse --regex '^(?<key>[^:]+):\s+(?<value>.*)$'
    let driver = $builder | where key == "Driver" | get value.0
    let node = $builder | where key == "Name" | get value | last

    # docker-container builders run buildkit in their own container, where
    # localhost is that container: share its network namespace. The docker
    # driver runs buildkit in the daemon, so publish the port on the host.
    let network = if $driver == "docker-container" {
        [--network $"container:buildx_buildkit_($node)"]
    } else {
        [--publish $"127.0.0.1:($port):($port)"]
    }

    let running = ^docker ps --quiet --filter $"name=^($name)$" | str trim
    if ($running | is-not-empty) {
        return
    }

    do --ignore-errors { ^docker rm --force $name } | ignore
    print $"(ansi cyan)==> starting local registry ($name) on localhost:($port)(ansi reset)"
    ^docker run --detach --name $name ...$network --env $"REGISTRY_HTTP_ADDR=:($port)" --volume $"($name):/var/lib/registry" registry:2.8.3 | ignore
}
