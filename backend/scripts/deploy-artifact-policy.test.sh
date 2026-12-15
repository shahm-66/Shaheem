#!/usr/bin/env bash
# Deployment artifact policy (D-A128): only Release artifacts are deployable, and a Debug artifact never serves a hosted
# environment. Checks:
#   1. Repository policy: the one deployable image (backend/Dockerfile) publishes -c Release; the only Debug image
#      (backend/scripts/Dockerfile.debug) is used by debug-web.sh alone and published on 127.0.0.1 only; no deployment
#      configuration (render.yaml, fly.toml, compose files, workflows) names the Debug image.
#   2. The deploy image itself: built from backend/Dockerfile, it reports "Build Release" and refuses real orders on the
#      build layer; started with the local opt-ins it refuses to start, whatever the environment.
# The image is built under a temporary tag and removed afterwards. No database is needed (it only starts the API).
#
#   backend/scripts/deploy-artifact-policy.test.sh
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BACKEND="$ROOT/backend"
TAG="shahm-deploy-policy-check:$(date +%s)"
LABEL="shahm-policy-check=$$"
cleanup() {
  docker ps -aq --filter "label=$LABEL" | xargs docker rm -f >/dev/null 2>&1 || true
  docker rmi -f "$TAG" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail=0
check() { if eval "$2"; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

# 1. Repository policy.
check "backend/Dockerfile publishes a Release build" \
  "grep -Eq 'dotnet publish .* -c Release' '$BACKEND/Dockerfile' && ! grep -Eqi -- '-c Debug|Configuration=Debug' '$BACKEND/Dockerfile'"
debug_images=$(cd "$ROOT" && find . \( -path ./shahem -o -path '*/node_modules' -o -path ./.git \) -prune -o -name 'Dockerfile*' -print \
  | xargs grep -lE -- '-c Debug|Configuration=Debug' 2>/dev/null | sort | tr '\n' ' ' || true)
check "the only Debug image is backend/scripts/Dockerfile.debug ($debug_images)" "[ '$debug_images' = './backend/scripts/Dockerfile.debug ' ]"
users=$(cd "$ROOT" && grep -rl 'Dockerfile.debug' --exclude-dir=node_modules --exclude-dir=shahem --exclude-dir=bin --exclude-dir=obj \
  --exclude-dir=.git --exclude-dir=.dart_tool --exclude-dir=build --exclude='*.md' --exclude='deploy-artifact-policy.test.sh' . 2>/dev/null \
  | sort | tr '\n' ' ' || true)
check "Dockerfile.debug is used only by backend/scripts/debug-web.sh ($users)" "[ '$users' = './backend/scripts/debug-web.sh ' ]"
check "debug-web.sh publishes the Debug API on 127.0.0.1 only" \
  "grep -q -- '--publish 127.0.0.1:5149:10000' '$BACKEND/scripts/debug-web.sh' && ! grep -Eq -- '--publish [0-9]+:|-p [0-9]+:|--publish 0\\.0\\.0\\.0' '$BACKEND/scripts/debug-web.sh'"
deploy_configs=$(cd "$ROOT" && find . \( -path ./shahem -o -path '*/node_modules' \) -prune -o \( -name render.yaml -o -name fly.toml \
  -o -name 'docker-compose*.yml' -o -name Procfile -o -name app.yaml \) -print | tr '\n' ' ' || true)
check "no deployment configuration names the Debug image (${deploy_configs:-none present})" \
  "! (cd '$ROOT' && grep -rl 'Dockerfile.debug' $deploy_configs .github 2>/dev/null | grep -q .)"

# 2. The deploy image.
docker build --quiet --file "$BACKEND/Dockerfile" --tag "$TAG" "$BACKEND" > /dev/null
image_run() { # name environment extra-env... -> runs the image briefly, prints its log
  local name=$1 env=$2; shift 2
  docker run -d --name "$name" --label "$LABEL" -e ASPNETCORE_ENVIRONMENT="$env" \
    -e ConnectionStrings__Shahm="Host=127.0.0.1;Port=1;Database=none" \
    -e Auth__Jwt__Issuer=shahm-api -e Auth__Jwt__Audience=shahm-clients \
    -e Auth__Jwt__SigningKey="$(openssl rand -base64 32)" -e Auth__IdempotencyFingerprintKey="$(openssl rand -base64 32)" \
    -e Auth__PolicyProfile=policy-check-profile -e Auth__Approvals__SessionPolicyDecision=policy-check-reference \
    -e Auth__Approvals__PasswordPolicyDecision=D-P53 -e Auth__Session__Mode=fixed -e Auth__Session__LifetimeDays=30 \
    -e Auth__Password__MinCodePoints=8 -e Auth__Password__MaxCodePoints=128 -e Auth__Browser__AllowedOrigins__0=https://admin.example \
    -e TeamAccess__Members__0__Name=policy-check -e TeamAccess__Members__0__TokenSha256="$(openssl rand -hex 32)" \
    -e Logging__LogLevel__Default=Information "$@" "$TAG" > /dev/null
  sleep 8
  docker logs "$name" 2>&1
}
prod=$(image_run shahm-policy-prod Production)
check "deploy image reports a Release build" "grep -q 'Build Release; environment Production' <<< \"\$prod\""
check "deploy image refuses real orders on the build layer" "grep -q 'Order operations: refused on this host (release_build' <<< \"\$prod\""
for env in Development Testing Staging Production; do
  out=$(image_run "shahm-policy-optin-$env" "$env" -e LocalDevelopment__Enabled=true -e LocalSynthetic__Enabled=true)
  check "deploy image with local opt-ins in $env refuses to start" \
    "grep -q 'Refusing to start with an unsafe hosted configuration' <<< \"\$out\" && [ \"\$(docker inspect -f '{{.State.Running}}' shahm-policy-optin-$env)\" = false ]"
done

[ "$fail" = 0 ] && echo "RESULT: PASS" || { echo "RESULT: FAIL"; exit 1; }
