using namespace System.Security.Cryptography

# New installations only. Keep the Windows keys out of Kubernetes.
function New-InitialRelaySecrets($Bundle, [string]$SessionKey) {
    if ($SessionKey -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid session key' }
    $data = @{
        'hollyplay-relay-client' = $Bundle.web
        'hollyplay-wake-server' = $Bundle.wake
        'hollygaming-session-control' = @{key=[Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($SessionKey))}
    }
    foreach ($name in $data.Keys) {
        @{
            apiVersion='v1';kind='Secret';type='Opaque';data=$data[$name]
            metadata=@{name=$name;namespace='hollygaming';annotations=@{'hollyplay.internal/issuance'=$Bundle.windows.issuance}}
        }
    }
}

function Initialize-RelaySecrets($Plan, [switch]$Preview) {
    $items = @(New-InitialRelaySecrets $Plan.bundle $Plan.sessionKey)
    foreach ($item in $items) {
        $raw = kubectl -n hollygaming get secret $item.metadata.name -o json --ignore-not-found
        if ($raw) {
            $found = $raw | ConvertFrom-Json -AsHashtable
            if ($found.metadata.annotations['hollyplay.internal/issuance'] -cne $Plan.bundle.windows.issuance -or
                (Get-FieldDigest $found.data) -cne (Get-FieldDigest $item.data)) { throw 'Refusing to overwrite an existing identity.' }
            continue
        }
        $opt = if ($Preview) { '--dry-run=server' }
        $item | ConvertTo-Json -Compress -Depth 9 | kubectl -n hollygaming create $opt -f - -o name 2>$null
    }
}
