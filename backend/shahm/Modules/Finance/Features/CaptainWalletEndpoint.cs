using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Contracts;
using Shahm.Platform.Hosting;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Finance.Features;

public sealed record CaptainWalletDto(long BalanceFils, string BalanceFilsExact, IReadOnlyList<CaptainCommissionDebitDto> Debits);

public sealed record CaptainCommissionDebitDto(
    Guid Id, DateTimeOffset DebitedAt, decimal CommissionFils, string CommissionFilsExact,
    Guid? OrderId, string? MerchantName, string? DeliveryAreaName);

public static class CaptainWalletEndpoint
{
    internal sealed record WalletRow(long BalanceFils, Guid? EntryId, DateTimeOffset? DebitedAt,
        long? DeltaFils, Guid? OrderId);

    public static void Map(RouteGroupBuilder captain) =>
        captain.MapGet("/wallet", GetAsync).WithTags("Captain").WithName("GetOwnCaptainWallet")
            .WithSummary("The signed-in Captain's balance and seven-day commission debit history")
            .Produces<CaptainWalletDto>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden,
                ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, IOrderLabelReader orders, TimeProvider clock, CancellationToken ct)
    {
        var captainId = http.Current().UserId;
        var now = clock.GetUtcNow();
        var start = now.AddDays(-7);
        var debits = db.Set<WalletEntry>().AsNoTracking().Where(entry =>
            entry.EntryType == WalletEntryKinds.CommissionDebit && entry.CreatedAt >= start && entry.CreatedAt <= now);

        // A single statement reads the balance and ledger from the same database snapshot.
        var rows = await (from wallet in db.Set<Wallet>().AsNoTracking()
                          where wallet.CaptainUserId == captainId
                          join entry in debits on wallet.Id equals entry.WalletId into walletDebits
                          from entry in walletDebits.DefaultIfEmpty()
                          orderby entry.CreatedAt descending, entry.Id descending
                          select new WalletRow(wallet.BalanceFils, (Guid?)entry.Id,
                              (DateTimeOffset?)entry.CreatedAt, (long?)entry.DeltaFils, entry.OrderId)).ToListAsync(ct);

        // Orders owns these labels. They are fixed at order creation, so a second read cannot contradict the ledger.
        var labels = await orders.ReadAsync([.. rows.Select(row => row.OrderId).OfType<Guid>().Distinct()], ct);
        var walletDto = Project(rows, labels);
        return walletDto is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(walletDto);
    }

    internal static CaptainWalletDto? Project(IReadOnlyList<WalletRow> rows, IReadOnlyDictionary<Guid, OrderLabels> labels)
    {
        if (rows.Count == 0) return null;
        var balance = rows[0].BalanceFils;
        List<CaptainCommissionDebitDto> history = [];
        foreach (var row in rows)
        {
            if (row.EntryId is not Guid entryId) continue;
            var label = row.OrderId is Guid orderId ? labels.GetValueOrDefault(orderId) : null;
            // Widen before negating to preserve the magnitude of any stored bigint.
            var commission = -(decimal)row.DeltaFils!.Value;
            history.Add(new CaptainCommissionDebitDto(entryId, row.DebitedAt!.Value, commission,
                commission.ToString(CultureInfo.InvariantCulture), row.OrderId, label?.MerchantName, label?.DeliveryAreaName));
        }

        return new CaptainWalletDto(balance, balance.ToString(CultureInfo.InvariantCulture), history);
    }
}
