using System.Text;
using Microsoft.Extensions.Options;
using Npgsql;
using Shahm.Modules.Identity.Features.BootstrapAdmin;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Hosting;

namespace Shahm.Platform.Cli;

/// <summary>
/// Operator command: <c>bootstrap-admin --username &lt;name&gt; --database &lt;db&gt; [--password-stdin]</c>.
/// Runs against the configured database after migrations, never at server start. The password comes
/// from a hidden interactive prompt (entered twice) or, for unattended use, from standard input with
/// <c>--password-stdin</c>; never from an argument, configuration or log.
/// </summary>
public static class BootstrapAdminCommand
{
    public const string Name = "bootstrap-admin";

    /// <summary>The D-P53 rules, shown before the prompt and after a refusal. Never includes the entered value.</summary>
    private const string PasswordRules =
        "Password rules: 8-128 characters, with at least one A-Z, one a-z, one 0-9 and one underscore _ (U+005F). "
        + "No spaces or other characters, no common password, and not containing the username.";

    public static async Task<int> RunAsync(string[] args)
    {
        var options = ParseArgs(args);
        if (options is null)
        {
            Console.Error.WriteLine("Usage: bootstrap-admin --username <name> --database <database-name> [--password-stdin]");
            return 2;
        }

        // A generic host only reads DOTNET_ENVIRONMENT; resolve the environment the way the web host does
        // (ASPNETCORE_ENVIRONMENT first) so the operator command and the API agree on the same settings.
        var environmentName = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT")
            ?? Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT")
            ?? Environments.Production;
        var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { Args = [], EnvironmentName = environmentName });
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        builder.Services.AddShahmCore(builder.Configuration);
        builder.Services.AddSingleton<PasswordPolicy>();
        builder.Services.AddScoped<BootstrapAdminService>();
        using var host = builder.Build();

        var auth = host.Services.GetRequiredService<IOptions<AuthOptions>>().Value;
        var env = host.Services.GetRequiredService<IHostEnvironment>();
        // Same policy gate as the API: the password policy must be authorized for this environment.
        // The operator command listens on nothing, so the listener layer does not apply to it.
        var policyErrors = AuthOptionsValidator.PolicyErrors(auth, env, LocalDevelopment.IsActive(host.Services));
        if (policyErrors.Count > 0)
        {
            Console.Error.WriteLine($"Refused: the auth policy is not authorized for environment '{env.EnvironmentName}':");
            foreach (var error in policyErrors) Console.Error.WriteLine("  - " + error);
            return 3;
        }

        // Show and confirm the target database before writing anything.
        var target = new NpgsqlConnectionStringBuilder(builder.Configuration.GetConnectionString("Shahm"));
        Console.WriteLine($"Target: host={target.Host} port={target.Port} database={target.Database} user={target.Username} environment={env.EnvironmentName}");
        if (!string.Equals(target.Database, options.Value.Database, StringComparison.Ordinal))
        {
            Console.Error.WriteLine("Refused: --database does not match the configured connection's database.");
            return 4;
        }

        using var scope = host.Services.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<BootstrapAdminService>();
        var result = await service.RunAsync(options.Value.Username,
            _ => Task.FromResult(options.Value.PasswordFromStdin ? ReadStdin() : PromptHidden()), CancellationToken.None);

        switch (result.Status)
        {
            case BootstrapStatus.Created:
            case BootstrapStatus.AlreadyBootstrapped:
                Console.WriteLine(result.Status == BootstrapStatus.Created ? "Admin created." : "Admin already bootstrapped; nothing changed (password not modified).");
                Console.WriteLine($"Username: {result.Username}");
                Console.WriteLine("Role: Admin");
                Console.WriteLine($"Sign in: POST {LocalBaseUrl(builder.Configuration)}/api/v1/auth/login with clientType \"admin_web\" and the password you entered.");
                return 0;
            case BootstrapStatus.UsernameInvalid:
                Console.Error.WriteLine($"Username rejected: {string.Join(", ", result.Errors ?? [])} (4–30 ASCII letters, digits, '_' or '.').");
                return 5;
            case BootstrapStatus.PasswordRejected:
                Console.Error.WriteLine($"Password rejected by policy: {string.Join(", ", result.Errors ?? [])}.");
                Console.Error.WriteLine(PasswordRules);
                return 6;
            case BootstrapStatus.PasswordMissing:
                Console.Error.WriteLine("No password entered (or the two entries differed).");
                return 6;
            case BootstrapStatus.ConflictDifferentAdmin:
                Console.Error.WriteLine("Conflict: an Admin already exists with a different username. Bootstrap creates only the first Admin.");
                return 7;
            default:
                Console.Error.WriteLine("Conflict: that username belongs (or belonged) to another account and cannot be used.");
                return 7;
        }
    }

    private static string LocalBaseUrl(IConfiguration configuration) =>
        configuration["Urls"]?.Split(';')[0] ?? "http://localhost:5147";

    private static (string Username, string Database, bool PasswordFromStdin)? ParseArgs(string[] args)
    {
        string? username = null, database = null;
        var stdin = false;
        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--username" when i + 1 < args.Length: username = args[++i]; break;
                case "--database" when i + 1 < args.Length: database = args[++i]; break;
                case "--password-stdin": stdin = true; break;
                default: return null; // Unknown flags (including any attempt to pass a password) are refused.
            }
        }
        return username is null || database is null ? null : (username, database, stdin);
    }

    /// <summary>Reads one line as UTF-8 whatever the console code page is, so the policy checks what was sent.</summary>
    private static string? ReadStdin()
    {
        using var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
        return reader.ReadLine();
    }

    /// <summary>Shows the rules, then reads the password twice without echoing it.</summary>
    private static string? PromptHidden()
    {
        if (Console.IsInputRedirected) return null;
        Console.WriteLine(PasswordRules);
        var first = ReadMasked("New Admin password: ");
        var second = ReadMasked("Repeat the password: ");
        return first == second ? first : null;
    }

    private static string ReadMasked(string prompt)
    {
        Console.Write(prompt);
        var buffer = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter) break;
            if (key.Key == ConsoleKey.Backspace) { if (buffer.Length > 0) buffer.Length--; continue; }
            if (!char.IsControl(key.KeyChar)) buffer.Append(key.KeyChar);
        }
        Console.WriteLine();
        return buffer.ToString();
    }
}
