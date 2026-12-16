using System.Buffers.Binary;
using System.IO.Pipes;
using System.Net.WebSockets;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading.Channels;
using HIDMaestro;

if (args is ["install-driver"])
{
    using var driver = new HMContext(HMBackend.Usbip);
    driver.InstallDriver();
    Console.WriteLine($"USB driver available: {driver.IsDriverInstalled}");
    return driver.IsDriverInstalled ? 0 : 1;
}

if (args is ["controller-worker", var gameAccountSid])
{
    await RunWorkerAsync(gameAccountSid);
    return 0;
}

var builder = WebApplication.CreateSlimBuilder(args);
var origin = builder.Configuration["allowed-origin"]
    ?? throw new InvalidOperationException("--allowed-origin is required.");

RelayTransport.Configure(builder, "controller");
var app = builder.Build();
app.UseWebSockets();
using var shortcuts = GameShortcuts.Start();
using var desktop = shortcuts is null ? null : GameDesktop.Watch();
var games = new GameWindow(Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..")));
app.MapGet("/desktop-status", (HttpContext http) =>
    http.Request.Headers.Origin == origin && desktop != null
        ? Results.Ok(new { desktop.Handled, desktop.Showing }) : Results.StatusCode(403));
app.MapPost("/game-window", (HttpContext http, string? id) =>
{
    http.Response.Headers.CacheControl = "no-store";
    if (http.Request.Headers.Origin != origin) return Results.StatusCode(403);
    if (shortcuts?.Running != true) return Results.StatusCode(503);
    return games.Status(id);
});
app.MapPost("/game-window/focus", (HttpContext http, string id, string instance) =>
{
    if (http.Request.Headers.Origin != origin) return Results.StatusCode(403);
    if (shortcuts?.Running != true) return Results.StatusCode(503);
    return games.Focus(id, instance);
});
app.MapPost("/game-window/quit", async (HttpContext http, string id, string instance) =>
    http.Request.Headers.Origin == origin ? await games.Quit(id,instance) : Results.StatusCode(403));
using var connection = new SemaphoreSlim(1);
app.MapGet("/dualsense/socket", async (HttpContext http) =>
{
    if (!http.WebSockets.IsWebSocketRequest || http.Request.Headers.Origin != origin)
    {
        http.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    if (!connection.Wait(0))
    {
        http.Response.StatusCode = StatusCodes.Status409Conflict;
        return;
    }

    try
    {
        using var socket = await http.WebSockets.AcceptWebSocketAsync();
        await RelayAsync(socket, http.RequestAborted);
    }
    catch (Exception error) when (error is WebSocketException or OperationCanceledException)
    {
        app.Logger.LogDebug("DualSense connection ended: {Message}", error.Message);
    }
    catch (Exception error)
    {
        app.Logger.LogError(error, "DualSense relay failed");
    }
    finally
    {
        connection.Release();
    }
});
await app.RunAsync();
return 0;

static async Task RelayAsync(WebSocket socket, CancellationToken aborted)
{
    using var stop = CancellationTokenSource.CreateLinkedTokenSource(aborted);
    stop.CancelAfter(TimeSpan.FromSeconds(6));
    var input = new byte[64];
    await using var worker = new NamedPipeClientStream(".", ControllerWorker.PipeName, PipeDirection.InOut,
        PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
    await worker.ConnectAsync(stop.Token);
    var send = SendToBrowserAsync(worker, socket, stop.Token);
    var receive = SendToWorkerAsync(socket, worker, input, stop);
    await Task.WhenAny(send, receive);
    await stop.CancelAsync();
    await Task.WhenAll(send, receive);
}

static async Task SendToBrowserAsync(Stream worker, WebSocket socket, CancellationToken token)
{
    var packet = new byte[65];
    while (await worker.ReadAsync(packet.AsMemory(0, 1), token) == 1)
    {
        var length = packet[0] switch
        {
            0 => 1,
            1 => 24,
            2 => 65,
            3 => 3,
            _ => throw new InvalidDataException("Invalid DualSense feedback packet.")
        };
        await worker.ReadExactlyAsync(packet.AsMemory(1, length - 1), token);
        await socket.SendAsync(packet.AsMemory(0, length), WebSocketMessageType.Binary, true, token);
    }
}

static async Task SendToWorkerAsync(WebSocket socket, Stream worker, byte[] input,
    CancellationTokenSource stop)
{
    while (await ReadControllerAsync(socket, input, stop.Token))
    {
        stop.CancelAfter(TimeSpan.FromSeconds(3));
        await worker.WriteAsync(input, stop.Token);
    }
}

static async Task<bool> ReadControllerAsync(WebSocket socket, byte[] input, CancellationToken token)
{
    var count = 0;
    while (count < input.Length)
    {
        var result = await socket.ReceiveAsync(input.AsMemory(count), token);
        if (result.MessageType != WebSocketMessageType.Binary || result.Count == 0)
            return false;
        count += result.Count;
        if (result.EndOfMessage)
            return count == input.Length && input[0] == 1;
    }
    return false;
}

static async Task RunWorkerAsync(string gameAccountSid)
{
    using var hid = new HMContext(HMBackend.Usbip);
    hid.LoadDefaultProfiles();
    var profile = hid.GetProfile("dualsense-composite")
        ?? throw new InvalidOperationException("The HIDMaestro DualSense audio profile is missing.");
    var pipeSecurity = new PipeSecurity();
    pipeSecurity.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
        PipeAccessRights.FullControl, AccessControlType.Allow));
    pipeSecurity.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(gameAccountSid),
        PipeAccessRights.ReadWrite | PipeAccessRights.Synchronize, AccessControlType.Allow));
    await using var pipe = NamedPipeServerStreamAcl.Create(ControllerWorker.PipeName, PipeDirection.InOut, 1,
        PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 4096, 4096, pipeSecurity);
    while (true)
    {
        await pipe.WaitForConnectionAsync();
        try
        {
            await RunControllerAsync(pipe, hid, profile);
        }
        catch (Exception error) when (error is IOException or OperationCanceledException)
        {
            // A client exit or input timeout releases the virtual controller.
        }
        catch (Exception error)
        {
            await File.AppendAllTextAsync(Path.Combine(AppContext.BaseDirectory, "worker-errors.log"),
                $"{DateTimeOffset.UtcNow:O} {error}{Environment.NewLine}");
        }
        finally
        {
            pipe.Disconnect();
        }
    }
}

