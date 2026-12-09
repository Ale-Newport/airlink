#!/usr/bin/env bash
# Launch a built AirLink.app on temporary simulators, capture screenshots and
# logs, and delete the simulators afterwards, even if a step fails. Touches only
# the devices it creates (recorded by UDID); never runs global simctl commands.
#
#   scripts/sim-smoke.sh path/to/AirLink.app out-dir ["iPhone 17 Pro" "iPad Air 11-inch (M3)" ...]
set -uo pipefail
app="${1:?path to AirLink.app}"; out="${2:?output directory}"; shift 2
[ $# -gt 0 ] || set -- "iPhone 17 Pro" "iPad Air 11-inch (M3)"
bundle=com.alejandronewport.airlink
mkdir -p "$out"; created=()
cleanup() {
  for udid in "${created[@]:-}"; do
    [ -n "$udid" ] || continue
    xcrun simctl shutdown "$udid" >/dev/null 2>&1
    xcrun simctl delete "$udid" >/dev/null 2>&1 && echo "deleted $udid" | tee -a "$out/simulators.log"
  done
}
trap cleanup EXIT INT TERM
status=0
for model in "$@"; do
  type=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys;m=sys.argv[1];print(next(d['identifier'] for d in json.load(sys.stdin)['devicetypes'] if d['name']==m))" "$model") || { echo "no device type $model"; status=1; continue; }
  # The newest available iOS runtime that supports this device type.
  runtime=$(xcrun simctl list runtimes -j | python3 -c "import json,sys;t=sys.argv[1];r=[x for x in json.load(sys.stdin)['runtimes'] if x['platform']=='iOS' and x['isAvailable'] and any(d['identifier']==t for d in x.get('supportedDeviceTypes',[]))];print(r[-1]['identifier'] if r else '')" "$type")
  [ -n "$runtime" ] || { echo "no runtime for $model"; status=1; continue; }
  slug=$(echo "$model" | tr -cs 'A-Za-z0-9' '-' | sed 's/-$//')
  udid=$(xcrun simctl create "airlink-smoke-$slug-$$" "$type" "$runtime") || { status=1; continue; }
  created+=("$udid"); echo "$(date -u +%FT%TZ) created $udid $model $runtime" | tee -a "$out/simulators.log"
  xcrun simctl boot "$udid" && xcrun simctl bootstatus "$udid" >/dev/null
  xcrun simctl install "$udid" "$app" || { status=1; continue; }
  xcrun simctl launch "$udid" "$bundle" >/dev/null || status=1
  sleep 12
  xcrun simctl io "$udid" screenshot "$out/$slug-launch.png" >/dev/null
  pid=$(xcrun simctl spawn "$udid" launchctl list 2>/dev/null | awk -v b="$bundle" '$3 ~ b {print $1}')
  if [ -z "$pid" ] || [ "$pid" = "-" ]; then echo "$model: app not running after launch" | tee -a "$out/simulators.log"; status=1; else echo "$model: running (pid $pid)" | tee -a "$out/simulators.log"; fi
  # Universal link (cold path is exercised on device; here, the URL handler).
  xcrun simctl openurl "$udid" "https://ale-newport.github.io/airlink/games/chess/" >/dev/null 2>&1; sleep 5
  xcrun simctl io "$udid" screenshot "$out/$slug-link.png" >/dev/null
  xcrun simctl spawn "$udid" log show --last 2m --style compact --predicate "process == \"AirLink\"" > "$out/$slug.log" 2>/dev/null
  ls "$HOME/Library/Logs/DiagnosticReports" 2>/dev/null | grep -i airlink | grep "$(date +%Y-%m-%d)" >> "$out/crashes.txt"
  xcrun simctl shutdown "$udid" >/dev/null 2>&1
done
exit $status
