$ErrorActionPreference = 'Stop'

$startupDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $startupDir 'backend'
$frontendDir = Join-Path $startupDir 'frontend'
$pythonEnvironment = Join-Path $backendDir '.venv'
$python = Join-Path $pythonEnvironment 'Scripts\python.exe'

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw 'Python was not found. Install Python 3 and add it to PATH.'
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Install Node.js LTS and restart PowerShell.'
}
$npmCommand = (Get-Command npm.cmd).Source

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
        & $npmCommand ci
        if ($LASTEXITCODE -ne 0) { throw 'Could not install frontend dependencies.' }
    }
    finally {
        Pop-Location
    }
}

$backendCommand = "Set-Location -LiteralPath '$backendDir'; & '$python' -m uvicorn pybot:app --reload --host 127.0.0.1 --port 8000"
$frontendCommand = "Set-Location -LiteralPath '$frontendDir'; & '$npmCommand' start"
$backendEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($backendCommand))
$frontendEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($frontendCommand))

Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-EncodedCommand', $backendEncoded)
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-EncodedCommand', $frontendEncoded)

$backendReady = $false
$frontendReady = $false
$lastBackendError = ''
$lastFrontendError = ''

for ($attempt = 0; $attempt -lt 90; $attempt++) {
    if (-not $backendReady) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:8000/health' -TimeoutSec 2
            $backendReady = $response.StatusCode -eq 200
        }
        catch {
            $lastBackendError = $_.Exception.Message
        }
    }

    if (-not $frontendReady) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/' -TimeoutSec 2
            $frontendReady = $response.StatusCode -eq 200
        }
        catch {
            $lastFrontendError = $_.Exception.Message
        }
    }

    if ($backendReady -and $frontendReady) {
        break
    }
    Start-Sleep -Seconds 1
}

if (-not $backendReady) {
    throw "Backend did not become ready at http://localhost:8000/health. Last error: $lastBackendError"
}
if (-not $frontendReady) {
    throw "Frontend did not become ready at http://localhost:3000/. Last error: $lastFrontendError"
}

Write-Host ''
Write-Host 'Project is ready.'
Write-Host 'Opening http://localhost:3000/'
Write-Host 'API:  http://localhost:8000/docs'
Write-Host "Local database: $(Join-Path $backendDir 'startup.db')"
Write-Host 'Press Ctrl+C in each server window to stop.'
Start-Process 'http://localhost:3000/'
