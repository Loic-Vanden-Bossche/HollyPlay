using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

// Runs as the interactive gaming account only. The client never supplies paths or process IDs.
internal sealed class GameWindow
{
    private static readonly Dictionary<string,string[]> Executables = new()
    {
        ["284160"] = [@"Bin64\BeamNG.drive.x64.exe", "BeamNG.drive.exe"],
        ["1478500"] = ["Big Walk.exe"],
        ["4356080"] = ["Gnomium.exe"],
        ["730"] = [@"game\bin\win64\cs2.exe"],
        ["1085660"] = ["destiny2.exe"],
        ["2592160"] = [@"Dispatch\Binaries\Win64\Dispatch-Win64-Shipping.exe"],
        ["553850"] = [@"bin\helldivers2.exe"],
        ["220200"] = ["KSP_x64.exe"],
        ["3241660"] = ["REPO.exe"],
        ["4262460"] = ["ROB RUN.exe"],
        ["489830"] = ["SkyrimSE.exe","SkyrimSELauncher.exe"]
    };
    private readonly Dictionary<string,string> paths = new(StringComparer.OrdinalIgnoreCase);
    private readonly int session = Process.GetCurrentProcess().SessionId;
    private readonly SemaphoreSlim quitting = new(1);

    internal GameWindow(string directory)
    {
        if (!GameShortcuts.IsGamingSeat(Environment.UserName, session)) return;
        var inventory = Path.Combine(directory,"library.json");
        if (!File.Exists(inventory)) return;
        using var games = JsonDocument.Parse(File.ReadAllText(inventory));
        foreach (var item in games.RootElement.GetProperty("games").EnumerateArray())
        {
            var id = item.GetProperty("Id").ToString();
            if (!Executables.TryGetValue(id,out var names)) continue;
            foreach (var name in names)
                paths[Path.GetFullPath(Path.Combine(item.GetProperty("InstallDirectory").GetString()!, name))] = id;
        }
        var eaInventory = Path.Combine(directory, "ea-games.json");
        if (File.Exists(eaInventory))
        {
            using var ea = JsonDocument.Parse(File.ReadAllText(eaInventory));
            foreach (var item in ea.RootElement.EnumerateArray())
            {
                var id = item.GetProperty("Id").GetString();
                var path = item.GetProperty("Executable").GetString();
                if (id is null || !System.Text.RegularExpressions.Regex.IsMatch(id, @"\Aea[1-9][0-9]{0,15}\z") ||
                    path is null || !Path.IsPathFullyQualified(path) ||
                    !path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) continue;
                paths[Path.GetFullPath(path)] = id;
            }
        }
        paths[Path.Combine(directory,"LarpCity","bin","larp.exe")] = "larpcity";
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window,out int pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern bool IsIconic(nint window);
    [DllImport("user32.dll")] private static extern bool GetClientRect(nint window,out Rect bounds);
    [DllImport("user32.dll")] private static extern int MapWindowPoints(nint from,nint to,ref Rect rect,uint count);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] private static extern nint SetThreadDpiAwarenessContext(nint context);
    [DllImport("user32.dll")] private static extern bool IsHungAppWindow(nint window);

    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(nint window);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(nint window, int command);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(nint window);

    private static double[]? VisibleArea(nint window)
    {
        if (!IsWindowVisible(window) || IsIconic(window) || IsHungAppWindow(window)) return null;
        var old = SetThreadDpiAwarenessContext(-4);
        try
        {
            if (!GetClientRect(window,out var r) || r.Right < 320 || r.Bottom < 180) return null;
            MapWindowPoints(window,0,ref r,2);
            double w = GetSystemMetrics(0), h = GetSystemMetrics(1);
            if (w <= 0 || h <= 0 || Math.Min(w,r.Right)-Math.Max(0,r.Left)<320 ||
                Math.Min(h,r.Bottom)-Math.Max(0,r.Top)<180) return null;
            return [Math.Max(0,r.Left/w), Math.Max(0,r.Top/h),Math.Min(1,r.Right/w),Math.Min(1,r.Bottom/h)];
        }
        finally { if (old != 0) SetThreadDpiAwarenessContext(old); }
    }

