#!/usr/bin/env bash
set -euo pipefail

apk=dist/Albion-Scanner-Android.apk
pkg=app.albionscanner.trade.preview
(cd dist && sha256sum -c SHA256SUMS.txt)
if adb shell pm path "$pkg" | grep -q '^package:'; then
  echo 'Expected a fresh device without the package' >&2
  exit 1
fi
adb install --no-streaming "$apk"
adb shell pm path "$pkg" | grep -q '^package:'
adb shell am start -W -n "$pkg/app.albionscanner.trade.MainActivity" >"$RUNNER_TEMP/android-launch.txt"
cat "$RUNNER_TEMP/android-launch.txt"
grep -q 'Status: ok' "$RUNNER_TEMP/android-launch.txt"
# Require a live app process and foreground activity after the cold launch.
# Bound each ADB call so an emulator transport failure is reported promptly.
timeout 15 adb shell pidof "$pkg"
timeout 15 adb shell dumpsys activity activities >"$RUNNER_TEMP/android-activities.txt"
grep -E "topResumedActivity.*$pkg" "$RUNNER_TEMP/android-activities.txt"
