#Requires -Version 7.5
[CmdletBinding()]
param([switch]$Write)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$infra = "$PSScriptRoot/../apps/infrastructure"
$sitePath = "$infra/site.json"
$commandsPath = "$infra/scripts/relay-tls/commands.json"
$site = Get-Content -Raw $sitePath | ConvertFrom-Json
$commands = Get-Content -Raw $commandsPath | ConvertFrom-Json
if ((kubectl config current-context) -ne $site.kubeconfig_context -or
    (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Wrong Kubernetes context' }
$node = kubectl get ciliumnode $site.wake_on_lan.node -o json | ConvertFrom-Json
$hostIps = @($node.spec.addresses | Where-Object type -eq InternalIP | ForEach-Object ip)
$internal = @($node.spec.addresses | Where-Object type -eq CiliumInternalIP | ForEach-Object ip | Where-Object { $_ -match '^10\.0\.\d+\.\d+$' })
if ($site.wake_on_lan.lan_address -notin $hostIps -or $internal.Count -ne 1) { throw 'Unexpected node network' }
$address = ([ipaddress]$internal[0]).IPAddressToString
$prefix = 'wake.hollyplay.internal:48147:'
$previous = $prefix + $site.wake_on_lan.address
if ($previous -notin $commands.wake) { throw 'Inconsistent TLS command list' }
if ($site.wake_on_lan.address -eq $address) { Write-Output 'Cilium host IP and TLS probes match.'; return }
if (!$Write) { throw 'New Cilium address. Review and synchronize the site and TLS probes before provisioning.' }
$site.wake_on_lan.address = $address
$commands.wake = @($commands.wake | ForEach-Object { if ($_ -ceq $previous) { $prefix + $address } else { $_ } })
$site | ConvertTo-Json -Depth 6 | Set-Content $sitePath -Encoding utf8NoBOM
$commands | ConvertTo-Json -Depth 6 | Set-Content $commandsPath -Encoding utf8NoBOM
'Updated site.json and the wake probe. Regenerate public settings and reinstall the rotation policy and task.'
