#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][guid]$SessionId,
    [Parameter(Mandatory)][ipaddress]$ListenAddress,
    [switch]$EnableFirewall,
    [string]$OpenStreamPath = "$env:ProgramFiles/HollyGaming/OpenStreamMS-2.3.2"
)

$ErrorActionPreference = 'Stop'
$directory = Join-Path $OpenStreamPath "sessions/$SessionId/Sunshine"
$config = Join-Path $directory 'config/sunshine.conf'
$sunshine = (Get-Item -LiteralPath (Join-Path $directory 'sunshine.exe')).FullName
$adapter = Get-NetIPAddress -IPAddress $ListenAddress -AddressFamily IPv4 | Select-Object -First 1
if (!$adapter -or $adapter.InterfaceAlias -match 'Tailscale' -or
    !(Test-Path -LiteralPath $config -PathType Leaf)) {
    throw 'The physical LAN address and installed HollyGaming Sunshine session are required.'
}

$required = [ordered]@{
    wan_encryption_mode = '2'
    origin_web_ui_allowed = 'pc'
    upnp = 'disabled'
}
$original = Get-Content -LiteralPath $config -Raw
$updated = $original
foreach ($key in $required.Keys) {
    $pattern = '(?m)^[ \t]*' + [regex]::Escape($key) + '[ \t]*=[^\r\n]*'
    $line = "$key = $($required[$key])"
    if ($updated -match $pattern) {
        $updated = [regex]::Replace($updated, $pattern, $line)
    } else {
        $updated = $updated.TrimEnd() + "`r`n$line`r`n"
    }
}

if ($updated -cne $original) {
    if ($EnableFirewall) {
        throw 'Apply the required Sunshine configuration and restart its session before enabling the firewall.'
    }
    if ($PSCmdlet.ShouldProcess($config, 'Require WAN encryption and keep Sunshine administration local')) {
        $backup = "$config.before-public"
        if (!(Test-Path -LiteralPath $backup)) {
            Copy-Item -LiteralPath $config -Destination $backup
        }
        Set-Content -LiteralPath $config -Value $updated -Encoding utf8NoBOM -NoNewline
        Write-Output 'Sunshine configuration saved for the next game session.'
    }
}
if (!$EnableFirewall) { return }

$currentHost = Get-CimInstance Win32_Process -Filter "Name='sunshine.exe'" |
    Where-Object ExecutablePath -eq $sunshine
if (!$currentHost -or $currentHost.CreationDate -lt (Get-Item -LiteralPath $config).LastWriteTime) {
    throw 'Start the game session and verify Sunshine is running with the saved encryption settings first.'
}

$gamePorts = @{
    TCP = @('47984', '47989', '48010')
    UDP = @('47998', '47999', '48000', '48002', '48010')
}
$blockIPv6 = '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'
$privateAdmin = Get-NetFirewallRule -Name 'HollyGaming-LocalOpenStreamAdmin' -PolicyStore ActiveStore
if ($privateAdmin.Action -ne 'Block' -or $privateAdmin.Enabled -ne 'True') {
    throw 'The existing OpenStreamMS administration firewall protection is inactive.'
}
foreach ($protocol in @('TCP', 'UDP')) {
    $private = Get-NetFirewallRule -Name "HollyGaming-PrivateSunshine-$protocol" -PolicyStore ActiveStore
    if ($private.Action -ne 'Block' -or $private.Enabled -ne 'True') {
        throw "The existing Sunshine administration firewall protection is inactive for $protocol."
    }
    $null = Get-NetFirewallRule -Name "HollyGaming-LocalSunshinePoc-$protocol"
}
if (!$PSCmdlet.ShouldProcess($ListenAddress, 'Allow only public IPv4 GameStream ports on the Ethernet interface')) {
    return
}

foreach ($protocol in @('TCP', 'UDP')) {
    $name = "HollyGaming-PublicGameStream-$protocol"
    $parameters = @{
        Name = $name
        Direction = 'Inbound'
        Action = 'Allow'
        Enabled = 'True'
        Protocol = $protocol
        LocalPort = $gamePorts[$protocol]
        LocalAddress = $ListenAddress.IPAddressToString
        RemoteAddress = @('0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255')
        InterfaceAlias = $adapter.InterfaceAlias
        Program = $sunshine
    }
    if (Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue) {
        Set-NetFirewallRule @parameters
    } else {
        New-NetFirewallRule @parameters -DisplayName $name | Out-Null
    }
    Set-NetFirewallRule -Name "HollyGaming-LocalSunshinePoc-$protocol" -RemoteAddress $blockIPv6
}
