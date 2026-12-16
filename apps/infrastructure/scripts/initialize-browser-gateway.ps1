#Requires -Version 7.0

[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri]$Gateway,
    [Parameter(Mandatory)][ipaddress]$GamingHost,
    [Parameter(Mandatory)][ipaddress]$GatewayLanAddress,
    [Parameter(Mandatory)][pscredential]$AdminCredential,
    [Parameter(Mandatory)][pscredential]$PlayerCredential,
    [Parameter(Mandatory)][pscredential]$OpenStreamCredential
)

$ErrorActionPreference = 'Stop'
if (!$Gateway.IsLoopback -or $Gateway.Scheme -ne 'http') {
    throw 'Run this script through a loopback kubectl port-forward before publishing the gateway.'
}
$api = "$($Gateway.AbsoluteUri.TrimEnd('/'))/api"

function Get-SessionHeaders([pscredential]$Credential) {
    $login = Invoke-WebRequest "$api/login" -Method Post -ContentType 'application/json' -NoProxy -TimeoutSec 10 `
        -Body (@{ name = $Credential.UserName; password = $Credential.GetNetworkCredential().Password } | ConvertTo-Json -Compress)
    if (!$login.Headers['Set-Cookie']) { throw 'The gateway did not issue a session cookie.' }
    @{ Cookie = ($login.Headers['Set-Cookie'][0] -split ';', 2)[0] }
}

$headers = Get-SessionHeaders $AdminCredential
function Invoke-Gateway([string]$Path, [string]$Method = 'Get', $Body = $null) {
    $parameters = @{ Uri = "$api/$Path"; Method = $Method; Headers = $headers; NoProxy = $true; TimeoutSec = 20 }
    if ($null -ne $Body) {
        $parameters.ContentType = 'application/json'
        $parameters.Body = $Body | ConvertTo-Json -Compress -Depth 10
    }
    Invoke-RestMethod @parameters
}

$roleName = 'HollyGaming Player'
$role = (Invoke-Gateway 'roles').roles | Where-Object name -eq $roleName
$defaults = @{
    dataTransport = 'websocket'
    bitrate = 18000
    fps = 60
    videoSize = '1080p'
    videoCodec = 'h264'
    hdr = $false
    microphone = $false
    # Moonlight Web Stream 3.0.2 reverses both pairs before applying these flags.
    controllerConfig = @{
        invertAB = $true
        invertXY = $true
    }
}
$permissions = @{
    allow_add_hosts = $false
    maximum_bitrate_kbps = 20000
    allow_codec_h264 = $true
    allow_codec_h265 = $true
    allow_codec_av1 = $true
    allow_hdr = $false
    allow_transport_webrtc = $false
    allow_transport_websockets = $true
}
if (!$role) {
    $role = (Invoke-Gateway 'role' 'Post' @{
        name = $roleName; ty = 'User'; default_settings = $defaults; permissions = $permissions
    }).role
}
if (!( (Invoke-Gateway 'users').users | Where-Object name -eq $PlayerCredential.UserName)) {
    Invoke-Gateway 'user' 'Post' @{
        name = $PlayerCredential.UserName
        password = $PlayerCredential.GetNetworkCredential().Password
        role_id = $role.id
        client_unique_id = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(8)).ToLowerInvariant()
    } | Out-Null
}

$hostList = Invoke-WebRequest "$api/hosts" -Headers $headers -NoProxy -TimeoutSec 15
$hostContent = [Text.Encoding]::UTF8.GetString($hostList.Content)
$existing = (($hostContent -split "`n", 2)[0] | ConvertFrom-Json).hosts
$gaming = foreach ($entry in $existing) {
    $details = (Invoke-Gateway "host?host_id=$($entry.host_id)").host
    if ($details.address -eq $GamingHost.IPAddressToString) { $details }
}
if (@($gaming).Count -gt 1) { throw 'More than one gateway entry matches the gaming host.' }
if (!$gaming) {
    $gaming = (Invoke-Gateway 'host' 'Post' @{ address = $GamingHost.IPAddressToString; http_port = 47989 }).host
}
if ($gaming.owner -ne 'Global') {
    Invoke-Gateway 'host' 'Patch' @{ host_id = $gaming.host_id; change_owner = $true; owner = $null } | Out-Null
}

$headers = Get-SessionHeaders $PlayerCredential
if ((Invoke-Gateway "host?host_id=$($gaming.host_id)").host.paired -ne 'Paired') {
    $localApi = 'http://127.0.0.1:5000/api/sessions'
    $localHeaders = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(
        $OpenStreamCredential.UserName + ':' + $OpenStreamCredential.GetNetworkCredential().Password
    )) }
    $session = (Invoke-WebRequest "$localApi/" -Headers $localHeaders -NoProxy -TimeoutSec 5).Content |
        ConvertFrom-Json |
        Where-Object { $_.name -eq 'HollyGaming POC' -and $_.state -eq 'Running' -and $_.isolated -and !$_.local }
    if (!$session) { throw 'The isolated HollyGaming Sunshine session is unavailable.' }
    $pending = Invoke-RestMethod "$localApi/pairings" -Headers $localHeaders -NoProxy -TimeoutSec 5
    if ($pending.Count) {
        throw 'Clear existing pending Sunshine pairings before pairing the Kubernetes gateway.'
    }
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $deadline = [Threading.CancellationTokenSource]::new([timespan]::FromSeconds(35))
    try {
        $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, "$api/pair")
        $request.Headers.Add('Cookie', $headers.Cookie)
        $body = @{ host_id = $gaming.host_id } | ConvertTo-Json -Compress
        $request.Content = [Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
        $response = $client.SendAsync($request, [Net.Http.HttpCompletionOption]::ResponseHeadersRead, $deadline.Token).GetAwaiter().GetResult()
        $null = $response.EnsureSuccessStatusCode()
        $lines = [IO.StreamReader]::new($response.Content.ReadAsStream())
        $pin = ($lines.ReadLineAsync($deadline.Token).AsTask().GetAwaiter().GetResult() | ConvertFrom-Json).Pin
        if ($pin -notmatch '^[0-9]{4}$') { throw 'The gateway did not issue a Sunshine PIN.' }
        do {
            $pending = Invoke-RestMethod "$localApi/pairings" -Headers $localHeaders -NoProxy -TimeoutSec 5
            if ($pending.Count -eq 1) { break }
            if ($pending.Count -gt 1) { throw 'More than one Sunshine pairing is pending.' }
            Start-Sleep -Milliseconds 400
        } until ($deadline.IsCancellationRequested)
        $pairing = @($pending).Where({
            $_.sessionId -eq $session.id -and $_.name -eq 'HollyGaming-Gateway' -and
            $_.address -eq $GatewayLanAddress.IPAddressToString -and $_.kind -eq 'moonlight'
        })
        $pairingId = $pairing.id
        if (!$pairingId) { throw 'The expected Sunshine pairing request was not found.' }
        $pairBody = @{ pin = $pin; name = 'HollyGaming browser gateway'; pairingId = $pairingId } | ConvertTo-Json -Compress
        Invoke-RestMethod "$localApi/$($session.id)/pair" -Method Post -ContentType 'application/json' `
            -Headers $localHeaders -Body $pairBody -NoProxy -TimeoutSec 10 | Out-Null
        $paired = ($lines.ReadLineAsync($deadline.Token).AsTask().GetAwaiter().GetResult() | ConvertFrom-Json).Paired
        if (!$paired) { throw 'Sunshine did not complete pairing with the gateway.' }
    } finally {
        $client.Dispose()
        $deadline.Dispose()
    }
}

$apps = (Invoke-Gateway "apps?host_id=$($gaming.host_id)").apps
if (!$apps.Count) { throw 'The player account cannot access the Sunshine catalogue.' }
[pscustomobject]@{ HostId = $gaming.host_id; Player = $PlayerCredential.UserName; Games = $apps.Count }
