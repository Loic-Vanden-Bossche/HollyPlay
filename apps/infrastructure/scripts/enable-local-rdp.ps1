#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding(SupportsShouldProcess)]
param()

$ErrorActionPreference = 'Stop'
$terminalServer = 'HKLM:/SYSTEM/CurrentControlSet/Control/Terminal Server'
$listenerKey = "$terminalServer/WinStations/RDP-Tcp"
$service = Get-Service -Name TermService
$initialRdpFlag = Get-ItemPropertyValue -LiteralPath $terminalServer -Name fDenyTSConnections
$port = Get-ItemPropertyValue -LiteralPath $listenerKey -Name PortNumber
$wrapper = Get-ItemPropertyValue -LiteralPath 'HKLM:/SYSTEM/CurrentControlSet/Services/TermService/Parameters' -Name ServiceDll
$wrapperPath = [Environment]::ExpandEnvironmentVariables($wrapper)
$qualifiedHash = '0D213D44A0FE0E6D174D81D7D986C29D306466F460E429B1B946D994F562A2D4'

if ([IO.Path]::GetFileName($wrapperPath) -ine 'TermWrap.dll' -or
    !(Test-Path -LiteralPath $wrapperPath -PathType Leaf) -or
    (Get-FileHash -LiteralPath $wrapperPath -Algorithm SHA256).Hash -ne $qualifiedHash) {
    throw 'TermService does not point to the verified TermWrap 0.7 x64 binary.'
}
if ((Get-ItemPropertyValue -LiteralPath $listenerKey -Name UserAuthentication) -ne 1) {
    throw 'Network Level Authentication must be enabled.'
}
if (@(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object Enabled -ne 'True').Count) {
    throw 'All Windows Firewall profiles must be enabled for the local RDP test.'
}
if ($service.Status -notin 'Stopped', 'Running') {
    throw "TermService is transitioning ($($service.Status)). Try again when it settles."
}
if (!$PSCmdlet.ShouldProcess("TermService TCP/${port}", 'Enable RDP for local connections')) {
    return
}

$createdRules = [System.Collections.Generic.List[string]]::new()
$startService = $service.Status -eq 'Stopped'
# Leave only IPv4 loopback and ::1 outside the inbound block.
$externalSources = @('0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255', '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')
try {
    foreach ($protocol in @('TCP', 'UDP')) {
        $name = "HollyGaming-LocalRdp-$protocol"
        $existing = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
        if ($existing) {
            # Keep the named rules from an earlier run at the current RDP port and scope.
            Set-NetFirewallRule -Name $name -Enabled True -Profile Any -Direction Inbound -Action Block `
                -Protocol $protocol -LocalPort $port -RemoteAddress $externalSources
        } else {
            New-NetFirewallRule -Name $name -DisplayName "HollyGaming RDP local only ($protocol)" `
                -Enabled True -Profile Any -Direction Inbound -Action Block -Protocol $protocol `
                -LocalPort $port -RemoteAddress $externalSources | Out-Null
            $createdRules.Add($name)
        }
        $active = Get-NetFirewallRule -Name $name -PolicyStore ActiveStore
        if ($active.Enabled -ne 'True' -or $active.Action -ne 'Block') {
            throw "Firewall rule $name is not active."
        }
    }

    Set-ItemProperty -LiteralPath $terminalServer -Name fDenyTSConnections -Value 0
    if ($startService) {
        Start-Service -Name TermService
    }

    $hostCheck = Join-Path $PSScriptRoot 'check-windows-host.ps1'
    $deadline = (Get-Date).AddSeconds(25)
    do {
        $result = & $hostCheck | ConvertFrom-Json
        if ($result.remoteDesktop.assessment -eq 'listener-ready') { break }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)

    if ($result.remoteDesktop.assessment -ne 'listener-ready') {
        throw "Local RDP qualification failed: $($result.remoteDesktop.assessment)."
    }
    $termService = Get-CimInstance Win32_Service -Filter "Name='TermService'"
    $loaded = (Get-Process -Id $termService.ProcessId).Modules | Where-Object FileName -eq $wrapperPath
    if (!$loaded) {
        throw 'TermService did not load the verified TermWrap binary.'
    }
    $result.remoteDesktop | Add-Member -NotePropertyName termWrapLoaded -NotePropertyValue $true
    $result.remoteDesktop | ConvertTo-Json
} catch {
    $failure = $_
    Set-ItemProperty -LiteralPath $terminalServer -Name fDenyTSConnections -Value $initialRdpFlag -ErrorAction Continue
    if ($startService) {
        Stop-Service -Name TermService -ErrorAction Continue
    }
    if ($initialRdpFlag -eq 1 -and (Get-Service -Name TermService).Status -eq 'Stopped') {
        foreach ($name in $createdRules) {
            Remove-NetFirewallRule -Name $name -ErrorAction Continue
        }
    }
    throw $failure
}
