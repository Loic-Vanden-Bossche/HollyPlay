#Requires -Version 7.4
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$cluster = @('--context', 'kubernetes-admin@kubernetes', '-n', 'hollygaming')
$oldUrl = $env:DATABASE_URL
$forward = $null
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $argsForward = $cluster + @('port-forward', 'service/hollyplay-postgres', '55437:5432', '--address', '127.0.0.1')
    $forward = Start-Process -FilePath kubectl -ArgumentList $argsForward -WindowStyle Hidden -PassThru
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 250
        if ($forward.HasExited) { throw 'PostgreSQL port forwarding failed.' }
        $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 55437 -State Listen -ErrorAction SilentlyContinue
        if ($listener.OwningProcess -eq $forward.Id) { break }
    }
    if ($attempt -eq 40) { throw 'PostgreSQL tunnel unavailable.' }
    $encoded = kubectl @cluster get secret hollyplay-postgres -o 'jsonpath={.data.MIGRATE_PASSWORD}'
    if (!$encoded) { throw 'Migration credential missing.' }
    $password = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded))
    $env:DATABASE_URL = 'postgresql://migrator:' + [uri]::EscapeDataString($password) + '@127.0.0.1:55437/hollyplay'
    corepack yarn workspace @hollyplay/database migrate
    Get-Content -Raw -LiteralPath 'apps/infrastructure/portal-database/permissions.sql' |
        kubectl @cluster exec -i deploy/hollyplay-postgres -- psql -U migrator -d hollyplay -v ON_ERROR_STOP=1
} finally {
    $env:DATABASE_URL = $oldUrl
    if ($forward -and !$forward.HasExited) { Stop-Process -InputObject $forward }
    Pop-Location
}
