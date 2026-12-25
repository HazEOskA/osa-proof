#!/usr/bin/env bash
# Runs DeviceTest on the connected Android and brings its pictures back.
set -uo pipefail
gradle --no-daemon :app:assembleDebug :app:assembleDebugAndroidTest || exit 1
adb install -r app/build/outputs/apk/debug/app-debug.apk && adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk || exit 1
adb shell locksettings set-pin 1234
adb shell am instrument -w dev.osatechgpt.widgets.test/androidx.test.runner.AndroidJUnitRunner | tee device.log
mkdir -p screens; adb pull /sdcard/Android/data/dev.osatechgpt.widgets/files/. screens/; adb logcat -d -s System.out:I AndroidRuntime:E > screens/logcat.txt; cp device.log screens/
grep -q '^OK (' device.log
