#Requires -Version 7.0
#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$InventoryPath,
    [Parameter(Mandatory)][string]$OutputPath,
    [string]$LarpRuntimeDirectory,
    [string]$LarpGameExecutable
)
$ErrorActionPreference='Stop'
$root=Join-Path $env:ProgramFiles 'HollyGaming/GameHost'
$inventory=Get-Content -LiteralPath $InventoryPath -Raw | ConvertFrom-Json
if (!$inventory.games.Count -or !$inventory.steamBootstrap -or !$inventory.steamLauncher) {throw 'Expected the approved Steam inventory.'}
if ([bool]$LarpRuntimeDirectory -ne [bool]$LarpGameExecutable) {throw 'Supply both LarpCity paths.'}
if ($LarpRuntimeDirectory) {
    $bin=Join-Path (Resolve-Path -LiteralPath $LarpRuntimeDirectory).Path 'bin'
    $game=Get-Item -LiteralPath $LarpGameExecutable
    if ($game.Name -ne 'game_scarlett_master.exe' -or !(Test-Path -LiteralPath "$bin/larp.exe" -PathType Leaf)) {throw 'Invalid LarpCity installation.'}
}
New-Item -Path "$root/covers" -ItemType Directory -Force | Out-Null
if (Get-Item -LiteralPath $root | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {throw 'Unexpected link.'}
Copy-Item -LiteralPath "$PSScriptRoot/Start-SteamGame.ps1","$PSScriptRoot/Start-LarpCity.ps1" -Destination $root -Force
$inventory | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath "$root/library.json" -Encoding utf8NoBOM
if ($LarpRuntimeDirectory) {
    $target=Join-Path $root 'LarpCity/bin'
    New-Item -Path $target -ItemType Directory -Force | Out-Null
    Get-ChildItem -LiteralPath $bin -File | Where-Object { $_.Name -eq 'larp.exe' -or $_.Extension -eq '.dll' } |
        Copy-Item -Destination $target -Force
    foreach ($directory in 'shader-replace','D3D12','fsr','dittosr','dlss') {
        $source=Join-Path $bin $directory
        if(Test-Path -LiteralPath $source -PathType Container){Copy-Item -LiteralPath $source -Destination $target -Recurse -Force}
    }
    @{gameExecutable=$game.FullName} | ConvertTo-Json | Set-Content -LiteralPath "$root/larpcity.json" -Encoding utf8NoBOM
}
& "$PSScriptRoot/Install-HollyPlayEA.ps1"
& "$PSScriptRoot/New-HollyPlayCatalogue.ps1" -OutputPath $OutputPath
