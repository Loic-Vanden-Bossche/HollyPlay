#Requires -Version 7.5
[CmdletBinding(DefaultParameterSetName='Private')]
param(
    [Parameter(Mandatory,ParameterSetName='Private')][string]$GoogleJson,
    [Parameter(Mandatory,ParameterSetName='Private')][string]$Owner,
    [Parameter(ParameterSetName='Private')][switch]$UseRecordedImages,
    [Parameter(Mandatory,ParameterSetName='Public')][switch]$Public,
    [Parameter(ParameterSetName='Public')][string]$Mac
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../apps/infrastructure'
$site = Get-Content -Raw "$root/site.json" | ConvertFrom-Json -AsHashtable
$path = "$root/hollyplay.auto.tfvars.json"
$before = if (Test-Path $path) { Get-Content -Raw $path | ConvertFrom-Json -AsHashtable }
if (!$Public -and $before.publish_https) { throw 'Cannot reset an already published site to first-login mode.' }
if ($Public) {
    if (!$before -or !(Test-Path "$root/access.auto.tfvars.json")) { throw 'Prepare the private site first.' }
    if (!$Mac) {
        $ip = $site.gaming_host_cidr.Split('/')[0]
        $interface = Get-NetIPAddress -IPAddress $ip -AddressFamily IPv4
        $nic = @(Get-NetAdapter -InterfaceIndex $interface.InterfaceIndex)
        if ($nic.Count -ne 1 -or !$nic[0].HardwareInterface) { throw 'Provide the MAC of the gaming host.' }
        $Mac = $nic[0].MacAddress
    }
    if ($Mac -notmatch '^(?:[0-9a-fA-F]{2}[:-]?){5}[0-9a-fA-F]{2}$') { throw 'Invalid Ethernet MAC' }
    $site.wake_on_lan.mac = $Mac
} else {
    $google = (Get-Content -LiteralPath $GoogleJson -Raw | ConvertFrom-Json).web
    if ($google.client_id -notmatch '^[\w-]+\.apps\.googleusercontent\.com$' -or
        "https://$($site.hostname)" -notin $google.javascript_origins -or $Owner -notmatch '^[\w.+-]+@gmail\.com$') { throw 'Invalid Google web client, JavaScript origin or owner.' }
    if ($UseRecordedImages) {
        if (Test-Path "$root/images.auto.tfvars.json") { throw 'A local release already exists.' }
        Copy-Item "$root/release.json" "$root/images.auto.tfvars.json"
    }
    $site.publish_https = $false
    $site.admin_hostname = $null
    $site.wake_on_lan = $null
    @{ google_access=@{ client_id=$google.client_id; owner=$Owner } } | ConvertTo-Json | Set-Content "$root/access.auto.tfvars.json" -Encoding utf8NoBOM
}
$images = (Get-Content -Raw "$root/images.auto.tfvars.json" | ConvertFrom-Json).images
foreach ($name in 'api','web','gateway','worker') {
    if ($images.$name -notmatch ('^127\.0\.0\.1:5297/hollyplay/' + $name + '@sha256:[a-f0-9]{64}$')) { throw "Missing or invalid $name image" }
}
$site | ConvertTo-Json -Depth 6 | Set-Content "$path.new" -Encoding utf8NoBOM
[IO.File]::Move("$path.new",$path,$true)
Write-Output "Terraform inputs prepared. Public HTTPS = $($site.publish_https). No resources changed."
