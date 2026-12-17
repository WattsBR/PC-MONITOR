# Sensor agent: prints one JSON line per sample on stdout.
# Static info comes from CIM; live values from PDH with English counter paths,
# so it works the same on any Windows UI language and needs no admin rights.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$IntervalMs = if ($env:AGENT_INTERVAL_MS) { [int]$env:AGENT_INTERVAL_MS } else { 1000 }

function Emit($type, $data) {
  [Console]::Out.WriteLine((@{ type = $type; data = $data } | ConvertTo-Json -Depth 8 -Compress))
  [Console]::Out.Flush()
}

# ---------- static info (once) ----------
$cpu  = Get-CimInstance Win32_Processor | Select-Object -First 1
$os   = Get-CimInstance Win32_OperatingSystem
$cs   = Get-CimInstance Win32_ComputerSystem
$csp  = Get-CimInstance Win32_ComputerSystemProduct
$bios = Get-CimInstance Win32_BIOS
$maxMhz = [double]$cpu.MaxClockSpeed

$memTypes = @{ 20 = 'DDR'; 21 = 'DDR2'; 24 = 'DDR3'; 26 = 'DDR4'; 34 = 'DDR5'; 35 = 'LPDDR5' }
$modules = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
  @{ capacity = [double]$_.Capacity; speed = $_.Speed; configured = $_.ConfiguredClockSpeed
     type = $memTypes[[int]$_.SMBIOSMemoryType]; manufacturer = $_.Manufacturer; slot = $_.DeviceLocator }
})

$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  @{ name = $_.Name; driver = $_.DriverVersion; width = $_.CurrentHorizontalResolution
     height = $_.CurrentVerticalResolution; refresh = $_.CurrentRefreshRate }
})

$physDisks = @(Get-CimInstance -Namespace root\microsoft\windows\storage MSFT_PhysicalDisk | ForEach-Object {
  @{ model = $_.FriendlyName; size = [double]$_.Size
     media = @{ 3 = 'HDD'; 4 = 'SSD'; 5 = 'SCM' }[[int]$_.MediaType]
     bus = @{ 7 = 'USB'; 11 = 'SATA'; 17 = 'NVMe' }[[int]$_.BusType]
     health = @{ 0 = 'OK'; 1 = 'Atenção'; 2 = 'Falha' }[[int]$_.HealthStatus] }
})

# Design capacity / chemistry are only reliable from the battery report.
$battery = $null
$wb = Get-CimInstance Win32_Battery | Select-Object -First 1
if ($wb) {
  $battery = @{ name = $wb.Name; deviceId = $wb.DeviceID.Trim() }
  $rep = Join-Path $env:TEMP "pcmon-battery.xml"
  powercfg /batteryreport /xml /output $rep | Out-Null
  if (Test-Path $rep) {
    [xml]$x = Get-Content $rep
    $b = @($x.BatteryReport.Batteries.Battery)[0]
    if ($b) {
      $battery.manufacturer = $b.Manufacturer
      $battery.chemistry = $b.Chemistry
      $battery.designCapacity = [double]$b.DesignCapacity
      $battery.fullChargeCapacity = [double]$b.FullChargeCapacity
      $battery.cycleCount = [int]$b.CycleCount
    }
    Remove-Item $rep -Force
  }
}

Emit 'static' @{
  cpu = @{ name = $cpu.Name.Trim(); cores = $cpu.NumberOfCores; threads = $cpu.NumberOfLogicalProcessors
           maxMhz = $maxMhz; l2 = $cpu.L2CacheSize; l3 = $cpu.L3CacheSize; socket = $cpu.SocketDesignation }
  os = @{ caption = $os.Caption; version = $os.Version; build = $os.BuildNumber; arch = $os.OSArchitecture
          boot = $os.LastBootUpTime.ToString('o') }
  system = @{ manufacturer = $cs.Manufacturer; model = $cs.Model; family = $cs.SystemFamily
              product = $csp.Version; bios = $bios.SMBIOSBIOSVersion }
  memory = @{ total = [double]$cs.TotalPhysicalMemory; modules = $modules
              installed = [double](($modules | ForEach-Object { $_.capacity }) | Measure-Object -Sum).Sum }
  gpus = $gpus
  disks = $physDisks
  battery = $battery
}

