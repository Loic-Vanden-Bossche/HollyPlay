using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal sealed class GameDesktop : IDisposable
{
    private readonly string command;
    private readonly string session;
    private readonly Timer timer;
    private long observed;
    public long Handled { get; private set; }
    public bool Showing { get; private set; }

    private GameDesktop(string path, int id)
    {
        command = path;
        session = id.ToString();
        observed = File.GetLastWriteTimeUtc(path).Ticks;
        timer = new Timer(Check, null, 250, 250);
    }

    public static GameDesktop? Watch()
    {
        using var current = Process.GetCurrentProcess();
        if (!GameShortcuts.IsGamingSeat(Environment.UserName, current.SessionId)) return null;
        var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            "HollyGaming", "SessionControl", "Profiles", "desktop");
        return new GameDesktop(path, current.SessionId);
    }

    // Check only whether the interactive account can still see its own
    // input desktop. Do not switch desktops or read protected windows.
    [DllImport("user32.dll")] private static extern nint OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] private static extern bool CloseDesktop(nint desktop);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetUserObjectInformation(nint handle, int index, StringBuilder value, int bytes, out int needed);

    internal static bool ProtectedInput()
    {
        const uint DesktopReadObjects = 1;
        const int UoiName = 2;
        var desktop = OpenInputDesktop(0, false, DesktopReadObjects);
        if (desktop == 0) return true;
        try
        {
            var name = new StringBuilder(128);
            return !GetUserObjectInformation(desktop, UoiName, name, name.Capacity * sizeof(char), out _) ||
                !string.Equals(name.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
        }
        finally { CloseDesktop(desktop); }
    }

    private void Check(object? unused)
    {
        try
        {
            var stamp = File.GetLastWriteTimeUtc(command);
            if (stamp.Ticks <= Interlocked.Read(ref observed) ||
                DateTime.UtcNow - stamp > TimeSpan.FromSeconds(6) || File.ReadAllText(command) != session) return;
            if (Interlocked.Exchange(ref observed, stamp.Ticks) == stamp.Ticks) return;
            // EnumWindows stays on this interactive desktop. Fullscreen windows without a
            // minimize box (including the console launcher) can ignore Shell.MinimizeAll.
            EnumWindows((window, _) => {
                if (IsWindowVisible(window) && !IsIconic(window) && !Shell(window))
                    ShowWindowAsync(window, 6); // SW_MINIMIZE, never close the game
                return true;
            }, 0);
            Thread.Sleep(350);
            var active = GetForegroundWindow();
            if (active != 0 && !Shell(active) && IsWindowVisible(active) && !IsIconic(active)) {
                ShowWindowAsync(active, 11); // SW_FORCEMINIMIZE
                Thread.Sleep(350);
            }
            Showing = Shell(GetForegroundWindow());
            Handled = new DateTimeOffset(stamp).ToUnixTimeSeconds();
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static bool Shell(nint window)
    {
        if (window == 0 || window == GetShellWindow()) return true;
        var name = new StringBuilder(128);
        GetClassNameW(window, name, name.Capacity);
        return name.ToString() is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd";
    }

    public void Dispose() => timer.Dispose();
    private delegate bool Visitor(nint window, nint value);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor visitor, nint value);
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern nint GetShellWindow();
    [DllImport("user32.dll")] private static extern bool IsIconic(nint window);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(nint window, int command);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    private static extern int GetClassNameW(nint window, StringBuilder name, int capacity);
}
