#!/bin/sh
# Builds the Rust planet simulation for the web front end (ADR 0044):
# core/crates/ws-wasm -> web/prototype/sim/ws_wasm.wasm (wasm32-unknown-unknown, no JS glue).
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root/core"
rustup target add wasm32-unknown-unknown >/dev/null 2>&1 || true
cargo build --locked -p ws-wasm --release --target wasm32-unknown-unknown
mkdir -p "$root/web/prototype/sim"
cp target/wasm32-unknown-unknown/release/ws_wasm.wasm "$root/web/prototype/sim/ws_wasm.wasm"
ls -l "$root/web/prototype/sim/ws_wasm.wasm"
