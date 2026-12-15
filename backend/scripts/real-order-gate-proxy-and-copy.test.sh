#!/usr/bin/env bash
# Real-order gate: deployment threat cases the owner asked to test (D-A128).
#   A. Copy of a synthetic database to another cluster (a hosted restore): pg_dump --create carries the marker comment,
#      but the marker is bound to the source cluster's system identifier, so the copy is refused (database_marker).
#   B. Same-machine reverse proxy in front of a local Debug run:
#      - an ordinary proxy (adds X-Forwarded-For, keeps the public Host) is refused (proxy_headers, host_header);
#      - a proxy that strips every forwarding header and rewrites Host to loopback is NOT detectable by the request
#        layers: the order succeeds. This is the documented residual; it needs a Debug build, the explicit local opt-ins
#        and a database marked in that very cluster, none of which a hosted (Release) deployment has.
# Two DISPOSABLE PostgreSQL clusters only; refuses the Debug container and never uses shahm_debug_r7.
#
#   CONTAINER=<disposable A> PG_PORT=<A port> CONTAINER_B=<disposable B> PG_PORT_B=<B port> \
#     backend/scripts/real-order-gate-proxy-and-copy.test.sh
set -Eeuo pipefail
C=${CONTAINER:?}; PGPORT=${PG_PORT:?}; CB=${CONTAINER_B:?}; PGPORT_B=${PG_PORT_B:?}
for target in "$C:$PGPORT" "$CB:$PGPORT_B"; do
  case "$target" in shahm-pg-postgis-test:*|*debug*|*:55433) echo "Refusing the Debug database." >&2; exit 2;; esac
done
[ "$C" != "$CB" ] || { echo "Two different clusters are needed." >&2; exit 2; }
BACKEND="$(cd "$(dirname "$0")/.." && pwd)"
WORK=$(mktemp -d); trap 'pkill -f "$WORK/" 2>/dev/null || true; pkill -f "local_strip_proxy.py 549" 2>/dev/null || true; rm -rf "$WORK"' EXIT

# Fixture: a marked synthetic database with a priced Merchant on cluster A (the tested fixture, kept).
SHAHM_TEST_KEEP_DATABASE=1 SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=$PGPORT;Username=postgres;Database=postgres" \
  dotnet test "$BACKEND/tests/Integration" --no-build --filter-method "*Every_request_layer_refuses_and_the_local_control_succeeds" > "$WORK/fixture.log" 2>&1
DB=$(docker exec "$C" psql -U postgres -tAc "select datname from pg_database where datname like 'shahm_it_%' order by oid desc limit 1")
dotnet build "$BACKEND/shahm/shahm.csproj" -c Debug -o "$WORK/debug" > "$WORK/build.log" 2>&1

start_local() { # port database-port -> starts a local Debug run (every layer met except what the case changes)
  ( export ASPNETCORE_ENVIRONMENT=Testing ASPNETCORE_URLS="http://127.0.0.1:$1" LocalDevelopment__Enabled=true LocalSynthetic__Enabled=true
    export ConnectionStrings__Shahm="Host=127.0.0.1;Port=$2;Username=postgres;Database=$DB"
    export Auth__PolicyProfile=local-test Auth__Jwt__Issuer=shahm-api Auth__Jwt__Audience=shahm-clients
    export Auth__Jwt__SigningKey="$(openssl rand -base64 32)" Auth__IdempotencyFingerprintKey="$(openssl rand -base64 32)"
    export Auth__Session__Mode=fixed Auth__Session__LifetimeDays=30 Auth__Password__MinCodePoints=8 Auth__Password__MaxCodePoints=128
    export Auth__Lockout__MaxFailedAttempts=5 Auth__Lockout__LockoutMinutes=15 Auth__RateLimits__WindowSeconds=60
    export Auth__RateLimits__LoginPerIpPermits=1000 Auth__RateLimits__LoginPerUsernamePermits=1000 Auth__RateLimits__RefreshPerIpPermits=1000
    export Auth__RateLimits__RegistrationPerIpPermits=1000 Auth__RateLimits__RegistrationStatusPerIpPermits=1000
    export Auth__Browser__AllowedOrigins__0=http://localhost:5173 Maps__GeocodingApiKey= Logging__LogLevel__Default=Information
    exec dotnet "$WORK/debug/shahm.dll" ) > "$WORK/api-$1.log" 2>&1 &
  for _ in $(seq 1 60); do curl -fs "http://127.0.0.1:$1/health/live" >/dev/null 2>&1 && return 0; sleep 1; done
  echo "API on $1 did not start" >&2; return 1
}
order() { python3 -I "$BACKEND/scripts/real_order_gate_client.py" "$@" 2>&1 || true; }
reasons() { grep -o 'Order command refused ([^)]*)' "$WORK/api-$1.log" | tail -1; }
results=()

