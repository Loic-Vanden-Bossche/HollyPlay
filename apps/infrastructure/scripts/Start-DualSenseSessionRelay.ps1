#Requires -Version 5.1

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
if ($env:USERNAME -notmatch '^osms-[a-f0-9]+$') {
    throw 'The DualSense relay requires the dedicated Windows game account.'
}

$directory = Join-Path $PSScriptRoot 'DualSense'
$config = Get-Content -LiteralPath (Join-Path $directory 'relay.json') -Raw | ConvertFrom-Json
& (Join-Path $directory 'HollyGaming.DualSense.exe') --urls $config.listen --allowed-origin $config.origin
exit $LASTEXITCODE
