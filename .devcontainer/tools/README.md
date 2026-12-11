# Default tools

The CLI tools every devenv container gets, defined with [mise](https://mise.jdx.dev).
The image only ships Debian, the apt packages from `../build/packages.toml` and the
`mise` binary. These tools are installed when the container starts.

| Path | What |
| --- | --- |
| `conf.d/<tool>.toml` | One file per default tool (version, plus a `[tool_alias]` for the backend) |
| `conf.d/_settings.toml` | mise settings for the container |
| `mise.lock` | Pinned download URLs and checksums for every platform |
| `install.sh` | Installs the defaults, then your personal tools |

This directory is the container's `MISE_SYSTEM_CONFIG_DIR` (set in
`devcontainer.json`), so the defaults are active in every shell.
They install into `/usr/local/share/mise`, which is the `devenv-mise-system` volume,
so they survive container rebuilds.

## When tools are installed

`install.sh` runs from `onCreateCommand` (before `postCreateCommand`, which needs
`pre-commit`) and again at every `postStart`. It only installs what's missing, so
pulling a commit that changes a tool takes effect on the next start. To apply it
right away, run:

```sh
.devcontainer/tools/install.sh
```

The first start on a new volume downloads everything, roughly 3 GB, which takes a few
minutes.

## Adding or updating a default tool

1. Add or edit `conf.d/<tool>.toml`.
2. Run `.devcontainer/tools/install.sh --lock`. This refreshes `mise.lock` for every
   platform and installs the result.
3. Commit the `.toml` file and `mise.lock` together.

The defaults always install with `--locked`, so a tool missing from `mise.lock` fails
the install instead of resolving an unpinned version.

## Personal tools

Your own tools go in your mise config, not in this directory:

```sh
mise use -g jjui@0.10.13      # writes ~/.config/mise/conf.d/tools.toml
```

- Personal tools install into `~/.local/share/mise`, which lives in your home volume.
  `install.sh` installs them after the defaults on every start.
- To use a different version of a default tool, pin it in your config the same way.
  Your version wins and is installed separately, and the default stays as it is for
  everyone else.
- Don't copy the defaults into your own config. They are already active, and a
  duplicate entry just installs a second copy. `mise ls` shows `(system)` next to the
  defaults.

## Resetting

```sh
docker volume rm devenv-mise-system   # with the container stopped; reinstalls on next start
```
