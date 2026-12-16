#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [string]$ExtractedDirectory
)

$ErrorActionPreference = 'Stop'
$package = (Resolve-Path -LiteralPath $ExtractedDirectory).Path
$version = '2.3.2'
$install = Join-Path $env:ProgramFiles "HollyGaming/OpenStreamMS-$version"
$service = 'OpenStreamMS'
$adminPort = 5000
$firewallRule = 'HollyGaming-LocalOpenStreamAdmin'
$openStream = Join-Path $package 'OpenStreamMS.exe'

if (!(Test-Path -LiteralPath $openStream -PathType Leaf) -or
    (Get-Item -LiteralPath $openStream).VersionInfo.FileVersion -notlike "$version*") {
    throw "Expected the extracted OpenStreamMS $version release."
}
foreach ($required in 'FreeRDP/wfreerdp.exe', 'Sunshine/sunshine.exe', 'wwwroot/setup.html') {
    if (!(Test-Path -LiteralPath (Join-Path $package $required) -PathType Leaf)) {
        throw "The release is missing $required."
    }
}
if ((Get-Service -Name $service -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $install)) {
    throw 'An OpenStreamMS service or installation already exists. Inspect it before deployment.'
}
if (Get-NetTCPConnection -LocalPort $adminPort -State Listen -ErrorAction SilentlyContinue) {
    throw "The OpenStreamMS administration port $adminPort is already in use."
}
if (@(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object Enabled -ne 'True').Count) {
    throw 'All Windows Firewall profiles must be enabled.'
}
if (!$PSCmdlet.ShouldProcess($install, 'Install OpenStreamMS service with local-only administration')) {
    return
}

$externalSources = @('0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255', '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')
$createdRule = $false
$createdStreamRules = [System.Collections.Generic.List[string]]::new()
$createdService = $false
try {
    New-NetFirewallRule -Name $firewallRule -DisplayName 'HollyGaming OpenStreamMS administration local only' `
        -Enabled True -Profile Any -Direction Inbound -Action Block -Protocol TCP `
        -LocalPort $adminPort -RemoteAddress $externalSources | Out-Null
    $createdRule = $true
    if ((Get-NetFirewallRule -Name $firewallRule -PolicyStore ActiveStore).Enabled -ne 'True') {
        throw 'The administration firewall rule is not active.'
    }
    foreach ($protocol in @('TCP', 'UDP')) {
        $streamRule = "HollyGaming-LocalSunshinePoc-$protocol"
        $ports = if ($protocol -eq 'TCP') { '8000', '47984-48010' } else { '8000', '40000-40019', '47984-48010' }
        New-NetFirewallRule -Name $streamRule -DisplayName "HollyGaming Sunshine qualification local only ($protocol)" `
            -Enabled True -Profile Any -Direction Inbound -Action Block -Protocol $protocol `
            -LocalPort $ports -RemoteAddress $externalSources | Out-Null
        $createdStreamRules.Add($streamRule)
        if ((Get-NetFirewallRule -Name $streamRule -PolicyStore ActiveStore).Enabled -ne 'True') {
            throw "The Sunshine $protocol firewall rule is not active."
        }
    }

    New-Item -Path $install -ItemType Directory | Out-Null
    Get-ChildItem -LiteralPath $package -Force |
        Where-Object Name -notin 'remoteidd-pkg', 'osmspad-pkg' |
        Copy-Item -Destination $install -Recurse
    @{
        ApiPort = $adminPort
        SunshineExePath = 'Sunshine/sunshine.exe'
        RdpBackground = $true
        RdpClient = 'freerdp'
        CheckForUpdates = $false
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $install 'service.config.json') -Encoding utf8NoBOM

    $command = '"' + (Join-Path $install 'OpenStreamMS.exe') + '" --run'
    New-Service -Name $service -DisplayName 'OpenStreamMS - Game Streaming Service' `
        -BinaryPathName $command -StartupType Manual | Out-Null
    $createdService = $true
    Start-Service -Name $service
    $endpoint = "http://127.0.0.1:$adminPort/setup.html"
    $deadline = (Get-Date).AddSeconds(20)
    do {
        $response = Invoke-WebRequest -Uri $endpoint -NoProxy -TimeoutSec 2 -ErrorAction SilentlyContinue
        if ($response.StatusCode -eq 200) { break }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    if ($response.StatusCode -ne 200) { throw 'The local administration page did not start.' }

    [pscustomobject]@{Version = $version; Service = $service; Path = $install; Administration = $endpoint}
} catch {
    $failure = $_
    if ($createdService) {
        Stop-Service -Name $service -ErrorAction Continue
        if ((Get-Service -Name $service -ErrorAction SilentlyContinue).Status -eq 'Stopped') {
            Remove-Service -Name $service -ErrorAction Continue
        }
    }
    if ($createdRule -and !(Get-Service -Name $service -ErrorAction SilentlyContinue)) {
        Remove-NetFirewallRule -Name $firewallRule -ErrorAction Continue
    }
    if (!(Get-Service -Name $service -ErrorAction SilentlyContinue)) {
        foreach ($rule in $createdStreamRules) {
            Remove-NetFirewallRule -Name $rule -ErrorAction Continue
        }
    }
    throw $failure
}