static async Task RunControllerAsync(Stream pipe, HMContext hid, HMProfile profile)
{
    using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(6));
    var input = new byte[64];
    await pipe.ReadExactlyAsync(input, stop.Token);
    if (input[0] != 1)
        return;

    using var controller = hid.CreateController(profile, "hollygaming-browser");
    var audio = controller.UsbAudio?.Output
        ?? throw new InvalidOperationException("The virtual controller has no USB audio output.");
    var output = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(6)
    {
        FullMode = BoundedChannelFullMode.DropOldest,
        SingleReader = true
    });
    var feedback = new Feedback(output.Writer);
    controller.OutputReceived += feedback.ReceiveHidOutput;
    audio.FramesReceived += feedback.ReceiveHaptics;
    controller.SubmitRawReport(input);
    try
    {
        await pipe.WriteAsync(new byte[] { 0 }, stop.Token);
        var send = WriteFeedbackAsync(pipe, output.Reader, stop.Token);
        var receive = ReadInputsAsync(pipe, controller, feedback, input, stop);
        await Task.WhenAny(send, receive);
        await stop.CancelAsync();
        await Task.WhenAll(send, receive);
    }
    finally
    {
        controller.OutputReceived -= feedback.ReceiveHidOutput;
        audio.FramesReceived -= feedback.ReceiveHaptics;
    }
}

