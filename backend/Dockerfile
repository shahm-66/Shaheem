# SHAHM API image (Staging). Build context: backend/ — e.g. from the repository root:
#   docker build --file backend/Dockerfile --tag shahm-api-staging:local backend
# No secret is passed at build time or stored in a layer: configuration (connection string, keys,
# team access digests, approvals) comes from the runtime environment. Without ASPNETCORE_ENVIRONMENT and
# a valid auth configuration the process refuses to start. Migrations and the first Admin are never
# applied by this image; they are separate operator steps.
#
# Base images pinned by tag and multi-arch digest (verified 2026-12-15: SDK 10.0.405, ASP.NET Core
# runtime 10.0.16, the .NET 10 security release of 2026-12-08; runtimes up to 10.0.15 are covered by
# CVE-2026-128145 / CVE-2026-133289 / CVE-2026-136581). The app's ASP.NET packages roll forward to it.
# Bump both deliberately for security patches.

FROM mcr.microsoft.com/dotnet/sdk:10.0.405@sha256:90e7fd8e883c907d946b623372587fbca8c4f89e10823881f38409610c907fde AS build
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
WORKDIR /src
COPY shahm/shahm.csproj shahm/
RUN dotnet restore shahm/shahm.csproj
COPY shahm/ shahm/
RUN dotnet publish shahm/shahm.csproj -c Release --no-restore -p:UseAppHost=false -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16@sha256:db6fcdd710c211641d62440426fc18c60a374901a3d50a9861efb033d09dfd5c AS final
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=10000 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
EXPOSE 10000
COPY --from=build /app/publish/ .
USER app
ENTRYPOINT ["dotnet", "shahm.dll"]
