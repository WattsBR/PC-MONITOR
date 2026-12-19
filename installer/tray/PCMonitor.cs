// PC Monitor tray launcher: runs the bundled Node server hidden, keeps it alive,
// and offers a tray menu (open dashboard, copy LAN address, autostart, quit).
// Compiled with the .NET Framework csc (C# 5), see installer/build.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    public const int Port = 5050;
    public static readonly string LocalUrl = "http://localhost:" + Port;
    // For the tray's own requests. "localhost" tries ::1 first; the server listens on IPv4 only, and on Windows a
    // refused ::1 connection takes ~2 s, longer than our 1.5 s timeouts. The server trusts 127.0.0.1 as local too.
    public static readonly string ApiUrl = "http://127.0.0.1:" + Port;

    [STAThread]
    static void Main(string[] args)
    {
        bool created;
        using (var mutex = new Mutex(true, "Local\\PCMonitorTray", out created))
        {
            // A second launch (Start menu, desktop) just opens the dashboard of the running instance.
            if (!created) { OpenDashboard(); return; }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new TrayContext(Array.IndexOf(args, "--background") < 0));
        }
    }

    public static void OpenDashboard()
    {
        try { Process.Start(LocalUrl); } catch { }
    }

    /// <summary>Opens the dashboard with the pairing dialog (QR code + code) already showing.</summary>
    public static void OpenPairing()
    {
        try { Process.Start(LocalUrl + "/#parear"); } catch { }
    }
}

