# Runs the server's tests against the test database (cic_test in the CIC container). Reads CIC/.env.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  Set-Item -Path "env:$($k.Trim())" -Value $v.Trim()
}
Push-Location (Join-Path $root 'backend')
try { mvn test } finally { Pop-Location }
exit $LASTEXITCODE
