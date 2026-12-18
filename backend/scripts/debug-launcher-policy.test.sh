#!/usr/bin/env bash
# Regression for the Debug launcher listener policy (debug_launcher_policy.py). The real launcher must pass; each unsafe
# variant below, made in a temporary copy, must fail with a policy violation (exit 1). Nothing here runs the launcher:
# the policy reads it. A mutation that no longer applies to the launcher text fails this test, so a launcher change
# cannot silently turn a negative case into a no-op.
#
#   backend/scripts/debug-launcher-policy.test.sh
set -Eeuo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$(cd "$SCRIPTS/.." && pwd)"
LAUNCHER="$SCRIPTS/debug-web.sh"
POLICY=(python3 -I "$SCRIPTS/debug_launcher_policy.py")
WORK="$(mktemp -d "${TMPDIR:-/tmp}/shahm-launcher-policy-test.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/settings"
cp "$BACKEND"/shahm/appsettings.json "$BACKEND"/shahm/appsettings.Development.json "$WORK/settings/"

fail=0
result() { if [ "$2" = ok ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

# Positive control: the real launcher and settings, and an unmodified copy of both.
if "${POLICY[@]}" "$LAUNCHER" "$BACKEND/shahm" > "$WORK/real.log"; then result "the real launcher passes" ok
else cat "$WORK/real.log"; result "the real launcher passes" bad; fi
cp "$LAUNCHER" "$WORK/copy.sh"
if "${POLICY[@]}" "$WORK/copy.sh" "$WORK/settings" > /dev/null; then result "an unmodified copy passes" ok
else result "an unmodified copy passes" bad; fi

# mutate <description> <old text> <new text>: replace exactly one occurrence in a copy, expect a policy violation.
mutate() {
  local description=$1 copy="$WORK/mutant.sh"
  if ! python3 -I - "$LAUNCHER" "$copy" "$2" "$3" <<'PY'
import sys
source, target, old, new = sys.argv[1:5]
text = open(source, encoding="utf-8").read()
if text.count(old) != 1:
    sys.exit(3)
open(target, "w", encoding="utf-8").write(text.replace(old, new))
PY
  then result "$description (mutation no longer applies to the launcher)" bad; return; fi
  expect_violation "$description" "$copy" "$WORK/settings"
}
expect_violation() { # description launcher settings
  local status=0
  "${POLICY[@]}" "$2" "$3" > "$WORK/mutant.log" 2>&1 || status=$?
  if [ "$status" = 1 ] && grep -q '^LAUNCHER POLICY: FAIL' "$WORK/mutant.log"; then
    result "rejected: $1 — $(grep -m1 '^FAIL' "$WORK/mutant.log" | cut -c7-)" ok
  else cat "$WORK/mutant.log"; result "rejected: $1 (exit $status)" bad; fi
}

RUN_LINE='exec dotnet run --project "$BACKEND/shahm/shahm.csproj" -c Debug --no-build --no-launch-profile'
EXPORTS='export LocalDevelopment__Enabled=true'
mutate "launch profile allowed (--no-launch-profile removed)" "$RUN_LINE" \
  'exec dotnet run --project "$BACKEND/shahm/shahm.csproj" -c Debug --no-build'
mutate "all-interface origin 0.0.0.0" 'API_ORIGIN=http://localhost:5149' 'API_ORIGIN=http://0.0.0.0:5149'
mutate "LAN origin" 'API_ORIGIN=http://localhost:5149' 'API_ORIGIN=http://192.168.1.20:5149'
mutate "an extra wildcard address next to localhost" 'API_ORIGIN=http://localhost:5149' "API_ORIGIN='http://localhost:5149;http://*:5150'"
mutate "unsafe host through a variable (the localhost comment stays)" 'API_ORIGIN=http://localhost:5149' \
  'API_HOST=0.0.0.0
API_ORIGIN=http://$API_HOST:5149'
mutate "listener taken from the caller's environment" 'ASPNETCORE_URLS="$API_ORIGIN"' 'ASPNETCORE_URLS="${SHAHM_API_URLS:-$API_ORIGIN}"'
mutate "listener from a command substitution" 'API_ORIGIN=http://localhost:5149' 'API_ORIGIN="$(printf http://localhost:5149)"'
mutate "ASPNETCORE_HTTP_PORTS (all interfaces)" "$EXPORTS" "$EXPORTS ASPNETCORE_HTTP_PORTS=5149"
mutate "Kestrel endpoint override" "$EXPORTS" "$EXPORTS Kestrel__Endpoints__Http__Url=http://0.0.0.0:5149"
mutate "DOTNET_URLS second listener source" "$EXPORTS" "$EXPORTS DOTNET_URLS=http://0.0.0.0:5149"
mutate "--urls on the command line" "$RUN_LINE" "$RUN_LINE --urls http://+:5149"
mutate "a hosted environment name" 'ASPNETCORE_ENVIRONMENT=Development' 'ASPNETCORE_ENVIRONMENT=Staging'
mutate "PostGIS published on every interface" '--publish 127.0.0.1:55433:5432' '--publish 55433:5432'
mutate "PostGIS published on 0.0.0.0" '--publish 127.0.0.1:55433:5432' '--publish 0.0.0.0:55433:5432'
mutate "PostGIS on the host network" '--network "$NETWORK" --network-alias postgres' '--network host'
mutate "the API back in a Debug container" "$RUN_LINE" \
  'docker build --file "$BACKEND/scripts/Dockerfile.debug" --tag shahm-debug-api "$BACKEND"
  exec docker run --rm --publish 127.0.0.1:5149:10000 shahm-debug-api'
mutate "the previous API container started again" '    docker start "$DB_CONTAINER" >/dev/null' \
  '    docker start "$DB_CONTAINER" >/dev/null
    docker start "$API_CONTAINER" >/dev/null'
mutate "a second API start path" 'API_PID=$!' 'API_PID=$!
dotnet "$BACKEND/shahm/bin/Debug/net10.0/shahm.dll" &'

# Settings the API loads in Development: a Kestrel endpoint would win over ASPNETCORE_URLS.
mkdir -p "$WORK/settings-kestrel"
cp "$WORK/settings/appsettings.json" "$WORK/settings-kestrel/"
python3 -I - "$WORK/settings/appsettings.Development.json" "$WORK/settings-kestrel/appsettings.Development.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8-sig"))
data["Kestrel"] = {"Endpoints": {"Http": {"Url": "http://0.0.0.0:5149"}}}
json.dump(data, open(sys.argv[2], "w", encoding="utf-8"), indent=2)
PY
expect_violation "a Kestrel endpoint in appsettings.Development.json" "$LAUNCHER" "$WORK/settings-kestrel"

[ "$fail" = 0 ] && echo "RESULT: PASS" || { echo "RESULT: FAIL"; exit 1; }
