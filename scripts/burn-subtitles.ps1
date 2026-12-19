<#
  Burn the Turkish subtitles (demo\artci-demo-90s.tr.ass (generated from the .srt; 1080p layout)) into the demo video.

    powershell -ExecutionPolicy Bypass -File scripts\burn-subtitles.ps1

  Output: demo\artci-demo-90s-altyazi.mp4 (same length, 1080p30). Subtitles sit just above the scene banner.
  Then add the voice-over to it:
    powershell -ExecutionPolicy Bypass -File scripts\mux-audio.ps1 -Video demo\artci-demo-90s-altyazi.mp4 -Out demo\artci-demo-90s-final.mp4
#>
param(
  [string]$Video = "",
  [string]$Srt = "artci-demo-90s.tr.ass",
  [string]$Out = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$demo = Join-Path $root "demo"
if (-not $Video) { $Video = Join-Path $demo "artci-demo-90s.mp4" }
if (-not $Out) { $Out = Join-Path $demo "artci-demo-90s-altyazi.mp4" }
if (-not (Test-Path $Video)) { throw "Video not found: $Video" }
if (-not (Test-Path (Join-Path $demo $Srt))) { throw "Subtitle file not found: demo\$Srt" }

$ffmpeg = Join-Path $root "scripts\node_modules\ffmpeg-static\ffmpeg.exe"
if (-not (Test-Path $ffmpeg)) {
  $cmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
  if ($null -eq $cmd) { throw "ffmpeg not found: run 'npm install' in scripts\ or install ffmpeg" }
  $ffmpeg = $cmd.Source
}

# The subtitles filter is run from demo\ with a relative file name (Windows drive colons break filter escaping).
Push-Location $demo
try {
  & $ffmpeg -y -loglevel error -i $Video -vf "ass=${Srt}" -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -r 30 -c:a copy -movflags +faststart $Out
  if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed ($LASTEXITCODE)" }
} finally { Pop-Location }
Write-Host "OK -> $Out"
