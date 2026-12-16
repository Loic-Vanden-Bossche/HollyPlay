#Requires -Version 7.0
#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PublishedDirectory,
    [Parameter(Mandatory)][string]$ExpectedHash
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:ProgramFiles 'HollyGaming/GameHost/DualSense'
$name = 'HollyGaming.DualSense.dll'
$target = Join-Path $root $name
$source = Join-Path $PublishedDirectory $name
$backup = "$target.$(Get-Date -Format yyyyMMddHHmmss).bak"
$task = Get-ScheduledTask -TaskName 'HollyGaming DualSense Session Relay'
. "$PSScriptRoot/../scripts/RelayMaintenance.ps1"
$config = Get-Content -LiteralPath (Join-Path $root 'relay.json') -Raw | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $source).Hash -ne $ExpectedHash) {throw 'Build mismatch'}
if (Get-NetTCPConnection -LocalPort 48144 -State Established -ErrorAction SilentlyContinue) {throw 'Controller in use'}
$relayExe = Join-Path $root 'HollyGaming.DualSense.exe'
function Stop-GameRelay {
    Stop-ScheduledTask -InputObject $task
    # Task Scheduler can stop the PowerShell launcher and leave its child running.
    Get-Process -Name 'HollyGaming.DualSense' -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -ne 0 -and $_.Path -eq $relayExe } |
        ForEach-Object { Stop-Process -InputObject $_ -Force; $_.WaitForExit(5000) | Out-Null }
}
$active = $task.State -eq 'Running' -or (Get-NetTCPConnection -LocalPort 48144 -State Listen -ErrorAction SilentlyContinue)
if ($active) {
    Stop-GameRelay
}
function Start-GameRelay {
    Start-ScheduledTask -InputObject $task
    for ($i=0; $i -lt 24; $i++) {
        Start-Sleep -Milliseconds 500
        if (Get-NetTCPConnection -LocalPort 48144 -State Listen -ErrorAction SilentlyContinue) { return }
    }
    throw 'Relay failed to start'
}
try {
    # The SYSTEM controller worker keeps its existing mapping until the next reboot.
    Move-Item -LiteralPath $target -Destination $backup
    Copy-Item -LiteralPath $source -Destination $target
    if ((Get-FileHash -LiteralPath $target).Hash -ne $ExpectedHash) {throw 'Installed build mismatch'}
    if ($active) {
        Start-GameRelay
        $result = Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $config.listen) -Uri "$($config.listen)/game-window" -Method Post -NoProxy -Headers @{Origin=$config.origin} -TimeoutSec 6
        if (!$result.PSObject.Properties['area']) {throw 'Relay health check failed'}
    }
    Write-Output "Updated $name. Backup $backup"
} catch {
    if (Test-Path -LiteralPath $backup) {
        Stop-GameRelay
        if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination "$backup.failed" }
        Move-Item -LiteralPath $backup -Destination $target
    }
    if ($active) { Start-GameRelay }
    throw
}
