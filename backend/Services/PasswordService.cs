using System.Security.Cryptography;

namespace Petryankin.Api.Services;

public static class PasswordService
{
    private const int Iterations = 310_000;
    private const int SaltLength = 16;
    private const int HashLength = 32;

    public static string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltLength);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, HashLength);
        return $"pbkdf2_sha256${Iterations}${ToLowerHex(salt)}${ToLowerHex(hash)}";
    }

    public static bool Verify(string password, string storedHash)
    {
        var parts = storedHash.Split('$');
        if (parts.Length != 4
            || parts[0] != "pbkdf2_sha256"
            || !int.TryParse(parts[1], out var iterations)
            || iterations is < 1 or > 2_000_000)
        {
            return false;
        }

        try
        {
            var salt = Convert.FromHexString(parts[2]);
            var expected = Convert.FromHexString(parts[3]);
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException)
        {
            return false;
        }
    }

    public static string CreateToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

    public static string HashToken(string token) =>
        ToLowerHex(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));

    private static string ToLowerHex(byte[] value) => Convert.ToHexString(value).ToLowerInvariant();
}
