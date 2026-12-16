#Requires -Version 7.5
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = Split-Path $PSScriptRoot
$root = "$repo/apps/infrastructure"
$site = Get-Content -Raw "$root/hollyplay.auto.tfvars.json" | ConvertFrom-Json
$ctx = $site.kubeconfig_context
$ns = 'hollygaming'
if ($site.publish_https -ne $false -or $site.admin_hostname -or $site.wake_on_lan -or
    $ctx -ne 'kubernetes-admin@kubernetes' -or (kubectl config current-context) -ne $ctx -or
    (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Expected the private site on the configured cluster' }
if ($env:TF_LOG -or $env:TF_LOG_PROVIDER -or $env:TF_LOG_CORE) { throw 'Disable Terraform tracing' }
if (kubectl -n $ns get ingress -o name) { throw 'Refusing to bootstrap a published namespace' }
foreach ($name in 'access','images') {
    if (!(Test-Path "$root/$name.auto.tfvars.json")) { throw "Missing $name settings" }
}
if (!(Test-Path "$repo/.local/library/library.json")) { throw 'Export the approved catalog first' }
foreach ($resource in 'storageclass/local-path','ingressclass/nginx','clusterissuer/letsencrypt-production','crd/ciliumnetworkpolicies.cilium.io') {
    kubectl get $resource -o name
}
foreach ($dir in $root,"$root/portal-database","$root/access-secrets","$root/notification-secrets") {
    terraform "-chdir=$dir" init -lockfile=readonly -input=false -no-color
    terraform "-chdir=$dir" validate -no-color
}
# The namespace is shared by independent state roots. Never target a full app apply here.
if (!(kubectl get namespace $ns -o name --ignore-not-found)) {
    terraform "-chdir=$root" apply -input=false -target=kubernetes_namespace_v1.hollygaming -auto-approve
}
if ('kubernetes_namespace_v1.hollygaming' -notin (terraform "-chdir=$root" state list)) { throw 'Missing namespace state. Restore or import it first.' }
if (!(kubectl -n $ns get secret hollyplay-postgres -o name --ignore-not-found)) {
    if (kubectl -n $ns get pvc hollyplay-postgres -o name --ignore-not-found) { throw 'Restore existing database credentials before continuing' }
    terraform "-chdir=$root/portal-database" apply -input=false -auto-approve
}
kubectl -n $ns rollout status deploy/hollyplay-postgres --timeout=180s
& "$PSScriptRoot/Migrate-HollyPlayDatabase.ps1"
& "$PSScriptRoot/Initialize-HollyPlayNotifications.ps1"

$player = "$repo/.local/game-host/portal-player.dpapi.xml"
$existing = kubectl -n $ns get secret hollygaming-access-keys -o name --ignore-not-found
if (!(Test-Path $player)) {
    if ($existing) { throw 'Recover the existing player identity. Do not generate a second password.' }
    [void](New-Item -ItemType Directory -Force (Split-Path $player))
    $password = ConvertTo-SecureString ([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))) -AsPlainText -Force
    [pscredential]::new('hollygaming-player',$password) | Export-Clixml -LiteralPath $player -NoClobber
}
$cred = Import-Clixml -LiteralPath $player
if ($cred.UserName -cne 'hollygaming-player') { throw 'Unexpected player' }
if ($existing) {
    $encoded = kubectl -n $ns get secret hollygaming-access-keys -o 'jsonpath={.data.PASSWORD}'
    if ($encoded -cne [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($cred.GetNetworkCredential().Password))) { throw 'Player identity mismatch' }
} else {
    $previous = $env:TF_VAR_gateway_keys
    try {
        $env:TF_VAR_gateway_keys = @{PLAYER=$cred.UserName; PASSWORD=$cred.GetNetworkCredential().Password} | ConvertTo-Json -Compress
        terraform "-chdir=$root/access-secrets" apply -input=false -auto-approve "-var=context=$ctx" "-var=namespace=$ns" -var=revision=1
    } finally { $env:TF_VAR_gateway_keys = $previous }
}
