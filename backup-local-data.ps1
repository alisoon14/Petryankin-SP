$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $projectRoot 'backend'
$backendProject = Join-Path $backendDir 'Petryankin.Api.csproj'
$database = Join-Path $backendDir 'startup.db'
$backupDir = Join-Path $projectRoot 'backups'

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw 'The .NET SDK was not found. Install it and restart PowerShell.'
}
if (-not (Test-Path $database)) {
    throw "Database does not exist yet: $database"
}

New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$backup = Join-Path $backupDir ("startup-{0}.db" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
& dotnet run --project $backendProject --no-launch-profile -- --backup-db $database $backup
if ($LASTEXITCODE -ne 0) {
    throw 'Could not create a backup of the local database.'
}

Write-Host "Database backup created: $backup"
