#Requires -Version 7.5
using namespace System.Security.Cryptography.X509Certificates
# No kubeconfig, machine stores, service operations or external traffic.
$ErrorActionPreference = 'Stop'
foreach ($file in 'Identity','Cluster','Windows','Rotation','Bootstrap') {
    . "$PSScriptRoot/../scripts/relay-tls/$file.ps1"
}
function Assert-Test($Ok, $Reason) { if (!$Ok) { throw $Reason } }
$dir = [IO.Directory]::CreateTempSubdirectory('hp-tls-test-').FullName
$journal = "$dir/pending.dpapi"
$pinFiles = @{control="$dir/control.txt";controller="$dir/controller.txt"}

try {
    $old = New-RelayBundle '192.0.2.10'
    $old.issuance = $old.windows.issuance
    $old.pins = $old.windows.pins
    $old.thumbs = @{}
    $key = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
    $initial = @(New-InitialRelaySecrets $old $key)
    Assert-Test ($initial.Count -eq 3) 'Incomplete initial Secrets'
    foreach ($item in $initial) {
        Assert-Test ($item.metadata.namespace -eq 'hollygaming') 'Wrong namespace'
        switch ($item.metadata.name) {
            'hollyplay-relay-client' { Assert-Test ($item.data.Count -eq 7) 'Incomplete client material' }
            'hollyplay-wake-server' { Assert-Test ($item.data.Count -eq 3) 'Incomplete wake material' }
            'hollygaming-session-control' { Assert-Test ((Read-RelayPem $item.data.key) -ceq $key) 'Wrong control key' }
            default { throw 'Unexpected Secret' }
        }
    }
    $plan = New-RotationPlan $old
    $id = $plan.next.windows.issuance
    Assert-Test ($id -ne $old.issuance) 'Duplicated generation'
    $start = [datetime]'2026-01-01'
    Assert-Test ((Get-RenewalTime $start $start.AddDays(90)) -eq $start.AddDays(60)) 'Renewal threshold'
    foreach ($role in 'control','controller','wake') {
        $client = Get-RelayLeaf $plan.next.web "$role-client"
        $server = if ($role -eq 'wake') { Get-RelayLeaf $plan.next.wake server } else { Get-BundleLeaf $plan.next.windows $role }
        Assert-Test ($server.Issuer -eq "CN=$id-servers") 'Wrong server CA'
        Assert-Test ($server.GetNameInfo('DnsName',$false) -eq "$role.hollyplay.internal") 'Wrong endpoint'
        if ($role -eq 'wake') {
            Assert-Test ($client.Issuer -eq "CN=$id-wake") 'Wake requires isolated client trust'
        } else {
            Assert-Test ($client.GetCertHashString('SHA256') -in $plan.next.windows.pins[$role]) 'Missing client pin'
            $old.pins[$role] | Set-Content -LiteralPath $pinFiles[$role]
        }
    }
    foreach ($data in $plan.bridge.web['ca.crt'],$plan.bridge.wake['client-ca.crt']) {
        $cas = [X509Certificate2Collection]::new()
        $cas.ImportFromPem((Read-RelayPem $data))
        Assert-Test ($cas.Count -eq 2) 'Missing trust overlap'
    }
    Set-RelayPins $plan.bridge.pins $plan.bridge.pins
    Assert-Test ((Get-Content $pinFiles.control).Count -eq 4) 'No pin overlap'
    Save-Rotation $plan
    $state = @{ idle=$false; fail=$true; retired=$false; web=$old.web; wake=$old.wake }
    function Test-RelayIdle { return $state.idle }
    function Assert-RelayHealth {}
    function Assert-LocalControl {}
    function Restart-RelayControl {}
    function Remove-RelayGeneration { $state.retired=$true }
    function Get-RelayInventory { @{issuance=$id} }
    function Read-RelaySecret($Name) { @{data=$state[$Name]} }
    function Set-RelaySecret($Name,$Data,$Issuance,$Allowed) {
        Assert-Test ((Get-FieldDigest $state[$Name]) -in $Allowed) 'Concurrent write'
        $state[$Name]=$Data
        if ($Name -eq 'wake' -and $state.fail) { $state.fail=$false; throw 'Simulated outage' }
    }
    function Switch-LocalRelay { return $true }
    $now = [datetime]::UtcNow
    Assert-Test ((Invoke-Rotation (Read-Rotation) $now) -eq 'busy') 'Rotated during play'
    Assert-Test ((Read-Rotation).step -eq 0) 'Busy checkpoint changed'
    $state.idle=$true
    try { Invoke-Rotation (Read-Rotation) $now; throw 'Expected failure' }
    catch { if ($_.Exception.Message -ne 'Simulated outage') { throw } }
    Assert-Test ((Get-FieldDigest $state.wake) -ceq (Get-FieldDigest $old.wake)) 'No rollback'
    Assert-Test ((Read-Rotation).step -eq 1) 'Lost checkpoint'
    Assert-Test ((Invoke-Rotation (Read-Rotation) $now) -eq 'overlap') 'Expected delay'
    Assert-Test (!$state.retired) 'Removed trusted CA prematurely'
    Assert-Test ((Invoke-Rotation (Read-Rotation) $now.AddDays(2)) -eq 'renewed') 'Resume failed'
    Assert-Test ($state.retired -and !(Test-Path $journal)) 'Unfinished rotation'
    Assert-Test ((Get-Content $pinFiles.control).Count -eq 2) 'Old pins left'
    'PASS relay identities, key pairs, overlap, idle guard, rollback, protected resume and retirement'
} finally {
    foreach ($path in $journal,$pinFiles.control,$pinFiles.controller) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    [IO.Directory]::Delete($dir)
}
