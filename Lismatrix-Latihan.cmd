@echo off
powershell.exe -NoProfile -File "%~dp0tools\start-store.ps1" -Practice
if errorlevel 1 pause
