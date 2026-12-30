using CodeSage.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace CodeSage.Api.Infrastructure;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<Repository> Repositories => Set<Repository>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<ChatConversation> ChatConversations => Set<ChatConversation>();
    public DbSet<Artifact> Artifacts => Set<Artifact>();
    public DbSet<EndpointRecord> Endpoints => Set<EndpointRecord>();
    public DbSet<TableRecord> Tables => Set<TableRecord>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<TeamInvite> TeamInvites => Set<TeamInvite>();
    public DbSet<BillingSubscription> BillingSubscriptions => Set<BillingSubscription>();
    public DbSet<ExternalLogin> ExternalLogins => Set<ExternalLogin>();
    public DbSet<ExternalAuthTicket> ExternalAuthTickets => Set<ExternalAuthTicket>();
    public DbSet<GitHubConnection> GitHubConnections => Set<GitHubConnection>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<AppUser>().HasIndex(x => x.Email).IsUnique();
        model.Entity<AppUser>().HasIndex(x => x.StripeCustomerId).IsUnique().HasFilter("\"StripeCustomerId\" IS NOT NULL");
        model.Entity<AppUser>().HasMany(x => x.BillingSubscriptions).WithOne(x => x.Owner).HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<AppUser>().HasMany(x => x.Activities).WithOne(x => x.Owner).HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<AppUser>().HasMany(x => x.TeamInvites).WithOne(x => x.Owner).HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<AppUser>().HasMany(x => x.ExternalLogins).WithOne(x => x.Owner).HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<ExternalLogin>().HasIndex(x => new { x.Provider, x.ProviderUserId }).IsUnique();
        model.Entity<ExternalLogin>().HasIndex(x => new { x.OwnerId, x.Provider }).IsUnique();
        model.Entity<ExternalAuthTicket>().HasIndex(x => x.TicketHash).IsUnique();
        model.Entity<ExternalAuthTicket>().HasIndex(x => x.ExpiresAt);
        model.Entity<ExternalAuthTicket>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<GitHubConnection>().HasIndex(x => x.OwnerId).IsUnique();
        model.Entity<GitHubConnection>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<BillingSubscription>().HasIndex(x => x.StripeSubscriptionId).IsUnique();
        model.Entity<BillingSubscription>().HasIndex(x => new { x.OwnerId, x.Status });
        model.Entity<Repository>().HasIndex(x => new { x.OwnerId, x.Name });
        model.Entity<ChatMessage>().HasIndex(x => new { x.RepositoryId, x.ThreadId, x.CreatedAt });
        model.Entity<ChatConversation>().HasIndex(x => new { x.RepositoryId, x.UpdatedAt });
        model.Entity<ChatConversation>().HasIndex(x => new { x.RepositoryId, x.ThreadId }).IsUnique();
        model.Entity<ChatConversation>().HasOne(x => x.Repository).WithMany().HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Artifact>().HasIndex(x => new { x.RepositoryId, x.Kind, x.CreatedAt });
        model.Entity<Activity>().HasIndex(x => new { x.OwnerId, x.CreatedAt });
        model.Entity<Repository>().HasMany(x => x.Messages).WithOne(x => x.Repository).HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Repository>().HasMany(x => x.Artifacts).WithOne(x => x.Repository).HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Repository>().HasMany(x => x.Endpoints).WithOne(x => x.Repository).HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Repository>().HasMany(x => x.Tables).WithOne(x => x.Repository).HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<Repository>().HasMany(x => x.Activities).WithOne(x => x.Repository).HasForeignKey(x => x.RepositoryId).OnDelete(DeleteBehavior.SetNull);
    }
}
