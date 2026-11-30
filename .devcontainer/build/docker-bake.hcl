/**
 * devenv image build. Run through build.nu, which orders the steps:
 *
 *   base   - plain Debian setup, pushed to <REGISTRY>/devenv-base:<TAG>
 *   image  - `mise oci push` lays the mise layers on top of devenv-base and
 *            pushes <REGISTRY>/devenv:<TAG> (tools is built as a dependency)
 *   docker - loads <REGISTRY>/devenv:<TAG> into docker as devenv:<TAG>
 *
 * Nothing is exported to local directories; every image and cache lives in
 * a registry. Build caches use the <CACHE_TAG> tag of each repository in
 * <CACHE_REGISTRY> (the remote registry, also for local builds):
 *   devenv-base:<CACHE_TAG>   buildkit cache for base
 *   devenv-tools:<CACHE_TAG>  buildkit cache for tools
 *   devenv:<CACHE_TAG>        mise tool-layer cache (a copy of the last push)
 *
 * Caches are read by default (READ_CACHE) and only written when WRITE_CACHE
 * is set. The mise tool-layer cache must be in the destination repository, so
 * when REGISTRY differs from CACHE_REGISTRY mise reuses layers from the
 * previous push of <REGISTRY>/devenv:<TAG> instead.
 */

BAKE_LOCAL_PLATFORM = "os/arch" // auto-resolved to the local platform

variable "TARGET_PLATFORM" { default = BAKE_LOCAL_PLATFORM }
variable "ARCH" { default = split("/", TARGET_PLATFORM)[1] }
variable "TAG" { default = "latest" }
variable "CACHE_TAG" { default = "buildcache" }
variable "REGISTRY" { default = "065897469619.dkr.ecr.us-east-2.amazonaws.com" }
variable "CACHE_REGISTRY" { default = "065897469619.dkr.ecr.us-east-2.amazonaws.com" }
variable "READ_CACHE" { default = true }
variable "WRITE_CACHE" { default = false }

variable "USER_NAME" { default = "dev" }
variable "USER_UID" { default = 1000 }
variable "USER_GID" { default = 1000 }

function "ref" {
    params = [repo, tag]
    result = "${REGISTRY}/${repo}:${tag}"
}

function "cache_ref" {
    params = [repo]
    result = "${CACHE_REGISTRY}/${repo}:${CACHE_TAG}"
}

// Registry cache import for a repo.
function "cache_from" {
    params = [repo]
    result = READ_CACHE ? ["type=registry,ref=${cache_ref(repo)}"] : []
}

// Registry cache export for a repo. image-manifest/oci-mediatypes keep the
// cache readable by registries such as ECR that reject the legacy format.
function "cache_export" {
    params = [repo]
    result = ["type=registry,ref=${cache_ref(repo)},mode=max,image-manifest=true,oci-mediatypes=true"]
}

// Cache export during a normal build; only when WRITE_CACHE is set.
function "cache_to" {
    params = [repo]
    result = WRITE_CACHE ? cache_export(repo) : []
}

group "default" {
    targets = ["base"]
}

// Push only the build caches, after a build has finished, so the cache
// export doesn't hold up the build. Re-runs base and tools, which are local
// BuildKit cache hits right after a build, and exports their caches; then
// points devenv:<CACHE_TAG> at devenv:<TAG>. The mise layer cache has to live
// in the image's repository, so it is skipped when the image was pushed
// elsewhere (--local).
group "cache" {
    targets = REGISTRY == CACHE_REGISTRY ? ["base-cache", "tools-cache", "image-cache"] : ["base-cache", "tools-cache"]
}

// Plain Debian base. Attestations are off so the tag points at one image
// manifest for `mise oci push --from`.
target "base" {
    dockerfile = "docker/base.Dockerfile"
    target     = "base"
    tags       = [ref("devenv-base", TAG)]
    output     = ["type=registry"]
    attest     = ["type=provenance,disabled=true", "type=sbom,disabled=true"]
    cache-from = cache_from("devenv-base")
    cache-to   = cache_to("devenv-base")
    args = {
        USER_NAME = USER_NAME
        USER_UID  = USER_UID
        USER_GID  = USER_GID
    }
}

// mise tools installed in the mise image; used by "image" via target:tools.
target "tools" {
    dockerfile = "docker/tools.Dockerfile"
    target     = "tools"
    output     = ["type=cacheonly"]
    cache-from = cache_from("devenv-tools")
    cache-to   = cache_to("devenv-tools")
    args = {
        ARCH = ARCH // keys the per-architecture mise cache mount
    }
}

// mise layers on top of devenv-base, pushed by `mise oci push` from inside
// the build. The push stage always runs (no-cache-filter); mise reuses
// unchanged tool layers from devenv:<CACHE_TAG> instead.
target "image" {
    dockerfile      = "docker/builder.Dockerfile"
    target          = "push"
    output          = ["type=cacheonly"]
    no-cache-filter = ["push"]
    entitlements    = ["network.host"]
    secret          = ["id=registry-auth,env=REGISTRY_AUTH_CONFIG"]
    contexts = {
        tools = "target:tools"
    }
    args = {
        ARCH        = ARCH
        BASE_REF    = ref("devenv-base", TAG)
        IMAGE_REF   = ref("devenv", TAG)
        CACHE_REF   = REGISTRY == CACHE_REGISTRY ? cache_ref("devenv") : ""
        READ_CACHE  = READ_CACHE
        WRITE_CACHE = WRITE_CACHE
    }
}

target "base-cache" {
    inherits = ["base"]
    tags     = []
    output   = ["type=cacheonly"]
    cache-to = cache_export("devenv-base")
}

target "tools-cache" {
    inherits = ["tools"]
    cache-to = cache_export("devenv-tools")
}

// Retag the pushed devenv:<TAG> as devenv:<CACHE_TAG> (registry-side, no
// blobs are copied).
target "image-cache" {
    dockerfile      = "docker/builder.Dockerfile"
    target          = "retag"
    output          = ["type=cacheonly"]
    no-cache-filter = ["retag"]
    entitlements    = ["network.host"]
    secret          = ["id=registry-auth,env=REGISTRY_AUTH_CONFIG"]
    args = {
        IMAGE_REF = ref("devenv", TAG)
        CACHE_TAG = CACHE_TAG
    }
}

// Load the pushed image into docker as devenv:<TAG>, unchanged. Pulled
// through buildkit so a --local registry (only reachable from the buildkit
// container) works too.
target "docker" {
    dockerfile-inline = "FROM devenv-image"
    pull              = true
    tags       = ["devenv:${TAG}"]
    output     = ["type=docker"]
    contexts = {
        devenv-image = "docker-image://${ref("devenv", TAG)}"
    }
}
