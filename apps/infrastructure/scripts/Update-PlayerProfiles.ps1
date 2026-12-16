#Requires -Version 7.0
#Requires -RunAsAdministrator
param([Parameter(Mandatory)][string]$Build, [Parameter(Mandatory)][string]$Hash, [Parameter(Mandatory)][string]$LauncherHash)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:ProgramFiles 'HollyGaming/SessionControl'
$name = 'HollyGaming.SessionControl.dll'
$target = Join-Path $root $name
$source = Join-Path $Build $name
$launcher = Join-Path $env:ProgramFiles 'HollyGaming/GameHost/Start-LarpCity.ps1'
$script = Join-Path $PSScriptRoot 'Start-LarpCity.ps1'
if ((Get-FileHash $source).Hash -ne $Hash -or (Get-FileHash $script).Hash -ne $LauncherHash) {throw 'Build mismatch'}
$task = Get-ScheduledTask -TaskName 'HollyGaming Session Control'
$config = Get-Content (Join-Path $root 'relay.json') -Raw | ConvertFrom-Json
. "$PSScriptRoot/../scripts/RelayMaintenance.ps1"
$address = $config.urls + '/api/game-session'
$headers = @{'X-HollyGaming-Session-Key'=$config.'relay-key'}
$session = Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $address) $address -Headers $headers -NoProxy
if ($session.state -notin 'running','stopped') { throw 'Session changing' }
$dir = Join-Path $root 'Profiles'
New-Item $dir -ItemType Directory -Force | Out-Null
if ((Get-Item $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link'}
& icacls.exe $dir /grant '*S-1-5-19:(OI)(CI)M' | Out-Null
if ($LASTEXITCODE) {throw 'Profile permissions failed'}
$backup = '.'+(Get-Date -Format yyyyMMddHHmmss)+'.bak'
Copy-Item -LiteralPath $source -Destination ($target+".next") -Force
Copy-Item $launcher ($launcher+$backup)
function Stop-SessionController {
    Stop-ScheduledTask -InputObject $task
    Get-Process -Name 'HollyGaming.SessionControl' -ErrorAction SilentlyContinue | Wait-Process -Timeout 12
}
Stop-SessionController
try {
    Move-Item -LiteralPath $target -Destination ($target+$backup)
    Move-Item -LiteralPath ($target+".next") -Destination $target
    Copy-Item $script $launcher -Force
    if ((Get-FileHash $target).Hash -ne $Hash -or (Get-FileHash $launcher).Hash -ne $LauncherHash) {throw 'Installed build mismatch'}
    Start-ScheduledTask -InputObject $task
    $ready = $false
    foreach($attempt in 1..16) {
        Start-Sleep -Seconds 1
        try {
            $state = Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $address) $address -Headers $headers -NoProxy -TimeoutSec 4
            if ($state.profile -and $state.PSObject.Properties['clients']) { $ready=$true;break }
        } catch { continue }
    }
    if (!$ready) {throw 'Profile service unavailable'}
} catch {
    Stop-SessionController
    if (Test-Path -LiteralPath ($target+$backup)) {
        if (Test-Path -LiteralPath $target) {Move-Item -LiteralPath $target -Destination ($target+$backup+'.failed')}
        Move-Item -LiteralPath ($target+$backup) -Destination $target
    }
    Copy-Item ($launcher+$backup) $launcher -Force
    Start-ScheduledTask -InputObject $task
    throw
}
