using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

// Only the interactive OpenStream seat. Never run on the SYSTEM worker or the owner's desktop.
internal sealed class GameShortcuts : IDisposable
{
    private const int KeyboardLowLevel = 13, Quit = 0x12, KeyDown = 0x100, SysKeyDown = 0x104;
    private const int Tab = 9, Ctrl = 0x11, Alt = 0x12, Escape = 0x1B, Space = 0x20,
        LeftWin = 0x5B, RightWin = 0x5C, F4 = 0x73;
    private readonly TaskCompletionSource<uint> ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Thread thread;
    private static readonly Callback Filter = OnShortcut;

    internal static bool IsGamingSeat(string user, int session) =>
        session > 0 && Regex.IsMatch(user, @"\Aosms-[a-f0-9]+\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    internal static GameShortcuts? Start()
    {
        using var process = Process.GetCurrentProcess();
        if (!IsGamingSeat(Environment.UserName, process.SessionId)) return null;
        return new GameShortcuts();
    }

    private GameShortcuts()
    {
        thread = new Thread(Pump) { IsBackground = true, Name = "HollyPlay seat shortcuts" };
        thread.Start();
        ready.Task.GetAwaiter().GetResult();
    }

    internal bool Running => thread.IsAlive;

    internal static bool Reserved(int key, bool alt, bool ctrl) =>
        key is LeftWin or RightWin || (ctrl && key == Escape) ||
        (alt && key is Tab or Escape or Space or F4);

    // Keep this path synchronous and allocation-free. No typed data is retained or transmitted.
    private static nint OnShortcut(int code, nint message, nint data)
    {
        if (code == 0)
        {
            int key = Marshal.ReadInt32(data);
            if (key is LeftWin or RightWin) return 1;
            // Always pass other key releases, including when a modifier was pressed second.
            if ((message == KeyDown || message == SysKeyDown) && key is Tab or Escape or Space or F4 &&
                Reserved(key, GetAsyncKeyState(Alt) < 0, GetAsyncKeyState(Ctrl) < 0)) return 1;
        }
        return CallNextHookEx(0, code, message, data);
    }

    private void Pump()
    {
        nint hook = SetWindowsHookExW(KeyboardLowLevel, Filter, GetModuleHandleW(null), 0);
        if (hook == 0)
        {
            ready.SetException(new Win32Exception(Marshal.GetLastWin32Error()));
            return;
        }
        try
        {
            PeekMessageW(out _, 0, 0, 0, 0); // Ensure the thread queue exists before publishing its ID.
            ready.SetResult(GetCurrentThreadId());
            while (GetMessageW(out _, 0, 0, 0) > 0) { } // Windows dispatches low-level callbacks inside GetMessage.
        }
        finally { UnhookWindowsHookEx(hook); }
    }

    public void Dispose()
    {
        if (thread.IsAlive && PostThreadMessageW(ready.Task.Result, Quit, 0, 0)) thread.Join(2000);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Message
    {
        public nint Window;
        public uint Id;
        public nuint WParam;
        public nint LParam;
        public uint Time;
        public int X, Y;
        public uint Private;
    }
    private delegate nint Callback(int code, nint message, nint data);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] private static extern nint GetModuleHandleW(string? name);
    [DllImport("user32.dll", SetLastError = true)] private static extern nint SetWindowsHookExW(int type, Callback callback, nint module, uint thread);
    [DllImport("user32.dll")] private static extern nint CallNextHookEx(nint hook, int code, nint message, nint data);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(nint hook);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern int GetMessageW(out Message message, nint window, uint min, uint max);
    [DllImport("user32.dll")] private static extern bool PeekMessageW(out Message message, nint window, uint min, uint max, uint flags);
    [DllImport("user32.dll")] private static extern bool PostThreadMessageW(uint thread, uint message, nuint w, nint l);
}
