#Requires -Version 7.0
#Requires -RunAsAdministrator
# Exercise the local worker on an idle Windows desktop only. No stream or image capture.
$ErrorActionPreference='Stop'
$root=Join-Path $env:ProgramFiles 'HollyGaming/SessionControl'
$relay=Get-Content -LiteralPath (Join-Path $root 'relay.json') -Raw|ConvertFrom-Json
$address="http://127.0.0.1:5000/api/sessions/$($relay.'session-id')/"
$s=Invoke-RestMethod $address -Headers @{Authorization=('Basic '+$relay.'openstream-token')} -NoProxy -TimeoutSec 4
$target=$s.rdpSessionId
if (!$s.isolated -or $s.local -or $s.isolatedUser -notmatch '^osms-[a-f0-9]+$' -or
    $s.state -ne 'running' -or $target -le 0 -or $target -eq [Diagnostics.Process]::GetCurrentProcess().SessionId -or
    $s.clientsMoonlight -ne 0 -or $s.clientsWebRtc -ne 0) {exit 2}
# MainWindowHandle cannot enumerate a different interactive desktop. Ask its own
# window detector whether a catalogued game exists, and verify the Windows shell.
. "$PSScriptRoot/../scripts/RelayMaintenance.ps1"
$interactive=$relay.urls.Replace(':48146',':48144')
$game=Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $interactive) "$interactive/game-window" -Headers @{Origin=$relay.'portal-origin'} -Method Post -NoProxy -TimeoutSec 4
if ($game.instance -or !$game.PSObject.Properties['area'] -or
    !(Get-Process -Name explorer -ErrorAction SilentlyContinue|Where-Object SessionId -eq $target)) {exit 3}
$dir=Join-Path $root 'Profiles'
if ((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 4}
$command=Join-Path $dir 'desktop'
[IO.File]::WriteAllText($command+'.test',$target.ToString())
[IO.File]::Move($command+'.test',$command,$true)
