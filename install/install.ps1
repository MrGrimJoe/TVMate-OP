# TVmate OP installer for Windows. Installs only what is missing. Use -Plan to preview.
param([switch]$Plan)
$ErrorActionPreference = 'Stop'
$base = if ($env:TVMATE_BASE_URL) { $env:TVMATE_BASE_URL } else { 'https://github.com/MrGrimJoe/TVMate-OP/releases/latest/download' }

Write-Host 'Windows needs: the app, VLC or mpv for difficult streams'
$players = @("$env:ProgramFiles\VideoLAN\VLC\vlc.exe", "${env:ProgramFiles(x86)}\VideoLAN\VLC\vlc.exe", "$env:ProgramFiles\mpv\mpv.exe")
$hasPlayer = ($players | Where-Object { Test-Path $_ }) -or (Get-Command mpv, vlc -ErrorAction SilentlyContinue)
if (-not $hasPlayer) {
    Write-Host '  -> winget install VideoLAN.VLC'
    if (-not $Plan) {
        winget install --id VideoLAN.VLC -e --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) { throw 'VLC could not be installed.' }
    }
}

# The installer is x64; Windows on ARM runs it through emulation.
$file = 'tvmate-op-win-x64.exe'
Write-Host "  -> download and run $file"
if ($Plan) { Write-Host 'Plan only: nothing was changed.'; return }

$path = Join-Path $env:TEMP $file
Invoke-WebRequest "$base/$file" -OutFile $path -UseBasicParsing
$sums = (Invoke-WebRequest "$base/SHA256SUMS" -UseBasicParsing).Content
if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
$line = $sums -split "`n" | Where-Object { $_.Trim().EndsWith(" $file") }
if (-not $line -or ($line.Trim() -split '\s+')[0] -ne (Get-FileHash $path -Algorithm SHA256).Hash) { throw "Checksum mismatch for $file" }
Start-Process $path -Wait
Remove-Item $path
Write-Host 'Done.'
