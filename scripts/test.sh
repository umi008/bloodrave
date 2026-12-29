#!/bin/sh
# Run with Blood 0.0.26 on PATH (on Windows: from WSL).
set -eu
cd "$(dirname "$0")/../engine"
export PATH="$HOME/.blood/bin:$PATH"
blood test "$@" </dev/null
