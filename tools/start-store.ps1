param([switch]$Practice, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$local = Join-Path $backend '.local'
$python = Join-Path $backend '.venv\Scripts\python.exe'
$mode = if ($Practice) { 'practice' } else { 'development' }
$api = if ($Practice) { 8022 } else { 8000 }
$ui = if ($Practice) { 5122 } else { 5173 }
$site = "http://127.0.0.1:$ui"

function Test-LismatrixListener([int]$Port) {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    return [bool]($listeners | Where-Object { $_.Port -eq $Port -and $_.Address.ToString() -eq '127.0.0.1' })
}

function Wait-LismatrixHealth([string]$Base) {
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $reply = Invoke-RestMethod -Uri "$Base/api/v1/health" -TimeoutSec 2 -MaximumRedirection 0
            if ($reply.service -eq 'ok' -and $reply.database -eq 'ok') { return }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    throw "Lismatrix belum siap di $Base. Periksa PostgreSQL dan log di backend\.local."
}

if (!(Test-LismatrixListener 15432)) {
    $ctl = Join-Path $local 'pgsql\bin\pg_ctl.exe'
    $data = Join-Path $local 'pgdata-16.16'
    & $ctl -D $data -l (Join-Path $local 'postgres16.log') -w start
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL gagal dimulai.' }
}
if (!(Test-LismatrixListener $api)) {
    $arguments = if ($Practice) { 'practice.py serve' } else { '-m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log' }
    Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $backend -WindowStyle Hidden -RedirectStandardError (Join-Path $local "start-$api.log")
}
Wait-LismatrixHealth "http://127.0.0.1:$api"
if (!(Test-LismatrixListener $ui)) {
    $node = (Get-Command node.exe).Source
    Start-Process -FilePath $node -ArgumentList "node_modules/vite/bin/vite.js --mode $mode" -WorkingDirectory $frontend -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local "vite-$ui.log") -RedirectStandardError (Join-Path $local "start-$ui.log")
}
Wait-LismatrixHealth $site
$page = Invoke-WebRequest -UseBasicParsing -Uri $site -TimeoutSec 5 -MaximumRedirection 0
if ($page.Content -notmatch '<title>[^<]*Lismatrix</title>') { throw "Periksa aplikasi di port $ui." }
Write-Output "Lismatrix siap di $site"
if (!$NoBrowser) { Start-Process -FilePath "$site/#status" }
