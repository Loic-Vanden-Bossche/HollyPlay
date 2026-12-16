using namespace System.Security.Cryptography
$kubectl = "$env:ProgramFiles\Docker\Docker\resources\bin\kubectl.exe"
$kube = @('--kubeconfig', "$PSScriptRoot\cluster.json", '-n', 'hollygaming', '--request-timeout=20s')
$commands = Get-Content -Raw "$PSScriptRoot/commands.json" | ConvertFrom-Json -AsHashtable
$secretNames = @{ web='hollyplay-relay-client'; wake='hollyplay-wake-server' }
$selectors = @{ ui='component=browser-ui'; wake='component=wake-relay'; postgres='name=hollyplay-postgres' }

function Save-AtomicFile([string]$Path, [byte[]]$Bytes) {
    [IO.File]::WriteAllBytes("$Path.new", $Bytes)
    [IO.File]::Move("$Path.new", $Path, $true)
}

function Update-RelayAccess {
    $file = "$PSScriptRoot\cluster.json"
    $cfg = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json -AsHashtable
    if ($cfg.clusters[0].cluster.server -ne 'https://192.168.8.58:6443') { throw 'Unexpected Kubernetes API' }
    $user = $cfg.users[0].user
    $encoded = $user.token.Split('.')[1].Replace('-', '+').Replace('_', '/')
    $payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded.PadRight([Math]::Ceiling($encoded.Length/4)*4, '='))) | ConvertFrom-Json
    if ($payload.sub -ne 'system:serviceaccount:hollygaming:hollyplay-relay-rotation') { throw 'Wrong service account' }
    $expires = [DateTimeOffset]::FromUnixTimeSeconds($payload.exp)
    if ($expires -lt [DateTimeOffset]::UtcNow.AddDays(60)) {
        $fresh = & $kubectl @kube create token hollyplay-relay-rotation --duration=2160h -o json | ConvertFrom-Json
        $expires = [DateTimeOffset]$fresh.status.expirationTimestamp
        if (!$fresh.status.token -or $expires -lt [DateTimeOffset]::UtcNow.AddDays(61)) { throw 'Cannot refresh Kubernetes account' }
        $user.token = $fresh.status.token
        Save-AtomicFile $file ([Text.Encoding]::UTF8.GetBytes(($cfg | ConvertTo-Json -Depth 10 -Compress)))
    }
    return $expires
}

function Get-RelayPod([string]$Container) {
    $query = "app.kubernetes.io/$($selectors[$Container])"
    $pods = (& $kubectl @kube get pods -l $query -o json | ConvertFrom-Json).items
    if ($pods.Count -ne 1 -or $pods[0].metadata.deletionTimestamp) { throw "Expected one $Container pod" }
    return $pods[0]
}

function Invoke-RelayCheck([string]$Name) {
    $cmd = $commands[$Name]
    $container = $cmd[0]
    $pod = (Get-RelayPod $container).metadata.name
    $argv = $cmd[1..($cmd.Length-1)]
    & $kubectl @kube exec $pod -c $container -- @argv
}

function Read-RelaySecret([string]$Name) {
    & $kubectl @kube get secret $secretNames[$Name] -o json | ConvertFrom-Json -AsHashtable
}

function Get-FieldDigest($Data) {
    (($Data.Keys | Sort-Object | ForEach-Object {
        "$_=" + [Convert]::ToHexString([SHA256]::HashData([Convert]::FromBase64String($Data[$_])))
    }) -join ';')
}

function Sync-RelayFiles([string]$Name, $Data) {
    $expected = Get-FieldDigest $Data
    foreach ($attempt in 1..42) {
        $actual = (Invoke-RelayCheck "${Name}Files" | ForEach-Object {
            if ($_ -notmatch '^([a-f0-9]{64})\s+/relay/([a-z.-]+)$') { throw 'Unexpected projected file' }
            $Matches[2] + '=' + $Matches[1].ToUpperInvariant()
        } | Sort-Object) -join ';'
        if ($actual -ceq $expected) { return }
        Start-Sleep 5
    }
    throw "Timeout waiting for $Name Secret projection"
}

function Assert-RelayHealth {
    if ((Invoke-RelayCheck wake) -ne '200') { throw 'Wake mTLS failed' }
    # The control endpoint additionally requires the Windows session key.
    if ((Invoke-RelayCheck control) -ne '403') { throw 'Control proxy failed' }
}

function Restart-Consumer([string]$Name) {
    if ($Name -eq 'web') {
        $previous = (Invoke-RelayCheck workers).Trim().Split(' ')
        Invoke-RelayCheck checkNginx | Out-Null
        Invoke-RelayCheck reloadNginx | Out-Null
        foreach ($attempt in 1..15) {
            Start-Sleep 1
            if ((Invoke-RelayCheck workers).Trim().Split(' ') | Where-Object { $_ -match '^\d+$' -and $_ -notin $previous }) { return }
        }
        throw 'Nginx did not reload'
    }
    Invoke-RelayCheck checkWake | Out-Null
    $old = (Get-RelayPod wake).status.containerStatuses[0].containerID
    try { Invoke-RelayCheck restartWake | Out-Null } catch { <# exec may close along with the process #> }
    foreach ($attempt in 1..50) {
        Start-Sleep 2
        $status = (Get-RelayPod wake).status.containerStatuses[0]
        if ($status.ready -and $status.containerID -and $status.containerID -ne $old) { return }
    }
    throw 'Wake process did not restart'
}

function Set-RelaySecret([string]$Name, $Data, [string]$Issuance, $Allowed, [switch]$Preview) {
    $secret = Read-RelaySecret $Name
    $before = Get-FieldDigest $secret.data
    if ($before -cnotin $Allowed) { throw "Unmanaged $Name change during rotation" }
    $secret.data = $Data
    $secret.metadata.annotations['hollyplay.internal/issuance'] = $Issuance
    # Keep resourceVersion to reject concurrent writes. Never put keys in argv or logs.
    $opts = if ($Preview) { '--dry-run=server' }
    $secret | ConvertTo-Json -Depth 20 -Compress | & $kubectl @kube replace $opts -f - -o name 2>$null | Out-Null
    if (!$Preview) {
        Sync-RelayFiles $Name $Data
        Restart-Consumer $Name
        Assert-RelayHealth
    }
}