static async Task WriteFeedbackAsync(Stream pipe, ChannelReader<byte[]> output, CancellationToken token)
{
    await foreach (var packet in output.ReadAllAsync(token))
        await pipe.WriteAsync(packet, token);
}

static async Task ReadInputsAsync(Stream pipe, HMController controller, Feedback feedback, byte[] input,
    CancellationTokenSource stop)
{
    var refresh = Environment.TickCount64;
    while (true)
    {
        await pipe.ReadExactlyAsync(input, stop.Token);
        if (input[0] != 1)
            return;
        stop.CancelAfter(TimeSpan.FromSeconds(3));
        controller.SubmitRawReport(input);
        if (Environment.TickCount64 - refresh >= 500)
        {
            feedback.RefreshHidOutput();
            refresh = Environment.TickCount64;
        }
    }
}

static class ControllerWorker
{
    public const string PipeName = "HollyGaming-DualSense-Controller-v1";
}

sealed class Feedback(ChannelWriter<byte[]> output)
{
    private readonly object hidOutputLock = new();
    private byte[]? triggers;
    private byte[]? rumble;
    private const int UsbFrameBytes = 8; // 48 kHz, four channels, signed 16-bit
    private const int BluetoothFrames = 32;
    private const int Decimation = 16;
    private byte[] block = new byte[1 + BluetoothFrames * 2];
    private int frames, offset, leftSum, rightSum;
    private double leftFiltered, rightFiltered;

    public void ReceiveHidOutput(HMController _, HMOutputPacket report)
    {
        var data = report.Data.Span;
        if (report.Source != HMOutputSource.HidOutput || report.ReportId != 2 || data.Length < 32)
            return;

        lock (hidOutputLock)
        {
            // The USB payload excludes report ID 0x02. Bits 0–1 enable compatible rumble.
            if ((data[0] & 0x03) == 0x03 && (rumble is null || rumble[1] != data[2] || rumble[2] != data[3]))
            {
                rumble = [3, data[2], data[3]];
                output.TryWrite(rumble);
            }

            var flags = data[0] & 0x0C;
            if (flags == 0)
                return;

            var packet = triggers is null ? new byte[24] : (byte[])triggers.Clone();
            packet[0] = 1;
            packet[1] |= (byte)flags;
            if ((flags & 4) != 0)
                data.Slice(10, 11).CopyTo(packet.AsSpan(2));
            if ((flags & 8) != 0)
                data.Slice(21, 11).CopyTo(packet.AsSpan(13));
            triggers = packet;
            output.TryWrite(packet);
        }
    }

    public void RefreshHidOutput()
    {
        lock (hidOutputLock)
        {
            if (triggers is not null)
                output.TryWrite(triggers);
            if (rumble is not null)
                output.TryWrite(rumble);
        }
    }

    public void ReceiveHaptics(HMAudioOutput _, ReadOnlyMemory<byte> pcm)
    {
        var data = pcm.Span;
        for (var index = 0; index + UsbFrameBytes <= data.Length; index += UsbFrameBytes)
        {
            var frame = data.Slice(index, UsbFrameBytes);
            // Low-pass the two actuator channels before reducing the sample rate.
            leftFiltered += 0.075 * (BinaryPrimitives.ReadInt16LittleEndian(frame[4..]) - leftFiltered);
            rightFiltered += 0.075 * (BinaryPrimitives.ReadInt16LittleEndian(frame[6..]) - rightFiltered);
            leftSum += (int)leftFiltered;
            rightSum += (int)rightFiltered;
            if (++frames != Decimation)
                continue;

            var scale = Decimation * 256;
            block[1 + offset++] = unchecked((byte)Math.Clamp(leftSum / scale, -128, 127));
            block[1 + offset++] = unchecked((byte)Math.Clamp(rightSum / scale, -128, 127));
            frames = leftSum = rightSum = 0;
            if (offset != block.Length - 1)
                continue;

            block[0] = 2;
            output.TryWrite(block);
            block = new byte[block.Length];
            offset = 0;
        }
    }
}
