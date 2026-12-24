# Register once under the current Windows login, without storing its password.
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path (Join-Path $PSScriptRoot '../backend')).Path
$python = (Resolve-Path (Join-Path $directory '.venv/Scripts/python.exe')).Path
if (!(Test-Path (Join-Path $directory '.local/keys/backup.key'))) { throw 'Run recovery.py init first.' }
$name = 'Lismatrix-Daily-Backup'
$action = New-ScheduledTaskAction -Execute $python -Argument 'recovery.py backup main' -WorkingDirectory $directory
$trigger = New-ScheduledTaskTrigger -Daily -At '22:15'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal
