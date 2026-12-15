#!/usr/bin/env bash
# Real-order gate, end to end (B1 / D-A127, deployment threat model / D-A128). The same source is built as Debug and as
# Release and started on loopback against one marked synthetic database, in every environment, with and without the
# local opt-ins. Expected:
#   - Debug + Development/Testing + local opt-ins (the only local synthetic setup) creates an order (201): the control.
#   - Release with local opt-ins, in any environment, refuses to start (startup guard).
#   - Release without them starts in Development, Testing, Staging and Production and refuses orders (403): the build
#     layer is a compile-time constant no configuration reaches.
#   - Debug in Staging or Production refuses to start (a Debug artifact never serves a hosted environment).
# It also records Swagger UI, OpenAPI and the team gate for every run that starts.
# DISPOSABLE PostgreSQL only: it refuses the Debug container and never uses shahm_debug_r7.
#
#   CONTAINER=<disposable container> PG_PORT=<its loopback port> backend/scripts/real-order-gate-release.test.sh
set -Eeuo pipefail
C=${CONTAINER:?set CONTAINER to a disposable PostgreSQL container}; PGPORT=${PG_PORT:?set PG_PORT}
case "$C:$PGPORT" in shahm-pg-postgis-test:*|*debug*|*:55433) echo "Refusing the Debug database." >&2; exit 2;; esac
BACKEND="$(cd "$(dirname "$0")/.." && pwd)"
WORK=$(mktemp -d); trap 'pkill -f "$WORK/" 2>/dev/null || true; rm -rf "$WORK"' EXIT
SERVER="Host=127.0.0.1;Port=$PGPORT;Username=postgres;Database=postgres"

# 1. A marked synthetic database with a priced Merchant, made by the tested fixture and kept.
SHAHM_TEST_KEEP_DATABASE=1 SHAHM_TEST_POSTGRES="$SERVER" dotnet test "$BACKEND/tests/Integration" --no-build \
  --filter-method "*Every_request_layer_refuses_and_the_local_control_succeeds" > "$WORK/fixture.log" 2>&1
DB=$(docker exec "$C" psql -U postgres -tAc "select datname from pg_database where datname like 'shahm_it_%' order by oid desc limit 1")
echo "database: $DB, marker bound to this cluster: $(docker exec "$C" psql -U postgres -tAc \
  "select shobj_description(d.oid,'pg_database') = 'shahm-synthetic-v2:'||d.datname||':'||(select system_identifier from pg_control_system())::text from pg_database d where d.datname='$DB'")"

# 2. The same source built both ways.
dotnet build "$BACKEND/shahm/shahm.csproj" -c Debug -o "$WORK/debug" > "$WORK/build-debug.log" 2>&1
dotnet build "$BACKEND/shahm/shahm.csproj" -c Release -o "$WORK/release" > "$WORK/build-release.log" 2>&1

export TEAM_TOKEN; TEAM_TOKEN=$(openssl rand -hex 24)
TEAM_DIGEST=$(printf '%s' "$TEAM_TOKEN" | shasum -a 256 | cut -d' ' -f1)
printf 'X-Shahm-Team-Access: %s\n' "$TEAM_TOKEN" > "$WORK/team.hdr" # curl reads it from the file, never from argv

