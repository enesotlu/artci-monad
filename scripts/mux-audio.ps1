<#
  Merge a voice-over into the demo video (video stream copied, no re-encode).

    powershell -ExecutionPolicy Bypass -File scripts\mux-audio.ps1
    powershell -ExecutionPolicy Bypass -File scripts\mux-audio.ps1 -Audio demo\voiceover.m4a

  Input : demo\artci-demo-90s.mp4 + demo\voiceover.mp3 (or .m4a / .wav)
  Output: demo\artci-demo-90s-voice.mp4 — cut to the video length, so it never exceeds 90 s.
  ffmpeg: uses scripts\node_modules\ffmpeg-static (npm install in scripts\) or ffmpeg on PATH.
#>
param(
  [string]$Video = "",
  [string]$Audio = "",
  [string]$Out = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $Video) { $Video = Join-Path $root "demo\artci-demo-90s.mp4" }
if (-not $Out) { $Out = Join-Path $root "demo\artci-demo-90s-voice.mp4" }
if (-not $Audio) {
  foreach ($ext in "mp3", "m4a", "wav") {
    $c = Join-Path $root "demo\voiceover.$ext"
    if (Test-Path $c) { $Audio = $c; break }
  }
}
if (-not (Test-Path $Video)) { throw "Video not found: $Video (run: cd scripts; npx tsx record-demo-video.ts)" }
if (-not $Audio -or -not (Test-Path $Audio)) { throw "Voice-over not found: put demo\voiceover.mp3 (or .m4a / .wav) or pass -Audio" }

$ffmpeg = Join-Path $root "scripts\node_modules\ffmpeg-static\ffmpeg.exe"
if (-not (Test-Path $ffmpeg)) {
  $cmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
  if ($null -eq $cmd) { throw "ffmpeg not found: run 'npm install' in scripts\ or install ffmpeg" }
  $ffmpeg = $cmd.Source
}

# Video copied as is; audio to AAC 192k; -shortest cuts a longer voice-over at the video's end.
& $ffmpeg -y -loglevel error -i $Video -i $Audio -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart $Out
if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed ($LASTEXITCODE)" }
Write-Host "OK -> $Out"
