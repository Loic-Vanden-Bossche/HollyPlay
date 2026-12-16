#Requires -Version 7.0

[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$OutputPath,
    [string]$SteamPath = (Get-ItemPropertyValue -LiteralPath 'HKCU:/Software/Valve/Steam' -Name SteamPath -ErrorAction SilentlyContinue),
    [string]$OpenStreamPath = "$env:ProgramFiles/HollyGaming/OpenStreamMS-2.3.2",
    [uint32[]]$IncludeAppId,
    [Alias('PlayniteOutputPath')]
    [string]$InventoryPath
)

$ErrorActionPreference = 'Stop'
if (!$SteamPath) { throw 'Steam was not detected. Supply the Steam client location.' }
$launcher = (Get-Item -LiteralPath (Join-Path $OpenStreamPath 'steam/osms-steam.exe')).FullName
$steam = (Resolve-Path -LiteralPath $SteamPath).Path
$libraries = @($steam)
$vdf = Join-Path $steam 'steamapps/libraryfolders.vdf'
if (Test-Path -LiteralPath $vdf -PathType Leaf) {
    $libraries += [regex]::Matches((Get-Content -LiteralPath $vdf -Raw), '(?im)^\s*"path"\s*"([^"\r\n]+)"') |
        ForEach-Object { $_.Groups[1].Value.Replace('\\', '\') }
}

$installed = foreach ($library in ($libraries | Sort-Object -Unique)) {
    $steamApps = Join-Path $library 'steamapps'
    if (!(Test-Path -LiteralPath $steamApps -PathType Container)) { continue }
    foreach ($manifest in (Get-ChildItem -LiteralPath $steamApps -Filter 'appmanifest_*.acf' -File)) {
        if ($manifest.BaseName -notmatch '^appmanifest_(\d{1,10})$') { continue }
        $id = $Matches[1]
        if ($id -eq '228980' -or ($IncludeAppId.Count -gt 0 -and $id -notin $IncludeAppId)) { continue }
        $fields = @{}
        foreach ($field in [regex]::Matches((Get-Content -LiteralPath $manifest.FullName -Raw),
            '(?im)^\s*"(appid|name|installdir|StateFlags)"\s*"([^"\r\n]*)"')) {
            $fields[$field.Groups[1].Value] = $field.Groups[2].Value
        }
        $folder = $fields.installdir
        if ($fields.appid -ne $id -or !$fields.name -or !$folder -or
            $fields.StateFlags -notmatch '^\d{1,10}$' -or (([long]$fields.StateFlags -band 4) -eq 0) -or
            $folder -in '.', '..' -or $folder -ne $folder.TrimEnd('.', ' ') -or
            $folder.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) { continue }
        $directory = Get-Item -LiteralPath (Join-Path $steamApps "common/$folder") -ErrorAction SilentlyContinue
        if (!$directory.PSIsContainer) { continue }
        [pscustomobject]@{ Id = $id; Name = $fields.name; InstallDirectory = $directory.FullName }
    }
}

$games = @($installed | Sort-Object Id -Unique | Sort-Object Name)
if (!$games.Count) { throw 'No installed Steam games matched the selection.' }
$apps = @($games | ForEach-Object {
    @{
        name = $_.Name
        detached = @('"' + $launcher + '" -applaunch ' + $_.Id)
        elevated = $false
    }
})
@{ apps = $apps } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $OutputPath -Encoding utf8NoBOM
if ($InventoryPath) {
    @{ steamLauncher = $launcher; steamBootstrap = Join-Path $steam 'steam.exe'; steamLibraries = @($libraries | Sort-Object -Unique); games = $games } |
        ConvertTo-Json -Depth 4 |
        Set-Content -LiteralPath $InventoryPath -Encoding utf8NoBOM
}
$games
