using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.Server.Kestrel.Https;

// Both Windows listeners are private to the portal and local maintenance.
// Keep private keys in LocalMachine/My with per-service read permissions.
internal static class RelayTransport
{
    internal static void Configure(WebApplicationBuilder builder, string service)
    {
        var url = new Uri(builder.Configuration["urls"] ?? throw new InvalidOperationException("Missing relay URL"));
        if (url.Scheme != "https" || !IPAddress.TryParse(url.Host, out var address))
            throw new InvalidOperationException("A single HTTPS relay IP is required.");
        var pins = File.ReadAllLines(Path.Combine(AppContext.BaseDirectory, "relay-clients.txt"))
            .Select(s => s.Trim()).Where(s => s.Length > 0).ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (pins.Count == 0 || pins.Any(s => s.Length != 64 || !s.All(Uri.IsHexDigit)))
            throw new InvalidOperationException("Expected SHA-256 client certificate fingerprints.");
        using var store = new X509Store(StoreName.My, StoreLocation.LocalMachine);
        store.Open(OpenFlags.ReadOnly);
        var certificate = store.Certificates.Find(X509FindType.FindBySubjectDistinguishedName,
            "CN=" + service + ".hollyplay.internal", true)
            .OfType<X509Certificate2>().Where(c => c.HasPrivateKey)
            .OrderByDescending(c => c.NotAfter).FirstOrDefault()
            ?? throw new InvalidOperationException("No valid relay server certificate.");
        builder.WebHost.UseKestrelHttpsConfiguration();
        builder.WebHost.ConfigureKestrel(server =>
            server.Listen(address, url.Port, endpoint => endpoint.UseHttps(https =>
                RequireClient(https, certificate, pins))));
    }

    internal static void RequireClient(HttpsConnectionAdapterOptions https, X509Certificate2 server, HashSet<string> pins)
    {
        https.ServerCertificate = server;
        https.ClientCertificateMode = ClientCertificateMode.RequireCertificate;
        https.ClientCertificateValidation = (client, _, errors) =>
            errors == System.Net.Security.SslPolicyErrors.None &&
            pins.Contains(client.GetCertHashString(HashAlgorithmName.SHA256));
    }
}
