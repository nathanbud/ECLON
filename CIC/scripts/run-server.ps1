# Starts the CIC server on this computer: the database (Docker) first, then the server jar (built if missing).
# Reads CIC/.env (CIC_DB_PASSWORD ...). Usage:  powershell -File scripts/run-server.ps1 [-Build]
param([switch]$Build)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  Set-Item -Path "env:$($k.Trim())" -Value $v.Trim()
}
Push-Location $root
try {
  docker compose up -d db | Out-Host
  $jar = Join-Path $root 'backend/target/cic-server.jar'
  if ($Build -or -not (Test-Path $jar)) {
    Push-Location (Join-Path $root 'backend'); mvn -q -DskipTests package; Pop-Location
  }
  $env:SERVER_PORT = if ($env:CIC_SERVER_PORT) { $env:CIC_SERVER_PORT } else { '8095' }
  java -jar $jar
} finally { Pop-Location }
