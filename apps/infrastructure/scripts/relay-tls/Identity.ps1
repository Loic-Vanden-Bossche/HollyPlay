using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates

# One-use issuers. Only public anchors and leaf keys leave this function.
function New-RelayBundle([ipaddress]$ip) {
    $at = [DateTimeOffset]::UtcNow
    $set = 'hp-' + $at.ToString('yyyyMMddHHmmss')
    $keys=@{}
    function New-RelayIdentity([string]$name,[string]$usage,[X509Certificate2]$ca){
        $key=[RSA]::Create(3072)
        $keys[$name]=$key
        $req=[CertificateRequest]::new("CN=$name",$key,[HashAlgorithmName]::SHA256,[RSASignaturePadding]::Pkcs1)
        $root=$null -eq $ca
        $req.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($root,$root,0,$true))
        $req.CertificateExtensions.Add([X509SubjectKeyIdentifierExtension]::new($req.PublicKey,$false))
        $purpose=[OidCollection]::new()
        $oid=if($usage -eq 'server'){'1.3.6.1.5.5.7.3.1'}else{'1.3.6.1.5.5.7.3.2'}
        [void]$purpose.Add([Oid]::new($oid))
        $req.CertificateExtensions.Add([X509EnhancedKeyUsageExtension]::new($purpose,$true))
        if($root){
            $req.CertificateExtensions.Add([X509KeyUsageExtension]::new([X509KeyUsageFlags]'KeyCertSign,CrlSign',$true))
            return $req.CreateSelfSigned($at.AddMinutes(-10),$at.AddDays(395))
        }
        $req.CertificateExtensions.Add([X509AuthorityKeyIdentifierExtension]::CreateFromCertificate($ca,$true,$false))
        $req.CertificateExtensions.Add([X509KeyUsageExtension]::new([X509KeyUsageFlags]'DigitalSignature,KeyEncipherment',$true))
        $san=[SubjectAlternativeNameBuilder]::new()
        $san.AddDnsName($name)
        if($usage -eq 'server' -and !$name.StartsWith('wake.')){$san.AddIpAddress([ipaddress]$ip)}
        $req.CertificateExtensions.Add($san.Build())
        $unsigned=$req.Create($ca,$at.AddMinutes(-5),$at.AddDays(365),[RandomNumberGenerator]::GetBytes(16))
        $signed=[RSACertificateExtensions]::CopyWithPrivateKey($unsigned,$key)
        $chain=[X509Chain]::new()
        $chain.ChainPolicy.TrustMode='CustomRootTrust'
        [void]$chain.ChainPolicy.CustomTrustStore.Add($ca)
        $chain.ChainPolicy.RevocationMode='NoCheck'
        [void]$chain.ChainPolicy.ApplicationPolicy.Add([Oid]::new($oid))
        if(!$chain.Build($signed)){throw "Failed to verify $name"}
        return $signed
    }
    function ConvertTo-SecretField([string]$text){[Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($text+[char]10))}
    function Get-IdentityKey($cert){$keys[$cert.GetNameInfo('SimpleName',$false)].ExportPkcs8PrivateKeyPem()}
    try{
        $serverCA=New-RelayIdentity "$set-servers" server
        $clientCA=New-RelayIdentity "$set-clients" client
        $wakeCA=New-RelayIdentity "$set-wake" client
        $web=@{'ca.crt'=ConvertTo-SecretField $serverCA.ExportCertificatePem()}
        $win=@{roots=@($serverCA,$clientCA|ForEach-Object {[Convert]::ToBase64String($_.RawData)});certs=@{};pins=@{};issuance=$set}
        $maintenance=New-RelayIdentity 'maintenance.hollyplay.internal' client $clientCA
        $win.certs.maintenance=[Convert]::ToBase64String($maintenance.Export([X509ContentType]::Pfx,''))
        foreach($role in 'control','controller','wake'){
            $server=New-RelayIdentity "$role.hollyplay.internal" server $serverCA
            $issuer=if($role -eq 'wake'){$wakeCA}else{$clientCA}
            $client=New-RelayIdentity "$role-client.hollyplay.internal" client $issuer
            $web["$role-client.crt"]=ConvertTo-SecretField $client.ExportCertificatePem()
            $web["$role-client.key"]=ConvertTo-SecretField (Get-IdentityKey $client)
            if($role -eq 'wake'){
                $wake=@{'server.crt'=ConvertTo-SecretField $server.ExportCertificatePem();'server.key'=ConvertTo-SecretField (Get-IdentityKey $server);'client-ca.crt'=ConvertTo-SecretField $wakeCA.ExportCertificatePem()}
            }else{
                $win.certs[$role]=[Convert]::ToBase64String($server.Export([X509ContentType]::Pfx,''))
                $win.pins[$role]=@($client.GetCertHashString('SHA256'),$maintenance.GetCertHashString('SHA256'))
            }
        }
        return @{ windows = $win; web = $web; wake = $wake }
    } finally {
        foreach ($key in $keys.Values) { $key.Dispose() }
    }
}

function Read-RelayPem([string]$Field) {
    [Text.Encoding]::ASCII.GetString([Convert]::FromBase64String($Field))
}

function Join-RelayTrust([string]$Current, [string]$Next) {
    $pem = (Read-RelayPem $Current).Trim() + "`n" + (Read-RelayPem $Next).Trim() + "`n"
    [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pem))
}

function Get-RelayLeaf($Data, [string]$Name) {
    $cert = [X509Certificate2]::CreateFromPem((Read-RelayPem $Data["$Name.crt"]), (Read-RelayPem $Data["$Name.key"]))
    if (!$cert.HasPrivateKey) { throw "Missing $Name key" }
    return $cert
}

function Get-BundleLeaf($Bundle, [string]$Role) {
    [X509CertificateLoader]::LoadPkcs12([Convert]::FromBase64String($Bundle.certs[$Role]), '', [X509KeyStorageFlags]::EphemeralKeySet)
}

function Get-RenewalTime([datetime]$NotBefore, [datetime]$NotAfter) {
    if ($NotAfter -le $NotBefore) { throw 'Invalid lifetime' }
    $NotAfter.AddTicks(-[long](($NotAfter - $NotBefore).Ticks / 3))
}
