#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputPath,
    [string]$GameHostDirectory = (Join-Path $env:ProgramFiles 'HollyGaming/GameHost')
)
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath $GameHostDirectory).FullName
$inventory = Get-Content -LiteralPath (Join-Path $root 'library.json') -Raw | ConvertFrom-Json
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
# Sunshine's Desktop application has no process, detached command or prep action.
$apps = @([ordered]@{name='Desktop';cmd='';elevated=$false;'wait-all'=$false})
foreach ($game in $inventory.games) {
    $id = [string]$game.Id
    if ($id -notmatch '^[1-9]\d{0,9}$' -or !$game.Name -or $game.Name -in $apps.name) {
        throw 'Invalid or duplicate Steam entry'
    }
    $script = Get-Item -LiteralPath (Join-Path $root 'Start-SteamGame.ps1')
    $entry = [ordered]@{
        name = $game.Name
        cmd = '"{0}" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "{1}" -AppId {2}' -f $shell,$script.FullName,$id
        'working-dir' = $root
        'auto-detach' = $true
        'wait-all' = $false
        elevated = $false
    }
    $cover = Join-Path $root "covers/$id.png"
    if (Test-Path -LiteralPath $cover -PathType Leaf) { $entry['image-path']=$cover }
    $apps += $entry
}
if (Test-Path -LiteralPath (Join-Path $root 'larpcity.json') -PathType Leaf) {
    $script = Get-Item -LiteralPath (Join-Path $root 'Start-LarpCity.ps1')
    if (!(Test-Path -LiteralPath (Join-Path $root 'LarpCity/bin/larp.exe') -PathType Leaf)) { throw 'LarpCity runtime missing' }
    $apps += [ordered]@{
        name = 'GTA VI - LarpCity'
        cmd = '"{0}" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "{1}"' -f $shell,$script.FullName
        'working-dir' = $root
        'auto-detach' = $false
        'wait-all' = $false
        elevated = $false
    }
}
$eaInventory = Join-Path $root 'ea-games.json'
if (Test-Path -LiteralPath $eaInventory -PathType Leaf) {
    $launcher = Get-Item -LiteralPath (Join-Path $root 'Start-EAGame.ps1')
    $ids = @{}
    foreach ($game in (Get-Content -LiteralPath $eaInventory -Raw | ConvertFrom-Json)) {
        if ($game.Id -cnotmatch '^ea[1-9][0-9]{0,15}$' -or $ids.ContainsKey($game.Id) -or
            !$game.Name -or $game.Name -in $apps.name) { throw 'Invalid or duplicate EA game' }
        $ids[$game.Id] = $true
        if (!(Test-Path -LiteralPath $game.Executable -PathType Leaf)) { continue }
        $apps += [ordered]@{
            name = $game.Name
            cmd = '"{0}" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "{1}" -GameId {2}' -f $shell,$launcher.FullName,$game.Id
            'working-dir' = $root
            'auto-detach' = $true
            'wait-all' = $false
            elevated = $false
        }
    }
}
@{apps=$apps} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputPath -Encoding utf8NoBOM
