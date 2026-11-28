#!/usr/bin/env bash

set -euo pipefail

mise registry > /dev/null
mise ls-remote aqua:_warm_cache/_probe > /dev/null 2>&1 || true
mise outdated --global > /dev/null 2>&1 || true
