using System.Text.RegularExpressions;

namespace Shahm.UnitTests;

/// <summary>
/// Module boundaries (docs/backend/ARCHITECTURE.md), checked on the source text so that fully
/// qualified names and raw SQL count too. A module reaches another one through its <c>Contracts</c>.
/// The exceptions below are the documented ones: extend them only with an architecture decision.
/// </summary>
public sealed partial class ModuleBoundaryTests
{
    private sealed record Source(string Path, string Module, string Layer, string Text);

    private sealed record Reference(Source From, string Module, string Layer);

    /// <summary>The one schema each module owns.</summary>
    private static readonly Dictionary<string, string> Schemas = new()
    {
        ["accounts"] = "Accounts", ["auth"] = "Identity", ["finance"] = "Finance", ["orders"] = "Orders",
        ["pricing"] = "Pricing", ["tracking"] = "Tracking", ["reference"] = "Catalogue",
    };

    /// <summary>Reads through the shared context that the architecture document allows.</summary>
    private static readonly HashSet<(string From, string To)> SharedReads =
        [("Accounts", "Catalogue"), ("Accounts", "Identity"), ("Pricing", "Catalogue")];

    private static readonly IReadOnlyList<Source> Sources = Load();

    private static IEnumerable<Reference> CrossModule() => Sources.SelectMany(CrossModule);

    private static IEnumerable<Reference> CrossModule(Source s) =>
        from m in ModuleName().Matches(s.Text)
        where m.Groups[1].Value != s.Module
        select new Reference(s, m.Groups[1].Value, m.Groups[2].Value);

    private static IEnumerable<Match> DirectIdentitySets(Source s) =>
        s.Module == "Identity" || SharedReads.Contains((s.Module, "Identity"))
            ? [] : IdentitySet().Matches(s.Text);

    /// <summary>Foreign keys name the other module's entity, and every endpoint reads the session.</summary>
    private static bool IsPlumbing(Reference r) =>
        (r.Layer == "Domain" && r.From.Path.EndsWith("Configuration.cs", StringComparison.Ordinal))
        || (r.Module == "Identity" && r.Layer == "Security");

    [Fact]
    public void The_scan_finds_the_modules() =>
        Assert.Equal(Schemas.Values.Order(), Sources.Select(s => s.Module).Distinct().Order());

    [Fact]
    public void Modules_reach_each_other_only_through_contracts() =>
        Assert.Empty(CrossModule()
            .Where(r => r.Layer != "Contracts" && !IsPlumbing(r) && !(r.Layer == "Domain" && SharedReads.Contains((r.From.Module, r.Module))))
            .Select(r => $"{r.From.Path} -> {r.Module}.{r.Layer}").Distinct());

    [Fact]
    public void Identity_sets_are_accessed_only_by_Identity_or_documented_readers() =>
        Assert.Empty(from s in Sources from m in DirectIdentitySets(s) select $"{s.Path}: {m.Value}");

    [Theory]
    [InlineData("Accounts.Domain.PhoneNumbers.Normalize(value)")]
    [InlineData("global::Shahm.Modules.Accounts.Domain.PhoneNumbers.Normalize(value)")]
    public void Scanner_detects_qualified_and_relative_module_references(string code)
    {
        var source = new Source("Orders/Domain/Example.cs", "Orders", "Domain", code);
        var reference = Assert.Single(CrossModule(source));
        Assert.Equal(("Accounts", "Domain"), (reference.Module, reference.Layer));
    }

    [Theory]
    [InlineData("db.Users")]
    [InlineData("context . Roles")]
    [InlineData("context.UserRoles")]
    public void Scanner_detects_Identity_sets_in_Pricing(string code)
    {
        var source = new Source("Pricing/Features/Example.cs", "Pricing", "Features", code);
        Assert.Single(DirectIdentitySets(source));
    }

    [Fact]
    public void Dependencies_outside_contracts_have_no_cycle()
    {
        var edges = CrossModule().Where(r => r.Layer != "Contracts" && !r.From.Path.EndsWith("Configuration.cs", StringComparison.Ordinal))
            .Select(r => (From: r.From.Module, To: r.Module)).Distinct().ToList();
        while (edges.RemoveAll(e => edges.All(next => next.From != e.To)) > 0) { }
        Assert.Empty(edges);
    }

