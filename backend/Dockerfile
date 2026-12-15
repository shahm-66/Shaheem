# SHAHM API image (Staging). Build context: backend/ — e.g. from the repository root:
#   docker build --file backend/Dockerfile --tag shahm-api-staging:local backend
# No secret is passed at build time or stored in a layer: configuration (connection string, keys,
# team access digests, approvals) comes from the runtime environment. Without ASPNETCORE_ENVIRONMENT and
# a valid auth configuration the process refuses to start. Migrations and the first Admin are never
# applied by this image; they are separate operator steps.
#
# Base images pinned by tag and multi-arch digest (SDK 10.0.405, ASP.NET Core runtime 10.0.16).
# Bump both deliberately for security patches.

FROM mcr.microsoft.com/dotnet/sdk:10.0.405@sha256:aff8e56307cc2389d1b07d60a2d9512402361d445be6e24630e1edf89ae50bcd AS build
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
WORKDIR /src
COPY shahm/shahm.csproj shahm/
RUN dotnet restore shahm/shahm.csproj
COPY shahm/ shahm/
RUN dotnet publish shahm/shahm.csproj -c Release --no-restore -p:UseAppHost=false -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16@sha256:e4f02c02f087efd118ac2d279306df7ef2c686945dd9e42e53a5666564830cd7 AS final
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=10000 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
EXPOSE 10000
COPY --from=build /app/publish/ .
USER app
ENTRYPOINT ["dotnet", "shahm.dll"]
