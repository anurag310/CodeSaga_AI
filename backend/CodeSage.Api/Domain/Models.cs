namespace CodeSage.Api.Domain;

public sealed class AppUser
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string Role { get; set; } = "Developer";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? StripeCustomerId { get; set; }
    public string? StripeSubscriptionId { get; set; }
    public string BillingPlanId { get; set; } = "starter";
    public string BillingStatus { get; set; } = "free-tier";
    public DateTime? BillingPeriodEnd { get; set; }
    public bool BillingCancelAtPeriodEnd { get; set; }
    public ICollection<Repository> Repositories { get; set; } = new List<Repository>();
    public ICollection<BillingSubscription> BillingSubscriptions { get; set; } = new List<BillingSubscription>();
    public ICollection<Activity> Activities { get; set; } = new List<Activity>();
    public ICollection<TeamInvite> TeamInvites { get; set; } = new List<TeamInvite>();
    public ICollection<ExternalLogin> ExternalLogins { get; set; } = new List<ExternalLogin>();
}

public sealed class ExternalLogin
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public AppUser? Owner { get; set; }
    public string Provider { get; set; } = "";
    public string ProviderUserId { get; set; } = "";
    public string Email { get; set; } = "";
    public string? ProtectedAccessToken { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class ExternalAuthTicket
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public string TicketHash { get; set; } = "";
    public string ReturnUrl { get; set; } = "/dashboard?github=connected";
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class GitHubConnection
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public string GitHubUserId { get; set; } = "";
    public string Login { get; set; } = "";
    public string Email { get; set; } = "";
    public string ProtectedAccessToken { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class BillingSubscription
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public AppUser? Owner { get; set; }
    public string StripeSubscriptionId { get; set; } = "";
    public string? StripeCustomerId { get; set; }
    public string PlanId { get; set; } = "starter";
    public string Status { get; set; } = "pending";
    public DateTime? PeriodStart { get; set; }
    public DateTime? PeriodEnd { get; set; }
    public bool CancelAtPeriodEnd { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class Repository
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public AppUser? Owner { get; set; }
    public string Name { get; set; } = "";
    public string SourceUrl { get; set; } = "";
    public string LocalPath { get; set; } = "";
    public string Language { get; set; } = "Unknown";
    public string Framework { get; set; } = "Unknown";
    public string Branch { get; set; } = "main";
    public string LastCommit { get; set; } = "Not connected";
    public int Contributors { get; set; } = 1;
    public long SizeBytes { get; set; }
    public int FileCount { get; set; }
    public int Health { get; set; } = 50;
    public string Status { get; set; } = "Connected";
    public string? AnalysisError { get; set; }
    public string Summary { get; set; } = "";
    public string ArchitectureJson { get; set; } = "{}";
    public string FolderTreeJson { get; set; } = "[]";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public ICollection<ChatMessage> Messages { get; set; } = new List<ChatMessage>();
    public ICollection<Artifact> Artifacts { get; set; } = new List<Artifact>();
    public ICollection<EndpointRecord> Endpoints { get; set; } = new List<EndpointRecord>();
    public ICollection<TableRecord> Tables { get; set; } = new List<TableRecord>();
    public ICollection<Activity> Activities { get; set; } = new List<Activity>();
}

public sealed class ChatMessage
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string ThreadId { get; set; } = "default";
    public string Role { get; set; } = "user";
    public string Content { get; set; } = "";
    public string SourcesJson { get; set; } = "[]";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class ChatConversation
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string ThreadId { get; set; } = "default";
    public string Title { get; set; } = "New conversation";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class Artifact
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string Kind { get; set; } = "documentation";
    public string Title { get; set; } = "";
    public string ContentJson { get; set; } = "{}";
    public string Status { get; set; } = "Generated";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class EndpointRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string Method { get; set; } = "GET";
    public string Route { get; set; } = "/";
    public string Controller { get; set; } = "";
    public string Description { get; set; } = "";
    public string ParametersJson { get; set; } = "[]";
    public string ResponseJson { get; set; } = "{}";
}

public sealed class TableRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string Name { get; set; } = "";
    public string ColumnsJson { get; set; } = "[]";
    public string RelationshipsJson { get; set; } = "[]";
}

public sealed class Activity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public AppUser? Owner { get; set; }
    public Guid? RepositoryId { get; set; }
    public Repository? Repository { get; set; }
    public string Kind { get; set; } = "info";
    public string Title { get; set; } = "";
    public string Detail { get; set; } = "";
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class TeamInvite
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public AppUser? Owner { get; set; }
    public string Email { get; set; } = "";
    public string Role { get; set; } = "Developer";
    public string Status { get; set; } = "Pending";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
