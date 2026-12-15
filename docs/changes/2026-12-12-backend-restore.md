# 2026-12-12 — Backend restore and C# workspace

C# Dev Kit excluded the unit test project when NuGet reported NU1902 and NU1903 as errors. The ASP.NET Core packages, cryptography dependency and EF tooling now use the 10.0.16 servicing patch. Docker pins the corresponding official SDK and ASP.NET Core image digests. NuGet auditing and warnings-as-errors remain enabled.

The repository-owned `backend/Shahm.slnx` lists the API, integration tests and unit tests once each. VS Code selects it through the workspace's `dotnet.defaultSolution` setting. The generated local solution previously contained the API project twice.

The reviewed SQL scripts now use EF Core 10.0.16 in their migration-history rows. Comparing all six scripts with EF output showed that the history version was the only generated change. The OpenAPI contract test now includes the authenticated Captain wallet read. The merchant directory test uses a letter-only search tag to avoid phone matches, and the pricing history test gives its two copy operations distinct timestamps.

[Verification](../quality/VERIFICATION.md#2026-12-12--backend-restore-and-c-workspace).
