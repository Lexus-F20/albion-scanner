#!/usr/bin/env bash
set -euo pipefail

apk=dist/Albion-Scanner-Android.apk
pkg=${PKG:-app.albionscanner.trade.preview}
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

if [[ "$pkg" == app.albionscanner.trade.mobile ]]; then
  # The release is smoke-installed above; instrument the same sources in a debug APK
  # without Android's flaky accessibility dump around the emulator's WebView.
  timeout 12 adb uninstall "$pkg"
  timeout 25 adb install --no-streaming app/android/app/build/outputs/apk/debug/app-debug.apk
  timeout 25 adb install --no-streaming app/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
  timeout 45 adb shell am instrument -w -e class app.albionscanner.trade.AndroidAccountSmokeTest "$pkg.test/androidx.test.runner.AndroidJUnitRunner" >"$RUNNER_TEMP/account-instrumentation.txt"
  cat "$RUNNER_TEMP/account-instrumentation.txt"
  grep -F 'OK (1 test)' "$RUNNER_TEMP/account-instrumentation.txt"
fi
