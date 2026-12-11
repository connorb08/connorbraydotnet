# Building

The devenv image is Debian, the apt packages from [packages.toml](packages.toml)
and the `mise` binary. The default CLI tools are not part of the image. They're
defined in [../tools](../tools/README.md) and installed into the `devenv-mise-system`
volume when the container starts, so changing a tool doesn't require an image
rebuild.

The image needs a rebuild when you change `packages.toml`, `docker/base.Dockerfile`,
`files/` or the mise version.

## Building the workspace image

devsy builds the image itself from the `build` section of
[../devcontainer.json](../devcontainer.json): the Dockerfile, this directory as the
context, the `base` target and the user args. `./devsy.sh up` builds it when no
image exists yet. After you change one of the inputs above, run `./devsy.sh recreate`
from the repo root to rebuild the image and recreate the container.

## build.nu: ECR image and cache

[build.nu](build.nu) builds the same image through `docker buildx bake`
([docker-bake.hcl](docker-bake.hcl)). Use it to push the image and the BuildKit cache
to ECR, or to try out a Dockerfile change without recreating the workspace. Run it
from this directory. It requires `nu` and `docker buildx`, plus the `aws` CLI for
`--login`.

```sh
./build.nu --help                  # all flags
./build.nu                         # build and load devenv:latest into docker
./build.nu --dry-run               # print the resolved bake definition, build nothing
./build.nu --push --login          # also push to ECR (docker login first)
./build.nu --push --write-cache    # push and refresh the remote build cache (CI)
./build.nu --no-cache              # ignore the build cache
```

| Flag | Effect |
| --- | --- |
| `-p, --push` | Also push `<registry>/devenv:<tag>` |
| `-r, --registry` | Registry to push to (default ECR) |
| `-t, --tag` | Image tag (default `latest`) |
| `--cache-registry` | Registry holding the build cache (default ECR) |
| `--cache-tag` | Tag holding the build cache (default `buildcache`) |
| `--no-cache` | Don't read the build cache |
| `--write-cache` | Also update the remote build cache |
| `--no-load` | Don't load the result into docker (use with `--push`) |
| `--login` | `docker login` to ECR first (the token is kept only for this run; see below) |
| `--progress` | buildx progress output |
| `--dry-run` | Print the resolved bake definition and exit |

The build cache is read from `<cache-registry>/devenv-base:<cache-tag>` and only
written with `--write-cache`. A missing cache or login only means a cache miss, not
a failed build.

`build.nu` runs Docker with a temporary `DOCKER_CONFIG`: a copy of your Docker config
without `"credsStore": "devsy"`. Docker asks the credential store before every pull,
and devsy's helper can hang instead of answering. When it does, every pull stalls
with `resolve image config ... DeadlineExceeded`. Docker Hub pulls are therefore
anonymous. `--login` stores the ECR token in that temporary config, and the config
is deleted when the run ends, so pass `--login` on every run that needs ECR. Running
`docker buildx bake` directly (below) still goes through the devsy helper.

## What the image contains

[docker/base.Dockerfile](docker/base.Dockerfile):

1. `debian:trixie-slim`, with the mise / XDG env and `PATH` (including both shim
   dirs)
2. The apt packages the base setup itself needs: `sudo`, `locales`, `zsh`,
   `golang-github-containers-common`
3. `mise`, copied from `ghcr.io/jdx/mise:<MISE_VERSION>-debian` (pinned in the
   Dockerfile)
4. The rest of the apt packages, installed by `mise bootstrap --only packages` from
   `packages.toml`
5. Docker CLI plugin wrappers; `secure_path` removed from sudoers
6. The `dev` user (uid/gid 1000) with passwordless sudo
7. `files/etc/` and the CLI plugins; the `en_US.UTF-8` locale
8. `/workspace`, `/usr/local/share/mise` and the standard `$HOME` directories, owned
   by `dev`
9. Home dotfiles and `config-defaults`
10. `USER dev`, `ENTRYPOINT sleep infinity`

| Direction | Remote | What |
| --- | --- | --- |
| pull | Docker Hub | `debian:trixie-slim`, the `docker/dockerfile:1` frontend |
| pull | GHCR | `ghcr.io/jdx/mise:<version>-debian` |
| pull | `deb.debian.org` | apt packages |
| read | ECR `devenv-base:buildcache` | BuildKit layer cache |
| write | ECR `devenv-base:buildcache` | only with `--write-cache` |
| **push** | ECR `devenv:<tag>` | only with `--push` |

## Using docker buildx bake directly

```sh
docker buildx bake --print image push   # resolved definition
docker buildx bake image                # load devenv:latest into docker
docker buildx bake push                 # push to $REGISTRY
```

Variables (env or `--set`): `REGISTRY`, `CACHE_REGISTRY`, `TAG`, `CACHE_TAG`,
`READ_CACHE` (default `true`), `WRITE_CACHE` (default `false`),
`USER_NAME` / `USER_UID` / `USER_GID`.
