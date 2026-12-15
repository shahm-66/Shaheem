#!/usr/bin/env bash
# Run the VS Code web target against the current backend and local PostGIS.
set -euo pipefail

BACKEND="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$BACKEND/../web_frontend"
STATE="$BACKEND/.local/web-debug"
DB_CONTAINER=shahm-pg-postgis-test
DB_NAME=shahm_debug_r7
DB_USER=shahm_test
NETWORK=shahm-local-debug
# The API container of earlier launches; read only for its keys, never started again (D-A129).
API_CONTAINER=shahm-debug-r7-api
API_ORIGIN=http://localhost:5149
WEB_PORT="${SHAHM_DEBUG_WEB_PORT:-5173}"

say() { printf 'SHAHM Debug: %s\n' "$*"; }
fail() { say "$*" >&2; exit 1; }

for command in docker node npm curl openssl; do
  command -v "$command" >/dev/null || fail "Install $command first."
done
case "$WEB_PORT" in
  5173|5199) ;;
  *) fail "Use web port 5173 or 5199 (the Development CORS allowlist)." ;;
esac

mkdir -p "$STATE"
LOCK="$STATE/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  [ -s "$LOCK/pid" ] || fail "Another Debug launch is starting."
  read -r owner < "$LOCK/pid"
  if kill -0 "$owner" 2>/dev/null; then
    fail "Debug is already running (PID $owner). Stop it before starting another session."
  fi
  rm -f "$LOCK/pid"
  rmdir "$LOCK" && mkdir "$LOCK" || fail "Another Debug launch is starting."
fi
echo "$$" > "$LOCK/pid"
trap 'rm -f "$LOCK/pid"; rmdir "$LOCK"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

if ! docker info >/dev/null 2>&1; then
  if [ "$(uname -s)" = Darwin ]; then
    say "Starting Docker Desktop…"
    open -ga Docker || fail "Open Docker Desktop and try again."
  else
    fail "Start Docker and try again."
  fi
  for attempt in {1..60}; do
    docker info >/dev/null 2>&1 && break
    sleep 1
  done
  docker info >/dev/null 2>&1 || fail "Docker did not become ready. Check Docker Desktop and try again."
fi

if [ ! -x "$WEB/node_modules/.bin/vite" ]; then
  say "Installing web dependencies…"
  (cd "$WEB" && npm ci)
fi

command -v dotnet >/dev/null || fail "Install the .NET 10 SDK first: the API runs on this Mac (D-A129)."
say "Building the API from this checkout…"
dotnet build "$BACKEND/shahm/shahm.csproj" -c Debug -nologo -v quiet

if ! docker network inspect "$NETWORK" >/dev/null 2>&1; then
  docker network create "$NETWORK" >/dev/null
fi
if ! docker container inspect "$DB_CONTAINER" >/dev/null 2>&1; then
  say "Creating persistent local PostGIS storage…"
  docker run -d --platform linux/amd64 --name "$DB_CONTAINER" --network "$NETWORK" --network-alias postgres \
    --publish 127.0.0.1:55433:5432 --volume shahm-local-debug-postgis:/var/lib/postgresql \
    -e "POSTGRES_USER=$DB_USER" -e POSTGRES_HOST_AUTH_METHOD=trust postgis/postgis:18-3.6 >/dev/null
else
  case "$(docker inspect --format '{{.Config.Image}}' "$DB_CONTAINER")" in
    postgis/postgis:*) ;;
    *) fail "$DB_CONTAINER is not a PostGIS container. Check its Docker configuration." ;;
  esac
  if [ "$(docker inspect --format '{{.State.Running}}' "$DB_CONTAINER")" != true ]; then
    say "Starting the existing PostGIS container…"
    docker start "$DB_CONTAINER" >/dev/null
  fi
  network_format='{{with index .NetworkSettings.Networks "shahm-local-debug"}}yes{{end}}'
  if [ "$(docker inspect --format "$network_format" "$DB_CONTAINER")" != yes ]; then
    docker network connect --alias postgres "$NETWORK" "$DB_CONTAINER"
  fi
fi

for attempt in {1..60}; do
  docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d postgres >/dev/null && break
  sleep 1
done
docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d postgres >/dev/null || fail "PostGIS did not become ready."

# Keep the same keys across Debug runs, including the preview created during the
# transition to this launcher, so persisted idempotency fingerprints stay valid.
KEYS="$STATE/keys"
PREVIOUS_API=false
if docker container inspect "$API_CONTAINER" >/dev/null 2>&1; then
  case "$(docker inspect --format '{{index .Config.Labels "shahm"}}' "$API_CONTAINER")" in
    local-web-debug|codex-debug-r7) PREVIOUS_API=true ;;
    *) fail "$API_CONTAINER is not managed by this Debug launcher." ;;
  esac
