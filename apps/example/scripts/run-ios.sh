#!/usr/bin/env bash
# Builds the release app, runs every check on a booted simulator, and prints
# the log.
# Usage: scripts/run-ios.sh <simulator-udid>. EXAMPLE_BUILD_DIR moves build output.
# CROSSTIVE_REPORT_DIR, when set, receives the conformance report as JSON.
# BIOMETRICS=none runs with no face enrolled; the default enrolls one.
# Builds the active architecture only, to halve the build time.
set -euo pipefail

cd "$(dirname "$0")/.."
# The build compares the native project with this repository's CLI, not a published one.
cargo build --quiet --locked --manifest-path ../../Cargo.toml -p crosstive-cli
export CROSSTIVE_BINARY="$PWD/../../target/debug/crosstive"
UDID="${1:?usage: run-ios.sh <simulator-udid>}"
BUNDLE_ID="$(node -p "require('./crosstive.json').ios.bundleIdentifier")"
DERIVED="${EXAMPLE_BUILD_DIR:-$PWD/ios/build}/DerivedData"

(cd ios && pod install)
xcodebuild -workspace ios/CrosstiveExample.xcworkspace -scheme CrosstiveExample \
  -configuration Release -sdk iphonesimulator -destination "id=$UDID" \
  -derivedDataPath "$DERIVED" ONLY_ACTIVE_ARCH=YES build -quiet

xcrun simctl install "$UDID" "$DERIVED/Build/Products/Release-iphonesimulator/CrosstiveExample.app"

# What this script arranges for the conformance cases that need it.
PROVIDES="run"
# `microphone`: the simulator records from the Mac's input.
xcrun simctl privacy "$UDID" grant microphone "$BUNDLE_ID"
PROVIDES="$PROVIDES,microphone"
# `photos`: someone allowed full access in the Gallery sample, and the library
# holds a photo. iOS 26 asks again after `simctl privacy grant photos`, so the
# script reads the answer a person gave (reason 2, user consent) instead.
SIMULATOR="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data"
PHOTO_ACCESS="$(sqlite3 "$SIMULATOR/Library/TCC/TCC.db" \
  "select auth_value, auth_reason from access where service = 'kTCCServicePhotos' and client = '$BUNDLE_ID'" 2>/dev/null || true)"
if [ "$PHOTO_ACCESS" = "2|2" ] && [ -n "$(find "$SIMULATOR/Media/DCIM" -type f 2>/dev/null | head -1)" ]; then
  # `photo-saving`: a run leaves a photo and a video in the simulator's library.
  PROVIDES="$PROVIDES,photos,photo-saving"
fi
# `contacts`, `calendar`: the cases remove what they add.
xcrun simctl privacy "$UDID" grant contacts "$BUNDLE_ID"
xcrun simctl privacy "$UDID" grant calendar "$BUNDLE_ID"
PROVIDES="$PROVIDES,contacts,calendar"
# A simulator has no video camera, no email account, and no text messages.
PROVIDES="$PROVIDES,video-camera-missing,mail-unavailable,text-unavailable"
# `video`: a short clip made here, where the app can read it.
make_video() {
  command -v ffmpeg >/dev/null || return 1
  ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=30 -t 20 \
    -c:v libx264 -pix_fmt yuv420p -b:v 3M "$1"
}
VIDEO_DIR="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data)/Library/Caches/crosstive/files"
if mkdir -p "$VIDEO_DIR" && make_video "$VIDEO_DIR/conformance-video.mp4"; then
  PROVIDES="$PROVIDES,video,video-compression"
fi
# `online`: the simulator uses the Mac's network, which reaches the site the cases load from.
if curl -fsS -o /dev/null --max-time 5 https://crosstive.hyo.dev/platforms.webp; then
  PROVIDES="$PROVIDES,online"
fi
# `speech-engine`: the simulator's runtime carries voices.
PROVIDES="$PROVIDES,speech-engine"
notify() { xcrun simctl spawn "$UDID" notifyutil "$@"; }
ENROLLMENT="com.apple.BiometricKit.enrollmentChanged"
ENROLLED_BEFORE="$(notify -g "$ENROLLMENT" | awk '{print $2}')"
enroll() { notify -s "$ENROLLMENT" "$1" && notify -p "$ENROLLMENT"; }
# The simulator holds one enrollment state per run. By default a face is
# enrolled and matches whenever the prompt shows; BIOMETRICS=none runs the
# case for a device with nothing enrolled instead.
MATCH_PID=
case "${BIOMETRICS:-enrolled}" in
enrolled)
  PROVIDES="$PROVIDES,biometric-match"
  enroll 1
  (
    while true; do
      notify -p com.apple.BiometricKit_Sim.pearl.match
      notify -p com.apple.BiometricKit_Sim.fingerTouch.match
      sleep 1
    done
  ) &
  MATCH_PID=$!
  ;;
none)
  PROVIDES="$PROVIDES,biometric-none-enrolled"
  enroll 0
  ;;
*)
  echo "BIOMETRICS must be enrolled or none" >&2
  exit 2
  ;;
esac

# JavaScript logs go to the unified log, not to the app's standard output.
# `script` gives `log stream` a terminal, so it writes each line as it arrives.
LOG="$(mktemp)"
script -q -F "$LOG" xcrun simctl spawn "$UDID" log stream --level info \
  --predicate 'subsystem == "com.facebook.react.log"' >/dev/null 2>&1 </dev/null &
STREAM_PID=$!
restore() {
  kill "$STREAM_PID" $MATCH_PID 2>/dev/null || true
  enroll "$ENROLLED_BEFORE"
  for service in microphone contacts calendar; do
    xcrun simctl privacy "$UDID" reset "$service" "$BUNDLE_ID"
  done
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
# `grep -q` would end `report` early, which `pipefail` takes for a failure.
reports() { report | grep -E "^CrosstiveExample $1" >/dev/null; }
for _ in $(seq 1 180); do
  reports '(DONE|CRASH)' && break
  sleep 1
done
report

if [ -n "${CROSSTIVE_REPORT_DIR:-}" ]; then
  DEVICE="$(xcrun simctl list devices | sed -n "s/^ *\(.*\) ($UDID).*/\1/p") (iOS simulator)"
  report | node ../../packages/conformance/scripts/report.mjs --platform ios --device "$DEVICE" \
    >"$CROSSTIVE_REPORT_DIR/conformance-ios.json"
fi
reports DONE && ! reports FAIL
