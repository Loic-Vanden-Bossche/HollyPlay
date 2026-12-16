using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.Server.Kestrel.Https;

using var key = RSA.Create(2048);
var request = new CertificateRequest("CN=synthetic", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
var now = DateTimeOffset.UtcNow;
using var client = request.CreateSelfSigned(now.AddMinutes(-1), now.AddMinutes(10));
var pins = new HashSet<string>();
var fingerprint = client.GetCertHashString(HashAlgorithmName.SHA256);
var options = new HttpsConnectionAdapterOptions();
RelayTransport.RequireClient(options, client, pins);
var validate = options.ClientCertificateValidation!;
if (options.ClientCertificateMode != ClientCertificateMode.RequireCertificate ||
    validate(client, null, SslPolicyErrors.None)) throw new Exception("Unlisted client");
pins.Add(fingerprint);
if (!validate(client, null, SslPolicyErrors.None) ||
    validate(client, null, SslPolicyErrors.RemoteCertificateChainErrors)) throw new Exception("Client chain");
pins.Remove(fingerprint);
if (validate(client, null, SslPolicyErrors.None)) throw new Exception("Retired client");
Console.WriteLine("PASS relay certificate policy");

var clock = new FakeClock();
var timer = new SessionIdleTimer(clock);
var session = new OpenStreamSession(Guid.NewGuid(), "running", true, false, false, 5, 10, 0, 0);
void Test(int seconds, OpenStreamSession current, bool expected)
{
    clock.Seconds = seconds;
    if (timer.IsExpired(current) != expected) throw new Exception("Idle timer at " + seconds);
}
Test(0, session, false);
Test(599, session, false);
Test(600, session, true);
Test(601, session with { ClientsMoonlight = 1 }, false);
Test(602, session, false);
Test(1202, session with { ClientsWebRtc = null }, false);
Test(1220, session, false);
Test(1820, session with { SunshinePid = 11 }, false);
Test(2420, session with { SunshinePid = 11 }, true);
Console.WriteLine("PASS session idle timer");

sealed class FakeClock : TimeProvider
{
    public long Seconds;
    public override long GetTimestamp() => Seconds * TimestampFrequency;
}
