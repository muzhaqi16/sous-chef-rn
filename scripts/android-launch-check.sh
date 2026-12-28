#!/usr/bin/env bash
# Opens a Play bundle on the one attached emulator and fails unless its first
# screen shows and the app stays open. bundletool installs the parts Play would
# serve that device, under a throwaway key.
#
#   android-launch-check.sh <app-release.aab> <bundletool.jar> <output dir>

set -euo pipefail

BUNDLE=$1
BUNDLETOOL=$2
OUT=$3

PACKAGE=dev.souschef.app
FIRST_SCREEN_TIMEOUT=90
STAY_OPEN=20

cd "$(dirname "$0")/.."
FIRST_SCREEN_ID=$(sed -nE "s/^ *landingSignUpButton: '([^']+)',$/\1/p" src/features/auth/testIDs.ts)
[ -n "$FIRST_SCREEN_ID" ] || { echo "::error::landingSignUpButton is no longer in src/features/auth/testIDs.ts"; exit 1; }

mkdir -p "$OUT"

summary() { echo "$1" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; }

keep_evidence() {
  adb exec-out screencap -p > "$OUT/screen.png" || true
  adb logcat -b all -d > "$OUT/logcat.txt" || true
}
trap keep_evidence EXIT

fail() {
  summary "- :x: $1"
  echo "::error::$1"
  exit 1
}

# The crash buffer names the process of a Java crash and of a native one.
fail_if_closed() {
  local crash
  crash=$(adb logcat -b crash -d)
  if grep -qF "$PACKAGE" <<< "$crash"; then
    echo "$crash"
    fail "The app crashed ($1)"
  fi
  [ -n "$(adb shell pidof "$PACKAGE" || true)" ] || fail "The app closed without a crash report ($1)"
}

wait_for() {
  local deadline=$((SECONDS + $1))
  shift
  until "$@"; do
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep 1
  done
}

is_offline() { grep -q 'Active default network: none' <<< "$(adb shell dumpsys connectivity)"; }

first_screen_shows() {
  fail_if_closed "before its first screen"
  adb shell uiautomator dump /sdcard/window.xml > /dev/null 2>&1 || return 1
  grep -qF "resource-id=\"$FIRST_SCREEN_ID\"" <<< "$(adb exec-out cat /sdcard/window.xml)"
}

# This is the production app: offline, its opens and crashes reach no dashboard.
adb shell cmd connectivity airplane-mode enable
wait_for 30 is_offline || fail "The emulator did not go offline, so the app was not opened"

keytool -genkeypair -keystore "$OUT/launch.keystore" -storepass launch-check \
  -alias launch -keyalg RSA -keysize 2048 -validity 2 -dname CN=launch-check
java -jar "$BUNDLETOOL" build-apks --connected-device \
  --bundle="$BUNDLE" --output="$OUT/app.apks" \
  --ks="$OUT/launch.keystore" --ks-pass=pass:launch-check --ks-key-alias=launch
java -jar "$BUNDLETOOL" install-apks --apks="$OUT/app.apks"
rm "$OUT/launch.keystore" "$OUT/app.apks"

INSTALLED=$(adb shell dumpsys package "$PACKAGE" | grep -oE 'version(Name|Code)=[0-9.]+' | sort -u | paste -sd ' ' -)
summary "- Installed $INSTALLED"

ACTIVITY=$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$PACKAGE" | tail -n 1 | tr -d '\r')
adb logcat -b all -c
OPENED=$SECONDS
adb shell am start -W -n "$ACTIVITY"

wait_for "$FIRST_SCREEN_TIMEOUT" first_screen_shows || fail "The first screen did not show in ${FIRST_SCREEN_TIMEOUT}s"
summary "- First screen within $((SECONDS - OPENED))s"

sleep "$STAY_OPEN"
fail_if_closed "within ${STAY_OPEN}s of its first screen"
summary "- :white_check_mark: Still open ${STAY_OPEN}s later"
