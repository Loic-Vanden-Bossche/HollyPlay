#Requires -Version 7.6
# Tests the published policy without installing a hook or sending input on this desktop.
param([Parameter(Mandatory)][string]$AssemblyPath)
$ErrorActionPreference = 'Stop'
$type = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $AssemblyPath).Path).GetType('GameShortcuts', $true)
$flags = [Reflection.BindingFlags]'NonPublic,Static'
$seat = $type.GetMethod('IsGamingSeat',$flags)
$policy = $type.GetMethod('Reserved',$flags)
if (!$seat.Invoke($null,@('osms-abc012', 10)) -or $seat.Invoke($null,@('osms-abc012', 0)) -or
    $seat.Invoke($null,@('owner', 1)) -or $seat.Invoke($null,@('osms-owner', 1))) {
    throw 'Invalid account scope'
}
foreach ($alt in $false,$true) {
    foreach ($ctrl in $false,$true) {
        $blocked = @(91,92)
        if ($alt) { $blocked += @(9,27,32,115) }
        if ($ctrl) { $blocked += 27 }
        foreach ($key in 0..255) {
            if ($policy.Invoke($null,@($key,$alt,$ctrl)) -ne ($key -in $blocked)) {
                throw "Incorrect policy for key=$key alt=$alt ctrl=$ctrl"
            }
        }
    }
}
Write-Output 'PASS seat scope and 1024 key combinations'
