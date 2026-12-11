/**
 * devenv image build. Run through build.nu.
 *
 *   image - docker/base.Dockerfile (Debian, the apt packages from
 *           packages.toml, and mise), loaded into docker as devenv:<TAG>
 *   push  - the same image, pushed to <REGISTRY>/devenv:<TAG>
 *
 * The default CLI tools are not in the image; ../tools/install.sh installs
 * them when the container starts.
 *
 * BuildKit cache: <CACHE_REGISTRY>/devenv-base:<CACHE_TAG>, read by default
 * (READ_CACHE) and written only when WRITE_CACHE is set.
 */

variable "TAG" { default = "latest" }
variable "CACHE_TAG" { default = "buildcache" }
variable "REGISTRY" { default = "065897469619.dkr.ecr.us-east-2.amazonaws.com" }
variable "CACHE_REGISTRY" { default = "065897469619.dkr.ecr.us-east-2.amazonaws.com" }
variable "READ_CACHE" { default = true }
variable "WRITE_CACHE" { default = false }

variable "USER_NAME" { default = "dev" }
variable "USER_UID" { default = 1000 }
variable "USER_GID" { default = 1000 }

function "cache_ref" {
    params = []
    result = "${CACHE_REGISTRY}/devenv-base:${CACHE_TAG}"
}

group "default" {
    targets = ["image"]
}

target "_common" {
    dockerfile = "docker/base.Dockerfile"
    target     = "base"
    // image-manifest/oci-mediatypes keep the cache readable by registries such
    // as ECR that reject the legacy cache format.
    cache-from = READ_CACHE ? ["type=registry,ref=${cache_ref()}"] : []
    cache-to   = WRITE_CACHE ? ["type=registry,ref=${cache_ref()},mode=max,image-manifest=true,oci-mediatypes=true"] : []
    args = {
        USER_NAME = USER_NAME
        USER_UID  = USER_UID
        USER_GID  = USER_GID
    }
}

target "image" {
    inherits = ["_common"]
    tags     = ["devenv:${TAG}"]
    output   = ["type=docker"]
}

target "push" {
    inherits = ["_common"]
    tags     = ["${REGISTRY}/devenv:${TAG}"]
    output   = ["type=registry"]
}
