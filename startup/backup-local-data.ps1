$ErrorActionPreference = 'Stop'

$startupDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $startupDir 'backend'
$python = Join-Path $backendDir '.venv\Scripts\python.exe'
$database = Join-Path $backendDir 'startup.db'
$backupDir = Join-Path $startupDir 'backups'

if (-not (Test-Path $python)) {
    throw 'Local Python environment not found. Run .\start-local.ps1 first.'
}
if (-not (Test-Path $database)) {
    throw "Database does not exist yet: $database"
}

New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$backup = Join-Path $backupDir ("startup-{0}.db" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
$backupCode = 'import sqlite3,sys; source=sqlite3.connect(sys.argv[1]); target=sqlite3.connect(sys.argv[2]); source.backup(target); target.close(); source.close()'

& $python -c $backupCode $database $backup
if ($LASTEXITCODE -ne 0) {
    throw 'Could not create a backup of the local database.'
}

Write-Host "Database backup created: $backup"
