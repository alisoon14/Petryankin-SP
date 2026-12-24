$ErrorActionPreference = 'Stop'

$startupDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $startupDir 'backend'
$frontendDir = Join-Path $startupDir 'frontend'
$pythonEnvironment = Join-Path $backendDir '.venv'
$python = Join-Path $pythonEnvironment 'Scripts\python.exe'

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw 'Python was not found. Install Python 3 and add it to PATH.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Install Node.js LTS and restart PowerShell.'
}

foreach ($port in @(3000, 8000)) {
    $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($listener) {
        throw "Port $port is already in use (PID $($listener.OwningProcess)). Stop that process and retry."
    }
}

if (-not (Test-Path $python)) {
    Write-Host 'Creating Python environment and installing backend dependencies...'
    & python -m venv $pythonEnvironment
    if ($LASTEXITCODE -ne 0) { throw 'Could not create Python environment.' }
    & $python -m pip install -r (Join-Path $backendDir 'requirements-dev.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Could not install backend dependencies.' }
}

if (-not (Test-Path (Join-Path $frontendDir 'node_modules\vite\bin\vite.js'))) {
    Write-Host 'Installing frontend dependencies...'
    Push-Location $frontendDir
    try {
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw 'Could not install frontend dependencies.' }
    }
    finally {
        Pop-Location
    }
}

$backendCommand = "Set-Location -LiteralPath '$backendDir'; & '$python' -m uvicorn pybot:app --reload --host 127.0.0.1 --port 8000"
$frontendCommand = "Set-Location -LiteralPath '$frontendDir'; & npm start"
$backendEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($backendCommand))
$frontendEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($frontendCommand))

Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-EncodedCommand', $backendEncoded)
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-EncodedCommand', $frontendEncoded)

Write-Host ''
Write-Host 'Backend and frontend are starting in separate windows.'
Write-Host 'Site: http://localhost:3000/'
Write-Host 'API:  http://localhost:8000/docs'
Write-Host "Local database: $(Join-Path $backendDir 'startup.db')"
Write-Host 'Press Ctrl+C in each server window to stop.'