# A. Copy to another cluster.
docker exec "$C" pg_dump -U postgres --create "$DB" > "$WORK/copy.sql"
docker exec -i "$CB" psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 < "$WORK/copy.sql" > "$WORK/restore.log" 2>&1
comment_a=$(docker exec "$C" psql -U postgres -tAc "select shobj_description(oid,'pg_database') from pg_database where datname='$DB'")
comment_b=$(docker exec "$CB" psql -U postgres -tAc "select shobj_description(oid,'pg_database') from pg_database where datname='$DB'")
id_a=$(docker exec "$C" psql -U postgres -tAc "select system_identifier from pg_control_system()")
id_b=$(docker exec "$CB" psql -U postgres -tAc "select system_identifier from pg_control_system()")
echo "A. pg_dump --create carried the comment: $([ "$comment_a" = "$comment_b" ] && echo yes || echo no); clusters differ: $([ "$id_a" != "$id_b" ] && echo yes || echo no)"
start_local 5494 "$PGPORT";   a=$(order 5494 "$C" "$DB");  echo "   original cluster:  order=$a"
start_local 5495 "$PGPORT_B"; b=$(order 5495 "$CB" "$DB"); echo "   copied cluster:    order=$b  $(reasons 5495)"
results+=("copy-original $a 201" "copy-restored $b 403")

# B. Same-machine proxies in front of the original local run (5494).
python3 -I "$BACKEND/scripts/local_strip_proxy.py" 5496 5494 forward > /dev/null 2>&1 &
python3 -I "$BACKEND/scripts/local_strip_proxy.py" 5497 5494 strip > /dev/null 2>&1 &
sleep 1
f=$(order 5496 "$C" "$DB" --header "Host:api.example.com")
echo "B. ordinary proxy (X-Forwarded-For, public Host): order=$f  $(reasons 5494)"
s=$(order 5497 "$C" "$DB" --header "Host:api.example.com" --header "X-Forwarded-For:203.0.113.9" --header "Forwarded:for=203.0.113.9")
echo "   stripping proxy (forwarding headers dropped, Host rewritten): order=$s  (residual: not detectable by the request layers)"
results+=("proxy-forward $f 403" "proxy-strip $s 201")

# C. A loopback-only reverse proxy works locally and is not reachable from the LAN (D-A129).
h=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5496/health/live)
lan=$( (ipconfig getifaddr en0 || hostname -I 2>/dev/null | awk '{print $1}') 2>/dev/null | head -1 || true)
if [ -n "$lan" ]; then
  reach=$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://$lan:5496/health/live" || true)
else reach=no-lan-address; fi
echo "C. loopback proxy: health via 127.0.0.1 = $h; via the LAN address = ${reach:-000} (000 = not reachable)"
results+=("loopback-proxy-local $h 200")
[ "$reach" = no-lan-address ] || results+=("loopback-proxy-lan ${reach:-000} 000")

fail=0
for r in "${results[@]}"; do set -- $r; [ "$2" = "$3" ] || { echo "WRONG: $1 gave $2, expected $3"; fail=1; }; done
[ "$fail" = 0 ] && echo "RESULT: PASS (copied database refused; ordinary proxy refused; stripping proxy is the documented residual)" \
  || { echo "RESULT: FAIL"; exit 1; }
