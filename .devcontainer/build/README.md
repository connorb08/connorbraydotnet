# Building

The devenv image is a plain Debian base with the `mise oci` layers (system
packages, one layer per tool, the generated mise config) laid on top of it.
Every image and build cache lives in a registry, never in local folders:
ECR by default, or a local registry container with `--local`.

## Usage

Run from this directory. Requires `nu`, `docker buildx`, and the `aws` CLI
when building against ECR.

```sh
./build.nu --help                  # all flags
./build.nu --dry-run               # print the resolved bake definition, build nothing
./build.nu --login                 # full build against ECR (docker login first)
./build.nu --local                 # full build against a local registry
./build.nu --only image            # rebuild just the mise layers
./build.nu --write-cache           # also refresh the remote cache tags during the build
./build.nu --push-cache            # only push the caches, after a build has finished
```

| Flag | Effect |
| --- | --- |
| `-l, --local` | Use a local registry container (`localhost:5000`) instead of ECR |
| `-r, --registry` | Push to another registry |
| `--port` | Port for the local registry |
| `-t, --tag` | Tag for `devenv-base` and `devenv` (default `latest`) |
| `--cache-registry` | Registry holding the build caches (default ECR, also with `--local`) |
| `--cache-tag` | Tag holding the build caches (default `buildcache`) |
| `--only base\|image\|docker\|cache` | Run a single step |
| `--no-cache` | Don't read the build caches |
| `--write-cache` | Also update the cache tags during the build (caches are read-only by default) |
| `--push-cache` | Only push the build caches (same as `--only cache`); run after a build |
| `--no-load` | Don't load the result into docker |
| `--login` | `docker login` to ECR first (writes to your docker config) |
| `--progress` | buildx progress output |
| `--dry-run` | Print the resolved bake definition and exit |

`--only base` changes the base the image builds on, so follow it with
`--only image`.

### Caches

| | Reads cache | Writes cache |
| --- | --- | --- |
| `./build.nu` | ECR `buildcache` tags | nothing |
| `./build.nu --local` | ECR `buildcache` tags | nothing |
| `./build.nu --write-cache` | ECR | ECR |
| `./build.nu --push-cache` | — | ECR |
| `./build.nu --no-cache` | nothing | nothing |

To keep the cache upload from holding up a build, build first and push the
caches afterwards:

```sh
./build.nu && ./build.nu --push-cache
```

`--push-cache` re-runs `base` and `tools` (local BuildKit cache hits right
after a build) with only a cache export, then `crane tag`s `devenv:<tag>` as
`devenv:buildcache`. Run it on the same builder as the build, or it rebuilds.
With `--local` the mise layer cache is skipped: it has to live in the image's
repository, which is local.

The cache tags only exist after a `--write-cache` or `--push-cache` run. A missing cache or
missing login only means a cache miss, not a failed build.

## Steps

Every Dockerfile starts with `# syntax=docker/dockerfile:1`, so each step also
pulls the Dockerfile frontend `docker.io/docker/dockerfile:1`.

### 0. Setup (build.nu)

| Action | Remote |
| --- | --- |
| `aws ecr get-login-password` → docker-style auth config for the in-build `mise oci push` (ECR only, passed as the `registry-auth` build secret) | AWS ECR API (`us-east-2`) |
| `docker login` (only with `--login`) | ECR |
| Start the `devenv-registry` container (only with `--local`) | Docker Hub `registry:2.8.3` |

With a `docker-container` buildx builder, the local registry shares the
BuildKit container's network namespace so `localhost:5000` resolves inside
builds; with the `docker` driver it publishes `127.0.0.1:5000`.

### 1. `base` — [docker/base.Dockerfile](docker/base.Dockerfile)

Plain Debian system setup, no mise tools:

1. `debian:trixie-slim`
2. Set the mise / XDG env and PATH
3. apt install `sudo` and `locales`
4. Docker CLI plugin wrappers; remove `secure_path` from sudoers
5. Create the `dev` user (uid/gid 1000) with passwordless sudo
6. Copy `files/etc/` and the cli-plugins; generate the `en_US.UTF-8` locale
7. Create `/cache /config /share /state /workspace /home/dev /usr/local/share/mise`, owned by `dev`
8. Copy home dotfiles and `config-defaults`
9. `USER dev`, `ENTRYPOINT sleep infinity`

| Direction | Remote | What |
| --- | --- | --- |
| pull | Docker Hub | `debian:trixie-slim` |
| pull | `deb.debian.org` | apt packages |
| read | ECR `devenv-base:buildcache` | BuildKit layer cache |
| **push** | ECR `devenv-base:<tag>` | the base image |
| write | ECR `devenv-base:buildcache` | only with `--write-cache` / `--push-cache` |

### 2a. `tools` — [docker/tools.Dockerfile](docker/tools.Dockerfile)

