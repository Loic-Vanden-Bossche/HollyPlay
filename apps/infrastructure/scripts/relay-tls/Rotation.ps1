using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates

$journal = "$PSScriptRoot\pending.dpapi"

function Save-Rotation($Plan) {
    $raw = [Text.Encoding]::UTF8.GetBytes(($Plan | ConvertTo-Json -Depth 14 -Compress))
    try { Save-AtomicFile $journal ([ProtectedData]::Protect($raw,$null,'CurrentUser')) }
    finally { [Array]::Clear($raw) }
}

function Read-Rotation {
    $raw = [ProtectedData]::Unprotect([IO.File]::ReadAllBytes($journal),$null,'CurrentUser')
    try { [Text.Encoding]::UTF8.GetString($raw) | ConvertFrom-Json -AsHashtable -DateKind String }
    finally { [Array]::Clear($raw) }
}

function Get-RelayInventory {
    $web = Read-RelaySecret web
    $wake = Read-RelaySecret wake
    $id = $web.metadata.annotations['hollyplay.internal/issuance']
    if ($id -notmatch '^hp-\d{14}$' -or $wake.metadata.annotations['hollyplay.internal/issuance'] -ne $id) { throw 'Inconsistent issuers' }
    $roots = @(Get-ChildItem Cert:\LocalMachine\Root | Where-Object Subject -in @("CN=$id-servers","CN=$id-clients"))
    $windows = @{}
    foreach ($role in 'control','controller','maintenance') {
        $leaf = @(Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq "CN=$role.hollyplay.internal")
        $suffix = if ($role -eq 'maintenance') { 'clients' } else { 'servers' }
        if ($leaf.Count -ne 1 -or !$leaf[0].HasPrivateKey -or $leaf[0].Issuer -ne "CN=$id-$suffix") { throw "Inconsistent $role identity" }
        $windows[$role] = $leaf[0]
    }
    $trust = [X509Certificate2]::CreateFromPem((Read-RelayPem $web.data['ca.crt']))
    $wakeTrust = [X509Certificate2]::CreateFromPem((Read-RelayPem $wake.data['client-ca.crt']))
    if ($roots.Count -ne 2 -or $trust.Thumbprint -notin $roots.Thumbprint -or $wakeTrust.Subject -ne "CN=$id-wake") { throw 'Unknown root' }
    $pins = @{}
    $leaves = @($windows.Values) + @(Get-RelayLeaf $wake.data server)
    foreach ($role in 'control','controller','wake') {
        $client = Get-RelayLeaf $web.data "$role-client"
        $leaves += $client
        if ($role -eq 'wake') { continue }
        $pins[$role] = @($client.GetCertHashString('SHA256'), $windows.maintenance.GetCertHashString('SHA256'))
        if (Compare-Object $pins[$role] @(Get-Content -LiteralPath $pinFiles[$role])) { throw "Unexpected $role pins" }
    }
    $renew = $leaves | ForEach-Object { Get-RenewalTime $_.NotBefore.ToUniversalTime() $_.NotAfter.ToUniversalTime() } | Sort-Object | Select-Object -First 1
    $expiry = $leaves | Sort-Object NotAfter | Select-Object -First 1
    @{
        issuance=$id; web=$web.data; wake=$wake.data; pins=$pins
        thumbs=@{My=@($windows.Values.Thumbprint);Root=@($roots.Thumbprint)}
        renew=$renew; expires=$expiry.NotAfter.ToUniversalTime()
    }
}

function New-RotationPlan($Current) {
    $next = New-RelayBundle '192.168.8.193'
    $bridgeWeb = $Current.web.Clone()
    $bridgeWeb['ca.crt'] = Join-RelayTrust $Current.web['ca.crt'] $next.web['ca.crt']
    $bridgeWake = $next.wake.Clone()
    $bridgeWake['client-ca.crt'] = Join-RelayTrust $Current.wake['client-ca.crt'] $next.wake['client-ca.crt']
    $pins = @{}
    foreach ($role in 'control','controller') { $pins[$role] = $Current.pins[$role] + $next.windows.pins[$role] }
    $next.thumbs = @{
        My=@($next.windows.certs.Keys | ForEach-Object { (Get-BundleLeaf $next.windows $_).Thumbprint })
        Root=@($next.windows.roots | ForEach-Object { [X509CertificateLoader]::LoadCertificate([Convert]::FromBase64String($_)).Thumbprint })
    }
    @{
        step=0; old=$Current; next=$next
        bridge=@{web=$bridgeWeb; wake=$bridgeWake; pins=$pins}
    }
}

