using System.Data.Common;
using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;

namespace Shahm.Platform.Observability;

/// <summary>
/// Counts order history events and audited refusals only once they are committed: rows saved inside a transaction are
/// held until it commits and dropped if it rolls back, so a failed or replayed command is never counted. Reads only the
/// event type and outcome of the new rows, never ids or payloads. One shared instance; state is kept per context.
/// </summary>
internal sealed class CommittedEventsInterceptor : ISaveChangesInterceptor, IDbTransactionInterceptor
{
    private readonly record struct Committed(bool IsOrderEvent, string Type, string Outcome);

    private sealed class State
    {
        public List<Committed> Saving = [];
        public List<Committed> AwaitingCommit = [];
    }

    private readonly ConditionalWeakTable<DbContext, State> _states = new();

    private void Capture(DbContext? context)
    {
        if (context is null) return;
        var state = _states.GetOrCreateValue(context);
        state.Saving = [.. context.ChangeTracker.Entries()
            .Where(e => e.State == EntityState.Added)
            .Select(e => e.Entity switch
            {
                OrderEvent o => new Committed(true, o.EventType, ""),
                AuditEvent a when a.Outcome != AuditTypes.Success => new Committed(false, a.EventType, a.Outcome),
                _ => (Committed?)null,
            })
            .OfType<Committed>()];
    }

    private void Saved(DbContext? context)
    {
        if (context is null || !_states.TryGetValue(context, out var state)) return;
        var batch = state.Saving;
        state.Saving = [];
        if (context.Database.CurrentTransaction is null) Record(batch);
        else state.AwaitingCommit.AddRange(batch);
    }

    private void Discard(DbContext? context, bool all)
    {
        if (context is null || !_states.TryGetValue(context, out var state)) return;
        state.Saving = [];
        if (all) state.AwaitingCommit = [];
    }

    private void OnCommitted(DbContext? context)
    {
        if (context is null || !_states.TryGetValue(context, out var state)) return;
        var batch = state.AwaitingCommit;
        state.AwaitingCommit = [];
        Record(batch);
    }

    private static void Record(List<Committed> batch)
    {
        foreach (var e in batch)
        {
            if (e.IsOrderEvent) ShahmTelemetry.OrderEvents.Add(1, new KeyValuePair<string, object?>("shahm.event", e.Type));
            else ShahmTelemetry.AuditRefusals.Add(1, new("shahm.audit_event", e.Type), new("shahm.outcome", e.Outcome));
        }
    }

    public InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Capture(eventData.Context);
        return result;
    }

    public ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        Capture(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        Saved(eventData.Context);
        return result;
    }

    public ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        Saved(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public void SaveChangesFailed(DbContextErrorEventData eventData) => Discard(eventData.Context, all: false);

    public Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        Discard(eventData.Context, all: false);
        return Task.CompletedTask;
    }

    public void TransactionCommitted(DbTransaction transaction, TransactionEndEventData eventData) => OnCommitted(eventData.Context);

    public Task TransactionCommittedAsync(DbTransaction transaction, TransactionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        OnCommitted(eventData.Context);
        return Task.CompletedTask;
    }

    public void TransactionRolledBack(DbTransaction transaction, TransactionEndEventData eventData) => Discard(eventData.Context, all: true);

    public Task TransactionRolledBackAsync(DbTransaction transaction, TransactionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        Discard(eventData.Context, all: true);
        return Task.CompletedTask;
    }

    public void TransactionFailed(DbTransaction transaction, TransactionErrorEventData eventData) => Discard(eventData.Context, all: true);

    public Task TransactionFailedAsync(DbTransaction transaction, TransactionErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        Discard(eventData.Context, all: true);
        return Task.CompletedTask;
    }
}
