#!/bin/sh
# Before the UI tests (android.yml, ui-shard): the booted emulator settles first. Its first test started while the system was
# still sending its boot broadcasts, and its activity was recreated under it ("No compose hierarchies found"), so the shard's
# tests start only once boot has completed and the broadcast queues are idle, with the screen awake and unlocked.
# It never fails the step, and never runs or retries a test: the step's result is the tests' own, from the command after it.
tries=${SETTLE_TRIES:-60}
timeout 60 adb wait-for-device >/dev/null 2>&1
i=0
while [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != 1 ] && [ "$i" -lt "$tries" ]; do
  sleep 2
  i=$((i + 1))
done
timeout 120 adb shell am wait-for-broadcast-idle >/dev/null 2>&1
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1
adb shell wm dismiss-keyguard >/dev/null 2>&1
exit 0
