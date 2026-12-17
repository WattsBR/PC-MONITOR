# Renders the PWA icons (same drawing as make-icon.ps1) into public/.
# "any" icons keep the rounded square; "maskable" and Apple icons are full-bleed squares,
# with the line kept inside the central safe zone so launchers can crop them.
param([string]$OutDir = (Join-Path $PSScriptRoot '..\public'))
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $OutDir | Out-Null

function Render([int]$s, [bool]$fullBleed, [string]$file) {
  $bmp = New-Object Drawing.Bitmap $s, $s
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  $green = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 18, 184, 99))
  if ($fullBleed) {
    $g.FillRectangle($green, 0, 0, $s, $s)
    $k = $s / 32.0 * 0.72; $off = $s * 0.14   # drawing scaled into the safe zone
  } else {
    $k = $s / 32.0; $off = 0
    $r = 9 * $k; $d = 2 * $r; $w = $s - 1
    $path = New-Object Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $d, $d, 180, 90); $path.AddArc($w - $d, 0, $d, $d, 270, 90)
    $path.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $path.AddArc(0, $w - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    $g.FillPath($green, $path)
  }
  $pen = New-Object Drawing.Pen ([Drawing.Color]::White), (2.6 * $k)
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $pts = @(@(7, 19), @(12, 13), @(16, 17), @(21, 9), @(25, 14)) | ForEach-Object { New-Object Drawing.PointF ($off + $_[0] * $k), ($off + $_[1] * $k) }
  $g.DrawLines($pen, [Drawing.PointF[]]$pts)
  $g.Dispose()
  $bmp.Save((Join-Path $OutDir $file), [Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

Render 192 $false 'icon-192.png'
Render 512 $false 'icon-512.png'
Render 512 $true 'icon-maskable-512.png'
Render 180 $true 'apple-touch-icon.png'
