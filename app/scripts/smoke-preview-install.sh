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
  # The bridged Android-only control actually requires the APK's Java plugin.
  find_text() {
    local needle=$1 dest=$2
    for attempt in 1 2 3 4; do
      if timeout 20 adb shell uiautomator dump /sdcard/albion-check.xml >/dev/null &&
         timeout 10 adb exec-out cat /sdcard/albion-check.xml >"$dest" &&
         grep -Eq "$needle" "$dest"; then return 0; fi
      sleep 1
    done
    cat "$dest" >&2
    return 1
  }
  find_text '(text|content-desc)="(Войти|Sign in)"' "$RUNNER_TEMP/albion-android-account.xml"
  read -r x y < <(python3 - "$RUNNER_TEMP/albion-android-account.xml" <<'PYTHON'
import re,sys,xml.etree.ElementTree as ET
for el in ET.parse(sys.argv[1]).iter("node"):
    if any(el.get(attr) in ("Войти","Sign in") for attr in ("text","content-desc")):
        x1,y1,x2,y2 = map(int,re.findall(r"\d+",el.attrib["bounds"]))
        print((x1+x2)//2,(y1+y2)//2)
        break
else:
    raise SystemExit("sign-in control not found")
PYTHON
  )
  timeout 10 adb shell input tap "$x" "$y"
  find_text '(Код:|Code:) [0-9A-F]{8}' "$RUNNER_TEMP/albion-android-challenge.xml"
  echo "Android sign-in generated a native pairing code."
fi
