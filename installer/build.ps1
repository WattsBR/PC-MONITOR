# Builds installer\out\PCMonitor-<versao>-x64.msi
# Needs only what ships with Windows (.NET Framework csc, makecab, msi.dll) plus the local Node.js.
param([string]$Version)
$ErrorActionPreference = 'Stop'

$root  = Split-Path $PSScriptRoot
$out   = Join-Path $PSScriptRoot 'out'
$stage = Join-Path $out 'stage'
$csc   = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not $Version) { $Version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version }
$node = (Get-Command node -ErrorAction Stop).Source

function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Run($exe, [string[]]$a) { & $exe @a; if ($LASTEXITCODE) { throw "$exe falhou ($LASTEXITCODE)" } }

Step "Compilando o frontend"
Push-Location $root
try { Run 'npm.cmd' @('run', 'build') } finally { Pop-Location }

Step "Montando arquivos em $stage"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force "$stage\node", "$stage\server" | Out-Null
Copy-Item $node "$stage\node\node.exe"
$nodeLicense = Join-Path (Split-Path $node) 'LICENSE'
if (Test-Path $nodeLicense) { Copy-Item $nodeLicense "$stage\node\LICENSE" }
Copy-Item "$root\server\*.mjs", "$root\server\agent.ps1" "$stage\server" -Exclude '*.test.mjs'
# The server reads its version from ../package.json; ship a minimal one.
[IO.File]::WriteAllText("$stage\package.json", (@{ name = 'pc-monitor'; version = $Version; private = $true } | ConvertTo-Json))
Copy-Item "$root\dist" "$stage\dist" -Recurse
Copy-Item "$root\README.md" "$stage\LEIA-ME.md"

Step "Gerando ícone"
$icon = Join-Path $out 'app.ico'
& (Join-Path $PSScriptRoot 'make-icon.ps1') -OutPath $icon

Step "Compilando PCMonitor.exe (bandeja)"
$v4 = ($Version -split '[.-]')[0..2] -join '.'
$asm = Join-Path $out 'AssemblyInfo.cs'
@"
using System.Reflection;
[assembly: AssemblyTitle("PC Monitor")]
[assembly: AssemblyProduct("PC Monitor")]
[assembly: AssemblyDescription("Painel de recursos do PC na rede local")]
[assembly: AssemblyVersion("$v4.0")]
[assembly: AssemblyFileVersion("$v4.0")]
"@ | Set-Content $asm -Encoding UTF8
Run $csc @('/nologo', '/target:winexe', '/optimize+', '/platform:x64', '/codepage:65001', "/win32icon:$icon",
  "/out:$stage\PCMonitor.exe", '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll',
  "$PSScriptRoot\tray\PCMonitor.cs", $asm)

Step "Compilando MsiBuilder"
$builder = Join-Path $out 'MsiBuilder.exe'
Run $csc @('/nologo', '/target:exe', '/optimize+', '/codepage:65001', "/out:$builder", '/r:System.Core.dll', "$PSScriptRoot\tools\MsiBuilder.cs")

Step "Gerando MSI $v4"
$msi = Join-Path $out "PCMonitor-$v4-x64.msi"
Run $builder @($stage, $msi, $v4, $icon)
