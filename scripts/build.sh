#!/bin/sh
# Builds web/bloodrave.wasm. Needs Blood 0.0.26, Clang 16+ and wasm-ld.
set -eu
cd "$(dirname "$0")/../engine"
export PATH="$HOME/.blood/bin:$PATH"
blood build . --target wasm32-unknown-unknown --emit cdylib -o ../web/bloodrave.wasm </dev/null
