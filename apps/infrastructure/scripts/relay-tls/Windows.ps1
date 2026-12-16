using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates

$base = "$env:ProgramFiles\HollyGaming"
$pinFiles = @{
    control="$base\SessionControl\relay-clients.txt"
    controller="$base\GameHost\DualSense\relay-clients.txt"
}
$controlTask = 'HollyGaming Session Control'

function Test-RelayIdle {
    $cfg = Get-Content -Raw "$base\SessionControl\relay.json" | ConvertFrom-Json
    $state = Invoke-RestMethod -Uri "http://127.0.0.1:5000/api/sessions/$($cfg.'session-id')/" -Headers @{
        Authorization=('Basic ' + $cfg.'openstream-token')
    } -NoProxy -TimeoutSec 6
    # A stopped OpenStream seat can omit both nullable client counters.
    # Require explicit stopped state and no Sunshine or interactive controller.
    if (!$state.isolated -or $state.local -or $state.state -ne 'stopped' -or
        ($state.clientsMoonlight ?? 0) -ne 0 -or ($state.clientsWebRtc ?? 0) -ne 0) { return $false }
    if (Get-Process -Name 'sunshine' -ErrorAction Ignore) { return $false }
    if (Get-Process -Name 'HollyGaming.DualSense' -ErrorAction Ignore | Where-Object SessionId -ne 0) { return $false }
    return ((Invoke-RelayCheck seat) -ceq '0')
}

function Assert-LocalControl([string]$Issuance) {
    $cfg = Get-Content -Raw "$base\SessionControl\relay.json" | ConvertFrom-Json
    if ($cfg.urls -ne 'https://192.168.8.193:48146') { throw 'Unexpected relay endpoint' }
    $cert = Get-ChildItem Cert:\LocalMachine\My | Where-Object {
        $_.Subject -eq 'CN=maintenance.hollyplay.internal' -and $_.Issuer -eq "CN=$Issuance-clients"
    }
    if (@($cert).Count -ne 1) { throw 'Expected one maintenance certificate' }
    $state = Invoke-RestMethod -Uri "$($cfg.urls)/api/game-session" -Headers @{
        'X-HollyGaming-Session-Key'=$cfg.'relay-key'
    } -NoProxy -Certificate $cert -TimeoutSec 6
    if (!$state.state) { throw 'Control relay not ready' }
}

function Install-RelayCertificates($bundle) {
    $game=@(Get-LocalUser|Where-Object {$_.Enabled -and $_.Name -match '^osms-[a-f0-9]+$'})
    if($game.Count -ne 1){throw 'No single game account'}
    $store=[X509Store]::new('Root','LocalMachine')
    $store.Open('ReadWrite')
    try{
        foreach($pub in $bundle.roots){
            $root=[X509CertificateLoader]::LoadCertificate([Convert]::FromBase64String($pub))
            if($root.Subject -notin @("CN=$($bundle.issuance)-servers","CN=$($bundle.issuance)-clients") -or $root.HasPrivateKey){throw 'Unexpected issuer'}
            $store.Add($root)
        }
    }finally{$store.Dispose()}
    $store=[X509Store]::new('My','LocalMachine')
    $store.Open('ReadWrite')
    try{
        foreach($role in 'control','controller','maintenance'){
            $raw=[Convert]::FromBase64String($bundle.certs[$role])
            $thumb=[X509CertificateLoader]::LoadPkcs12($raw,'',[X509KeyStorageFlags]::EphemeralKeySet).Thumbprint
            $cert=$store.Certificates.Find('FindByThumbprint',$thumb,$false)|Select-Object -First 1
            if(!$cert){
                $cert=[X509CertificateLoader]::LoadPkcs12($raw,'',[X509KeyStorageFlags]'MachineKeySet,PersistKeySet')
                if($cert.Subject -ne "CN=$role.hollyplay.internal" -or !$cert.HasPrivateKey){throw 'Invalid certificate'}
                $store.Add($cert)
            }
            if($store.Certificates.Find('FindByThumbprint',$thumb,$true).Count -ne 1 -or $cert.Issuer -notin @("CN=$($bundle.issuance)-servers","CN=$($bundle.issuance)-clients")){throw "Untrusted $role chain"}
            $rsa=[RSACertificateExtensions]::GetRSAPrivateKey($cert)
            if($rsa -is [RSACng]){$file=Join-Path $env:ProgramData "Microsoft\Crypto\Keys\$($rsa.Key.UniqueName)"}
            elseif($rsa -is [RSACryptoServiceProvider]){$file=Join-Path $env:ProgramData "Microsoft\Crypto\RSA\MachineKeys\$($rsa.CspKeyContainerInfo.UniqueKeyContainerName)"}
            else{throw 'Unsupported key provider'}
            $rsa.Dispose()
            $acl=Get-Acl -LiteralPath $file
            $acl.SetAccessRuleProtection($true,$false)
            foreach($entry in $acl.Access){$acl.RemoveAccessRuleSpecific($entry)}
            foreach($sid in 'S-1-5-18','S-1-5-32-544'){
                $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','Allow'))
            }
            if($role -ne 'maintenance'){
                $principal=if($role -eq 'control'){[Security.Principal.SecurityIdentifier]::new('S-1-5-19')}else{$game[0].SID}
                $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'Read','Allow'))
            }
            Set-Acl -LiteralPath $file -AclObject $acl
        }
    }finally{$store.Dispose()}
}

