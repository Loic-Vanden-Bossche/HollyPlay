#Requires -Version 5.1

[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateRange(1, 4294967295)]
    [long]$AppId
)

$ErrorActionPreference = 'Stop'
if ($env:USERNAME -notmatch '^osms-[a-f0-9]+$') {
    throw 'The launcher is reserved for the isolated game account.'
}
$catalogue = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'library.json') -Raw | ConvertFrom-Json
if ($AppId -notin $catalogue.games.Id) {
    throw 'The requested Steam AppID is outside the approved catalogue.'
}
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
if (Get-Process -Name steam -ErrorAction SilentlyContinue | Where-Object SessionId -ne $session) {
    Add-Type -AssemblyName PresentationFramework
    [void][Windows.MessageBox]::Show("Ferme Steam dans l'autre session Windows, puis relance ce jeu.", 'HollyGaming')
    return
}

$steam = Join-Path $env:LOCALAPPDATA 'HollyGaming/Steam/steam.exe'
Start-Process -FilePath $steam -ArgumentList @('-applaunch', $AppId.ToString()) -WorkingDirectory (Split-Path -Parent $steam)