# 3. One run: build, environment, style (local | hosted | hosted+optins), port, and optionally the listener
#    (loopback = default; any = ASPNETCORE_URLS on all interfaces; ports = ASPNETCORE_HTTP_PORTS; none = nothing set).
#    The non-loopback variants must refuse to start before anything binds (D-A129). Prints and records the outcome.
run() {
  local build=$1 env=$2 style=$3 port=$4 listener=${5:-loopback} log="$WORK/api-$1-$2-$3-${5:-loopback}.log" origin team=""
  (
    export ASPNETCORE_ENVIRONMENT=$env
    unset ASPNETCORE_URLS ASPNETCORE_HTTP_PORTS ASPNETCORE_HTTPS_PORTS
    case "$listener" in
      loopback) export ASPNETCORE_URLS="http://127.0.0.1:$port" ;;
      any)      export ASPNETCORE_URLS="http://0.0.0.0:$port" ;;
      ports)    export ASPNETCORE_HTTP_PORTS="$port" ;;
      none)     ;;
    esac
    export ConnectionStrings__Shahm="Host=127.0.0.1;Port=$PGPORT;Username=postgres;Database=$DB"
    export Auth__Jwt__Issuer=shahm-api Auth__Jwt__Audience=shahm-clients
    export Auth__Jwt__SigningKey="$(openssl rand -base64 32)" Auth__IdempotencyFingerprintKey="$(openssl rand -base64 32)"
    export Auth__Session__Mode=fixed Auth__Session__LifetimeDays=30 Auth__Password__MinCodePoints=8 Auth__Password__MaxCodePoints=128
    export Auth__Lockout__MaxFailedAttempts=5 Auth__Lockout__LockoutMinutes=15 Auth__RateLimits__WindowSeconds=60
    export Auth__RateLimits__LoginPerIpPermits=1000 Auth__RateLimits__LoginPerUsernamePermits=1000 Auth__RateLimits__RefreshPerIpPermits=1000
    export Auth__RateLimits__RegistrationPerIpPermits=1000 Auth__RateLimits__RegistrationStatusPerIpPermits=1000
    export Maps__GeocodingApiKey= Logging__LogLevel__Default=Information
    if [ "$style" = local ]; then
      export LocalDevelopment__Enabled=true LocalSynthetic__Enabled=true Auth__PolicyProfile=local-test
      export Auth__Browser__AllowedOrigins__0=http://localhost:5173 Auth__Browser__AllowedOrigins__1=http://localhost:5173
      export Auth__Browser__AllowedOrigins__2=http://localhost:5173 Auth__Browser__AllowedOrigins__3=http://localhost:5173
      export Auth__Browser__AllowedOrigins__4=http://localhost:5173
    else
      # appsettings.Development.json lists five local origins: every one is replaced for a hosted-style run.
      for i in 0 1 2 3 4; do export "Auth__Browser__AllowedOrigins__$i=https://admin.example"; done
      export TeamAccess__Members__0__Name=release-check TeamAccess__Members__0__TokenSha256="$TEAM_DIGEST"
      if [ "$env" = Staging ]; then
        export Auth__PolicyProfile=staging Auth__Approvals__StagingScopeAuthorization=release-check-reference
      else
        export Auth__PolicyProfile=release-check-profile Auth__Approvals__SessionPolicyDecision=release-check-reference
        export Auth__Approvals__PasswordPolicyDecision=D-P53 Auth__Approvals__UsernameReservationDecision=release-check-reference
      fi
      [ "$style" = hosted+optins ] && export LocalDevelopment__Enabled=true LocalSynthetic__Enabled=true
    fi
    exec dotnet "$WORK/$build/shahm.dll"
  ) > "$log" 2>&1 &
  local pid=$! up=0
  for _ in $(seq 1 60); do
    curl -fs "http://127.0.0.1:$port/health/live" >/dev/null 2>&1 && { up=1; break; }
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  local outcome
  if [ "$up" = 0 ]; then
    if grep -q "Refusing to start with an unsafe hosted configuration" "$log"; then outcome=refused-start
    else outcome="did-not-start($(grep -m1 -o 'OptionsValidationException[^.]*' "$log" || echo unknown))"; fi
    echo "$build $env $style: $outcome  reason: $(grep -m1 -A1 'Refusing to start' "$log" | tail -1 | sed 's/^ *- //')"
  else
    [ "$style" = local ] || team=--team-env=TEAM_TOKEN
    origin=$([ "$style" = local ] && echo http://localhost:5173 || echo https://admin.example)
    outcome=$(python3 -I "$BACKEND/scripts/real_order_gate_client.py" "$port" "$C" "$DB" --origin "$origin" $team 2>&1 || true)
    local swagger openapi noteam hdr=()
    [ -n "$team" ] && hdr=(-H "@$WORK/team.hdr")
    swagger=$(curl -s -o /dev/null -w '%{http_code}' ${hdr[@]+"${hdr[@]}"} "http://127.0.0.1:$port/swagger/index.html")
    openapi=$(curl -s -o /dev/null -w '%{http_code}' ${hdr[@]+"${hdr[@]}"} "http://127.0.0.1:$port/openapi/v1.json")
    noteam=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/v1/auth/me")
    echo "$build $env $style: order=$outcome swagger=$swagger openapi=$openapi no-team-token=$noteam  $(grep -m1 -o 'Build [A-Za-z]*; environment [A-Za-z]*; local development mode [a-z]*' "$log")  gate: $(grep -m1 -o 'Order operations: [^.]*' "$log")"
  fi
  # A refused start ends the process with an unhandled exception (abort); the shell's job report is noise here.
  kill "$pid" 2>/dev/null || true; { wait "$pid"; } 2>/dev/null || true
  echo "$outcome" > "$WORK/result-$build-$env-$style${5:+-$5}"
}

run debug   Testing     local          5481
run debug   Development local          5482
run release Testing     hosted+optins  5483
run release Development hosted+optins  5484
run release Testing     local          5485
run release Testing     hosted         5486
run release Development hosted         5487
run release Staging     hosted         5488
run release Production  hosted         5489
run release Staging     hosted+optins  5490
run release Production  hosted+optins  5491
run debug   Staging     hosted         5492
run debug   Production  hosted         5493
# D-A129: a local Debug run with both opt-ins that would listen beyond loopback, or on nothing explicit, refuses to start.
run debug   Testing     local          5494 any
run debug   Testing     local          5495 ports
run debug   Development local          5496 none

fail=0
for want in "debug Testing local 201" "debug Development local 201" \
            "release Testing hosted+optins refused-start" "release Development hosted+optins refused-start" \
            "release Testing local refused-start" \
            "release Testing hosted 403" "release Development hosted 403" "release Staging hosted 403" "release Production hosted 403" \
            "release Staging hosted+optins refused-start" "release Production hosted+optins refused-start" \
            "debug Staging hosted refused-start" "debug Production hosted refused-start" \
            "debug Testing local-any refused-start" "debug Testing local-ports refused-start" "debug Development local-none refused-start"; do
  set -- $want; got=$(cat "$WORK/result-$1-$2-$3"); [ "$got" = "$4" ] || { echo "WRONG: $1 $2 $3 gave $got, expected $4"; fail=1; }
done
# Nothing may have bound on all interfaces at any point.
if lsof -nP -iTCP:5494 -sTCP:LISTEN >/dev/null 2>&1 || lsof -nP -iTCP:5495 -sTCP:LISTEN >/dev/null 2>&1; then echo "WRONG: a refused run is listening"; fail=1; fi
[ "$fail" = 0 ] && echo "RESULT: PASS (only Debug + local environment + local opt-ins + loopback listener creates orders; Release never does; Debug never starts hosted or network-reachable)" \
  || { echo "RESULT: FAIL"; exit 1; }
