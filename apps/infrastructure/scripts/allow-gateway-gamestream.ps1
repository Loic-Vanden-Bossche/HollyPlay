#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ipaddress]$GatewayAddress,
    [Alias('AndroidAddress')][ipaddress]$TailscaleClientAddress
)

$ErrorActionPreference = 'Stop'
$bytes = $GatewayAddress.GetAddressBytes()
if ($bytes.Length -ne 4 -or !(($bytes[0] -eq 10) -or
    ($bytes[0] -eq 172 -and $bytes[1] -in (16..31)) -or
    ($bytes[0] -eq 192 -and $bytes[1] -eq 168))) {
    throw 'The gateway address must be a private LAN IPv4 address.'
}

function ConvertTo-IPv4Number([ipaddress]$Address) {
    $octets = $Address.GetAddressBytes()
    [uint32]$octets[0] * 16777216 + [uint32]$octets[1] * 65536 + [uint32]$octets[2] * 256 + $octets[3]
}

function ConvertTo-IPv4([uint32]$Address) {
    [ipaddress]::new([byte[]]@(($Address -shr 24), (($Address -shr 16) -band 255),
        (($Address -shr 8) -band 255), ($Address -band 255))).IPAddressToString
}

$nonLoopback = @('0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255',
    '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')

$addresses = @($GatewayAddress)
$existingTailscaleRules = Get-NetFirewallRule -Name 'HollyGaming-TailscaleGameStream-TCP-*', 'HollyGaming-AndroidGameStream-TCP' `
    -ErrorAction SilentlyContinue | Where-Object Enabled -eq 'True'
foreach ($rule in $existingTailscaleRules) {
    foreach ($remote in ($rule | Get-NetFirewallAddressFilter).RemoteAddress) {
        $allowedPeer = $null
        if ([ipaddress]::TryParse($remote, [ref]$allowedPeer)) {
            $octets = $allowedPeer.GetAddressBytes()
            if ($octets.Length -eq 4 -and $octets[0] -eq 100 -and $octets[1] -in (64..127)) {
                $addresses += $allowedPeer
            }
        }
    }
}
if ($TailscaleClientAddress) {
    $octets = $TailscaleClientAddress.GetAddressBytes()
    if ($octets.Length -ne 4 -or $octets[0] -ne 100 -or $octets[1] -notin (64..127)) {
        throw 'Use the Tailscale IPv4 address of the Moonlight client.'
    }

    $tailscale = Join-Path $env:ProgramFiles 'Tailscale/tailscale.exe'
    $json = & $tailscale status --json
    if ($LASTEXITCODE) { throw 'Tailscale status is unavailable.' }
    $status = $json | ConvertFrom-Json -AsHashtable
    $peer = $status.Peer.Values | Where-Object { $TailscaleClientAddress.IPAddressToString -in $_.TailscaleIPs }
    if ($status.BackendState -ne 'Running' -or !$peer) {
        throw 'Connect the Windows host and the Moonlight client to Tailscale first.'
    }

    $hostAddress = @($status.Self.TailscaleIPs | Where-Object { $_ -like '100.*' })[0]
    if (!$hostAddress) { throw 'Tailscale did not report a Windows IPv4 address.' }
    $adapter = Get-NetIPAddress -IPAddress $hostAddress -AddressFamily IPv4 | Select-Object -First 1
    $addresses += $TailscaleClientAddress
}

$trusted = $addresses | ForEach-Object { ConvertTo-IPv4Number $_ } | Sort-Object -Unique
$otherPeers = foreach ($range in $nonLoopback[0..1]) {
    $first, $last = $range -split '-'
    $start = ConvertTo-IPv4Number ([ipaddress]$first)
    $end = ConvertTo-IPv4Number ([ipaddress]$last)
    foreach ($address in $trusted) {
        if ($address -lt $start -or $address -gt $end) { continue }
        if ($address -gt $start) { "$(ConvertTo-IPv4 $start)-$(ConvertTo-IPv4 ($address - 1))" }
        $start = $address + 1
    }
    if ($start -le $end) { "$(ConvertTo-IPv4 $start)-$(ConvertTo-IPv4 $end)" }
}
$otherPeers += $nonLoopback[2]

$gamePorts = @{
    TCP = @('47984', '47989', '48010')
    UDP = @('47998', '47999', '48000', '48002', '48010')
}
$otherPorts = @{
    TCP = @('8000', '47985-47988', '47990-48009')
    UDP = @('8000', '40000-40019', '47984-47997', '48001', '48003-48009')
}

foreach ($protocol in @('TCP', 'UDP')) {
    $null = Get-NetFirewallRule -Name "HollyGaming-LocalSunshinePoc-$protocol"
}
if (!$PSCmdlet.ShouldProcess(($addresses -join ', '), 'Allow GameStream for the selected peers')) { return }

foreach ($protocol in @('TCP', 'UDP')) {
    $privateRule = "HollyGaming-PrivateSunshine-$protocol"
    if (!(Get-NetFirewallRule -Name $privateRule -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -Name $privateRule -DisplayName $privateRule -Direction Inbound -Action Block `
            -Protocol $protocol -LocalPort $otherPorts[$protocol] -RemoteAddress $nonLoopback | Out-Null
    }

    $allowRule = "HollyGaming-GatewayGameStream-$protocol"
    if (Get-NetFirewallRule -Name $allowRule -ErrorAction SilentlyContinue) {
        Set-NetFirewallRule -Name $allowRule -RemoteAddress $GatewayAddress.IPAddressToString `
            -Protocol $protocol -LocalPort $gamePorts[$protocol]
    } else {
        New-NetFirewallRule -Name $allowRule -DisplayName $allowRule -Direction Inbound -Action Allow `
            -Enabled True -Protocol $protocol -LocalPort $gamePorts[$protocol] `
            -RemoteAddress $GatewayAddress.IPAddressToString | Out-Null
    }
    if ($TailscaleClientAddress) {
        $clientRuleName = "HollyGaming-TailscaleGameStream-$protocol-$($TailscaleClientAddress.IPAddressToString)"
        $clientRule = @{
            Name = $clientRuleName
            Direction = 'Inbound'
            Action = 'Allow'
            Enabled = 'True'
            Protocol = $protocol
            LocalPort = $gamePorts[$protocol]
            LocalAddress = $hostAddress
            RemoteAddress = $TailscaleClientAddress.IPAddressToString
            InterfaceAlias = $adapter.InterfaceAlias
        }
        if (Get-NetFirewallRule -Name $clientRuleName -ErrorAction SilentlyContinue) {
            Set-NetFirewallRule @clientRule
        } else {
            New-NetFirewallRule @clientRule -DisplayName $clientRuleName | Out-Null
        }
    }
    $publicRule = Get-NetFirewallRule -Name "HollyGaming-PublicGameStream-$protocol" -PolicyStore ActiveStore `
        -ErrorAction SilentlyContinue
    if (!$publicRule -or $publicRule.Enabled -ne 'True' -or $publicRule.Action -ne 'Allow') {
        Set-NetFirewallRule -Name "HollyGaming-LocalSunshinePoc-$protocol" -RemoteAddress $otherPeers
    }
}
