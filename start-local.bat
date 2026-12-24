@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0startup\start-local.ps1"
if errorlevel 1 (
    echo.
    echo Local project startup failed. Review the error above.
    pause
    exit /b 1
)