    /// <summary>D-A116: other modules store Finance's commission terms; only Finance computes or rounds one.</summary>
    [Fact]
    public void Only_Finance_computes_a_commission() =>
        Assert.Empty(from s in Sources
                     where s.Module != "Finance"
                     from m in CommissionFormula().Matches(s.Text)
                     select $"{s.Path}: {m.Value}");

    /// <summary>
    /// Finance Slice 03A: in production code a wallet balance moves only in the ledger appender, which writes
    /// the matching entry. Source check only; raw SQL under the runtime role is a database matter.
    /// </summary>
    [Fact]
    public void Only_the_ledger_appender_moves_a_wallet_balance() =>
        Assert.Empty(from s in Sources
                     where s.Path is not ("Finance/Domain/Wallet.cs" or "Finance/Infrastructure/WalletLedgerAppender.cs")
                     from m in BalanceWrite().Matches(s.Text)
                     select $"{s.Path}: {m.Value}");

    [Theory]
    [InlineData("wallet.TryApplyLedgerDelta(-5, now)")]
    [InlineData("u.SetProperty(w => w.BalanceFils, 0)")]
    [InlineData("UPDATE finance.wallets SET balance_fils = 1")]
    public void Scanner_detects_wallet_balance_writes(string code) => Assert.Single(BalanceWrite().Matches(code));

    [Fact]
    public void Raw_sql_touches_only_the_modules_own_schema() =>
        Assert.Empty(from s in Sources
                     from m in SqlTable().Matches(s.Text)
                     where Schemas.TryGetValue(m.Groups[1].Value, out var owner) && owner != s.Module
                     select $"{s.Path}: {m.Value}");

    [Fact]
    public void Domain_does_not_know_the_database_the_web_or_outer_layers() =>
        Assert.Empty(from s in Sources
                     where s.Layer == "Domain"
                     from m in OuterLayer().Matches(s.Text)
                     // ASP.NET Identity's base entities are the one framework type in a Domain.
                     where !(s.Module == "Identity" && m.Value == "using Microsoft.AspNetCore.Identity")
                     select $"{s.Path}: {m.Value}");

    private static List<Source> Load()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Shahm.slnx"))) dir = dir.Parent;
        var root = Path.Combine(dir!.FullName, "shahm", "Modules");
        return [.. Directory.EnumerateFiles(root, "*.cs", SearchOption.AllDirectories).Select(file =>
        {
            var path = Path.GetRelativePath(root, file).Replace('\\', '/');
            var parts = path.Split('/');
            return new Source(path, parts[0], parts[1], File.ReadAllText(file));
        })];
    }

    [GeneratedRegex(@"\b(?:Shahm\.Modules\.)?(Accounts|Catalogue|Dispatch|Finance|Identity|Orders|Pricing|Tracking)\.(Contracts|Domain|Features|Infrastructure|Queries|Security)\b")]
    private static partial Regex ModuleName();

    [GeneratedRegex(@"\b\w+\s*\.\s*(?:Users|Roles|UserRoles)\b")]
    private static partial Regex IdentitySet();

    [GeneratedRegex(@"\bCommissionRules\b|\bFullRateBps\b|\bcommission_settings\b|\b10_?000\b")]
    private static partial Regex CommissionFormula();

    [GeneratedRegex(@"\bTryApplyLedgerDelta\s*\(|\bBalanceFils\s*=(?![=>])|SetProperty\s*\(\s*\w+\s*=>\s*\w+\.BalanceFils\b|\bbalance_fils\s*=(?!=)")]
    private static partial Regex BalanceWrite();

    [GeneratedRegex(@"\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-z]+)\.[a-z_]+")]
    private static partial Regex SqlTable();

    [GeneratedRegex(@"using (?:Microsoft\.EntityFrameworkCore|Microsoft\.AspNetCore|Npgsql|Shahm\.Platform\.(?:Persistence|Hosting)|Shahm\.Modules\.\w+\.(?:Infrastructure|Features))[\w.]*")]
    private static partial Regex OuterLayer();
}
