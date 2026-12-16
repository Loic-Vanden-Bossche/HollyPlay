#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $PublishedDirectory,
    [Parameter(Mandatory)] [ipaddress] $ListenAddress,
    [Parameter(Mandatory)] [ipaddress] $GatewayAddress,
    [Parameter(Mandatory)] [uri] $Portal,
    [Parameter(Mandatory)] [string] $GameAccount,
    [string] $GameHostDirectory = (Join-Path $env:ProgramFiles 'HollyGaming/GameHost')
)

$ErrorActionPreference = 'Stop'
$port = 48144
$source = (Resolve-Path -LiteralPath $PublishedDirectory).ProviderPath
$executable = Join-Path $source 'HollyGaming.DualSense.exe'
$launcher = Join-Path $GameHostDirectory 'Start-LarpCity.ps1'
if (!(Test-Path -LiteralPath $executable -PathType Leaf) -or
    !(Test-Path -LiteralPath $launcher -PathType Leaf) -or $Portal.Scheme -ne 'https' -or
    $ListenAddress.AddressFamily -ne 'InterNetwork' -or $GatewayAddress.AddressFamily -ne 'InterNetwork') {
    throw 'The Windows relay build, existing LarpCity launcher, HTTPS portal and IPv4 addresses are required.'
}
if (Get-Process -Name 'HollyGaming.DualSense' -ErrorAction SilentlyContinue | Where-Object SessionId -ne 0) {
    throw 'Close the active DualSense relay before replacing its binaries.'
}
$account = Get-LocalUser -Name $GameAccount
if (!$account.Enabled -or $account.Name -notmatch '^osms-[a-f0-9]+$') {
    throw 'Select the enabled OpenStreamMultiSeat game account.'
}

$pins = Join-Path $source 'relay-clients.txt'
if (!(Test-Path -LiteralPath $pins -PathType Leaf) -or !(Get-Content $pins | Where-Object { $_ -match '^[a-f0-9]{64}$' })) {
    throw 'Place the authorized client certificate SHA-256 fingerprints in relay-clients.txt before installation.'
}
. "$PSScriptRoot/RelayMaintenance.ps1"
if (!(Get-TrustedRelayCertificate controller)) {
    throw 'Install the trusted HTTPS server certificate and grant its private key to the relay account.'
}
$taskName = 'HollyGaming DualSense Controller'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $taskName
}

& $executable install-driver
if ($LASTEXITCODE -ne 0) { throw 'Windows did not make the virtual USB driver available.' }

$destination = Join-Path $GameHostDirectory 'DualSense'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Get-ChildItem -LiteralPath $source | Copy-Item -Destination $destination -Recurse -Force
[ordered] @{
    listen = 'https://{0}:{1}' -f $ListenAddress, $port
    origin = $Portal.GetLeftPart([UriPartial]::Authority)
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $destination 'relay.json') -Encoding utf8

$ruleName = 'HollyGaming-DualSense-Relay'
$rule = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if ($rule) {
    $rule | Remove-NetFirewallRule
}
New-NetFirewallRule -Name $ruleName -DisplayName 'HollyGaming DualSense relay from Kubernetes' `
    -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -LocalAddress $ListenAddress `
    -RemoteAddress $GatewayAddress -Program (Join-Path $destination 'HollyGaming.DualSense.exe') | Out-Null
$action = New-ScheduledTaskAction -Execute (Join-Path $destination 'HollyGaming.DualSense.exe') `
    -Argument "controller-worker $($account.SID.Value)" -WorkingDirectory $destination
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([timespan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Trigger $trigger `
    -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
& (Join-Path $PSScriptRoot 'Install-DualSenseSessionRelay.ps1') -GameAccount $GameAccount -GameHostDirectory $GameHostDirectory
