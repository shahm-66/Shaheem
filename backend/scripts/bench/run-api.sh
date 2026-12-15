#!/usr/bin/env bash
# Benchmark launcher (stabilization 2026-12-15; docs/backend/OPERATIONS.md §Benchmarks). Starts a Release build of the
# API ($1 = its output folder) on 127.0.0.1:$2 against database $3 of a DISPOSABLE PostgreSQL on 127.0.0.1:${BENCH_PG_PORT}.
# Testing environment: no user secrets, no Google key. Keys are random per run and never printed.
set -euo pipefail
DIR=$1; PORT=$2; DB=$3; LOG=${4:-Warning}; PGPORT=${BENCH_PG_PORT:?set BENCH_PG_PORT to the disposable container port}
case "$DB:$PGPORT" in *shahm_debug*|*:55433) echo "Refusing the Debug database." >&2; exit 2;; esac
export ASPNETCORE_ENVIRONMENT=Testing ASPNETCORE_URLS="http://127.0.0.1:$PORT" DOTNET_CLI_TELEMETRY_OPTOUT=1
export ConnectionStrings__Shahm="Host=127.0.0.1;Port=$PGPORT;Username=postgres;Database=$DB"
export Auth__PolicyProfile=local-test Auth__Jwt__Issuer=shahm-api Auth__Jwt__Audience=shahm-clients
export Auth__Jwt__SigningKey=$(openssl rand -base64 32) Auth__IdempotencyFingerprintKey=$(openssl rand -base64 32)
export Auth__Session__Mode=fixed Auth__Session__LifetimeDays=30 Auth__Password__MinCodePoints=8 Auth__Password__MaxCodePoints=128
export Auth__Lockout__MaxFailedAttempts=5 Auth__Lockout__LockoutMinutes=15 Auth__RateLimits__WindowSeconds=60
export Auth__RateLimits__LoginPerIpPermits=10000 Auth__RateLimits__LoginPerUsernamePermits=10000 Auth__RateLimits__RefreshPerIpPermits=10000
export Auth__RateLimits__RegistrationPerIpPermits=10000 Auth__RateLimits__RegistrationStatusPerIpPermits=10000
export Auth__Browser__AllowedOrigins__0=http://localhost:5173 Maps__GeocodingApiKey= Logging__LogLevel__Default=Warning
exec env "Logging__LogLevel__Microsoft.EntityFrameworkCore.Database.Command=$LOG" dotnet "$DIR/shahm.dll"
