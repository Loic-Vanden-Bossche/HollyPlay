#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$SunshineCataloguePath,
    [string]$GameHostDirectory = (Join-Path $env:ProgramFiles 'HollyGaming/GameHost'),
    [string]$LarpArtworkDirectory,
    [long]$LarpLastPlayed,
    [string]$SteamAccountId,
    [string]$OwnedGamesJson,
    [string]$CustomGamesJson,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../../../.local/library')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$inventory = Get-Content -LiteralPath (Join-Path $GameHostDirectory 'library.json') -Raw | ConvertFrom-Json
$cache = Join-Path (Split-Path -Parent $inventory.steamBootstrap) 'appcache/librarycache'
$arguments = @((Join-Path $PSScriptRoot 'steam-library.py'), (Split-Path -Parent $inventory.steamBootstrap))
if ($SteamAccountId) { $arguments += @('--account', $SteamAccountId) }
if ($OwnedGamesJson) { $arguments += @('--owned', $OwnedGamesJson) }
$steam = python @arguments | ConvertFrom-Json
if ($LASTEXITCODE -or !$steam) { throw 'Steam library extraction failed' }
$byId = @{}
foreach ($row in $steam) { $byId[$row.id] = $row }
$apps = (Get-Content -LiteralPath $SunshineCataloguePath -Raw | ConvertFrom-Json).apps
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null

# Keep each game's assets within a single Kubernetes ConfigMap.
function Export-GameImage([string]$Source, [string]$Target, [int]$Width) {
    if (!$Source -or !(Test-Path -LiteralPath $Source -PathType Leaf)) { return }
    $image = [Drawing.Image]::FromFile($Source)
    try {
        $width = [Math]::Min($Width, $image.Width)
        $height = [int]($image.Height * $width / $image.Width)
        $bitmap = [Drawing.Bitmap]::new($width, $height)
        try {
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try {
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.DrawImage($image, 0, 0, $width, $height)
            } finally { $graphics.Dispose() }
            $format = if ($Target.EndsWith('.png')) { [Drawing.Imaging.ImageFormat]::Png } else { [Drawing.Imaging.ImageFormat]::Jpeg }
            $path = Join-Path $OutputDirectory $Target
            $bitmap.Save($path, $format)
            return $Target
        } finally { $bitmap.Dispose() }
    } finally { $image.Dispose() }
}

