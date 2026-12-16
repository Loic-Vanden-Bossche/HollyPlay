using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

var builder = WebApplication.CreateSlimBuilder(args);
builder.Configuration.AddJsonFile(Path.Combine(AppContext.BaseDirectory, "relay.json"), optional: false);
var settings = builder.Configuration;
var adminToken = settings["openstream-token"] ?? throw new InvalidOperationException("OpenStream token is required.");
var relayKey = Encoding.ASCII.GetBytes(settings["relay-key"] ?? throw new InvalidOperationException("Relay key is required."));
var portalOrigin = settings["portal-origin"] ?? throw new InvalidOperationException("Portal origin is required.");
var adminOrigin = settings["admin-origin"];
var sessionId = Guid.Parse(settings["session-id"] ?? throw new InvalidOperationException("Session ID is required."));
if (relayKey.Length != 64 || !relayKey.All(value => Uri.IsHexDigit((char)value)))
    throw new InvalidOperationException("The relay key must be 32 bytes encoded as hexadecimal.");

using var openStream = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
{
    BaseAddress = new Uri($"http://127.0.0.1:5000/api/sessions/{sessionId}/"),
    Timeout = TimeSpan.FromSeconds(10)
};
openStream.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Basic", adminToken);
using var change = new SemaphoreSlim(1);
RelayTransport.Configure(builder, "control");
var app = builder.Build();

app.Use(async (http, next) =>
{
    http.Response.Headers.CacheControl = "no-store";
    var key = http.Request.Headers["X-HollyGaming-Session-Key"].ToString();
    var requiredOrigin = http.Request.Path == "/api/moonlight/pair" ? adminOrigin : portalOrigin;
    if (key.Length != relayKey.Length ||
        !CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(key), relayKey) ||
        HttpMethods.IsPost(http.Request.Method) &&
        (requiredOrigin is null || http.Request.Headers.Origin != requiredOrigin))
    {
        http.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    try
    {
        await next(http);
    }
    catch (Exception error) when (error is HttpRequestException or JsonException or InvalidOperationException or TaskCanceledException)
    {
        app.Logger.LogWarning("OpenStream session request failed: {Message}", error.Message);
        http.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
    }
});

var profilePath = Path.Combine(AppContext.BaseDirectory, "Profiles", "active");
app.MapGet("/api/game-session", async (CancellationToken cancellation) =>
{
    var session = await ReadSessionAsync(cancellation);
    return Results.Ok(new {
        state = session.NormalizedState,
        clients = session.ClientsMoonlight + session.ClientsWebRtc,
        profile = File.Exists(profilePath) ? File.ReadAllText(profilePath) : "owner"
    });
});
app.MapPost("/api/game-session/start", (HttpContext http, CancellationToken cancellation) =>
    ChangeStateAsync("start", cancellation, http.Request.Headers["X-HollyPlay-Profile"].FirstOrDefault() ?? "owner"));
app.MapPost("/api/game-session/stop", (CancellationToken cancellation) => ChangeStateAsync("stop", cancellation));
// A fixed command only. The interactive worker neither accepts a command line nor runs elevated.
app.MapPost("/api/game-session/desktop", async (CancellationToken cancellation) =>
{
    var session = await ReadSessionAsync(cancellation);
    if (session.NormalizedState != "running" || session.RdpSessionId <= 0 ||
        session.ClientsMoonlight != 1 || session.ClientsWebRtc != 0) return Results.Conflict();
    var command = Path.Combine(AppContext.BaseDirectory, "Profiles", "desktop");
    File.WriteAllText(command + ".tmp", session.RdpSessionId.ToString());
    File.Move(command + ".tmp", command, true);
    return Results.Ok(new { requested = true });
});
app.MapPost("/api/moonlight/pair", PairMoonlightAsync);

using var monitorCancellation = new CancellationTokenSource();
var monitor = MonitorIdleSessionAsync(monitorCancellation.Token);
try
{
    await app.RunAsync();
}
finally
{
    await monitorCancellation.CancelAsync();
    await monitor;
}

async Task<OpenStreamSession> ReadSessionAsync(CancellationToken cancellation)
{
    var session = await openStream.GetFromJsonAsync<OpenStreamSession>("", cancellation);
    if (session is null || session.Id != sessionId || !session.Isolated || session.Local ||
        session.IsolatedEphemeral || string.IsNullOrWhiteSpace(session.State))
        throw new InvalidOperationException("The configured isolated session is unavailable.");
    return session;
}