function Test-RotationPlan($Plan) {
    foreach ($name in 'web','wake') {
        $allowed = Get-FieldDigest $Plan.old[$name]
        foreach ($target in $Plan.bridge,$Plan.next) {
            Set-RelaySecret $name $target[$name] $Plan.next.windows.issuance $allowed -Preview
        }
        Sync-RelayFiles $name $Plan.old[$name]
    }
    Invoke-RelayCheck checkNginx | Out-Null
    Invoke-RelayCheck checkWake | Out-Null
    Assert-RelayHealth
    Assert-LocalControl $Plan.old.issuance
}

function Switch-RelayData($Plan,[string]$Name,[string]$From,[string]$To) {
    $before = $Plan[$From][$Name]
    $after = $Plan[$To][$Name]
    $allowed = @((Get-FieldDigest $before),(Get-FieldDigest $after))
    $oldId = if ($From -eq 'old') { $Plan.old.issuance } else { $Plan.next.windows.issuance }
    try { Set-RelaySecret $Name $after $Plan.next.windows.issuance $allowed }
    catch {
        $failure = $_
        # Both endpoints remain compatible with the preceding step.
        Set-RelaySecret $Name $before $oldId $allowed
        throw $failure
    }
}

function Switch-LocalRelay($Plan) {
    $win = $Plan.next.windows
    try {
        # The controller HTTPS listener starts on the next interactive logon.
        # Test both identities locally without starting a game or the HID worker.
        Set-RelayPins $Plan.bridge.pins $Plan.bridge.pins
        Install-RelayCertificates $win
        foreach ($role in 'control','controller') {
            $server = Get-BundleLeaf $win $role
            $installed = Get-Item "Cert:\LocalMachine\My\$($server.Thumbprint)"
            $maintenance = Get-BundleLeaf $win maintenance
            $client = Get-Item "Cert:\LocalMachine\My\$($maintenance.Thumbprint)"
            Test-RelayHandshake $installed $client "$role.hollyplay.internal"
        }
        if (!(Test-RelayIdle)) { return $false }
        Restart-RelayControl $win.issuance
        Assert-RelayHealth
        return $true
    } catch {
        $failure = $_
        if (Test-RelayIdle) {
            Set-RelayPins $Plan.old.pins $Plan.bridge.pins
            Remove-RelayGeneration $Plan.next.thumbs $win.issuance
            Restart-RelayControl $Plan.old.issuance
        }
        throw $failure
    }
}

function Invoke-Rotation($Plan, [datetime]$Now) {
    # Persist the next safe operation. Every step may be repeated after a power loss.
    while ($Plan.step -lt 7) {
        if ($Plan.step -eq 4 -and $Now -lt [datetime]$Plan.retireAfter) { return 'overlap' }
        if (!(Test-RelayIdle)) { return 'busy' }
        switch ($Plan.step) {
            0 { Switch-RelayData $Plan web old bridge }
            1 { Switch-RelayData $Plan wake old bridge }
            2 { if (!(Switch-LocalRelay $Plan)) { return 'busy' } }
            3 {
                Assert-LocalControl $Plan.next.windows.issuance
                Switch-RelayData $Plan web bridge next
                $Plan.retireAfter = [datetime]::UtcNow.AddHours(24).ToString('o')
            }
            4 {
                Assert-RelayHealth
                Assert-LocalControl $Plan.next.windows.issuance
                Switch-RelayData $Plan wake bridge next
            }
            5 {
                Set-RelayPins $Plan.next.windows.pins $Plan.bridge.pins
                Restart-RelayControl $Plan.next.windows.issuance
                Assert-RelayHealth
            }
            6 {
                foreach ($name in 'web','wake') {
                    if ((Get-FieldDigest (Read-RelaySecret $name).data) -cne (Get-FieldDigest $Plan.next[$name])) { throw 'Unexpected live generation' }
                }
                Assert-LocalControl $Plan.next.windows.issuance
                Assert-RelayHealth
                Remove-RelayGeneration $Plan.old.thumbs $Plan.old.issuance
            }
        }
        $Plan.step++
        Save-Rotation $Plan
    }
    $final = Get-RelayInventory
    if ($final.issuance -ne $Plan.next.windows.issuance) { throw 'Rotation verification failed' }
    Remove-Item -LiteralPath $journal
    return 'renewed'
}
