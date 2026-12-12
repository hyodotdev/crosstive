#!/usr/bin/env bash
# Bundles the app for the web, runs every check in headless Chromium, and
# prints the log.
# Usage: scripts/run-web.sh
# CROSSTIVE_REPORT_DIR, when set, receives the conformance report as JSON.
set -euo pipefail

cd "$(dirname "$0")/.."
cargo run --quiet --locked --manifest-path ../../Cargo.toml -p crosstive-cli -- build web >/dev/null
node scripts/run-web.mjs
