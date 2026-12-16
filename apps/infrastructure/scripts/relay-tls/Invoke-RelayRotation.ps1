#Requires -Version 7.5
#Requires -RunAsAdministrator
[CmdletBinding()]
param([switch]$Rehearse)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
. "$PSScriptRoot/Identity.ps1"
. "$PSScriptRoot/Cluster.ps1"
. "$PSScriptRoot/Windows.ps1"
. "$PSScriptRoot/Rotation.ps1"

function Write-RotationEvent($Type, [int]$Id, [string]$Message) {
    [Diagnostics.EventLog]::WriteEntry('HollyPlay TLS',$Message,[Diagnostics.EventLogEntryType]$Type,$Id)
}

$lock = [IO.File]::Open("$PSScriptRoot\rotation.lock",'OpenOrCreate','ReadWrite','None')
try {
    $expires = Update-RelayAccess
    $now = [datetime]::UtcNow
    $info = "Cluster access until $($expires.ToString('u'))."
    # Public issuers are independent. An alert must never block private renewal.
    foreach ($name in 'hollygaming-admin-tls','hollygaming-tls') {
        try {
            $s = (& $kubectl @kube get certificate $name -o json | ConvertFrom-Json).status
            $ready = $s.conditions | Where-Object type -eq Ready
            if ($ready.status -ne 'True' -or !$s.renewalTime -or [datetime]$s.notAfter -lt $now.AddDays(14)) { throw 'Check issuer' }
        } catch { Write-RotationEvent Warning 202 "Check cert-manager for $name." }
    }
    if (Test-Path -LiteralPath $journal) {
        if ($Rehearse) { throw 'Pending rotation' }
        $plan = Read-Rotation
    } else {
        $current = Get-RelayInventory
        $info += " $($current.issuance) renew $($current.renew.ToString('u')), expires $($current.expires.ToString('u'))."
        if ($Rehearse) {
            $plan = New-RotationPlan $current
            Test-RotationPlan $plan
            $idle = Test-RelayIdle
            foreach ($role in 'control','controller') {
                $server = Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq "CN=$role.hollyplay.internal"
                $client = Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq 'CN=maintenance.hollyplay.internal'
                Test-RelayHandshake $server $client "$role.hollyplay.internal"
            }
            Write-RotationEvent Information 101 "Rehearsal passed. Idle=$idle. $info"
            return
        }
        if ($now -lt $current.renew) {
            Write-RotationEvent Information 100 "Checked seven private identities. $info"
            return
        }
        if (!(Test-RelayIdle)) {
            Write-RotationEvent Warning 201 "Rotation due. Host busy. $info"
            return
        }
        $plan = New-RotationPlan $current
        Test-RotationPlan $plan
        Save-Rotation $plan
    }
    $result = Invoke-Rotation $plan $now
    if ($result -eq 'busy') { Write-RotationEvent Warning 201 "Host busy at step $($plan.step). $info" }
    else { Write-RotationEvent Information 102 "Rotation $result. $($plan.next.windows.issuance). $info" }
} catch {
    # Never include a command line, payload or exception message from kubectl.
    $source = Split-Path -Leaf $_.InvocationInfo.ScriptName
    $message = "Rotation failed in $source line $($_.InvocationInfo.ScriptLineNumber). $($_.Exception.GetType().Name). Step $($plan.step)."
    Write-RotationEvent Error 301 $message
    throw $message
} finally { $lock.Dispose() }