async Task<IResult> PairMoonlightAsync(MoonlightPairing request, CancellationToken cancellation)
{
    if (request.Pin is not { Length: 4 } pin || !pin.All(char.IsAsciiDigit) ||
        request.Name?.Length > 80 || request.PairingId?.Length > 128)
        return Results.BadRequest(new { code = "invalid_request" });

    if ((await ReadSessionAsync(cancellation)).NormalizedState != "running")
        return Results.Conflict(new { code = "session_not_running" });

    var name = string.IsNullOrWhiteSpace(request.Name) ? "Moonlight" : request.Name.Trim();
    using var response = await openStream.PostAsJsonAsync(
        "pair", new { pin, name, request.PairingId }, cancellation);
    if (response.IsSuccessStatusCode)
        return Results.Ok(new { paired = true });

    using var error = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(cancellation));
    var code = error.RootElement.TryGetProperty("code", out var value) ? value.GetString() : null;
    if (code == "multiple_pending")
    {
        var devices = error.RootElement.GetProperty("pairings").EnumerateArray().Select(device => new
        {
            id = device.GetProperty("id").GetString(),
            name = device.TryGetProperty("name", out var label) ? label.GetString() : null,
            address = device.TryGetProperty("address", out var address) ? address.GetString() : null
        }).ToArray();
        return Results.Conflict(new { code, devices });
    }

    return code switch
    {
        "invalid_pin" => Results.BadRequest(new { code }),
        "no_pending_pairing" or "session_not_running" => Results.Conflict(new { code }),
        _ => Results.StatusCode(StatusCodes.Status503ServiceUnavailable)
    };
}

async Task<IResult> ChangeStateAsync(string action, CancellationToken cancellation, string profile = "owner")
{
    await change.WaitAsync(cancellation);
    try
    {
        if (profile != "owner" && (profile.Length != 32 || !profile.All(char.IsAsciiHexDigitLower)))
            return Results.BadRequest();
        var current = (await ReadSessionAsync(cancellation)).NormalizedState;
        if (action == "start" && current != "stopped" &&
            (File.Exists(profilePath) ? File.ReadAllText(profilePath) : "owner") != profile)
            return Results.Conflict();
        if (action == "start" && current is "running" or "starting" ||
            action == "stop" && current == "stopped")
            return Results.Ok(new { state = current });
        if (current is "starting" or "stopping")
            return Results.Conflict(new { state = current });

        if (action == "start")
        {
            File.WriteAllText(profilePath + ".tmp", profile);
            File.Move(profilePath + ".tmp", profilePath, true);
        }
        using var response = await openStream.PostAsync(action, null, cancellation);
        if (response.StatusCode == HttpStatusCode.Conflict)
            return Results.Conflict(new { state = (await ReadSessionAsync(cancellation)).NormalizedState });
        response.EnsureSuccessStatusCode();
        return Results.Ok(new { state = (await ReadSessionAsync(cancellation)).NormalizedState });
    }
    finally
    {
        change.Release();
    }
}

async Task MonitorIdleSessionAsync(CancellationToken cancellation)
{
    var idle = new SessionIdleTimer(TimeProvider.System);
    using var poll = new PeriodicTimer(TimeSpan.FromSeconds(2));
    try
    {
        while (await poll.WaitForNextTickAsync(cancellation))
        {
            try
            {
                var current = await ReadSessionAsync(cancellation);
                if (current.NormalizedState == "stopped" && File.Exists(profilePath) && await change.WaitAsync(0, cancellation))
                {
                    try {
                        if ((await ReadSessionAsync(cancellation)).NormalizedState == "stopped") File.Delete(profilePath);
                    } finally { change.Release(); }
                }
                if (!idle.IsExpired(current) ||
                    !await change.WaitAsync(0, cancellation))
                    continue;

                try
                {
                    // A client may have reconnected while the stop was pending.
                    if (!idle.IsExpired(await ReadSessionAsync(cancellation)))
                        continue;

                    using var response = await openStream.PostAsync("stop", null, cancellation);
                    response.EnsureSuccessStatusCode();
                    idle.Reset();
                    app.Logger.LogInformation("Closed the Windows game session after ten minutes without players.");
                }
                finally
                {
                    change.Release();
                }
            }
            catch (Exception error) when (!cancellation.IsCancellationRequested &&
                error is HttpRequestException or JsonException or InvalidOperationException or TaskCanceledException)
            {
                idle.Reset();
                app.Logger.LogWarning("Idle session monitoring paused: {Message}", error.Message);
            }
        }
    }
    catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
    {
        // The relay is shutting down.
    }
}

sealed record MoonlightPairing(string? Pin, string? Name, string? PairingId);