fi
if [ ! -s "$KEYS" ]; then
  jwt_key=
  fingerprint_key=
  if [ "$PREVIOUS_API" = true ]; then
    api_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$API_CONTAINER")"
    jwt_key="$(printf '%s\n' "$api_env" | sed -n 's/^Auth__Jwt__SigningKey=//p')"
    fingerprint_key="$(printf '%s\n' "$api_env" | sed -n 's/^Auth__IdempotencyFingerprintKey=//p')"
    unset api_env
  fi
  (umask 077
   printf '%s\n%s\n' "${jwt_key:-$(openssl rand -base64 32)}" "${fingerprint_key:-$(openssl rand -base64 32)}" > "$KEYS")
fi
{
  IFS= read -r jwt_key
  IFS= read -r fingerprint_key
} < "$KEYS"

psql() { docker exec -i "$DB_CONTAINER" psql -X -U "$DB_USER" -v ON_ERROR_STOP=1 "$@"; }
if [ "$(psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" != 1 ]; then
  psql -d postgres -q -c "CREATE DATABASE $DB_NAME"
fi
say "Checking migrations in ${DB_NAME}…"
export LC_ALL=C
MIGRATIONS="$BACKEND/shahm/Platform/Persistence/Migrations"
for migration in "$MIGRATIONS"/[0-9]*_*.Designer.cs; do
  name="${migration##*/}"
  name="${name#*_}"
  sql="$MIGRATIONS/sql/${name%.Designer.cs}.idempotent.sql"
  [ -f "$sql" ] || fail "Reviewed SQL is missing for $name."
  psql -d "$DB_NAME" -q < "$sql"
done

# Point address lookup (D-A124) runs on the server. Locally it reuses the Maps Demo Key from the
# web app's git-ignored .env.local; a Maps__GeocodingApiKey in the environment wins. The value is
# passed by variable name, so it never appears on a command line or in this script's output.
maps_key="${Maps__GeocodingApiKey:-}"
if [ -z "$maps_key" ] && [ -f "$WEB/.env.local" ]; then
  maps_key="$(sed -n 's/^[[:space:]]*VITE_GOOGLE_MAPS_API_KEY[[:space:]]*=//p' "$WEB/.env.local" | tail -n 1 | tr -d "[:space:]\"'")"
fi
[ -n "$maps_key" ] || say "No Maps key: tapped points are kept without an address."

say "Starting the API on ${API_ORIGIN}…"
# Since D-A129 local development mode needs loopback-only listeners configured explicitly. A container published
# through Docker listens on all interfaces, so the API runs on this Mac: "localhost" binds 127.0.0.1 and ::1 only.
# --no-launch-profile keeps launchSettings.json from replacing the listener.
API_LOG="$STATE/api.log"
(
  export ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS="$API_ORIGIN"
  export LocalDevelopment__Enabled=true
  export ConnectionStrings__Shahm="Host=127.0.0.1;Port=55433;Username=$DB_USER;Database=$DB_NAME;GSS Encryption Mode=Disable"
  export Auth__Jwt__SigningKey="$jwt_key" Auth__IdempotencyFingerprintKey="$fingerprint_key"
  export Maps__GeocodingApiKey="$maps_key"
  exec dotnet run --project "$BACKEND/shahm/shahm.csproj" -c Debug --no-build --no-launch-profile
) > "$API_LOG" 2>&1 &
API_PID=$!
unset maps_key jwt_key fingerprint_key
trap 'kill "$API_PID" 2>/dev/null; rm -f "$LOCK/pid"; rmdir "$LOCK"' EXIT

for attempt in {1..60}; do
  if curl -fsS --max-time 2 "$API_ORIGIN/health/ready" >/dev/null 2>&1; then
    break
  fi
  kill -0 "$API_PID" 2>/dev/null || break
  sleep 1
done
if ! curl -fsS --max-time 2 "$API_ORIGIN/health/ready" >/dev/null; then
  tail -n 30 "$API_LOG" >&2
  fail "API or PostgreSQL startup failed. See the log above ($API_LOG)."
fi
if [ "$(psql -d "$DB_NAME" -Atc "SELECT EXISTS (SELECT 1 FROM auth.user_roles ur JOIN auth.roles r ON r.id=ur.role_id WHERE r.name='Admin')")" != t ]; then
  say "No local Admin yet. Bootstrap one from a second terminal:"
  say "ConnectionStrings__Shahm='Host=127.0.0.1;Port=55433;Username=$DB_USER;Database=$DB_NAME' dotnet run --project $BACKEND/shahm/shahm.csproj -c Debug --no-build --no-launch-profile -- bootstrap-admin --database $DB_NAME --username shahm_admin"
fi

say "API ready. Starting the web app…"
cd "$WEB"
VITE_SHAHM_API_BASE_URL="$API_ORIGIN" npm run dev -- --host localhost --port "$WEB_PORT" --strictPort &
WEB_PID=$!
trap 'kill "$WEB_PID" "$API_PID" 2>/dev/null; rm -f "$LOCK/pid"; rmdir "$LOCK"' EXIT
wait "$WEB_PID"
