using System.Text.RegularExpressions;

namespace Shahm.IntegrationTests;

/// <summary>
/// Architecture boundaries of the modular monolith (audit 2026-12-14), checked on the source files, so it needs
/// no database. Endpoint classes are HTTP adapters: another module must not call into them for business rules,
/// order views or lookups. Shared logic lives in a non-endpoint class (for example <c>MerchantOrdering</c>,
/// <c>CaptainOrderViews</c>, <c>MerchantOrderViews</c>) or behind a <c>Contracts/</c> port. Reading another
/// module's entities through the shared <c>ShahmDbContext</c> stays allowed (docs/backend/ARCHITECTURE.md).
/// </summary>
public sealed class ArchitectureBoundaryTests
{
    /// <summary>A class name ending in Endpoint or Endpoints, followed by a member access.</summary>
    private static readonly Regex EndpointCall = new(@"\b([A-Z][A-Za-z0-9]*Endpoints?)\.[A-Z]", RegexOptions.Compiled);

    private static readonly Regex ClassDeclaration = new(@"\bclass\s+([A-Z][A-Za-z0-9]*Endpoints?)\b", RegexOptions.Compiled);

    [Fact]
    public void No_module_calls_another_modules_endpoint_class()
    {
        var modules = ModulesDirectory();
        var files = Directory.GetFiles(modules, "*.cs", SearchOption.AllDirectories)
            .Select(path => (Module: ModuleOf(modules, path), Path: path, Source: File.ReadAllText(path)))
            .ToList();
        Assert.True(files.Count > 50, $"Expected the module sources under {modules}.");

        // Which module declares each endpoint class.
        var owner = files
            .SelectMany(f => ClassDeclaration.Matches(f.Source).Select(m => (Class: m.Groups[1].Value, f.Module)))
            .GroupBy(x => x.Class)
            .ToDictionary(g => g.Key, g => g.First().Module);
        Assert.Contains("PricingEndpoints", owner.Keys);

        var crossings = files
            .SelectMany(f => EndpointCall.Matches(StripComments(f.Source))
                .Select(m => m.Groups[1].Value)
                .Where(cls => owner.TryGetValue(cls, out var declaredIn) && declaredIn != f.Module)
                .Select(cls => $"{Path.GetRelativePath(modules, f.Path)} → {cls}"))
            .Distinct()
            .ToList();

        Assert.True(crossings.Count == 0, "Endpoint classes called from another module:\n" + string.Join('\n', crossings));
    }

    /// <summary>Removes <c>//</c> and <c>///</c> comments, so a <c>see cref</c> to an endpoint class is not a call.</summary>
    private static string StripComments(string source) => Regex.Replace(source, @"//.*$", "", RegexOptions.Multiline);

    private static string ModuleOf(string modules, string path) =>
        Path.GetRelativePath(modules, path).Split(Path.DirectorySeparatorChar)[0];

    /// <summary>Finds <c>backend/shahm/Modules</c> by walking up from the test output folder.</summary>
    private static string ModulesDirectory()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "shahm", "Modules");
            if (Directory.Exists(candidate)) return candidate;
        }
        throw new DirectoryNotFoundException("backend/shahm/Modules was not found above " + AppContext.BaseDirectory);
    }
}
