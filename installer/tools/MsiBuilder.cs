// Minimal MSI authoring tool on top of msi.dll (no WiX needed).
// Usage: MsiBuilder <stageDir> <out.msi> <version> <icon.ico>
// The stage dir is installed as-is under "Program Files\PC Monitor"; files are
// compressed with the built-in makecab into one cabinet embedded in the package.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using FILETIME = System.Runtime.InteropServices.ComTypes.FILETIME;

static class MsiBuilder
{
    const string ProductName = "PC Monitor";
    const string Manufacturer = "PC Monitor";
    const string UpgradeCode = "{6E4F2C1A-8B3D-4A57-9C2E-7D15B0A3F9C4}";
    const string AppExe = "PCMonitor.exe";
    const int Port = 5050;

    static IntPtr db;

    static int Main(string[] args)
    {
        if (args.Length != 4) { Console.Error.WriteLine("uso: MsiBuilder <stage> <out.msi> <versao> <icone.ico>"); return 2; }
        string stage = Path.GetFullPath(args[0]), msi = Path.GetFullPath(args[1]), version = args[2], icon = Path.GetFullPath(args[3]);
        try
        {
            Build(stage, msi, version, icon);
            Console.WriteLine("MSI gerado: " + msi + " (" + (new FileInfo(msi).Length / 1048576.0).ToString("0.0") + " MB)");
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("erro: " + ex.Message);
            return 1;
        }
    }

    /* ---------------- package layout ---------------- */

    sealed class Dir { public string Key, Parent, Rel; }
    sealed class Comp { public string Key, Dir, KeyPath, Guid; }
    sealed class Entry { public string Key, Comp, Path, Name; public int Seq; }