# ---------- live samples ----------
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class Pdh {
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQuery(string src, IntPtr user, out IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounter(IntPtr q, string path, IntPtr user, out IntPtr c);
  [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhGetFormattedCounterArray(IntPtr c, uint fmt, ref uint size, out uint count, IntPtr buf);
  IntPtr q;
  Dictionary<string, IntPtr> counters = new Dictionary<string, IntPtr>();
  public Pdh() { PdhOpenQuery(null, IntPtr.Zero, out q); }
  public bool Add(string key, string path) {
    IntPtr c;
    if (PdhAddEnglishCounter(q, path, IntPtr.Zero, out c) != 0) return false;
    counters[key] = c; return true;
  }
  public void Collect() { PdhCollectQueryData(q); }
  // PDH_FMT_DOUBLE | PDH_FMT_NOCAP100; duplicate instance names are summed.
  public Dictionary<string, double> Read(string key) {
    var r = new Dictionary<string, double>();
    IntPtr c;
    if (!counters.TryGetValue(key, out c)) return r;
    uint size = 0, count = 0;
    PdhGetFormattedCounterArray(c, 0x8200, ref size, out count, IntPtr.Zero);
    if (size == 0) return r;
    IntPtr buf = Marshal.AllocHGlobal((int)size);
    try {
      if (PdhGetFormattedCounterArray(c, 0x8200, ref size, out count, buf) != 0) return r;
      int stride = IntPtr.Size + 16;
      for (int i = 0; i < count; i++) {
        IntPtr item = new IntPtr(buf.ToInt64() + i * stride);
        string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(item));
        int status = Marshal.ReadInt32(item, IntPtr.Size);
        if (status != 0 && status != 1) continue;
        double v = BitConverter.Int64BitsToDouble(Marshal.ReadInt64(item, IntPtr.Size + 8));
        double prev;
        r[name] = r.TryGetValue(name, out prev) ? prev + v : v;
      }
    } finally { Marshal.FreeHGlobal(buf); }
    return r;
  }
  public double One(string key) { foreach (var v in Read(key).Values) return v; return 0; }
}
"@

$pdh = [Pdh]::new()
$paths = [ordered]@{
  cpuTime   = '\Processor Information(*)\% Processor Time'
  cpuUtil   = '\Processor Information(*)\% Processor Utility'
  cpuPerf   = '\Processor Information(*)\% Processor Performance'
  tz        = '\Thermal Zone Information(*)\High Precision Temperature'
  memAvail  = '\Memory\Available Bytes'
  memCache  = '\Memory\Cache Bytes'
  memCommit = '\Memory\Committed Bytes'
  memLimit  = '\Memory\Commit Limit'
  memStbCore = '\Memory\Standby Cache Core Bytes'
  memStbNorm = '\Memory\Standby Cache Normal Priority Bytes'
  memStbRes  = '\Memory\Standby Cache Reserve Bytes'
  memMod    = '\Memory\Modified Page List Bytes'
  memFree   = '\Memory\Free & Zero Page List Bytes'
  memPoolP  = '\Memory\Pool Paged Bytes'
  memPoolN  = '\Memory\Pool Nonpaged Bytes'
  memPages  = '\Memory\Pages/sec'
  memFaults = '\Memory\Page Faults/sec'
  pageUse   = '\Paging File(*)\% Usage'
  memZip    = '\Process V2(Memory Compression*)\Working Set'
  netRx     = '\Network Interface(*)\Bytes Received/sec'
  netTx     = '\Network Interface(*)\Bytes Sent/sec'
  netBw     = '\Network Interface(*)\Current Bandwidth'
  dRead     = '\PhysicalDisk(*)\Disk Read Bytes/sec'
  dWrite    = '\PhysicalDisk(*)\Disk Write Bytes/sec'
  dIdle     = '\PhysicalDisk(*)\% Idle Time'
  gpuEng    = '\GPU Engine(*)\Utilization Percentage'
  gpuDed    = '\GPU Adapter Memory(*)\Dedicated Usage'
  gpuSh     = '\GPU Adapter Memory(*)\Shared Usage'
}
foreach ($k in $paths.Keys) { $null = $pdh.Add($k, $paths[$k]) }
# "Process V2" (Win10 1903+) names instances "name:pid"; older systems fall back to "Process".
if (-not ($pdh.Add('pCpu', '\Process V2(*)\% Processor Time') -and $pdh.Add('pMem', '\Process V2(*)\Working Set - Private'))) {
  $null = $pdh.Add('pCpu', '\Process(*)\% Processor Time'); $null = $pdh.Add('pMem', '\Process(*)\Working Set - Private')
}
$pdh.Collect()

$tick = 0
$slow = @{ volumes = @(); plan = $null; pagefiles = @() }
$logical = [Environment]::ProcessorCount
$memTotal = [double]$cs.TotalPhysicalMemory
$sampleMs = 0

while ($true) {
  Start-Sleep -Milliseconds ([math]::Max(50, $IntervalMs - $sampleMs))
  $t0 = [Diagnostics.Stopwatch]::StartNew()
  $pdh.Collect()

  $ct = $pdh.Read('cpuTime'); $cu = $pdh.Read('cpuUtil'); $cp = $pdh.Read('cpuPerf')
  $cores = @($ct.Keys | Where-Object { $_ -notmatch '_Total' } | Sort-Object { [int]($_ -split ',')[1] } | ForEach-Object {
    @{ id = [int]($_ -split ',')[1]; load = [math]::Round($ct[$_], 1); util = [math]::Round($cu[$_], 1)
       mhz = [math]::Round($maxMhz * $cp[$_] / 100) }
  })

  $tz = $pdh.Read('tz')
  $thermal = @($tz.Keys | Sort-Object | ForEach-Object {
    @{ name = ($_ -replace '^\\_TZ\.', ''); celsius = [math]::Round($tz[$_] / 10 - 273.15, 1) }
  })

  $bat = $null
  if ($battery) {
    $w = Get-CimInstance Win32_Battery | Select-Object -First 1
    $s = Get-CimInstance -Namespace root\wmi BatteryStatus | Select-Object -First 1
    $bat = @{ percent = $w.EstimatedChargeRemaining; status = $w.BatteryStatus
              runtimeMin = $(if ($w.EstimatedRunTime -lt 71582788) { $w.EstimatedRunTime } else { $null })
              voltageMv = $s.Voltage; chargeRateMw = $s.ChargeRate; dischargeRateMw = $s.DischargeRate
              remainingMwh = $s.RemainingCapacity; online = $s.PowerOnline; charging = $s.Charging }
  }

  $rx = $pdh.Read('netRx'); $tx = $pdh.Read('netTx'); $bw = $pdh.Read('netBw')
  $net = @($bw.Keys | Where-Object { $bw[$_] -gt 0 -and $_ -notmatch 'Loopback|isatap|Teredo|Pseudo' } | ForEach-Object {
    @{ name = $_; rx = $rx[$_]; tx = $tx[$_]; bandwidth = $bw[$_] }
  })

  $dr = $pdh.Read('dRead'); $dw = $pdh.Read('dWrite'); $di = $pdh.Read('dIdle')
  $disk = @($dr.Keys | Where-Object { $_ -ne '_Total' } | ForEach-Object {
    @{ name = $_; read = $dr[$_]; write = $dw[$_]; busy = [math]::Round([math]::Max(0, 100 - $di[$_]), 1) }
  })

  # Task Manager style: sum per adapter + engine type across processes, then max per type.
  $grp = @{}
  $eng = $pdh.Read('gpuEng')
  foreach ($k in $eng.Keys) {
    if ($k -match 'luid_(0x[0-9A-Fa-f]+_0x[0-9A-Fa-f]+).*engtype_(.+)$') {
      $g = "$($Matches[1])|$($Matches[2])"; $grp[$g] = [double]$grp[$g] + $eng[$k]
    }
  }
  $byType = @{}
  foreach ($g in $grp.Keys) {
    $type = ($g -split '\|')[1]
    $byType[$type] = [math]::Round([math]::Min(100, [math]::Max([double]$byType[$type], $grp[$g])), 1)
  }
  $ded = $pdh.Read('gpuDed'); $sh = $pdh.Read('gpuSh')
  $topGpu = $ded.Keys | Sort-Object { $ded[$_] } -Descending | Select-Object -First 1
  $gpu = @{ engines = $byType
            dedicated = $(if ($topGpu) { $ded[$topGpu] } else { 0 })
            shared = $(if ($topGpu) { $sh[$topGpu] } else { 0 })
            load = $(if ($byType.Count) { ($byType.Values | Measure-Object -Maximum).Maximum } else { 0 }) }

  $pc = $pdh.Read('pCpu'); $pm = $pdh.Read('pMem')
  $procs = @($pc.Keys | Where-Object { $_ -notmatch '^(_Total|Idle)(:|$)' } | ForEach-Object {
    $n, $id = $_ -split ':', 2
    [pscustomobject]@{ pid = [int]$id; name = ($n -replace '#\d+$', ''); cpu = [math]::Round($pc[$_] / $logical, 1); mem = $pm[$_] }
  })
  $processes = @($procs | Sort-Object cpu, mem -Descending | Select-Object -First 12)
  $topMem = @($procs | Sort-Object mem -Descending | Select-Object -First 12)

  if ($tick % 10 -eq 0) {
    $slow.pagefiles = @(Get-CimInstance Win32_PageFileUsage | ForEach-Object {
      @{ name = $_.Name; size = [double]$_.AllocatedBaseSize * 1MB; used = [double]$_.CurrentUsage * 1MB; peak = [double]$_.PeakUsage * 1MB }
    })
    $slow.volumes = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
      @{ id = $_.DeviceID; label = $_.VolumeName; fs = $_.FileSystem; size = [double]$_.Size; free = [double]$_.FreeSpace }
    })
    if ((powercfg /getactivescheme) -match '\((.+)\)') { $slow.plan = $Matches[1] }
  }

  $tot = '_Total'
  $sampleMs = $t0.ElapsedMilliseconds
  Emit 'tick' @{
    cpu = @{ load = [math]::Round($ct[$tot], 1); util = [math]::Round($cu[$tot], 1)
             mhz = [math]::Round($maxMhz * $cp[$tot] / 100); cores = $cores }
    thermal = $thermal
    memory = @{ total = $memTotal; available = $pdh.One('memAvail'); cache = $pdh.One('memCache')
                committed = $pdh.One('memCommit'); commitLimit = $pdh.One('memLimit')
                standby = $pdh.One('memStbCore') + $pdh.One('memStbNorm') + $pdh.One('memStbRes')
                modified = $pdh.One('memMod'); free = $pdh.One('memFree')
                poolPaged = $pdh.One('memPoolP'); poolNonpaged = $pdh.One('memPoolN')
                pagesPerSec = [math]::Round($pdh.One('memPages'), 1); faultsPerSec = [math]::Round($pdh.One('memFaults'))
                compressed = $pdh.One('memZip'); pagefileUse = [math]::Round([double]$pdh.Read('pageUse')['_Total'], 1)
                pagefiles = $slow.pagefiles }
    battery = $bat
    net = $net
    disk = $disk
    volumes = $slow.volumes
    gpu = $gpu
    processes = $processes
    topMem = $topMem
    allProcs = $procs
    processCount = $procs.Count
    powerPlan = $slow.plan
    sampleMs = $sampleMs
  }
  $tick++
}
