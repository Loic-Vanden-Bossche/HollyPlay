#Requires -Version 7.5
#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)][pscredential]$OpenStreamCredential,
    [string]$Build = (Join-Path $PSScriptRoot '../.local/relay-build')
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$infra = Join-Path $PSScriptRoot '../apps/infrastructure'
$site = Get-Content -Raw "$infra/site.json" | ConvertFrom-Json
foreach ($file in 'Identity','Windows','Cluster','Rotation','Bootstrap') {
    . "$infra/scripts/relay-tls/$file.ps1"
}
if ((kubectl config current-context) -ne $site.kubeconfig_context -or
    (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Unexpected Kubernetes API' }
if (kubectl -n hollygaming get deploy hollygaming-ui --ignore-not-found -o name) { throw 'Initial installation only. Use rotation for an existing portal.' }
kubectl -n hollygaming get secret hollygaming-access-keys -o name
foreach ($path in "$Build/control/HollyGaming.SessionControl.exe","$Build/controller/HollyGaming.DualSense.exe","$base/GameHost/Start-LarpCity.ps1") {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required artifact missing at $path" }
}
$address = $site.gaming_host_cidr.Split('/')[0]
$gateway = $site.wake_on_lan.lan_address
[void](Get-NetIPAddress -IPAddress $address -AddressFamily IPv4)
$game = @(Get-LocalUser -Name 'osms-*' | Where-Object Enabled)
if ($game.Count -ne 1) { throw 'Expected one active OpenStream account' }
$auth = $OpenStreamCredential.UserName + ':' + $OpenStreamCredential.GetNetworkCredential().Password
$headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($auth)) }
$sessions = @(Invoke-RestMethod 'http://127.0.0.1:5000/api/sessions/' -Headers $headers -NoProxy -TimeoutSec 6 |
    ForEach-Object { $_ } | Where-Object id)
$seat = $sessions[0]
if ($sessions.Count -ne 1 -or $seat.name -ne 'HollyGaming POC' -or !$seat.isolated -or $seat.local -or
    $seat.isolatedEphemeral -or $seat.allowPower -or $seat.state -ne 'stopped' -or
    ($seat.clientsMoonlight ?? 0) -ne 0 -or ($seat.clientsWebRtc ?? 0) -ne 0) { throw 'Stop the isolated OpenStream session before installing relays.' }

$journal = "$base\relay-bootstrap.dpapi"
if (Test-Path -LiteralPath $journal) {
    $plan = Read-Rotation
    if ($plan.ip -ne $address -or $plan.sessionId -ne $seat.id) { throw 'Bootstrap belongs to a different host' }
    Initialize-RelaySecrets $plan -Preview
} else {
    if ((Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -like 'CN=*.hollyplay.internal') -or
        (Test-Path "$base/SessionControl/relay.json") -or (Test-Path "$base/GameHost/DualSense/relay.json")) { throw 'Existing Windows relay detected' }
    $plan = @{
        bundle=New-RelayBundle $address; ip=$address; sessionId=$seat.id
        sessionKey=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
    }
    Initialize-RelaySecrets $plan -Preview
    Save-Rotation $plan
}
$win = $plan.bundle.windows
Install-RelayCertificates $win
foreach ($role in 'control','controller') {
    $win.pins[$role] | Set-Content -LiteralPath "$Build/$role/relay-clients.txt" -Encoding ascii
}
$shared = @{ ListenAddress=$address; GatewayAddress=$gateway; Portal="https://$($site.hostname)" }
& "$infra/scripts/Install-SessionControl.ps1" @shared -PublishedDirectory "$Build/control" `
    -SessionId $seat.id -OpenStreamCredential $OpenStreamCredential -AdminPortal "https://$($site.admin_hostname)" `
    -RelayKey (ConvertTo-SecureString $plan.sessionKey -AsPlainText -Force)
& "$infra/scripts/Install-DualSenseRelay.ps1" @shared -PublishedDirectory "$Build/controller" -GameAccount $game[0].Name
Assert-LocalControl $win.issuance
& "$env:SystemRoot\System32\sc.exe" config OpenStreamMS start= delayed-auto | Out-Null
Initialize-RelaySecrets $plan
Initialize-RelaySecrets $plan -Preview
Remove-Item -LiteralPath $journal
Write-Output 'Initial relay identities installed. Complete pairing before publishing HTTPS.'
