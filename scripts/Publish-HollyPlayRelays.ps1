#Requires -Version 7.5
[CmdletBinding()]
param([string]$Destination = (Join-Path $PSScriptRoot '../.local/relay-build'))
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (Test-Path $Destination) { throw 'Use an empty, new relay build directory.' }
[void](New-Item -ItemType Directory -Path $Destination -Force)
$Destination = (Resolve-Path -LiteralPath $Destination).Path
$zip = "$Destination/hid.zip"
Invoke-WebRequest 'https://github.com/hifihedgehog/HIDMaestro/releases/download/v2.4.2/HIDMaestro-v2.4.2.zip' -OutFile $zip
if ((Get-FileHash $zip).Hash -ne '3ad70c8e93a8984eb340faab3cbc72549432971cb8677b9c5eae5faa51a15f36') { throw 'Invalid HIDMaestro release' }
Expand-Archive $zip "$Destination/hid"
$core = Get-ChildItem "$Destination/hid" -Recurse -Filter HIDMaestro.Core.dll | Select-Object -First 1
if (!$core) { throw 'HIDMaestro missing' }
dotnet publish "$PSScriptRoot/../services/session-control" -c Release -r win-x64 --self-contained -o "$Destination/control"
dotnet publish "$PSScriptRoot/../services/dualsense" -c Release -r win-x64 --self-contained "-p:HidMaestroDll=$($core.FullName)" -o "$Destination/controller"
