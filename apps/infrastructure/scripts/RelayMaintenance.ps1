function Get-TrustedRelayCertificate([ValidateSet('control','controller','maintenance')][string]$Role) {
    # Use the same Windows chain and validity checks as RelayTransport. The
    # private one-time issuers have no online revocation service.
    $store = [Security.Cryptography.X509Certificates.X509Store]::new('My','LocalMachine')
    try {
        $store.Open('ReadOnly')
        $store.Certificates.Find('FindBySubjectDistinguishedName', "CN=$Role.hollyplay.internal", $true) |
            Where-Object HasPrivateKey | Sort-Object -Property NotAfter -Descending | Select-Object -First 1
    } finally { $store.Dispose() }
}

function Get-RelayMaintenanceCertificate([Parameter(Mandatory)][uri]$Endpoint) {
    if ($Endpoint.Scheme -ne 'https') { throw 'Maintenance requires an HTTPS relay.' }
    $cert = Get-TrustedRelayCertificate maintenance
    if (!$cert) { throw 'A trusted maintenance client certificate is required.' }
    return $cert
}