$approved = @{}
foreach ($app in $apps) {
    if ($app.name -eq 'Desktop') {
        if ($app.cmd -or $app.detached -or $app.'prep-cmd') { throw 'Expected a commandless desktop.' }
        continue
    }
    $cover = $hero = $logo = $null
    if ($app.cmd -match 'Start-SteamGame\.ps1"\s+-AppId\s+(\d+)$') {
        $id = $Matches[1]
        if ($id -notin $inventory.games.Id) { throw "Unapproved Steam ID $id" }
        if ($byId[$id].hidden) { continue }
        $game = $inventory.games | Where-Object Id -eq $id
        $installed = $byId[$id].installed -and (Test-Path -LiteralPath $game.InstallDirectory -PathType Container)
        $played = [long]$byId[$id].lastPlayed
        $files = Get-ChildItem -LiteralPath (Join-Path $cache $id) -File -Recurse -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTimeUtc -Descending
        $hero = $files | Where-Object Name -eq 'library_hero.jpg' | Select-Object -First 1 -ExpandProperty FullName
        $logo = $files | Where-Object Name -Match '^logo(_english)?\.png$' | Select-Object -First 1 -ExpandProperty FullName
        $cover = Join-Path $GameHostDirectory "covers/$id.png"
    } elseif ($app.cmd -match 'Start-EAGame\.ps1"\s+-GameId\s+(ea[1-9][0-9]{0,15})$') {
        $id = $Matches[1]
        $ea = Get-Content -LiteralPath (Join-Path $GameHostDirectory 'ea-games.json') -Raw | ConvertFrom-Json
        $matchesEA = @($ea | Where-Object { $_.Id -ceq $id -and $_.Name -ceq $app.name })
        if ($matchesEA.Count -ne 1 -or $app.elevated) { throw "Unapproved EA game $id" }
        $installed = Test-Path -LiteralPath $matchesEA[0].Executable -PathType Leaf
        $played = 0
    } elseif ($app.name -eq 'GTA VI - LarpCity' -and $app.cmd -match 'Start-LarpCity\.ps1"$') {
        $id = 'larpcity'
        $installed = Test-Path -LiteralPath (Join-Path $GameHostDirectory 'LarpCity/bin/larp.exe') -PathType Leaf
        $played = $LarpLastPlayed
        if ($LarpArtworkDirectory) {
            $cover = Join-Path $LarpArtworkDirectory 'hg-larpcity-cover.jpg'
            $hero = Join-Path $LarpArtworkDirectory 'hg-larpcity-hero.jpg'
            $logo = Join-Path $LarpArtworkDirectory 'hg-larpcity-logo.png'
        }
    } else {
        throw "Unknown launcher for $($app.name)"
    }
    if ($approved.ContainsKey($id)) { throw "Duplicate launcher $id" }
    $approved[$id] = [ordered]@{
        id = $id
        title = $app.name
        year = $byId[$id].year
        developer = $byId[$id].developer
        lastPlayed = $played
        installed = $installed
        playable = $installed
        cover = Export-GameImage $cover "$id-cover.jpg" 440
        hero = Export-GameImage $hero "$id-hero.jpg" 1920
        logo = Export-GameImage $logo "$id-logo.png" 640
    }
    if ($id -eq 'ea16050355') {
        # Two exact title matches on IGDB. Pin the 2021 Hazelight release.
        $approved[$id].igdbId = 135243
        $approved[$id].steamGridId = 5273121
    }
    if ($id -eq 'larpcity') {
        $approved[$id].lookupTitle = 'Grand Theft Auto VI'
        $approved[$id].keepArtwork = $true
    }
}
if (!$approved.Count) { throw 'Empty launcher catalogue.' }
$archive = foreach ($row in $steam) {
    $id = $row.id
    if (!$row.title -or $row.hidden -or $approved.ContainsKey($id)) { continue }
    $files = Get-ChildItem -LiteralPath (Join-Path $cache $id) -File -Recurse -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending
    $cover = $files | Where-Object Name -Match '^library_(600x900|capsule)(_english)?\.jpg$' | Select-Object -First 1 -ExpandProperty FullName
    $hero = $files | Where-Object Name -eq 'library_hero.jpg' | Select-Object -First 1 -ExpandProperty FullName
    [ordered]@{
        id = $id
        title = $row.title
        year = $row.year
        developer = $row.developer
        installed = $row.installed
        playable = $false
        lastPlayed = $row.lastPlayed
        cover = Export-GameImage $cover "$id-cover.jpg" 330
        hero = Export-GameImage $hero "$id-hero.jpg" 960
        logo = $null
    }
}
$games = @($approved.Values) + @($archive)
if ($CustomGamesJson) {
    foreach ($entry in (Get-Content -LiteralPath $CustomGamesJson -Raw | ConvertFrom-Json)) {
        $id = [string]$entry.id
        if ($id -eq 'desktop' -or $id -cnotmatch '^[a-z][a-z0-9]{1,39}$' -or $id -in $games.id) {throw "Invalid or duplicate custom ID $id"}
        $exe = [string]$entry.executable
        if ($exe -notmatch '^[a-z]:[\\/].+\.exe$' -or !$entry.title) {throw "Missing title or local executable for $id"}
        # A metadata entry never grants execution rights. Keep the executable path off the server.
        $game = [ordered]@{
            id=$id; title=[string]$entry.title; installed=(Test-Path -LiteralPath $exe -PathType Leaf)
            playable=$false; lastPlayed=0; cover=$null; hero=$null; logo=$null
        }
        if ($entry.lookupTitle) { $game.lookupTitle = [string]$entry.lookupTitle }
        foreach ($field in 'igdbId','steamGridId') {
            if ($entry.$field) {
                if ([string]$entry.$field -notmatch '^[1-9][0-9]{0,9}$') {throw "Invalid $field for $id"}
                $game[$field] = [long]$entry.$field
            }
        }
        $games += $game
    }
}
$games = @($games | Sort-Object @{Expression={$_.lastPlayed};Descending=$true}, @{Expression={$_.title}})
ConvertTo-Json -InputObject $games | Set-Content -LiteralPath (Join-Path $OutputDirectory 'library.json') -Encoding utf8NoBOM
& (Join-Path $PSScriptRoot 'Export-HollyPlayTranslations.ps1') -GameHostDirectory $GameHostDirectory -OutputDirectory $OutputDirectory
Write-Output "$($games.Count) titles, $(@($games | Where-Object playable).Count) playable"
