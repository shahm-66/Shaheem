using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Platform.Persistence;

/// <summary>
/// The single scoped write context. Each module contributes its own
/// <see cref="IEntityTypeConfiguration{TEntity}"/> classes; a command passes this same context and
/// transaction to every module it touches. Identity-owned tables live in the <c>auth</c> schema.
/// </summary>
public sealed class ShahmDbContext(DbContextOptions<ShahmDbContext> options)
    : IdentityDbContext<ShahmUser, ShahmRole, Guid, IdentityUserClaim<Guid>, IdentityUserRole<Guid>,
        IdentityUserLogin<Guid>, IdentityRoleClaim<Guid>, IdentityUserToken<Guid>>(options)
{
    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        // Display-number sequences (Slice B §3). Their values are formatted only by OrderReferences.
        builder.HasSequence<long>("user_number_seq", "auth").StartsAt(1001);
        builder.HasSequence<long>("order_number_seq", "orders").StartsAt(10001);
        // Captain registration number (D-A120). Formatted only by CaptainNumbers.
        builder.HasSequence<long>("captain_number_seq", "accounts").StartsAt(1);
        builder.ApplyConfigurationsFromAssembly(typeof(ShahmDbContext).Assembly);
    }
}
