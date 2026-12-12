#!/usr/bin/env bash
# Builds the release app for Apple TV, runs every check on a booted tvOS
# simulator, and prints the log.
# Usage: scripts/run-tvos.sh <simulator-udid>. EXAMPLE_BUILD_DIR moves build output.
# CROSSTIVE_REPORT_DIR, when set, receives the conformance report as JSON.
# Builds the active architecture only, to halve the build time.
set -euo pipefail

cd "$(dirname "$0")/.."
UDID="${1:?usage: run-tvos.sh <simulator-udid>}"
BUNDLE_ID="$(node -p "require('./crosstive.json').ios.bundleIdentifier")"
DERIVED="${EXAMPLE_BUILD_DIR:-$PWD/tvos/build}/DerivedData"

(cd tvos && pod install)
xcodebuild -workspace tvos/CrosstiveExample.xcworkspace -scheme CrosstiveExample \
  -configuration Release -sdk appletvsimulator -destination "id=$UDID" \
  -derivedDataPath "$DERIVED" ONLY_ACTIVE_ARCH=YES build -quiet

xcrun simctl install "$UDID" "$DERIVED/Build/Products/Release-appletvsimulator/CrosstiveExample.app"

# Apple TV has no microphone, photo library, battery, or biometrics, so the
# script arranges nothing beyond the run.
PROVIDES="run"

# JavaScript logs go to the unified log, not to the app's standard output.
# `script` gives `log stream` a terminal, so it writes each line as it arrives.
LOG="$(mktemp)"
script -q -F "$LOG" xcrun simctl spawn "$UDID" log stream --level info \
  --predicate 'subsystem == "com.facebook.react.log"' >/dev/null 2>&1 </dev/null &
STREAM_PID=$!
restore() {
  kill "$STREAM_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap restore EXIT
sleep 2
# The launch argument tells the app to run the checks and what this script arranges.
xcrun simctl launch --terminate-running-process "$UDID" "$BUNDLE_ID" \
  -crosstiveChecks "$PROVIDES" >/dev/null

report() {
  tr -d '\r' <"$LOG" | sed -n 's/.*\] \(CrosstiveExample .*\)/\1/p'
}
for _ in $(seq 1 180); do
  report | grep -qE '^CrosstiveExample (DONE|CRASH)' && break
  sleep 1
done
report

if [ -n "${CROSSTIVE_REPORT_DIR:-}" ]; then
  DEVICE="$(xcrun simctl list devices | sed -n "s/^ *\(.*\) ($UDID).*/\1/p") (tvOS simulator)"
  report | node ../../packages/conformance/scripts/report.mjs --platform tvos --device "$DEVICE" \
    >"$CROSSTIVE_REPORT_DIR/conformance-tvos.json"
fi
report | grep -q '^CrosstiveExample DONE' && ! report | grep -q '^CrosstiveExample FAIL'
