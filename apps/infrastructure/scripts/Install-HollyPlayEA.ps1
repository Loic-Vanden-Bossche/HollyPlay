#Requires -Version 7.0
#Requires -RunAsAdministrator
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Get-Item -LiteralPath (Join-Path $env:ProgramFiles 'HollyGaming/GameHost')
if ($root.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected GameHost link.' }
$games = @(& "$PSScriptRoot/Get-HollyPlayEAGames.ps1")
$inventory = Join-Path $root.FullName 'ea-games.json'
Copy-Item -LiteralPath "$PSScriptRoot/Start-EAGame.ps1" -Destination $root.FullName -Force
ConvertTo-Json -InputObject $games | Set-Content -LiteralPath "$inventory.tmp" -Encoding utf8NoBOM
Move-Item -LiteralPath "$inventory.tmp" -Destination $inventory -Force
Write-Output "$($games.Count) approved EA installations found."
