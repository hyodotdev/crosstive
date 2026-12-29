#!/usr/bin/env bash
# Builds the release APK, runs every check on one device, and prints the log.
# Usage: scripts/run-android.sh <adb-serial>
# CROSSTIVE_REPORT_DIR, when set, receives the conformance report as JSON.
set -euo pipefail

cd "$(dirname "$0")/.."
# The build compares the native project with this repository's CLI, not a published one.
cargo build --quiet --locked --manifest-path ../../Cargo.toml -p crosstive-cli
export CROSSTIVE_BINARY="$PWD/../../target/debug/crosstive"
SERIAL="${1:?usage: run-android.sh <adb-serial>}"
ADB="${ANDROID_HOME:?ANDROID_HOME is not set}/platform-tools/adb"
adb() { "$ADB" -s "$SERIAL" "$@"; }

PACKAGE="$(node -p "require('./crosstive.json').android.package")"
# The app builds for every ABI by default; one device needs only its own.
ABI="$(adb shell getprop ro.product.cpu.abi | tr -d '\r')"
# Gradle does not see that a suite or a module outside this app changed, so it always bundles.
(cd android && ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease \
  --console=plain -q "-PreactNativeArchitectures=$ABI")
adb install -r android/app/build/outputs/apk/release/app-release.apk >/dev/null

CALENDAR_ROWS="content://com.android.calendar/calendars?caller_is_syncadapter=true&account_name=crosstive&account_type=LOCAL"
STIMULUS_PID=
CALL_PID=
TURN_PID=
LOG_PID=
AUTO_ROTATE=
# Every step runs, also after one that failed.
restore() {
  set +e
  kill $STIMULUS_PID $CALL_PID $TURN_PID $LOG_PID 2>/dev/null
  rm -f "$LOG"
  adb shell dumpsys battery reset
  [[ "$SERIAL" == emulator-* ]] || return 0
  adb shell "content delete --uri '$CALENDAR_ROWS'"
  adb emu sensor set acceleration 0:9.8:0.8 >/dev/null
  [ -z "$AUTO_ROTATE" ] || adb shell settings put system accelerometer_rotation "$AUTO_ROTATE"
}
LOG=
trap restore EXIT

# What this script arranges for the conformance cases that need it.
PROVIDES="run,battery-changes"
# `microphone`: recording is allowed.
adb shell pm grant "$PACKAGE" android.permission.RECORD_AUDIO
PROVIDES="$PROVIDES,microphone"
# `recording-interruption`, `rotation`: only an emulator can receive a call or be turned from a script.
if [[ "$SERIAL" == emulator-* ]]; then
  PROVIDES="$PROVIDES,recording-interruption,rotation"
  AUTO_ROTATE="$(adb shell settings get system accelerometer_rotation | tr -d '\r')"
  adb shell settings put system accelerometer_rotation 1
fi
# `photos`: reading is allowed, and the library already holds a photo.
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 33 ]; then
  adb shell pm grant "$PACKAGE" android.permission.READ_MEDIA_IMAGES
  adb shell pm grant "$PACKAGE" android.permission.READ_MEDIA_VIDEO
else
  adb shell pm grant "$PACKAGE" android.permission.READ_EXTERNAL_STORAGE
fi
if adb shell content query --uri content://media/external/images/media --projection _id | grep '^Row' >/dev/null; then
  PROVIDES="$PROVIDES,photos"
fi
# `contacts`, `calendar`, `photo-saving`: only on an emulator, because the
# cases change what a person keeps on a device.
if [[ "$SERIAL" == emulator-* ]]; then
  for permission in READ_CONTACTS WRITE_CONTACTS READ_CALENDAR WRITE_CALENDAR; do
    adb shell pm grant "$PACKAGE" "android.permission.$permission"
  done
  # A calendar of its own, kept on the emulator: nothing syncs it.
  adb shell "content delete --uri '$CALENDAR_ROWS'"
  adb shell "content insert --uri '$CALENDAR_ROWS' --bind account_name:s:crosstive \
    --bind account_type:s:LOCAL --bind ownerAccount:s:crosstive --bind name:s:crosstive \
    --bind calendar_displayName:s:Crosstive --bind calendar_color:i:-5751795 \
    --bind calendar_access_level:i:700 --bind visible:i:1 --bind sync_events:i:1"
  PROVIDES="$PROVIDES,contacts,calendar,photo-saving"
fi
FEATURES="$(adb shell pm list features)"
has() { grep -q "android.hardware.$1" <<<"$FEATURES"; }
# `motion-sensors`, `barometer`: the sensors this device has.
if has sensor.accelerometer && has sensor.gyroscope && has sensor.compass; then
  PROVIDES="$PROVIDES,motion-sensors"
fi
if has sensor.barometer; then
  PROVIDES="$PROVIDES,barometer"
