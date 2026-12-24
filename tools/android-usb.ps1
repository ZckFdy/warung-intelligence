param([switch]$Disconnect)
$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (!(Test-Path -LiteralPath $adb)) {
    $adb = (Get-Command adb.exe -ErrorAction Stop).Source
}
$state = & $adb -d get-state 2>$null
if ($LASTEXITCODE -ne 0 -or $state -ne 'device') {
    throw 'Hubungkan satu HP Android melalui USB dan setujui debugging hanya untuk laptop tepercaya ini.'
}
if ($Disconnect) {
    & $adb -d reverse --remove tcp:5173
    if ($LASTEXITCODE -ne 0) { throw 'Gagal menutup koneksi USB.' }
    Write-Output 'Koneksi ditutup. Nonaktifkan USB debugging setelah pengujian.'
} else {
    $null = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/api/v1/health' -TimeoutSec 10
    & $adb -d reverse --no-rebind tcp:5173 tcp:5173
    if ($LASTEXITCODE -ne 0) { throw 'Port HP tidak tersedia. Periksa koneksi yang sudah ada.' }
    Write-Output 'Buka http://localhost:5173 di Chrome Android. Biarkan kabel tersambung.'
}