Built automatically as a dependency of `image`. The build host for the tools;
it never ends up in the final image.

1. `ghcr.io/jdx/mise:debian`
2. apt install build and compression dependencies
3. Copy `mise.toml`, `mise/conf.d/*`, `mise.lock`, `files/`
4. `mise install --locked`, with downloads in the `mise-cache-<arch>` cache mount

| Direction | Remote | What |
| --- | --- | --- |
| pull | GHCR | `ghcr.io/jdx/mise:debian` |
| pull | `deb.debian.org` | build dependencies |
| pull | tool sources, pinned by URL in `mise.lock` | mostly GitHub releases; also vendor hosts such as nodejs.org, dotnet, rustup, PyPI, HashiCorp, Pulumi, AWS |
| read | ECR `devenv-tools:buildcache` | BuildKit layer cache |
| write | ECR `devenv-tools:buildcache` | only with `--write-cache` / `--push-cache` |

### 2b. `image` — [docker/builder.Dockerfile](docker/builder.Dockerfile)

Lays the mise layers on top of the base and pushes the result. Always runs
(excluded from the BuildKit cache via `no-cache-filter`); mise's own layer
reuse keeps it incremental.

1. Build on `tools`, add the `crane` binary
2. `mise oci push --from <registry>/devenv-base:<tag> --cache-from <registry>/devenv:buildcache <registry>/devenv:<tag>`
   - pull the base manifest and layers
   - **system packages layer**: unpack the base rootfs, `apt-get install` the
     `_packages.toml` packages chrooted into it, package the diff as one layer
   - **one layer per tool**, reused when tool, version and owner match `devenv:buildcache`
   - `/etc/mise/config.toml` layer and `/usr/local/bin/mise`; image config
     keeps the base's Env / User / Entrypoint and prepends the tool bin paths to PATH
   - upload only missing blobs (base layers are cross-mounted from `devenv-base`)
3. `crane tag … buildcache` (only with `--write-cache`)

| Direction | Remote | What |
| --- | --- | --- |
| pull | GCR | `gcr.io/go-containerregistry/crane:v0.20.3` |
| pull | ECR `devenv-base:<tag>` | the base from step 1 |
| pull | `deb.debian.org` | `[bootstrap.packages]` |
| read | ECR `devenv:buildcache` | mise tool-layer cache |
| **push** | ECR `devenv:<tag>` | the final image |
| write | ECR `devenv:buildcache` | only with `--write-cache` / `--push-cache` (retag) |

### 3. `docker` — inline in [docker-bake.hcl](docker-bake.hcl)

`FROM devenv-image` (`dockerfile-inline`), where `devenv-image` is
`docker-image://<registry>/devenv:<tag>`: loads the pushed image, unchanged,
into local docker as `devenv:<tag>` (the image
[devcontainer.json](../devcontainer.json) uses). It pulls through BuildKit
rather than `docker pull` because a `--local` registry is only reachable from
the BuildKit container.

| Direction | Remote | What |
| --- | --- | --- |
| pull | ECR `devenv:<tag>` | the image from step 2b |
| load | local docker | `devenv:<tag>` |

### With `--local`

- Every push and pull of `devenv-base` / `devenv` goes to `localhost:5000` instead of ECR.
- The BuildKit caches (`devenv-base`, `devenv-tools`) are still read from ECR.
- mise can only reuse layers from the destination repository, so it reuses
  them from the previous local `devenv:<tag>` instead of ECR's `devenv:buildcache`.
- Docker Hub, GHCR, GCR, `deb.debian.org` and the tool hosts are unchanged.

### ECR repositories

```
devenv-base:<tag>        pushed by step 1, pulled by step 2b
devenv-base:buildcache   read by step 1   (written by --write-cache / --push-cache)
devenv-tools:buildcache  read by step 2a  (written by --write-cache / --push-cache)
devenv:buildcache        read by step 2b  (written by --write-cache / --push-cache)
devenv:<tag>             pushed by step 2b, pulled by step 3
```

## Using docker buildx bake directly

The steps are bake targets in [docker-bake.hcl](docker-bake.hcl), run in
order because each needs the previous one pushed:

```sh
docker buildx bake --print base image docker   # resolved definition

export REGISTRY_AUTH_CONFIG=$(printf '{"auths":{"%s":{"auth":"%s"}}}' \
  065897469619.dkr.ecr.us-east-2.amazonaws.com \
  "$(printf 'AWS:%s' "$(aws ecr get-login-password --region us-east-2)" | base64 -w0)")

docker buildx bake base
docker buildx bake --allow network.host image
docker buildx bake docker
```

Variables (env or `--set`): `REGISTRY`, `CACHE_REGISTRY`, `TAG`, `CACHE_TAG`,
`READ_CACHE` (default `true`), `WRITE_CACHE` (default `false`),
`USER_NAME` / `USER_UID` / `USER_GID`.
