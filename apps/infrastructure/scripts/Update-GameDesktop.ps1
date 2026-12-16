#Requires -Version 7.0
#Requires -RunAsAdministrator
param([Parameter(Mandatory)][string]$Build, [Parameter(Mandatory)][string]$Hash, [Parameter(Mandatory)][string]$LauncherHash, [Parameter(Mandatory)][string]$InteractiveHash)
$ErrorActionPreference='Stop'
try {
& (Join-Path $PSScriptRoot 'Update-PlayerProfiles.ps1') -Build (Join-Path $Build 'host') -Hash $Hash -LauncherHash $LauncherHash
& (Join-Path $PSScriptRoot 'Update-HollyPlayGameRelay.ps1') -PublishedDirectory (Join-Path $Build 'interactive') -ExpectedHash $InteractiveHash
} catch {
    $location=$_.InvocationInfo
    @((Split-Path $location.ScriptName -Leaf),$location.ScriptLineNumber,$_.Exception.GetType().Name,$_.Exception.HResult,$_.FullyQualifiedErrorId) | Set-Content (Join-Path $env:ProgramFiles 'HollyGaming/SessionControl/update-status.log')
    exit (100+$location.ScriptLineNumber)
}
