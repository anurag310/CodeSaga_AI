using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using CodeSage.Api.Domain;
using Microsoft.IdentityModel.Tokens;

namespace CodeSage.Api.Application;

public sealed class TokenService(IConfiguration configuration)
{
    public AuthResponse Create(AppUser user)
    {
        var expires = DateTime.UtcNow.AddHours(12);
        var key = Encoding.UTF8.GetBytes(configuration["Jwt:SigningKey"] ?? throw new InvalidOperationException("JWT signing key is not configured."));
        var token = new JwtSecurityToken(
            issuer: configuration["Jwt:Issuer"],
            audience: configuration["Jwt:Audience"],
            claims: [new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()), new Claim(ClaimTypes.Email, user.Email), new Claim(ClaimTypes.Name, user.Name), new Claim(ClaimTypes.Role, user.Role)],
            expires: expires,
            signingCredentials: new SigningCredentials(new SymmetricSecurityKey(key), SecurityAlgorithms.HmacSha256));
        return new AuthResponse(new JwtSecurityTokenHandler().WriteToken(token), expires, new UserDto(user.Id, user.Name, user.Email, user.Role));
    }
}
