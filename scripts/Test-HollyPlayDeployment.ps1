#Requires -Version 7.5
[CmdletBinding()]
param([switch]$RecordRelease)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$infra = Join-Path $PSScriptRoot '../apps/infrastructure'
$site = Get-Content -Raw "$infra/site.json" | ConvertFrom-Json
$ctx = $site.kubeconfig_context
if ((kubectl config current-context) -ne $ctx -or
    (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Wrong Kubernetes context' }
$k = @('--context',$ctx,'-n','hollygaming','--request-timeout=20s')
function Assert-Setting($Condition, [string]$Name) {
    if (!$Condition) { throw "Deployment drift or missing dependency ($Name)." }
}
& "$PSScriptRoot/Sync-HollyPlayNode.ps1"
$catalog = (kubectl @k get configmap hollygaming-access -o json | ConvertFrom-Json).data.'library.json' | ConvertFrom-Json
$games = Get-Content "$infra/games.json" -Raw | ConvertFrom-Json
$approved = @($games.steam | ForEach-Object { [string]$_ }) + @($games.ea)
if ($games.larpCity) { $approved += 'larpcity' }
$playable = @($catalog | Where-Object playable | ForEach-Object { [string]$_.id })
Assert-Setting (!(Compare-Object $approved $playable)) 'playable games'
$node = kubectl @k get node $site.wake_on_lan.node -o json | ConvertFrom-Json
Assert-Setting ($site.wake_on_lan.lan_address -in ($node.status.addresses | ForEach-Object { $_.address })) 'LAN address'
$storage = kubectl @k get storageclass $site.storage_class -o json | ConvertFrom-Json
Assert-Setting ($storage.provisioner -eq 'rancher.io/local-path') 'storage class'
$issuer = kubectl @k get clusterissuer letsencrypt-production -o json | ConvertFrom-Json
Assert-Setting (($issuer.status.conditions | Where-Object type -eq Ready).status -eq 'True') 'ClusterIssuer'
foreach ($name in 'hollygaming','hollygaming-admin') {
    $hostName = if ($name -eq 'hollygaming') { $site.hostname } else { $site.admin_hostname }
    $ingress = kubectl @k get ingress $name -o json | ConvertFrom-Json
    Assert-Setting ($ingress.spec.rules[0].host -eq $hostName -and $ingress.spec.ingressClassName -eq 'nginx') $name
    $certificate = kubectl @k get certificate "$name-tls" -o json | ConvertFrom-Json
    Assert-Setting (($certificate.status.conditions | Where-Object type -eq Ready).status -eq 'True' -and
        $certificate.status.renewalTime -and $hostName -in $certificate.spec.dnsNames) "$name TLS"
}
foreach ($resource in 'ciliumnetworkpolicy/hollygaming-wake-from-ui','rolebinding/hollyplay-relay-rotation',
    'validatingadmissionpolicy/hollyplay-relay-rotation','validatingadmissionpolicybinding/hollyplay-relay-rotation') {
    kubectl @k get $resource -o name | Out-Null
}
$expected = 'hollygaming-access-keys','hollygaming-catalog-keys','hollygaming-session-control',
    'hollyplay-notifications','hollyplay-postgres','hollyplay-relay-client','hollyplay-wake-server','hollygaming-tls','hollygaming-admin-tls'
$names = (kubectl @k get secret -o name) -replace '^secret/',''
foreach ($name in $expected) { Assert-Setting ($name -in $names) $name }
$other = @($names | Where-Object { $_ -notin $expected })
if ($other.Count) { Write-Warning "$($other.Count) additional Secret(s) outside the deployment inventory. Review separately." }

$apps = (kubectl @k get deployment -o json | ConvertFrom-Json).items
foreach ($name in 'hollygaming','hollygaming-ui','hollygaming-wake','hollygaming-catalog','hollyplay-postgres') {
    $app = $apps | Where-Object { $_.metadata.name -eq $name }
    Assert-Setting ($app.status.availableReplicas -eq 1 -and $app.status.updatedReplicas -eq 1 -and
        $app.status.observedGeneration -eq $app.metadata.generation) $name
}
$containers = $apps.spec.template.spec.containers
$wake = $containers | Where-Object name -eq 'wake'
foreach ($pair in @{WAKE_BIND='address';WAKE_LAN='subnet';WAKE_LAN_ADDRESS='lan_address'}.GetEnumerator()) {
    $actual = ($wake.env | Where-Object name -eq $pair.Key).value
    Assert-Setting ($actual -eq $site.wake_on_lan.($pair.Value)) $pair.Key
}
$images = @{}
foreach ($pair in @{gateway='gateway';web='ui';worker='enrichment';api='access'}.GetEnumerator()) {
    $image = ($containers | Where-Object name -eq $pair.Value).image
    Assert-Setting ($image -cmatch ("^127\.0\.0\.1:5297/hollyplay/" + $pair.Key + "@sha256:[a-f0-9]{64}$")) $pair.Key
    $images[$pair.Key] = $image
}
Assert-Setting ($wake.image -eq $images.worker) 'wake worker version'
$recorded = (Get-Content "$infra/release.json" -Raw | ConvertFrom-Json).images
if ($RecordRelease) {
    @{images=$images} | ConvertTo-Json | Set-Content "$infra/release.json" -Encoding utf8NoBOM
} else {
    foreach ($key in $images.Keys) { Assert-Setting ($images[$key] -ceq $recorded.$key) "release $key" }
}
'PASS live site, five deployments, four image digests, public TLS, nine Secret names and rotation resources'
