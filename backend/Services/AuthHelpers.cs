using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Petryankin.Api.Data;

namespace Petryankin.Api.Services;

public static class AuthHelpers
{
    public static string? ReadBearerToken(HttpContext context)
    {
        var header = context.Request.Headers.Authorization.ToString();
        if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var token = header["Bearer ".Length..].Trim();
        return token.Length == 0 ? null : token;
    }

    public static async Task<(User? User, IResult? Error)> ResolveUser(HttpContext context, AppDbContext database)
    {
        var token = ReadBearerToken(context);
        if (token is null)
        {
            return (null, ApiResults.Error(401, "Требуется вход в аккаунт"));
        }

        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();
        var session = await database.AuthSessions.SingleOrDefaultAsync(
            candidate => candidate.TokenHash == hash);
        if (session is null)
        {
            return (null, ApiResults.Error(401, "Сессия недействительна"));
        }
        if (session.ExpiresAt <= DateTime.UtcNow)
        {
            database.AuthSessions.Remove(session);
            await database.SaveChangesAsync();
            return (null, ApiResults.Error(401, "Срок сессии истёк, войдите снова"));
        }

        var user = await database.Users.FindAsync(session.UserId);
        if (user is null)
        {
            database.AuthSessions.Remove(session);
            await database.SaveChangesAsync();
            return (null, ApiResults.Error(401, "Аккаунт не найден"));
        }

        return (user, null);
    }
}