    static void Build(string stage, string msi, string version, string icon)
    {
        if (File.Exists(msi)) File.Delete(msi);
        var work = Path.Combine(Path.GetDirectoryName(msi), "msi-work");
        if (Directory.Exists(work)) Directory.Delete(work, true);
        Directory.CreateDirectory(work);

        // Directories: stage root = INSTALLDIR, every subfolder gets its own key.
        var dirs = new List<Dir> { new Dir { Key = "INSTALLDIR", Rel = "" } };
        foreach (var d in Directory.GetDirectories(stage, "*", SearchOption.AllDirectories).OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
        {
            var rel = d.Substring(stage.Length + 1);
            var parentRel = Path.GetDirectoryName(rel);
            dirs.Add(new Dir { Key = "d" + dirs.Count, Rel = rel, Parent = dirs.First(x => x.Rel == parentRel).Key });
        }

        // One component per directory (keypath = first file), plus one for the launcher.
        var comps = new List<Comp>();
        var files = new List<Entry>();
        int seq = 0;
        foreach (var d in dirs)
        {
            var list = Directory.GetFiles(Path.Combine(stage, d.Rel)).OrderBy(x => x, StringComparer.OrdinalIgnoreCase).ToList();
            Comp comp = null;
            foreach (var f in list)
            {
                var name = Path.GetFileName(f);
                var isApp = d.Rel == "" && name.Equals(AppExe, StringComparison.OrdinalIgnoreCase);
                var key = isApp ? "fApp" : "f" + (files.Count + 1);
                Comp target;
                if (isApp)
                {
                    target = new Comp { Key = "cApp", Dir = d.Key, KeyPath = key, Guid = StableGuid("comp:app") };
                    comps.Add(target);
                }
                else
                {
                    if (comp == null)
                    {
                        comp = new Comp { Key = "c" + (comps.Count + 1), Dir = d.Key, KeyPath = key, Guid = StableGuid("comp:" + d.Rel.ToLowerInvariant()) };
                        comps.Add(comp);
                    }
                    target = comp;
                }
                files.Add(new Entry { Key = key, Comp = target.Key, Path = f, Name = name, Seq = ++seq });
            }
        }
        if (!files.Any(f => f.Key == "fApp")) throw new Exception(AppExe + " não encontrado no stage");

        var cab = MakeCab(files, work);

        Check(MsiOpenDatabase(msi, (IntPtr)3 /* MSIDBOPEN_CREATE */, out db), "abrir banco");
        CreateTables();

        var productCode = StableGuid("product:" + version);
        Props(new Dictionary<string, string> {
            { "ProductCode", productCode },
            { "UpgradeCode", UpgradeCode },
            { "ProductName", ProductName },
            { "ProductVersion", version },
            { "Manufacturer", Manufacturer },
            { "ProductLanguage", "1046" },
            { "ALLUSERS", "1" },
            { "ARPPRODUCTICON", "app.ico" },
            { "ARPNOMODIFY", "1" },
            { "ARPCOMMENTS", "Painel de recursos do PC acessivel pela rede local (porta " + Port + ")." },
            { "ARPINSTALLLOCATION", "[INSTALLDIR]" },
            { "SecureCustomProperties", "WIX_UPGRADE_DETECTED;NEWERFOUND" },
            { "MSIRESTARTMANAGERCONTROL", "Disable" },
        });

        Insert("Directory", "TARGETDIR", null, "SourceDir");
        Insert("Directory", "ProgramFiles64Folder", "TARGETDIR", ".");
        Insert("Directory", "ProgramMenuFolder", "TARGETDIR", ".");
        Insert("Directory", "ProgramMenuDir", "ProgramMenuFolder", "PCMONI~1|" + ProductName);
        Insert("Directory", "DesktopFolder", "TARGETDIR", ".");
        Insert("Directory", "System64Folder", "TARGETDIR", ".");
        int dn = 0;
        foreach (var d in dirs)
        {
            var name = d.Rel == "" ? ProductName : Path.GetFileName(d.Rel);
            Insert("Directory", d.Key, d.Parent ?? "ProgramFiles64Folder", "DIR" + (++dn).ToString("D3") + "|" + name);
        }

        Insert("Feature", "Main", null, ProductName, "Servidor e painel", 1, 1, "INSTALLDIR", 0);
        foreach (var c in comps)
        {
            Insert("Component", c.Key, c.Guid, c.Dir, 256 /* 64-bit */, null, c.KeyPath);
            Insert("FeatureComponents", "Main", c.Key);
        }

        foreach (var f in files)
        {
            var ext = Path.GetExtension(f.Name).TrimStart('.');
            if (ext.Length > 3) ext = ext.Substring(0, 3);
            var shortName = "F" + f.Seq.ToString("D5") + (ext.Length > 0 ? "." + ext : "");
            var info = FileVersionInfo.GetVersionInfo(f.Path);
            string ver = null;
            if (info.FileMajorPart + info.FileMinorPart + info.FileBuildPart + info.FilePrivatePart > 0)
                ver = info.FileMajorPart + "." + info.FileMinorPart + "." + info.FileBuildPart + "." + info.FilePrivatePart;
            Insert("File", f.Key, f.Comp, shortName + "|" + f.Name, (int)new FileInfo(f.Path).Length, ver, ver != null ? "0" : null, 512 /* compressed */, f.Seq);
        }
        Insert("Media", 1, seq, null, "#app.cab", null, null);
        Insert("_Streams", "app.cab", new StreamRef(cab));
        Insert("Icon", "app.ico", new StreamRef(icon));

        const string desc = "Painel de recursos do PC";
        Insert("Shortcut", "sStart", "ProgramMenuDir", "PCMONI~1|" + ProductName, "cApp", "[#fApp]", null, desc, null, "app.ico", 0, null, "INSTALLDIR");
        Insert("Shortcut", "sDesk", "DesktopFolder", "PCMONI~1|" + ProductName, "cApp", "[#fApp]", null, desc, null, "app.ico", 0, null, "INSTALLDIR");
        Insert("RemoveFile", "rMenuDir", "cApp", null, "ProgramMenuDir", 2);

        // Major upgrades: remove any older version, refuse to downgrade.
        Insert("Upgrade", UpgradeCode, "0.0.0", version, null, 256 /* min inclusive */, null, "WIX_UPGRADE_DETECTED");
        Insert("Upgrade", UpgradeCode, version, null, null, 2 /* detect only */, null, "NEWERFOUND");
        Insert("LaunchCondition", "VersionNT64", "O PC Monitor requer Windows 64 bits.");
        Insert("LaunchCondition", "NOT NEWERFOUND", "Uma versao mais nova do PC Monitor ja esta instalada.");

        // Custom actions (type 34 = exe by path, +64 ignore exit code, +1024 deferred, +2048 no impersonation).
        var fw = "[System64Folder]netsh.exe advfirewall firewall ";
        Insert("CustomAction", "KillApp", 34 + 64, "System64Folder", "[System64Folder]taskkill.exe /F /T /IM " + AppExe);
        Insert("CustomAction", "CleanAutostart", 34 + 64, "System64Folder",
            "[System64Folder]reg.exe delete HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run /v \"" + ProductName + "\" /f");
        Insert("CustomAction", "FirewallDel", 34 + 64 + 1024 + 2048, "System64Folder", fw + "delete rule name=\"" + ProductName + "\"");
        Insert("CustomAction", "FirewallAdd", 34 + 64 + 1024 + 2048, "System64Folder",
            fw + "add rule name=\"" + ProductName + "\" dir=in action=allow protocol=TCP localport=" + Port + " remoteip=localsubnet");
        // type 18 = exe from the File table, +192 async without waiting; runs in the (unelevated) UI client.
        Insert("CustomAction", "LaunchApp", 18 + 192, "fApp", "--installed");

        Seq("InstallUISequence", new object[] {
            "LaunchConditions", null, 100, "FindRelatedProducts", null, 200,
            "CostInitialize", null, 800, "FileCost", null, 900, "CostFinalize", null, 1000,
            "ExecuteAction", null, 1300, "LaunchApp", "NOT Installed AND NOT REMOVE", 1310,
        });
        Seq("InstallExecuteSequence", new object[] {
            "LaunchConditions", null, 100, "FindRelatedProducts", null, 200,
            "CostInitialize", null, 800, "FileCost", null, 900, "CostFinalize", null, 1000,
            "KillApp", null, 1390, "CleanAutostart", "REMOVE~=\"ALL\" AND NOT UPGRADINGPRODUCTCODE", 1391,
            "InstallValidate", null, 1400, "RemoveExistingProducts", null, 1401,
            "InstallInitialize", null, 1500, "ProcessComponents", null, 1600, "UnpublishFeatures", null, 1800,
            "RemoveShortcuts", null, 3200, "RemoveFiles", null, 3500, "RemoveFolders", null, 3600,
            "CreateFolders", null, 3700, "InstallFiles", null, 4000, "CreateShortcuts", null, 4500,
            "RegisterProduct", null, 6100, "PublishFeatures", null, 6300, "PublishProduct", null, 6400,
            "FirewallDel", null, 6490, "FirewallAdd", "NOT REMOVE~=\"ALL\"", 6500,
            "InstallFinalize", null, 6600,
        });
        // Lets "msiexec /a" unpack the package (used to verify the build without installing).
        Seq("AdminExecuteSequence", new object[] {
            "CostInitialize", null, 800, "FileCost", null, 900, "CostFinalize", null, 1000,
            "InstallValidate", null, 1400, "InstallInitialize", null, 1500,
            "InstallAdminPackage", null, 3900, "InstallFiles", null, 4000, "InstallFinalize", null, 6600,
        });

        Summary(version);
        Check(MsiDatabaseCommit(db), "commit");
        MsiCloseHandle(db);
        Directory.Delete(work, true);
    }

    static string MakeCab(List<Entry> files, string work)
    {
        var ddf = new StringBuilder();
        ddf.AppendLine(".OPTION EXPLICIT");
        ddf.AppendLine(".Set CabinetNameTemplate=app.cab");
        ddf.AppendLine(".Set DiskDirectoryTemplate=\"" + work + "\"");
        ddf.AppendLine(".Set MaxDiskSize=0");
        ddf.AppendLine(".Set Cabinet=on");
        ddf.AppendLine(".Set Compress=on");
        ddf.AppendLine(".Set CompressionType=LZX");
        ddf.AppendLine(".Set CompressionMemory=21");
        ddf.AppendLine(".Set RptFileName=\"" + Path.Combine(work, "cab.rpt") + "\"");
        ddf.AppendLine(".Set InfFileName=\"" + Path.Combine(work, "cab.inf") + "\"");
        foreach (var f in files.OrderBy(x => x.Seq)) ddf.AppendLine("\"" + f.Path + "\" " + f.Key);
        var ddfPath = Path.Combine(work, "app.ddf");
        File.WriteAllText(ddfPath, ddf.ToString(), Encoding.Default);

        var p = Process.Start(new ProcessStartInfo("makecab.exe", "/F \"" + ddfPath + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true });
        var output = p.StandardOutput.ReadToEnd();
        p.WaitForExit();
        var cab = Path.Combine(work, "app.cab");
        if (p.ExitCode != 0 || !File.Exists(cab)) throw new Exception("makecab falhou:\n" + output);
        return cab;
    }

    /* ---------------- schema ---------------- */

    static void CreateTables()
    {
        var sql = new[] {
            "CREATE TABLE `Property` (`Property` CHAR(72) NOT NULL, `Value` LONGCHAR NOT NULL LOCALIZABLE PRIMARY KEY `Property`)",
            "CREATE TABLE `Directory` (`Directory` CHAR(72) NOT NULL, `Directory_Parent` CHAR(72), `DefaultDir` CHAR(255) NOT NULL LOCALIZABLE PRIMARY KEY `Directory`)",
            "CREATE TABLE `Feature` (`Feature` CHAR(38) NOT NULL, `Feature_Parent` CHAR(38), `Title` CHAR(64) LOCALIZABLE, `Description` CHAR(255) LOCALIZABLE, `Display` SHORT, `Level` SHORT NOT NULL, `Directory_` CHAR(72), `Attributes` SHORT NOT NULL PRIMARY KEY `Feature`)",
            "CREATE TABLE `Component` (`Component` CHAR(72) NOT NULL, `ComponentId` CHAR(38), `Directory_` CHAR(72) NOT NULL, `Attributes` SHORT NOT NULL, `Condition` CHAR(255), `KeyPath` CHAR(72) PRIMARY KEY `Component`)",
            "CREATE TABLE `FeatureComponents` (`Feature_` CHAR(38) NOT NULL, `Component_` CHAR(72) NOT NULL PRIMARY KEY `Feature_`, `Component_`)",
            "CREATE TABLE `File` (`File` CHAR(72) NOT NULL, `Component_` CHAR(72) NOT NULL, `FileName` CHAR(255) NOT NULL LOCALIZABLE, `FileSize` LONG NOT NULL, `Version` CHAR(72), `Language` CHAR(20), `Attributes` SHORT, `Sequence` LONG NOT NULL PRIMARY KEY `File`)",
            "CREATE TABLE `Media` (`DiskId` SHORT NOT NULL, `LastSequence` LONG NOT NULL, `DiskPrompt` CHAR(64) LOCALIZABLE, `Cabinet` CHAR(255), `VolumeLabel` CHAR(32), `Source` CHAR(72) PRIMARY KEY `DiskId`)",
            "CREATE TABLE `Icon` (`Name` CHAR(72) NOT NULL, `Data` OBJECT NOT NULL PRIMARY KEY `Name`)",
            "CREATE TABLE `Shortcut` (`Shortcut` CHAR(72) NOT NULL, `Directory_` CHAR(72) NOT NULL, `Name` CHAR(128) NOT NULL LOCALIZABLE, `Component_` CHAR(72) NOT NULL, `Target` CHAR(72) NOT NULL, `Arguments` CHAR(255), `Description` CHAR(255) LOCALIZABLE, `Hotkey` SHORT, `Icon_` CHAR(72), `IconIndex` SHORT, `ShowCmd` SHORT, `WkDir` CHAR(72) PRIMARY KEY `Shortcut`)",
            "CREATE TABLE `RemoveFile` (`FileKey` CHAR(72) NOT NULL, `Component_` CHAR(72) NOT NULL, `FileName` CHAR(255) LOCALIZABLE, `DirProperty` CHAR(72) NOT NULL, `InstallMode` SHORT NOT NULL PRIMARY KEY `FileKey`)",
            "CREATE TABLE `Upgrade` (`UpgradeCode` CHAR(38) NOT NULL, `VersionMin` CHAR(20), `VersionMax` CHAR(20), `Language` CHAR(255), `Attributes` LONG NOT NULL, `Remove` CHAR(255), `ActionProperty` CHAR(72) NOT NULL PRIMARY KEY `UpgradeCode`, `VersionMin`, `VersionMax`, `Language`, `Attributes`)",
            "CREATE TABLE `LaunchCondition` (`Condition` CHAR(255) NOT NULL, `Description` CHAR(255) NOT NULL LOCALIZABLE PRIMARY KEY `Condition`)",
            "CREATE TABLE `CustomAction` (`Action` CHAR(72) NOT NULL, `Type` SHORT NOT NULL, `Source` CHAR(72), `Target` CHAR(255) PRIMARY KEY `Action`)",
            "CREATE TABLE `InstallUISequence` (`Action` CHAR(72) NOT NULL, `Condition` CHAR(255), `Sequence` SHORT PRIMARY KEY `Action`)",
            "CREATE TABLE `InstallExecuteSequence` (`Action` CHAR(72) NOT NULL, `Condition` CHAR(255), `Sequence` SHORT PRIMARY KEY `Action`)",
            "CREATE TABLE `AdminExecuteSequence` (`Action` CHAR(72) NOT NULL, `Condition` CHAR(255), `Sequence` SHORT PRIMARY KEY `Action`)",
        };
        foreach (var q in sql) Exec(q);
    }

    static void Props(Dictionary<string, string> props)
    {
        foreach (var kv in props) Insert("Property", kv.Key, kv.Value);
    }

    static void Seq(string table, object[] rows)
    {
        for (int i = 0; i < rows.Length; i += 3) Insert(table, rows[i], rows[i + 1], rows[i + 2]);
    }

    static void Summary(string version)
    {
        IntPtr si;
        Check(MsiGetSummaryInformation(db, null, 20, out si), "summary");
        var now = DateTime.Now.ToFileTime();
        var ft = new FILETIME { dwLowDateTime = (int)(now & 0xFFFFFFFF), dwHighDateTime = (int)(now >> 32) };
        var none = new FILETIME();
        Action<uint, string> s = (id, v) => Check(MsiSummaryInfoSetProperty(si, id, 30 /* VT_LPSTR */, 0, ref none, v), "summary " + id);
        Action<uint, uint, int> n = (id, vt, v) => Check(MsiSummaryInfoSetProperty(si, id, vt, v, ref none, null), "summary " + id);
        n(1, 2, 1252);
        s(2, "Installation Database");
        s(3, ProductName + " " + version);
        s(4, Manufacturer);
        s(5, "Installer, MSI, PC Monitor");
        s(6, "Instala o servidor e o painel do PC Monitor.");
        s(7, "x64;1046");
        s(9, Guid.NewGuid().ToString("B").ToUpperInvariant());
        Check(MsiSummaryInfoSetProperty(si, 12, 64 /* VT_FILETIME */, 0, ref ft, null), "summary 12");
        Check(MsiSummaryInfoSetProperty(si, 13, 64, 0, ref ft, null), "summary 13");
        n(14, 3, 500);
        n(15, 3, 2);   // compressed, long file names
        s(18, "PC Monitor MsiBuilder");
        n(19, 3, 2);
        Check(MsiSummaryInfoPersist(si), "summary persist");
        MsiCloseHandle(si);
    }

    /* ---------------- msi.dll helpers ---------------- */

    sealed class StreamRef { public readonly string Path; public StreamRef(string p) { Path = p; } }

    static void Exec(string sql)
    {
        IntPtr view;
        Check(MsiDatabaseOpenView(db, sql, out view), sql);
        Check(MsiViewExecute(view, IntPtr.Zero), sql);
        MsiViewClose(view);
        MsiCloseHandle(view);
    }

    static void Insert(string table, params object[] values)
    {
        IntPtr view;
        Check(MsiDatabaseOpenView(db, "SELECT * FROM `" + table + "`", out view), table);
        Check(MsiViewExecute(view, IntPtr.Zero), table);
        var rec = MsiCreateRecord((uint)values.Length);
        for (int i = 0; i < values.Length; i++)
        {
            var v = values[i];
            uint field = (uint)(i + 1);
            if (v == null) continue;
            if (v is int) Check(MsiRecordSetInteger(rec, field, (int)v), table);
            else if (v is StreamRef) Check(MsiRecordSetStream(rec, field, ((StreamRef)v).Path), table);
            else Check(MsiRecordSetString(rec, field, v.ToString()), table);
        }
        Check(MsiViewModify(view, 1 /* MSIMODIFY_INSERT */, rec), table + " " + string.Join(", ", values.Select(x => x == null ? "null" : x.ToString())));
        MsiCloseHandle(rec);
        MsiViewClose(view);
        MsiCloseHandle(view);
    }

    static void Check(uint rc, string what)
    {
        if (rc == 0) return;
        var detail = "";
        var err = MsiGetLastErrorRecord();
        if (err != IntPtr.Zero)
        {
            uint len = 1024;
            var sb = new StringBuilder((int)len);
            MsiFormatRecord(IntPtr.Zero, err, sb, ref len);
            detail = " — " + sb;
            MsiCloseHandle(err);
        }
        throw new Exception("msi.dll " + rc + " em [" + what + "]" + detail);
    }

    /// <summary>Deterministic GUID so components and product codes stay stable across builds.</summary>
    static string StableGuid(string seed)
    {
        using (var md5 = MD5.Create())
        {
            var b = md5.ComputeHash(Encoding.UTF8.GetBytes("pc-monitor:" + seed));
            b[6] = (byte)((b[6] & 0x0F) | 0x30);
            b[8] = (byte)((b[8] & 0x3F) | 0x80);
            return new Guid(b).ToString("B").ToUpperInvariant();
        }
    }

    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiOpenDatabase(string path, IntPtr persist, out IntPtr handle);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiDatabaseOpenView(IntPtr db, string query, out IntPtr view);
    [DllImport("msi.dll")] static extern uint MsiViewExecute(IntPtr view, IntPtr record);
    [DllImport("msi.dll")] static extern uint MsiViewModify(IntPtr view, int mode, IntPtr record);
    [DllImport("msi.dll")] static extern uint MsiViewClose(IntPtr view);
    [DllImport("msi.dll")] static extern uint MsiCloseHandle(IntPtr handle);
    [DllImport("msi.dll")] static extern IntPtr MsiCreateRecord(uint count);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiRecordSetString(IntPtr rec, uint field, string value);
    [DllImport("msi.dll")] static extern uint MsiRecordSetInteger(IntPtr rec, uint field, int value);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiRecordSetStream(IntPtr rec, uint field, string path);
    [DllImport("msi.dll")] static extern uint MsiDatabaseCommit(IntPtr db);
    [DllImport("msi.dll")] static extern IntPtr MsiGetLastErrorRecord();
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiFormatRecord(IntPtr install, IntPtr rec, StringBuilder buf, ref uint len);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiGetSummaryInformation(IntPtr db, string path, uint updateCount, out IntPtr summary);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiSummaryInfoSetProperty(IntPtr summary, uint property, uint dataType, int intValue, ref FILETIME ft, string value);
    [DllImport("msi.dll")] static extern uint MsiSummaryInfoPersist(IntPtr summary);
}
