// PC Monitor tray launcher: runs the bundled Node server hidden, keeps it alive,
// and offers a tray menu (open dashboard, copy LAN address, autostart, updates, quit).
// Compiled with the .NET Framework csc (C# 5), see installer/build.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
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
    readonly ToolStripMenuItem copyItem, autostartItem, updateItem, autoUpdateItem;
    readonly System.Windows.Forms.Timer restartTimer = new System.Windows.Forms.Timer { Interval = 3000 };
    readonly SynchronizationContext ui;
    readonly System.Threading.Timer alertTimer;
    readonly object alertLock = new object();
    HashSet<string> seenAlerts = new HashSet<string>();
    readonly object updateLock = new object();
    Dictionary<string, object> lastUpdate; // última resposta de /api/update
    long handledRequest;                   // pedido de instalação que já abrimos (ou recusamos)
    bool balloonIsUpdate;                  // o último balão é o de versão nova: clicar nele oferece instalar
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
        updateItem = new ToolStripMenuItem("Buscar atualizações…", null, delegate { CheckForUpdatesNow(); });
        autoUpdateItem = new ToolStripMenuItem("Buscar atualizações automaticamente", null, delegate { SetAutoUpdate(!autoUpdateItem.Checked); }) { Checked = true };
        menu.Items.AddRange(new ToolStripItem[] {
            open,
            new ToolStripMenuItem("Parear celular ou tablet…", null, delegate { Program.OpenPairing(); }),
            copyItem,
            new ToolStripSeparator(),
            autostartItem,
            updateItem,
            autoUpdateItem,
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
        tray.BalloonTipClicked += delegate { if (balloonIsUpdate) OfferUpdate(lastUpdate); else Program.OpenDashboard(); };

        // First run: autostart on by default; the user can turn it off from the menu.
        using (var k = Registry.CurrentUser.CreateSubKey(AppKey))
        {
            if (k.GetValue("Configured") == null) { SetAutostart(true); k.SetValue("Configured", 1); }
        }

        restartTimer.Tick += delegate { restartTimer.Stop(); StartServer(); };
        StartServer();
        ThreadPool.QueueUserWorkItem(delegate { AnnounceWhenReady(openBrowser); });
        // First check after the "PC Monitor rodando" balloon, then every 5 s (alerts, and updates: see CheckUpdate).
        alertTimer = new System.Threading.Timer(delegate { CheckAlerts(); CheckUpdate(); }, null, 15000, 5000);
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
                Balloon(10000, Cut(title, 63), Cut(text, 250), critical ? ToolTipIcon.Warning : ToolTipIcon.Info);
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

    void Balloon(int ms, string title, string text, ToolTipIcon icon, bool isUpdate = false)
    {
        balloonIsUpdate = isUpdate;
        tray.ShowBalloonTip(ms, title, text, icon);
    }

    static string Cut(string s, int max) { return s.Length <= max ? s : s.Substring(0, max - 1) + "…"; }

    /* ---------------- updates ---------------- */
    // O servidor consulta o GitHub e baixa o MSI conferindo o SHA-256 (server/update.mjs). A bandeja só abre o
    // instalador: o servidor roda no job dela e morre quando o MSI fecha o PC Monitor.

    // O mesmo UpgradeCode de installer/tools/MsiBuilder.cs: só abrimos instaladores do PC Monitor.
    const string UpgradeCode = "{6E4F2C1A-8B3D-4A57-9C2E-7D15B0A3F9C4}";
    static readonly string UpdatesDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"PC Monitor\updates");

    /// <summary>A cada 5 s: avisa uma vez por versão nova e abre o instalador quando o painel ou o menu pediu.</summary>
    void CheckUpdate()
    {
        if (!Monitor.TryEnter(updateLock)) return;
        try
        {
            var s = ApiJson("GET", "/api/update", null, 1500);
            if (s == null || !s.ContainsKey("current")) return;
            lastUpdate = s;
            var latest = Str(s, "latest");
            var available = Bool(s, "available");
            var auto = Bool(s, "autoCheck");
            ui.Post(delegate
            {
                autoUpdateItem.Checked = auto;
                updateItem.Text = available ? "Instalar a versão " + latest + "…" : "Buscar atualizações…";
            }, null);

            if (available && latest != AnnouncedVersion())
            {
                SetAnnouncedVersion(latest);
                var current = Str(s, "current");
                ui.Post(delegate
                {
                    Balloon(15000, "PC Monitor " + latest + " disponível", "Você tem a " + current + ". Clique para ver e instalar.", ToolTipIcon.Info, true);
                }, null);
            }

            var install = Obj(s, "install");
            var dl = Obj(s, "download");
            if (install == null || dl == null || install.ContainsKey("launchedAt") && install["launchedAt"] != null) return;
            if (Str(dl, "status") != "ready" || Str(dl, "version") != latest || Str(install, "version") != latest) return;
            var requestedAt = Long(install, "requestedAt");
            if (requestedAt == 0 || requestedAt == handledRequest) return;
            handledRequest = requestedAt;

            var error = LaunchInstaller(Str(dl, "file"), Str(dl, "sha256"), latest);
            var body = "{\"requestedAt\":" + requestedAt + (error == null ? "" : ",\"error\":" + new JavaScriptSerializer().Serialize(error)) + "}";
            ApiJson("POST", "/api/update/launched", body, 3000);
            if (error != null)
            {
                WriteLog("[tray] instalador recusado: " + error);
                ui.Post(delegate { Balloon(10000, "Atualização não instalada", Cut(error, 250), ToolTipIcon.Error); }, null);
            }
        }
        finally { Monitor.Exit(updateLock); }
    }

    /// <summary>Menu "Buscar atualizações…": consulta o GitHub agora e mostra o resultado.</summary>
    void CheckForUpdatesNow()
    {
        if (Bool(lastUpdate, "available")) { OfferUpdate(lastUpdate); return; }
        updateItem.Enabled = false;
        updateItem.Text = "Buscando atualizações…";
        ThreadPool.QueueUserWorkItem(delegate
        {
            var s = ApiJson("POST", "/api/update/check", "{}", 25000);
            ui.Post(delegate
            {
                updateItem.Enabled = true;
                updateItem.Text = "Buscar atualizações…";
                if (s == null || !s.ContainsKey("current")) { Ask("O servidor do PC Monitor não respondeu. Tente de novo em instantes.", MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
                lastUpdate = s;
                if (Bool(s, "available")) { OfferUpdate(s); return; }
                var error = Str(s, "error");
                if (error != "") Ask("Não foi possível buscar atualizações.\n\n" + error, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                else Ask("Você já tem a versão mais recente do PC Monitor (" + Str(s, "current") + ").", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }, null);
        });
    }

    /// <summary>Pergunta se instala agora; "Sim" pede ao servidor, que baixa e confere, e o CheckUpdate abre o instalador.</summary>
    void OfferUpdate(Dictionary<string, object> s)
    {
        if (!Bool(s, "available")) { Program.OpenDashboard(); return; }
        var latest = Str(s, "latest");
        var notes = Regex.Replace(Str(s, "notes"), @"[#*`>]|\r", "").Trim();
        var text = "A versão " + latest + " do PC Monitor está disponível. Você tem a " + Str(s, "current") + ".\n\n"
            + (notes != "" ? Cut(notes, 600) + "\n\n" : "")
            + "Instalar agora? O Windows vai pedir a confirmação de administrador, e o PC Monitor reinicia sozinho ao terminar.";
        if (Ask(text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        ThreadPool.QueueUserWorkItem(delegate
        {
            var r = ApiJson("POST", "/api/update/install", "{}", 5000);
            var error = r == null ? "O servidor do PC Monitor não respondeu." : Str(r, "error");
            ui.Post(delegate
            {
                if (error != "") Balloon(8000, "Atualização não iniciada", Cut(error, 250), ToolTipIcon.Warning);
                else Balloon(8000, "Baixando o PC Monitor " + latest, "O instalador abre sozinho quando o download terminar.", ToolTipIcon.Info);
            }, null);
        });
    }

    void SetAutoUpdate(bool on)
    {
        autoUpdateItem.Checked = on;
        ThreadPool.QueueUserWorkItem(delegate
        {
            var s = ApiJson("POST", "/api/update/settings", on ? "{\"autoCheck\":true}" : "{\"autoCheck\":false}", 3000);
            if (s != null && s.ContainsKey("autoCheck")) ui.Post(delegate { autoUpdateItem.Checked = Bool(s, "autoCheck"); }, null);
        });
    }

    /// <summary>
    /// Confere o MSI baixado (pasta, nome, SHA-256, UpgradeCode e versão) e abre o instalador com a janela normal, que
    /// reabre o PC Monitor ao terminar. Devolve o motivo da recusa, ou null se abriu.
    /// </summary>
    string LaunchInstaller(string file, string sha256, string version)
    {
        try
        {
            var full = Path.GetFullPath(file);
            var dir = Path.GetFullPath(UpdatesDir) + Path.DirectorySeparatorChar;
            if (!full.StartsWith(dir, StringComparison.OrdinalIgnoreCase) || !Regex.IsMatch(Path.GetFileName(full), @"^PCMonitor-\d+\.\d+\.\d+-x64\.msi$"))
                return "O instalador não está na pasta de atualizações do PC Monitor.";
            if (!File.Exists(full)) return "O instalador baixado não foi encontrado.";
            if (!Regex.IsMatch(sha256, "^[0-9a-f]{64}$") || Sha256(full) != sha256) return "O instalador não confere com o publicado (SHA-256).";
            if (!string.Equals(Msi.Property(full, "UpgradeCode"), UpgradeCode, StringComparison.OrdinalIgnoreCase))
                return "O arquivo baixado não é um instalador do PC Monitor.";
            var pv = Msi.Property(full, "ProductVersion");
            Version v;
            if (!Version.TryParse(pv ?? "", out v) || ThreePart(v) != version) return "O instalador não é da versão " + version + ".";
            if (new Version(ThreePart(v)) <= new Version(ThreePart(new Version(Application.ProductVersion))))
                return "O instalador não é de uma versão mais nova que a instalada.";

            // O MSI fecha o PC Monitor com "taskkill /T", que leva junto o que a bandeja abriu. Abrindo o msiexec por um
            // cmd que termina logo, ele deixa de ser "filho" da bandeja e sobrevive. Janela normal (sem /passive): só
            // nela o MSI roda o LaunchApp, que reabre o PC Monitor no fim.
            var sys = Environment.SystemDirectory;
            var logFile = Path.Combine(dir, "install-" + version + ".log");
            var args = "/d /c start \"\" \"" + Path.Combine(sys, "msiexec.exe") + "\" /i \"" + full + "\" /l*v \"" + logFile + "\"";
            Process.Start(new ProcessStartInfo(Path.Combine(sys, "cmd.exe"), args) { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = sys });
            WriteLog("[tray] instalador da versão " + version + " aberto (log: " + logFile + ")");
            return null;
        }
        catch (Exception ex) { return "Não foi possível abrir o instalador: " + ex.Message; }
    }

    static string ThreePart(Version v) { return v.Major + "." + v.Minor + "." + Math.Max(0, v.Build); }

    static string Sha256(string file)
    {
        using (var f = File.OpenRead(file))
        using (var h = SHA256.Create())
            return BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
    }

    static string AnnouncedVersion()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(AppKey))
            return k == null ? "" : Convert.ToString(k.GetValue("UpdateAnnounced") ?? "");
    }

    static void SetAnnouncedVersion(string v)
    {
        try { using (var k = Registry.CurrentUser.CreateSubKey(AppKey)) k.SetValue("UpdateAnnounced", v); } catch { }
    }

    /// <summary>MessageBox na frente das outras janelas (a bandeja não tem janela própria).</summary>
    static DialogResult Ask(string text, MessageBoxButtons buttons, MessageBoxIcon icon)
    {
        using (var owner = new Form { TopMost = true, ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Location = new Point(-32000, -32000), Size = new Size(1, 1) })
        {
            owner.Show();
            owner.Activate();
            return MessageBox.Show(owner, text, "PC Monitor", buttons, icon);
        }
    }

    /// <summary>GET/POST JSON na API local. Respostas de erro (4xx) também são lidas: trazem { error }.</summary>
    static Dictionary<string, object> ApiJson(string method, string path, string body, int timeoutMs)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Program.ApiUrl + path);
            req.Method = method;
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.Proxy = null;
            if (body != null)
            {
                var bytes = Encoding.UTF8.GetBytes(body);
                req.ContentType = "application/json";
                req.ContentLength = bytes.Length;
                using (var st = req.GetRequestStream()) st.Write(bytes, 0, bytes.Length);
            }
            HttpWebResponse res;
            try { res = (HttpWebResponse)req.GetResponse(); }
            catch (WebException we) { res = we.Response as HttpWebResponse; if (res == null) return null; }
            using (res)
            using (var rd = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                return new JavaScriptSerializer().DeserializeObject(rd.ReadToEnd()) as Dictionary<string, object>;
        }
        catch { return null; }
    }

    static Dictionary<string, object> Obj(Dictionary<string, object> d, string key)
    {
        object v;
        return d != null && d.TryGetValue(key, out v) ? v as Dictionary<string, object> : null;
    }

    static bool Bool(Dictionary<string, object> d, string key)
    {
        object v;
        return d != null && d.TryGetValue(key, out v) && v is bool && (bool)v;
    }

    static long Long(Dictionary<string, object> d, string key)
    {
        object v;
        try { return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToInt64(v, System.Globalization.CultureInfo.InvariantCulture) : 0; } catch { return 0; }
    }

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
                // Node escreve UTF-8; sem isso o log saía com "versÃ£o" no lugar de "versão".
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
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
            Balloon(5000, "PC Monitor", "Não foi possível iniciar o servidor: " + ex.Message, ToolTipIcon.Error);
        }
    }

    void OnServerExit(Process p)
    {
        if (quitting || p != server) return;
        WriteLog("[tray] servidor saiu (código " + p.ExitCode + ")");
        if (++restarts > 5)
        {
            Balloon(8000, "PC Monitor", "O servidor parou várias vezes. Veja o log (porta " + Program.Port + " em uso?).", ToolTipIcon.Warning);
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
                    Balloon(5000, "PC Monitor rodando",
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
        Balloon(3000, "Endereço copiado", url, ToolTipIcon.Info);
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

/// <summary>Lê uma propriedade da tabela Property de um MSI (só leitura), via msi.dll.</summary>
static class Msi
{
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiOpenDatabase(string path, IntPtr persist, out IntPtr db);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiDatabaseOpenView(IntPtr db, string query, out IntPtr view);
    [DllImport("msi.dll")] static extern uint MsiViewExecute(IntPtr view, IntPtr record);
    [DllImport("msi.dll")] static extern uint MsiViewFetch(IntPtr view, out IntPtr record);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiRecordGetString(IntPtr record, uint field, StringBuilder value, ref uint size);
    [DllImport("msi.dll")] static extern uint MsiCloseHandle(IntPtr h);

    public static string Property(string path, string name)
    {
        IntPtr db = IntPtr.Zero, view = IntPtr.Zero, rec = IntPtr.Zero;
        try
        {
            if (!Regex.IsMatch(name, "^[A-Za-z]+$")) return null;
            if (MsiOpenDatabase(path, IntPtr.Zero /* MSIDBOPEN_READONLY */, out db) != 0) return null;
            if (MsiDatabaseOpenView(db, "SELECT `Value` FROM `Property` WHERE `Property`='" + name + "'", out view) != 0) return null;
            if (MsiViewExecute(view, IntPtr.Zero) != 0 || MsiViewFetch(view, out rec) != 0) return null;
            uint size = 256;
            var sb = new StringBuilder((int)size);
            return MsiRecordGetString(rec, 1, sb, ref size) == 0 ? sb.ToString() : null;
        }
        finally
        {
            if (rec != IntPtr.Zero) MsiCloseHandle(rec);
            if (view != IntPtr.Zero) MsiCloseHandle(view);
            if (db != IntPtr.Zero) MsiCloseHandle(db);
        }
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
