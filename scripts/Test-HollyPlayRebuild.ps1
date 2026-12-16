#Requires -Version 7.5
# Run in a fresh checkout only. Never reuse live state, kubeconfig or local inputs.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = Split-Path $PSScriptRoot
$infra = "$repo/apps/infrastructure"
if ((Test-Path "$repo/.local") -or (Get-ChildItem $infra -Recurse -Force -File |
    Where-Object Name -Match '\.tfstate|\.tfvars(\.json)?$|\.tfplan|\.dpapi')) {
    throw 'Use an empty checkout from git archive.'
}
foreach ($file in Get-ChildItem "$repo/scripts","$repo/apps/infrastructure" -Filter '*.ps1' -Recurse) {
    $errors=$null
    [void][Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$null,[ref]$errors)
    if ($errors) { throw "Invalid PowerShell in $($file.Name) line $($errors[0].Extent.StartLineNumber)" }
}
$site = Get-Content "$infra/site.json" -Raw | ConvertFrom-Json
$net = Get-Content "$infra/network.json" -Raw | ConvertFrom-Json
if ($net.gamingLan + '/32' -ne $site.gaming_host_cidr -or $net.gatewayLan -ne $site.wake_on_lan.lan_address -or
    $net.wake.subnet -ne $site.wake_on_lan.subnet -or $site.hostname -notin $net.dns -or $site.admin_hostname -notin $net.dns) { throw 'Site and network disagree' }
$public = @($net.moonlight.tcp) + @($net.web.tcp.PSObject.Properties.Name | ForEach-Object { [int]$_ })
if ($public | Where-Object { $_ -in $net.privateOnly.tcp }) { throw 'Private port in public bindings' }
$commands = Get-Content "$infra/scripts/relay-tls/commands.json" -Raw | ConvertFrom-Json
if ($commands.wake -notcontains "wake.hollyplay.internal:48147:$($site.wake_on_lan.address)" -or
    $site.gaming_host_cidr -ne '192.168.8.193/32' -or $site.wake_on_lan.lan_address -ne '192.168.8.58' -or
    $site.kubeconfig_context -ne 'kubernetes-admin@kubernetes') { throw 'Align site settings and rotation endpoints' }
foreach ($subdir in '','portal-database','notification-secrets','catalog-secrets','access-secrets') {
    $target = "-chdir=$infra/$subdir"
    terraform $target init -backend=false -lockfile=readonly -input=false -no-color
    terraform $target validate -no-color
}
$localDir = "$repo/.local"
[void](New-Item -ItemType Directory -Path "$localDir/library" -Force)
$fake = "$localDir/google-test.json"
'{"web":{"client_id":"test.apps.googleusercontent.com","javascript_origins":["https://hollyplay.chbrx.com"]}}' | Set-Content $fake
'[{"id":"demo","title":"Test","cover":"","hero":"","logo":"","playable":true,"installed":true}]' | Set-Content "$localDir/library/library.json"
$previousConfig = $env:KUBECONFIG
try {
    $env:KUBECONFIG = "$localDir/absent"
    & "$PSScriptRoot/Initialize-HollyPlaySite.ps1" -GoogleJson $fake -Owner test@gmail.com -UseRecordedImages
    $path = "$infra/hollyplay.auto.tfvars.json"
    if ((Get-Content $path -Raw | ConvertFrom-Json).publish_https -ne $false) { throw 'Gateway exposed during pairing' }
    terraform "-chdir=$infra" test -no-color
    & "$PSScriptRoot/Initialize-HollyPlaySite.ps1" -Public -Mac '02:00:00:00:00:01'
    if ((Get-Content $path -Raw | ConvertFrom-Json).publish_https -ne $true) { throw 'Missing publication' }
    terraform "-chdir=$infra" test -no-color
    try {
        & "$PSScriptRoot/Initialize-HollyPlaySite.ps1" -GoogleJson $fake -Owner test@gmail.com
        throw 'Gateway reset allowed'
    } catch { if ($_.Exception.Message -notlike 'Cannot reset*') { throw } }
    'PASS private and public plans with mock Kubernetes and no previously generated files'
} finally { $env:KUBECONFIG = $previousConfig }
