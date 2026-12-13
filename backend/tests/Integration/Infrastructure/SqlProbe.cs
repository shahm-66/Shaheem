using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>
/// Records the SQL that the application runs against one test database: the text of each statement and the
/// reads made from its result. It listens to EF Core's own diagnostics, so the application needs no change. Other
/// test databases in the same process are ignored. Dispose it to stop recording.
/// </summary>
public sealed class SqlProbe : IObserver<DiagnosticListener>, IObserver<KeyValuePair<string, object?>>, IDisposable
{
    /// <summary>One executed statement.</summary>
    public sealed record Statement(Guid CommandId, string Text)
    {
        /// <summary>Read calls on the result: one per row, plus one when the application read to the end.</summary>
        public int Reads { get; set; }
    }

    private readonly string _database;
    private readonly List<IDisposable> _subscriptions = [];
    private readonly List<Statement> _statements = [];
    private readonly Lock _gate = new();

    /// <summary>Starts recording statements sent to <paramref name="factory"/>'s database.</summary>
    public SqlProbe(ShahmApiFactory factory)
    {
        _database = factory.DatabaseName;
        _subscriptions.Add(DiagnosticListener.AllListeners.Subscribe(this));
    }

    /// <summary>
    /// Runs after each statement has executed and before the application sends its next one, so a test can
    /// change the data exactly between two statements of one request.
    /// </summary>
    public Action<string>? AfterStatement { get; set; }

    /// <summary>Returns what was recorded so far and starts again from empty.</summary>
    public IReadOnlyList<Statement> Take()
    {
        lock (_gate)
        {
            Statement[] taken = [.. _statements];
            _statements.Clear();
            return taken;
        }
    }

    void IObserver<DiagnosticListener>.OnNext(DiagnosticListener listener)
    {
        if (listener.Name == DbLoggerCategory.Name) _subscriptions.Add(listener.Subscribe(this));
    }

    void IObserver<KeyValuePair<string, object?>>.OnNext(KeyValuePair<string, object?> e)
    {
        if (e.Value is CommandExecutedEventData executed && executed.Connection.Database == _database)
        {
            lock (_gate) _statements.Add(new Statement(executed.CommandId, executed.Command.CommandText));
            AfterStatement?.Invoke(executed.Command.CommandText);
        }
        else if (e.Value is DataReaderDisposingEventData reader && reader.Command.Connection?.Database == _database)
        {
            lock (_gate)
                if (_statements.Find(s => s.CommandId == reader.CommandId) is { } statement) statement.Reads = reader.ReadCount;
        }
    }

    void IObserver<DiagnosticListener>.OnCompleted() { }
    void IObserver<DiagnosticListener>.OnError(Exception error) { }
    void IObserver<KeyValuePair<string, object?>>.OnCompleted() { }
    void IObserver<KeyValuePair<string, object?>>.OnError(Exception error) { }

    /// <inheritdoc />
    public void Dispose() => _subscriptions.ForEach(s => s.Dispose());
}
