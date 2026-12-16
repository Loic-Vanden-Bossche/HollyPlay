#Requires -Version 7.0
# Keep the original localized files and the normal catalog export separate.
param(
    [string]$GameHostDirectory = (Join-Path $env:ProgramFiles 'HollyGaming/GameHost'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../../../.local/library')
)
$ErrorActionPreference = 'Stop'
$inventory = Get-Content -LiteralPath (Join-Path $GameHostDirectory 'library.json') -Raw | ConvertFrom-Json
$cache = Join-Path (Split-Path -Parent $inventory.steamBootstrap) 'appcache/librarycache'
$games = Get-Content -LiteralPath (Join-Path $OutputDirectory 'library.json') -Raw | ConvertFrom-Json
$folder = Join-Path $OutputDirectory 'i18n'
New-Item $folder -ItemType Directory -Force | Out-Null
$variants = @{}
foreach ($game in $games) {
    $id = $game.id
    if ($id -notmatch '^[0-9]+$') { continue }
    $files = Get-ChildItem -LiteralPath (Join-Path $cache $id) -File -Recurse -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending
    foreach ($lang in 'fr','en') {
        $suffix = if ($lang -eq 'fr') { 'french' } else { 'english' }
        $images = @{}
        foreach ($kind in 'cover','hero','logo') {
            $names = switch ($kind) {
                'cover' { "library_600x900_$suffix.jpg"; "library_capsule_$suffix.jpg" }
                'hero'  { "library_hero_$suffix.jpg" }
                'logo'  { "logo_$suffix.png" }
            }
            foreach ($name in $names) {
                $source = $files | Where-Object Name -eq $name | Select-Object -First 1
                if (!$source -or $source.Length -gt 700KB) {continue}
                $filename = "$id-$lang-$kind" + $source.Extension
                Copy-Item -LiteralPath $source.FullName -Destination (Join-Path $folder $filename) -Force
                $images[$kind] = $filename
                break
            }
        }
        if ($images.Count) {
            if (!$variants[$id]) { $variants[$id] = @{} }
            $variants[$id][$lang] = $images
        }
    }
}
ConvertTo-Json -InputObject $variants -Depth 6 | Set-Content -LiteralPath (Join-Path $folder 'variants.json') -Encoding utf8NoBOM
Write-Output "Localized artwork for $($variants.Count) games"