fi
# `video`: a short clip made here, where the app can read it.
make_video() {
  command -v ffmpeg >/dev/null || return 1
  ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=30 -t 20 \
    -c:v libx264 -pix_fmt yuv420p -b:v 3M "$1"
}
# Before Android 13 the storage permission above also reads a video in Download.
VIDEO="$(mktemp -t crosstive-video).mp4"
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -lt 33 ] && make_video "$VIDEO" &&
  adb push "$VIDEO" /sdcard/Download/crosstive-conformance-video.mp4 >/dev/null; then
  PROVIDES="$PROVIDES,video,video-compression"
fi
rm -f "$VIDEO"
# `online`: the device reaches the site the cases load from.
if adb shell ping -c 1 -W 3 crosstive.hyo.dev >/dev/null 2>&1; then
  PROVIDES="$PROVIDES,online"
fi
# `speech-engine`: an installed engine answers the text-to-speech intent.
if adb shell cmd package query-services --brief -a android.intent.action.TTS_SERVICE | grep / >/dev/null; then
  PROVIDES="$PROVIDES,speech-engine"
fi
# `notifications`: posting is allowed; before Android 13 no one is asked.
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 33 ]; then
  adb shell pm grant "$PACKAGE" android.permission.POST_NOTIFICATIONS
fi
PROVIDES="$PROVIDES,notifications"
TOUCH=
if has fingerprint; then
  ENROLLED="$(adb shell dumpsys fingerprint | grep -o '"id":0,"count":[0-9]*' | head -1 | cut -d: -f3)"
  if [ "$ENROLLED" = 0 ]; then
    PROVIDES="$PROVIDES,biometric-none-enrolled"
  elif [ -n "$ENROLLED" ] && [[ "$SERIAL" == emulator-* ]]; then
    # Only an emulator can present the enrolled finger without a person.
    PROVIDES="$PROVIDES,biometric-match"
    TOUCH=1
  fi
fi

(
  while true; do
    for level in 41 42; do
      # `battery-changes`: the reported level moves while the checks run.
      adb shell dumpsys battery set level "$level"
      # `biometric-match`: the sensor reads the enrolled finger.
      [ -z "$TOUCH" ] || adb emu finger touch 1 >/dev/null
      sleep 1
    done
  done
) &
STIMULUS_PID=$!
# Read as it is written: the log of a phone may hold less than one run.
LOG="$(mktemp)"
report() {
  tr -d '\r' <"$LOG" | sed -n 's/.*ReactNativeJS: \(CrosstiveExample .*\)/\1/p'
}
# `grep -q` would end `report` early, which `pipefail` takes for a failure.
reports() { report | grep -E "^CrosstiveExample $1" >/dev/null; }

# A call that is answered takes the microphone from a recording, and from the app that listens.
interrupt_recording() {
  for case in 'an interrupted recording' 'an interruption ends listening'; do
    until reports "RUN .*$case"; do
      sleep 1
    done
    sleep 2
    adb emu gsm call 5550100
    sleep 2
    adb shell input keyevent KEYCODE_CALL
    sleep 3
    adb emu gsm cancel 5550100
    # The call screen covers the app, whose timers pause in the background.
    adb shell am start -n "$PACKAGE/$PACKAGE.MainActivity"
  done
}

# Gravity moves to the side of the phone, and three seconds later back to its bottom.
turn() {
  until reports 'RUN .*reports a turn of the device'; do
    sleep 1
  done
  sleep 1
  adb emu sensor set acceleration 9.8:0:0
  sleep 3
  adb emu sensor set acceleration 0:9.8:0.8
}

adb logcat -c
# Not through `adb`: a function would leave its own child running.
"$ADB" -s "$SERIAL" logcat -s ReactNativeJS:V >"$LOG" &
LOG_PID=$!
# The URL tells the app to run the checks and what this script arranges.
adb shell am start -S -n "$PACKAGE/$PACKAGE.MainActivity" \
  -a android.intent.action.VIEW -d "crosstive-example://launch?crosstiveChecks=$PROVIDES" >/dev/null

if [[ "$PROVIDES" == *recording-interruption* ]]; then
  interrupt_recording >/dev/null &
  CALL_PID=$!
fi
if [[ "$PROVIDES" == *rotation* ]]; then
  turn >/dev/null &
  TURN_PID=$!
fi

for _ in $(seq 1 180); do
  reports '(DONE|CRASH)' && break
  sleep 1
done
report

if [ -n "${CROSSTIVE_REPORT_DIR:-}" ]; then
  DEVICE="$(adb shell getprop ro.product.model | tr -d '\r') (Android $(adb shell getprop ro.build.version.release | tr -d '\r'))"
  report | node ../../packages/conformance/scripts/report.mjs --platform android --device "$DEVICE" \
    >"$CROSSTIVE_REPORT_DIR/conformance-android.json"
fi
# The totals show a failure even when its own line is lost.
all_accounted() {
  report | awk -F'[=/ ]' '/ DONE / { ok = $4 + $7 == $5 } END { exit !ok }'
}
all_accounted && ! reports FAIL
