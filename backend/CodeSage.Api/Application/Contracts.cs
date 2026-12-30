namespace CodeSage.Api.Application;

public sealed record AuthRequest(string Email, string Password, string? Name = null);
public sealed record AuthResponse(string AccessToken, DateTime ExpiresAt, UserDto User);
public sealed record UserDto(Guid Id, string Name, string Email, string Role);
public sealed record CreateRepositoryRequest(string Name, string? Url, string? Language, string? Framework);
public sealed record ChatRequest(string Message, string? ThreadId);
public sealed record ChatConversationRequest(string? Title);
public sealed record ArtifactRequest(string Kind, string? Title, string? Options);
public sealed record ArtifactUpdateRequest(string Content);
public sealed record InviteRequest(string Email, string Role);
public sealed record AnalyzeResult(Guid RepositoryId, string Status, string Summary, int FileCount, long SizeBytes, string Language, string Framework, string FolderStructure, string Architecture);
