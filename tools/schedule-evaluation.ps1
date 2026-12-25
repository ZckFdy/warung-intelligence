# Evaluate completed Jakarta days shortly after the shop opens.
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path (Join-Path $PSScriptRoot '../backend')).Path
$python = (Resolve-Path (Join-Path $directory '.venv/Scripts/python.exe')).Path
$action = New-ScheduledTaskAction -Execute $python -Argument 'evaluate_daily.py' -WorkingDirectory $directory
$trigger = New-ScheduledTaskTrigger -Daily -At '07:05'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'Lismatrix-Daily-Evaluation' -Action $action -Trigger $trigger -Settings $settings -Principal $principal