function Test-RelayHandshake($Server, $Client, [string]$Name) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $listener.Start()
    try {
        $tcp = [Net.Sockets.TcpClient]::new('127.0.0.1',$listener.LocalEndpoint.Port)
        $socket = $listener.AcceptTcpClient()
        $ssl = [Net.Security.SslStream]::new($socket.GetStream(),$false)
        $peer = [Net.Security.SslStream]::new($tcp.GetStream(),$false)
        $accept = $ssl.AuthenticateAsServerAsync($Server,$true,[Security.Authentication.SslProtocols]::None,$false)
        $clients = [X509CertificateCollection]::new()
        [void]$clients.Add($Client)
        $connect = $peer.AuthenticateAsClientAsync($Name,$clients,[Security.Authentication.SslProtocols]::None,$false)
        if (![Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($connect,$accept),10000)) { throw 'TLS timeout' }
        if (!$ssl.IsMutuallyAuthenticated -or $ssl.RemoteCertificate.GetCertHashString('SHA256') -ne $Client.GetCertHashString('SHA256')) {
            throw 'Unexpected peer'
        }
    } finally {
        ${peer}?.Dispose()
        ${ssl}?.Dispose()
        ${tcp}?.Dispose()
        ${socket}?.Dispose()
        $listener.Stop()
    }
}

function Set-RelayPins($Pins, $Allowed) {
    foreach ($role in $pinFiles.Keys) {
        $current = Get-Content -LiteralPath $pinFiles[$role]
        if ($current.Count -lt 2 -or ($current | Where-Object { $_ -notin $Allowed[$role] })) { throw "Unknown $role pin" }
        $values = @($Pins[$role] | Select-Object -Unique)
        if ($values.Count -lt 2 -or ($values -notmatch '^[A-Fa-f0-9]{64}$')) { throw 'Invalid client list' }
        $file = $pinFiles[$role]
        [IO.File]::WriteAllLines("$file.new", [string[]]$values, [Text.Encoding]::ASCII)
        [IO.File]::Replace("$file.new", $file, [NullString]::Value)
    }
}

function Restart-RelayControl([string]$Issuance) {
    $task = Get-ScheduledTask -TaskName $controlTask
    if ($task.Actions.Execute -ne "$base\SessionControl\HollyGaming.SessionControl.exe") { throw 'Unexpected session task' }
    if ($task.State -eq 'Running') {
        Stop-ScheduledTask -TaskName $controlTask
        Get-Process -Name 'HollyGaming.SessionControl' -ErrorAction Ignore | Wait-Process -Timeout 12
    }
    Start-ScheduledTask -TaskName $controlTask
    foreach ($attempt in 1..16) {
        Start-Sleep 1
        try { Assert-LocalControl $Issuance; return } catch { if ($attempt -eq 16) { throw } }
    }
}

function Remove-RelayGeneration($Thumbs, [string]$Issuance) {
    if ($Issuance -notmatch '^hp-\d{14}$') { throw 'Invalid issuer' }
    foreach ($store in 'My','Root') {
        foreach ($thumb in $Thumbs[$store]) {
            if ($thumb -notmatch '^[0-9A-F]{40}$') { throw 'Unexpected certificate id' }
            $path = "Cert:\LocalMachine\$store\$thumb"
            if (!(Test-Path -LiteralPath $path)) { continue }
            $cert = Get-Item -LiteralPath $path
            if ($cert.Issuer -notin @("CN=$Issuance-servers","CN=$Issuance-clients")) { throw 'Unknown issuer' }
            if ($store -eq 'My') { Remove-Item -LiteralPath $path -DeleteKey -Force }
            else { Remove-Item -LiteralPath $path -Force }
        }
    }
}
