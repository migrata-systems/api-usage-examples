using System.Security.Cryptography;
using System.Text;

namespace MigrataExample;

public static class Webhooks
{
    /// <summary>
    /// Checks X-MailMigrata-Signature: sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")),
    /// and refuses a timestamp more than 5 minutes from now.
    /// </summary>
    public static bool VerifySignature(byte[] body, string? timestamp, string? signature, string? secret, DateTimeOffset now)
    {
        if (string.IsNullOrEmpty(secret) || string.IsNullOrEmpty(timestamp) || string.IsNullOrEmpty(signature)) return false;
        if (!long.TryParse(timestamp, out var ts) || Math.Abs(now.ToUnixTimeSeconds() - ts) > 300) return false;

        var prefix = Encoding.UTF8.GetBytes(timestamp + ".");
        var message = new byte[prefix.Length + body.Length];
        prefix.CopyTo(message, 0);
        body.CopyTo(message, prefix.Length);
        var hash = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), message);
        var expected = "sha256=" + Convert.ToHexString(hash).ToLowerInvariant();
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes(signature));
    }
}
