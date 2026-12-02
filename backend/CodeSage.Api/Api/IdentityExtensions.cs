using System.Security.Claims;

namespace CodeSage.Api.Api;

public static class IdentityExtensions
{
    public static Guid UserId(this ClaimsPrincipal principal)
    {
        var value = principal.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(value, out var id) ? id : throw new UnauthorizedAccessException("A valid user identity is required.");
    }
}
