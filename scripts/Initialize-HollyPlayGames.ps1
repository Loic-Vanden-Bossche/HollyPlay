#Requires -Version 7.5
#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)][pscredential]$OpenStreamCredential,
    [string]$LarpGameExecutable,
    [string]$LarpRuntimeDirectory = "$env:LOCALAPPDATA\CNF-Larp-Community",
    [string]$OwnedGamesJson,
    [string]$CustomGamesJson,
    [string]$LarpArtworkDirectory
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$infra = "$PSScriptRoot/../apps/infrastructure"
$ops = "$infra/scripts"
$allow = Get-Content -Raw "$infra/games.json" | ConvertFrom-Json
$work = "$PSScriptRoot/../.local/game-host"
[void](New-Item -ItemType Directory -Force $work)
$catalog = "$work/sunshine.json"
$inventory = "$work/steam-inventory.json"
$extra = @{}
if ($allow.larpCity) {
    if (!$LarpGameExecutable) { throw 'LarpCity enabled. Provide the locally installed game executable.' }
    $extra = @{LarpGameExecutable=$LarpGameExecutable;LarpRuntimeDirectory=$LarpRuntimeDirectory}
}
if (!$allow.steam.Count) { throw 'Select approved Steam IDs first' }
$games = @(& "$ops/new-installed-steam-catalog.ps1" -IncludeAppId $allow.steam -OutputPath "$work/steam.json" -InventoryPath $inventory)
$installed = @($games | ForEach-Object { [string]$_.Id })
if (Compare-Object @($allow.steam | ForEach-Object { [string]$_ }) $installed) { throw 'Installed Steam games do not match games.json' }
$ea = @(& "$ops/Get-HollyPlayEAGames.ps1" | ForEach-Object { $_.Id })
if (Compare-Object @($allow.ea) $ea) { throw 'Review the EA allowlist before installation.' }
& "$ops/Install-HollyPlayGameHost.ps1" -InventoryPath $inventory -OutputPath $catalog @extra
& "$ops/Export-HollyPlayLibrary.ps1" -SunshineCataloguePath $catalog -OwnedGamesJson $OwnedGamesJson `
    -CustomGamesJson $CustomGamesJson -LarpArtworkDirectory $LarpArtworkDirectory
$library = Get-Content "$PSScriptRoot/../.local/library/library.json" -Raw | ConvertFrom-Json
$expected = $installed + $ea
if ($allow.larpCity) { $expected += 'larpcity' }
$actual = @($library | Where-Object playable | ForEach-Object { [string]$_.id })
if (Compare-Object $expected $actual) { throw 'Sunshine and portal allowlists differ' }
$backup = "$work/previous-" + [guid]::NewGuid().ToString('N') + '.json'
& "$ops/publish-openstream-catalog.ps1" -Credential $OpenStreamCredential -CatalogPath $catalog -BackupPath $backup
