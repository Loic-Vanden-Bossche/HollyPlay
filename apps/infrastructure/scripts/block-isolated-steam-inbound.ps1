#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [string]$SteamExecutable
)

$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $SteamExecutable
if ($file.PSIsContainer -or $file.FullName -notmatch '^[A-Za-z]:\\Users\\osms-[a-f0-9]+\\AppData\\Local\\HollyGaming\\Steam\\steam\.exe$') {
    throw 'Expected the Steam executable from the isolated OpenStreamMS profile.'
}
if (!$PSCmdlet.ShouldProcess($file.FullName, 'Block unsolicited inbound Steam traffic')) { return }

$name = 'HollyGaming-IsolatedSteam-Inbound-' + $file.Directory.Parent.Parent.Parent.Parent.Name
$rule = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
if ($rule) {
    Set-NetFirewallRule -Name $name -Program $file.FullName -Enabled True -Action Block -Direction Inbound -Profile Any
} else {
    New-NetFirewallRule -Name $name -DisplayName 'HollyGaming isolated Steam inbound block' `
        -Program $file.FullName -Enabled True -Action Block -Direction Inbound -Profile Any | Out-Null
}
$active = Get-NetFirewallRule -Name $name -PolicyStore ActiveStore
if ($active.Action -ne 'Block' -or $active.Enabled -ne 'True' -or $active.Direction -ne 'Inbound') {
    throw 'The isolated Steam firewall rule is not active.'
}
$active | Select-Object Name, Enabled, Action, Direction, Profile