    private record Match(string Id,string Instance,Process Process);
    private Match? Check(Process p)
    {
        try
        {
            if (p.SessionId == session && p.MainModule?.FileName is string path &&
                paths.TryGetValue(path,out var id))
                return new(id,$"{p.Id}-{p.StartTime.ToFileTimeUtc()}",p);
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception) {}
        return null;
    }

    private Match? Find(string? id, string? instance)
    {
        foreach (var path in paths)
        {
            if (id != null && id != path.Value) continue;
            Match? found = null;
            foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(path.Key)))
            {
                var game = Check(p);
                if (found == null && game != null && (id == null || id == game.Id) &&
                    (instance == null || game.Instance == instance)) found = game;
                else p.Dispose();
            }
            if (found != null) return found;
        }
        return null;
    }

    // Only the verified LarpCity top-level window on this interactive desktop.
    private static nint RecoverableWindow(Match? game)
    {
        if (game?.Id != "larpcity") return 0;
        try
        {
            var window = game.Process.MainWindowHandle;
            if (window == 0 || !IsWindowVisible(window) || !IsWindowEnabled(window) ||
                IsHungAppWindow(window) || game.Process.HasExited) return 0;
            GetWindowThreadProcessId(window, out var owner);
            if (owner != game.Process.Id) return 0;
            if (!IsIconic(window) && (window == GetForegroundWindow() || VisibleArea(window) == null)) return 0;
            return window;
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return 0;
        }
    }

    private readonly object focusLock = new();
    private long nextFocus;

    internal IResult Focus(string id, string instance)
    {
        if (id != "larpcity" || string.IsNullOrEmpty(instance)) return Results.BadRequest();
        lock (focusLock)
        {
            if (Environment.TickCount64 < nextFocus || GameDesktop.ProtectedInput()) return Results.Conflict();
            var game = Find(id, instance);
            using var process = game?.Process;
            var window = RecoverableWindow(game);
            if (window == 0 || GameDesktop.ProtectedInput()) return Results.Conflict();
            nextFocus = Environment.TickCount64 + 1500;
            if (IsIconic(window)) ShowWindowAsync(window, 9); // SW_RESTORE
            SetForegroundWindow(window);
            // Windows can decline activation. The client must poll Status again
            // and wait for fresh frames before it shows the stream or sends input.
            return Results.Ok(new { requested = true });
        }
    }

    internal IResult Status(string? id)
    {
        if (GameDesktop.ProtectedInput())
            return Results.Ok(new { protectedDesktop = true, area = (double[]?)null });
        if (id == "desktop")
            return Results.Ok(new { protectedDesktop = false, area = (double[]?)null });
        var window = GetForegroundWindow();
        GetWindowThreadProcessId(window,out var pid);
        if (pid > 0)
        {
            try
            {
                using var process = Process.GetProcessById(pid);
                if (Check(process) is { } game && (id == null || game.Id == id))
                    return Results.Ok(new {game.Id,game.Instance,area=VisibleArea(window)});
            }
            catch (ArgumentException) {} // Window closed during lookup.
        }
        var other = Find(id,null);
        using var background = other?.Process;
        if (other == null && id != null && id.StartsWith("ea", StringComparison.Ordinal) && paths.ContainsValue(id))
        {
            var clients = Process.GetProcessesByName("EADesktop");
            try
            {
                if (clients.Any(p => p.SessionId != session))
                    return Results.Ok(new { launchIssue = "ea-busy", area = (double[]?)null });
            }
            finally { foreach (var client in clients) client.Dispose(); }
        }
        return Results.Ok(new { id=other?.Id, instance=other?.Instance, area=(double[]?)null,
            canFocus = id == "larpcity" && RecoverableWindow(other) != 0 });
    }

    internal async Task<IResult> Quit(string id,string instance)
    {
        if (!await quitting.WaitAsync(0)) return Results.Conflict();
        try
        {
            using var process = Find(id,instance)?.Process;
            if (process == null) return Results.Conflict();
            process.CloseMainWindow();
            using var timeout = new CancellationTokenSource(5000);
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                if (!process.HasExited && Check(process)?.Instance == instance) process.Kill();
                if (!process.WaitForExit(3000)) return Results.StatusCode(503);
            }
            return Results.Ok(new {closed=true});
        }
        finally { quitting.Release(); }
    }
}