sealed class TrayContext : ApplicationContext
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string AppKey = @"Software\PC Monitor";
    const string RunValue = "PC Monitor";

    readonly string appDir = AppDomain.CurrentDomain.BaseDirectory;
    readonly string logPath;
    readonly Job job = new Job();
    readonly NotifyIcon tray;
    readonly ToolStripMenuItem copyItem, autostartItem;
    readonly System.Windows.Forms.Timer restartTimer = new System.Windows.Forms.Timer { Interval = 3000 };
    readonly SynchronizationContext ui;
    readonly System.Threading.Timer alertTimer;
    readonly object alertLock = new object();
    HashSet<string> seenAlerts = new HashSet<string>();
    Process server;
    StreamWriter log;
    bool quitting;
    int restarts;

    public TrayContext(bool openBrowser)
    {
        ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        var dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PC Monitor");
        Directory.CreateDirectory(dataDir);
        logPath = Path.Combine(dataDir, "server.log");

        var menu = new ContextMenuStrip();
        var open = new ToolStripMenuItem("Abrir painel", null, delegate { Program.OpenDashboard(); });
        open.Font = new Font(open.Font, FontStyle.Bold);
        copyItem = new ToolStripMenuItem("Copiar endereço da rede", null, delegate { CopyLanUrl(); });
        autostartItem = new ToolStripMenuItem("Iniciar com o Windows", null, delegate { SetAutostart(!autostartItem.Checked); });
        menu.Items.AddRange(new ToolStripItem[] {
            open,
            new ToolStripMenuItem("Parear celular ou tablet…", null, delegate { Program.OpenPairing(); }),
            copyItem,
            new ToolStripSeparator(),
            autostartItem,
            new ToolStripMenuItem("Reiniciar servidor", null, delegate { restarts = 0; StopServer(); StartServer(); }),
            new ToolStripMenuItem("Abrir log", null, delegate { try { Process.Start("notepad.exe", "\"" + logPath + "\""); } catch { } }),
            new ToolStripSeparator(),
            new ToolStripMenuItem("Sair", null, delegate { Quit(); }),
        });
        menu.Opening += delegate { autostartItem.Checked = IsAutostart(); };

        tray = new NotifyIcon
        {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            Text = "PC Monitor · porta " + Program.Port,
            ContextMenuStrip = menu,
            Visible = true,
        };
        tray.DoubleClick += delegate { Program.OpenDashboard(); };
        tray.BalloonTipClicked += delegate { Program.OpenDashboard(); };

        // First run: autostart on by default; the user can turn it off from the menu.
        using (var k = Registry.CurrentUser.CreateSubKey(AppKey))
        {
            if (k.GetValue("Configured") == null) { SetAutostart(true); k.SetValue("Configured", 1); }
        }

        restartTimer.Tick += delegate { restartTimer.Stop(); StartServer(); };
        StartServer();
        ThreadPool.QueueUserWorkItem(delegate { AnnounceWhenReady(openBrowser); });
        // First check after the "PC Monitor rodando" balloon, then every 5 s.
        alertTimer = new System.Threading.Timer(delegate { CheckAlerts(); }, null, 15000, 5000);
    }

    /* ---------------- alerts -> Windows notifications ---------------- */

    /// <summary>Shows a notification for each alert that is new since the last check (id + start time).</summary>
    void CheckAlerts()
    {
        if (!Monitor.TryEnter(alertLock)) return;
        try
        {
            var list = FetchAlerts();
            if (list == null) return; // server restarting: keep what we already showed
            var current = new HashSet<string>();
            var fresh = new List<Dictionary<string, object>>();
            foreach (var a in list)
            {
                var key = Str(a, "id") + "|" + Str(a, "since");
                current.Add(key);
                if (!seenAlerts.Contains(key)) fresh.Add(a);
            }
            seenAlerts = current;
            var count = list.Count;
            ui.Post(delegate
            {
                tray.Text = count == 0 ? "PC Monitor · porta " + Program.Port : "PC Monitor · " + count + (count == 1 ? " alerta" : " alertas");
                if (fresh.Count == 0) return;
                var critical = fresh.Exists(a => Str(a, "level") == "critical");
                var title = fresh.Count == 1 ? Str(fresh[0], "title") : fresh.Count + " alertas no PC Monitor";
                var text = fresh.Count == 1 ? Str(fresh[0], "detail") : string.Join("\n", fresh.ConvertAll(a => Str(a, "title")));
                tray.ShowBalloonTip(10000, Cut(title, 63), Cut(text, 250), critical ? ToolTipIcon.Warning : ToolTipIcon.Info);
            }, null);
        }
        finally { Monitor.Exit(alertLock); }
    }

    static List<Dictionary<string, object>> FetchAlerts()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Program.ApiUrl + "/api/alerts");
            req.Timeout = 1500;
            req.Proxy = null;
            using (var res = req.GetResponse())
            using (var rd = new StreamReader(res.GetResponseStream(), System.Text.Encoding.UTF8))
            {
                var root = new JavaScriptSerializer().DeserializeObject(rd.ReadToEnd()) as Dictionary<string, object>;
                object raw;
                if (root == null || !root.TryGetValue("alerts", out raw) || !(raw is object[])) return null;
                var list = new List<Dictionary<string, object>>();
                foreach (var o in (object[])raw)
                {
                    var d = o as Dictionary<string, object>;
                    if (d != null && d.ContainsKey("id")) list.Add(d);
                }
                return list;
            }
        }
        catch { return null; }
    }

    static string Str(Dictionary<string, object> d, string key)
    {
        object v;
        return d.TryGetValue(key, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : "";
    }

    static string Cut(string s, int max) { return s.Length <= max ? s : s.Substring(0, max - 1) + "…"; }

    /* ---------------- server process ---------------- */

    void StartServer()
    {
        if (quitting) return;
        try
        {
            if (log == null) log = new StreamWriter(logPath, false) { AutoFlush = true };
            var psi = new ProcessStartInfo(Path.Combine(appDir, @"node\node.exe"), "\"" + Path.Combine(appDir, @"server\index.mjs") + "\"")
            {
                WorkingDirectory = appDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            psi.EnvironmentVariables["PORT"] = Program.Port.ToString();
            var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
            p.OutputDataReceived += (s, e) => WriteLog(e.Data);
            p.ErrorDataReceived += (s, e) => WriteLog(e.Data);
            p.Exited += delegate { ui.Post(_ => OnServerExit(p), null); };
            p.Start();
            job.Add(p.Handle); // the PowerShell sensor agent inherits the job, so it dies with us
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            server = p;
            WriteLog("[tray] servidor iniciado (pid " + p.Id + ")");
        }
        catch (Exception ex)
        {
            WriteLog("[tray] falha ao iniciar: " + ex.Message);
            tray.ShowBalloonTip(5000, "PC Monitor", "Não foi possível iniciar o servidor: " + ex.Message, ToolTipIcon.Error);
        }
    }

    void OnServerExit(Process p)
    {
        if (quitting || p != server) return;
        WriteLog("[tray] servidor saiu (código " + p.ExitCode + ")");
        if (++restarts > 5)
        {
            tray.ShowBalloonTip(8000, "PC Monitor", "O servidor parou várias vezes. Veja o log (porta " + Program.Port + " em uso?).", ToolTipIcon.Warning);
            return;
        }
        restartTimer.Start();
    }

    void StopServer()
    {
        var p = server;
        server = null;
        if (p == null) return;
        try { if (!p.HasExited) { Process.Start(new ProcessStartInfo("taskkill", "/F /T /PID " + p.Id) { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(3000); } } catch { }
    }

    void WriteLog(string line)
    {
        if (line == null) return;
        lock (this) { try { log.WriteLine(DateTime.Now.ToString("HH:mm:ss ") + line); } catch { } }
    }

    /* ---------------- LAN address ---------------- */

    static string FetchLanUrl()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Program.ApiUrl + "/api/snapshot");
            req.Timeout = 1500;
            req.Proxy = null;
            using (var res = req.GetResponse())
            using (var rd = new StreamReader(res.GetResponseStream()))
            {
                var json = rd.ReadToEnd();
                var i = json.IndexOf("\"lan\":", StringComparison.Ordinal);
                if (i < 0) return null;
                var m = Regex.Match(json.Substring(i), "\"url\":\"(http://[^\"]+)\"");
                return m.Success ? m.Groups[1].Value : null;
            }
        }
        catch { return null; }
    }

    void AnnounceWhenReady(bool openBrowser)
    {
        for (int i = 0; i < 40; i++)
        {
            var url = FetchLanUrl();
            if (url != null || i == 39)
            {
                ui.Post(delegate
                {
                    if (url != null) copyItem.Text = "Copiar endereço: " + url.Replace("http://", "");
                    tray.ShowBalloonTip(5000, "PC Monitor rodando",
                        url != null ? "Na rede: " + url + "\nClique para abrir o painel." : "Painel em " + Program.LocalUrl,
                        ToolTipIcon.Info);
                    if (openBrowser) Program.OpenDashboard();
                }, null);
                return;
            }
            Thread.Sleep(500);
        }
    }

    void CopyLanUrl()
    {
        var url = FetchLanUrl() ?? Program.LocalUrl;
        try { Clipboard.SetText(url); } catch { }
        tray.ShowBalloonTip(3000, "Endereço copiado", url, ToolTipIcon.Info);
    }

    /* ---------------- autostart ---------------- */

    static bool IsAutostart()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(RunKey))
            return k != null && k.GetValue(RunValue) != null;
    }

    static void SetAutostart(bool on)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) k.SetValue(RunValue, "\"" + Application.ExecutablePath + "\" --background");
            else k.DeleteValue(RunValue, false);
        }
    }

    void Quit()
    {
        quitting = true;
        alertTimer.Dispose();
        restartTimer.Stop();
        StopServer();
        job.Dispose();
        tray.Visible = false;
        tray.Dispose();
        ExitThread();
    }
}

/// <summary>Job object with KILL_ON_JOB_CLOSE: if the tray app dies, Node and the agent die too.</summary>
sealed class Job : IDisposable
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits info, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters { public ulong a, b, c, d, e, f; }

    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits
    {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    IntPtr handle;

    public Job()
    {
        handle = CreateJobObject(IntPtr.Zero, null);
        var info = new ExtendedLimits();
        info.Basic.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        SetInformationJobObject(handle, 9, ref info, Marshal.SizeOf(typeof(ExtendedLimits)));
    }

    public void Add(IntPtr process) { AssignProcessToJobObject(handle, process); }

    public void Dispose()
    {
        if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; }
    }
}
