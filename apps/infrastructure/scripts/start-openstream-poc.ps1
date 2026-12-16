#Requires -Version 7.0

[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [pscredential]$Credential
)

$ErrorActionPreference = 'Stop'
$api = 'http://127.0.0.1:5000/api'
$sessionName = 'HollyGaming POC'
$headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(
    $Credential.UserName + ':' + $Credential.GetNetworkCredential().Password
)) }

$rdp = Invoke-RestMethod -Uri "$api/rdpwrap/status" -Headers $headers -NoProxy -TimeoutSec 5
if (!$rdp.allowed -or $rdp.source -ne 'thirdParty' -or $rdp.pending) {
    throw 'OpenStreamMS has not confirmed the active third-party RDP host.'
}
$sessions = @((Invoke-RestMethod -Uri "$api/sessions/" -Headers $headers -NoProxy -TimeoutSec 5) |
    Where-Object id)
$session = $sessions | Where-Object name -eq $sessionName
if ($sessions.Count -gt 1 -or ($sessions.Count -eq 1 -and !$session)) {
    throw 'This POC uses one session. Inspect the existing sessions in OpenStreamMS.'
}

if (!$session) {
    $config = @{
        name = $sessionName
        username = ''
        password = ''
        local = $false
        isolated = $true
        isolatedEphemeral = $false
        enabled = $false
        rdpBackground = $true
        rdpWidth = 1920
        rdpHeight = 1080
        rdpFrameRate = 60
        encoder = 'amdvce'
        sunshineStreamPort = 47989
        webRtcPort = 8000
        webRtcMediaPortMin = 40000
        webRtcMediaPortMax = 40019
        originWebUiAllowed = 'pc'
        allowPower = $false
        streamProtocol = 'both'
    }
    $session = Invoke-RestMethod -Method Post -Uri "$api/sessions/" -Headers $headers -NoProxy `
        -ContentType 'application/json' -Body ($config | ConvertTo-Json) -TimeoutSec 10
}
if ($session.local -or !$session.isolated -or $session.isolatedEphemeral -or $session.allowPower) {
    throw 'The POC must use an isolated, persistent RDP user without host power control.'
}
if ($session.sunshineStreamPort -ne 47989 -or $session.webRtcPort -ne 8000 -or
    $session.webRtcMediaPortMin -ne 40000 -or $session.webRtcMediaPortMax -ne 40019) {
    throw 'The POC ports must match the installed loopback firewall rules.'
}
$identity = $session.id
if ($session.state -notin 'running', 'starting') {
    Invoke-RestMethod -Method Post -Uri "$api/sessions/$identity/start" -Headers $headers -NoProxy -TimeoutSec 10 | Out-Null
}
$deadline = (Get-Date).AddSeconds(65)
do {
    $session = Invoke-RestMethod -Uri "$api/sessions/$identity" -Headers $headers -NoProxy -TimeoutSec 5
    if ($session.state -in 'running', 'error') { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $deadline)

$session | Select-Object id, name, state, startPhase, rdpSessionId, sunshinePid, sunshineStreamPort, webRtcPort, errorMessage
if ($session.state -ne 'running' -or $session.rdpSessionId -le 0) {
    throw 'The isolated graphical session did not start. Inspect the OpenStreamMS session log.'
}
