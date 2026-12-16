#Requires -Version 7.5
[CmdletBinding()]
param([Parameter(Mandatory)][pscredential]$AdminCredential,
      [Parameter(Mandatory)][pscredential]$OpenStreamCredential)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$infra = "$PSScriptRoot/../apps/infrastructure"
$site = Get-Content -Raw "$infra/site.json" | ConvertFrom-Json
$k = @('--context',$site.kubeconfig_context,'-n','hollygaming')
if ((kubectl config current-context) -ne $site.kubeconfig_context -or
    (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443' -or
    (kubectl @k get ingress -o name)) { throw 'Private bootstrap cluster required' }
$config = kubectl @k get configmap hollygaming-config -o json | ConvertFrom-Json
if (($config.data.'config.json' | ConvertFrom-Json).web_server.first_login_create_admin -ne $true) { throw 'First-login mode is off' }
$player = Import-Clixml -LiteralPath "$PSScriptRoot/../.local/game-host/portal-player.dpapi.xml"
if ($player.UserName -cne 'hollygaming-player' -or $AdminCredential.UserName -eq $player.UserName) { throw 'Invalid account separation' }
$forward = Start-Process -FilePath kubectl -WindowStyle Hidden -PassThru -ArgumentList (
    $k + @('port-forward','service/hollygaming','18770:8080','--address','127.0.0.1'))
try {
    for ($i=0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        if ($forward.HasExited) { throw 'Gateway tunnel exited' }
        $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 18770 -State Listen -ErrorAction Ignore
        if ($listener.OwningProcess -eq $forward.Id) { break }
    }
    if ($i -eq 40) { throw 'Gateway tunnel unavailable' }
    & "$infra/scripts/initialize-browser-gateway.ps1" -Gateway http://127.0.0.1:18770 `
        -GamingHost $site.gaming_host_cidr.Split('/')[0] -GatewayLanAddress $site.wake_on_lan.lan_address `
        -AdminCredential $AdminCredential -PlayerCredential $player -OpenStreamCredential $OpenStreamCredential
} finally {
    if (!$forward.HasExited) { Stop-Process -InputObject $forward }
}
