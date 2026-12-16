#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $PublishedDirectory,
    [Parameter(Mandatory)] [ipaddress] $ListenAddress,
    [Parameter(Mandatory)] [ipaddress] $GatewayAddress,
    [Parameter(Mandatory)] [uri] $Portal,
    [uri] $AdminPortal,
    [Parameter(Mandatory)] [guid] $SessionId,
    [Parameter(Mandatory)] [pscredential] $OpenStreamCredential,
    [Parameter(Mandatory)] [securestring] $RelayKey
)

$ErrorActionPreference = 'Stop'
$port = 48146
$source = (Resolve-Path -LiteralPath $PublishedDirectory).ProviderPath
$binary = 'HollyGaming.SessionControl.exe'
$key = ConvertFrom-SecureString $RelayKey -AsPlainText
if (!(Test-Path -LiteralPath (Join-Path $source $binary) -PathType Leaf) -or
    !$Portal.IsAbsoluteUri -or $Portal.Scheme -ne 'https' -or
    ($AdminPortal -and (!$AdminPortal.IsAbsoluteUri -or $AdminPortal.Scheme -ne 'https')) -or
    $key -cnotmatch '^[a-f0-9]{64}$' -or
    $ListenAddress.AddressFamily -ne 'InterNetwork' -or $GatewayAddress.AddressFamily -ne 'InterNetwork') {
    throw 'The Windows relay build, HTTPS portal, relay key and IPv4 addresses are required.'
}

$pins = Join-Path $source 'relay-clients.txt'
if (!(Test-Path -LiteralPath $pins -PathType Leaf) -or !(Get-Content $pins | Where-Object { $_ -match '^[a-f0-9]{64}$' })) {
    throw 'Place the authorized client certificate SHA-256 fingerprints in relay-clients.txt before installation.'
}
. "$PSScriptRoot/RelayMaintenance.ps1"
if (!(Get-TrustedRelayCertificate control)) {
    throw 'Install the trusted HTTPS server certificate and grant its private key to the relay account.'
}
$taskName = 'HollyGaming Session Control'
$destination = Join-Path $env:ProgramFiles 'HollyGaming/SessionControl'
$executable = Join-Path $destination $binary
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $taskName
    Get-CimInstance Win32_Process -Filter "Name='$binary'" |
        Where-Object ExecutablePath -eq $executable |
        ForEach-Object { Wait-Process -Id $_.ProcessId -Timeout 15 -ErrorAction Stop }
}
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Get-ChildItem -LiteralPath $source -Exclude 'relay.json' | Copy-Item -Destination $destination -Recurse -Force

# A new machine needs the profile marker directory before the first session.
$profiles = Join-Path $destination 'Profiles'
New-Item -ItemType Directory -Path $profiles -Force | Out-Null
if ((Get-Item -LiteralPath $profiles).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected profile link' }
& "$env:SystemRoot\System32\icacls.exe" $profiles /grant '*S-1-5-19:(OI)(CI)M' | Out-Null
if ($LASTEXITCODE) { throw 'Cannot grant profile access to Local Service' }

$configPath = Join-Path $destination 'relay.json'
if (!(Test-Path -LiteralPath $configPath)) {
    New-Item -ItemType File -Path $configPath | Out-Null
}
$localService = [Security.Principal.SecurityIdentifier]::new('S-1-5-19')
$acl = [Security.AccessControl.FileSecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in 'S-1-5-18', 'S-1-5-32-544', $localService.Value) {
    $rights = if ($sid -eq $localService.Value) { 'Read' } else { 'FullControl' }
    $identity = [Security.Principal.SecurityIdentifier]::new($sid)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity, $rights, 'Allow'))
}
Set-Acl -LiteralPath $configPath -AclObject $acl
$token = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(
    $OpenStreamCredential.UserName + ':' + $OpenStreamCredential.GetNetworkCredential().Password
))
$relayConfiguration = @{
    urls = 'https://{0}:{1}' -f $ListenAddress, $port
    'session-id' = $SessionId.ToString()
    'openstream-token' = $token
    'portal-origin' = $Portal.GetLeftPart([UriPartial]::Authority)
    'relay-key' = $key
}
if ($AdminPortal) {
    $relayConfiguration['admin-origin'] = $AdminPortal.GetLeftPart([UriPartial]::Authority)
}
$relayConfiguration | ConvertTo-Json | Set-Content -LiteralPath $configPath -Encoding utf8NoBOM

$ruleName = 'HollyGaming-Session-Control'
$rule = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if ($rule) {
    $rule | Remove-NetFirewallRule
}
New-NetFirewallRule -Name $ruleName -DisplayName 'HollyGaming session control from Kubernetes' `
    -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -LocalAddress $ListenAddress `
    -RemoteAddress $GatewayAddress -Program $executable | Out-Null

$action = New-ScheduledTaskAction -Execute $executable -WorkingDirectory $destination
$principal = New-ScheduledTaskPrincipal -UserId $localService.Value -LogonType ServiceAccount
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([timespan]::Zero) -StartWhenAvailable `
    -RestartCount 3 -RestartInterval ([timespan]::FromMinutes(1))
Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Trigger $trigger `
    -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output 'HollyGaming session control installed.'
