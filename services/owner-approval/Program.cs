using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class Program
{
    const string Origin = "https://hollyplay.chbrx.com";
    static readonly int SessionId = Process.GetCurrentProcess().SessionId;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    public class Prompt {
        public string id { get; set; }
        public string player { get; set; }
        public string game { get; set; }
        public long expires { get; set; }
    }
    public class Response { public Prompt prompt { get; set; } }

    [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint Size, Tick; }
    [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput input);
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder name, int length, out int needed);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle, int command);

    static bool Active()
    {
        if (WTSGetActiveConsoleSessionId() != SessionId) return false;
        var last = new LastInput { Size = (uint)Marshal.SizeOf(typeof(LastInput)) };
        if (!GetLastInputInfo(ref last) || unchecked((uint)Environment.TickCount - last.Tick) >= 300000) return false;
        var desktop = OpenInputDesktop(0, false, 1);
        if (desktop == IntPtr.Zero) return false;
        try {
            var name = new StringBuilder(128);
            int needed;
            return GetUserObjectInformation(desktop, 2, name, name.Capacity * 2, out needed)
                && String.Equals(name.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
        } finally { CloseDesktop(desktop); }
    }

    static Label Line(Form form, string text, int y, int height, int size, Color color, bool bold)
    {
        var line = new Label { Text = text, AutoEllipsis = true, UseMnemonic = false,
            Bounds = new Rectangle(24, y, 412, height), ForeColor = color,
            Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel) };
        form.Controls.Add(line);
        return line;
    }

    static Button ActionButton(Form form, string text, int x, bool allow)
    {
        var button = new Button { Text = text, Bounds = new Rectangle(x, 191, 199, 46),
            BackColor = allow ? Color.FromArgb(255,131,171) : Color.FromArgb(51,50,67),
            ForeColor = allow ? form.BackColor : Color.White, FlatStyle = FlatStyle.Flat,
            Font = new Font("Segoe UI", 16, FontStyle.Bold, GraphicsUnit.Pixel),
            DialogResult = allow ? DialogResult.Yes : DialogResult.Cancel };
        button.FlatAppearance.BorderSize = 0;
        form.Controls.Add(button);
        return button;
    }

    static string Ask(Prompt prompt)
    {
        if (!Active()) return "away";
        var start = Stopwatch.StartNew();
        var remaining = Math.Min(30000L, prompt.expires - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 750);
        if (remaining <= 0) return "expired";
        using (var form = new Form())
        using (var timer = new System.Windows.Forms.Timer { Interval = 200 })
        {
            form.Text = "HollyPlay";
            form.TopMost = true;
            form.StartPosition = FormStartPosition.Manual;
            form.FormBorderStyle = FormBorderStyle.None;
            form.BackColor = Color.FromArgb(24,23,36);
            form.ClientSize = new Size(460, 261);
            Line(form, "HollyPlay    /    Demande de jeu", 19, 28, 16, Color.FromArgb(255,131,171), true);
            Line(form, prompt.player, 53, 33, 23, Color.White, true);
            Line(form, "souhaite jouer à " + prompt.game, 88, 52, 17, Color.White, false);
            var countdown = Line(form, "", 150, 30, 15, Color.FromArgb(198,196,215), false);
            var deny = ActionButton(form, "Refuser", 24, false);
            var allow = ActionButton(form, "Autoriser", 237, true);
            form.CancelButton = deny;
            form.ActiveControl = deny;
            allow.Enabled = false;
            using (var graphics = form.CreateGraphics())
            {
                float scale = graphics.DpiX / 96f;
                form.Scale(new SizeF(scale, scale));
                foreach (Control control in form.Controls)
                    control.Font = new Font(control.Font.FontFamily, control.Font.Size * scale, control.Font.Style, GraphicsUnit.Pixel);
            }
            var area = Screen.PrimaryScreen.WorkingArea;
            form.Location = new Point(area.Right - form.Width - 24, area.Bottom - form.Height - 24);
            timer.Tick += delegate {
                long left = remaining - start.ElapsedMilliseconds;
                if (left <= 0 || !Active()) { form.Close(); return; }
                allow.Enabled = start.ElapsedMilliseconds > 700;
                countdown.Text = "Sans réponse, refus dans " + ((left + 999) / 1000) + " s";
            };
            // The background launcher may have supplied SW_HIDE on the first show.
            form.Shown += delegate { ShowWindow(form.Handle, 4); };
            timer.Start();
            var result = form.ShowDialog();
            if (start.ElapsedMilliseconds >= remaining) return "expired";
            return result == DialogResult.Yes && Active() ? "allow" : "deny";
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--probe") return Active() ? 0 : 2;
        bool first;
        using (var mutex = new Mutex(true, @"Local\HollyPlay.OwnerApproval", out first))
        using (var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
        {
            if (!first) return 0;
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            http.BaseAddress = new Uri(Origin);
            http.Timeout = TimeSpan.FromSeconds(28);
            var file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "key.dpapi");
            var key = ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser);
            http.DefaultRequestHeaders.Add("X-HollyPlay-Desktop", Encoding.UTF8.GetString(key));
            http.DefaultRequestHeaders.TryAddWithoutValidation("Origin", Origin);
            while (true) {
                try {
                    Prompt prompt;
                    using (var req = new HttpRequestMessage(HttpMethod.Get, "/api/owner/next")) {
                        req.Headers.Add("X-HollyPlay-Active", Active() ? "1" : "0");
                        using (var reply = http.SendAsync(req).GetAwaiter().GetResult()) {
                            reply.EnsureSuccessStatusCode();
                            prompt = Json.Deserialize<Response>(reply.Content.ReadAsStringAsync().Result).prompt;
                        }
                    }
                    if (prompt == null) continue;
                    string decision = Ask(prompt);
                    var data = Json.Serialize(new { id = prompt.id, decision = decision });
                    using (var body = new StringContent(data, Encoding.UTF8, "application/json"))
                    using (var reply = http.PostAsync("/api/owner/decision", body).GetAwaiter().GetResult())
                        reply.EnsureSuccessStatusCode();
                } catch (Exception error) {
                    try {
                        var log = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "approval-health.log");
                        File.WriteAllText(log, DateTime.UtcNow.ToString("o") + " poll_or_decision " + error.GetType().Name);
                    } catch (IOException) {} catch (UnauthorizedAccessException) {}
                    Thread.Sleep(3000);
                }
            }
        }
    }
}
