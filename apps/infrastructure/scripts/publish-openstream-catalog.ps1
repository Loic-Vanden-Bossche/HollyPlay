#Requires -Version 7.0

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [pscredential]$Credential,
    [Parameter(Mandatory)]
    [string]$CatalogPath,
    [Parameter(Mandatory)]
    [string]$BackupPath,
    [switch]$RefreshWebRtc
)

$ErrorActionPreference = 'Stop'
$catalog = Get-Content -LiteralPath $CatalogPath -Raw | ConvertFrom-Json -AsHashtable
if (!$catalog.apps.Count) { throw 'The catalogue has no applications.' }
$headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(
    $Credential.UserName + ':' + $Credential.GetNetworkCredential().Password
)) }
$sessions = Invoke-RestMethod -Uri 'http://127.0.0.1:5000/api/sessions/' -Headers $headers -NoProxy -TimeoutSec 5
$session = $sessions | Where-Object name -eq 'HollyGaming POC'
if (!$session -or $session.state -ne 'Running' -or $session.local -or !$session.isolated -or
    !$session.sunshineAuthUser -or !$session.sunshineAuthPass -or $session.sunshineStreamPort -ne 47989) {
    throw 'The isolated HollyGaming POC must be running on the expected port.'
}
if ($RefreshWebRtc -and ($session.streamProtocol -ne 'Both' -or
    ($session.clientsMoonlight + $session.clientsWebRtc) -gt 0)) {
    throw 'Refresh WebRTC while the session uses both protocols and has no connected players.'
}

$api = 'https://127.0.0.1:47990/api'
$sunshine = @{
    Headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(
        $session.sunshineAuthUser + ':' + $session.sunshineAuthPass
    )) }
    NoProxy = $true
    SkipCertificateCheck = $true
    TimeoutSec = 10
}
$current = Invoke-RestMethod -Uri "$api/apps" @sunshine
if (!$PSCmdlet.ShouldProcess($session.name, 'Replace the local Sunshine launch catalogue')) { return }
if (!(Test-Path -LiteralPath $BackupPath)) {
    $current | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $BackupPath -Encoding utf8NoBOM
}

$desiredNames = @($catalog.apps | ForEach-Object { $_.name })
for ($index = $current.apps.Count - 1; $index -ge 0; $index--) {
    if ($current.apps[$index].name -in $desiredNames) { continue }
    $result = Invoke-RestMethod -Method Delete -Uri "$api/apps/$index" @sunshine
    if ($result.status -eq $false) { throw "Sunshine could not remove app $index." }
}
foreach ($app in $catalog.apps) {
    $current = Invoke-RestMethod -Uri "$api/apps" @sunshine
    $app.index = [array]::IndexOf(@($current.apps | ForEach-Object name), $app.name)
    $result = Invoke-RestMethod -Method Post -Uri "$api/apps" -ContentType 'application/json' `
        -Body ($app | ConvertTo-Json -Depth 5) @sunshine
    if ($result.status -eq $false) { throw "Sunshine could not save $($app.name)." }
}

$current = Invoke-RestMethod -Uri "$api/apps" @sunshine
if (Compare-Object @($desiredNames) @($current.apps.name)) {
    throw 'The Sunshine catalogue does not match the game selection.'
}
if ($RefreshWebRtc) {
    $endpoint = "http://127.0.0.1:5000/api/sessions/$($session.id)"
    foreach ($protocol in @('Moonlight', 'Both')) {
        $previous = (Invoke-RestMethod -Uri $endpoint -Headers $headers -NoProxy -TimeoutSec 5).sunshinePid
        $body = @{ protocol = $protocol } | ConvertTo-Json
        Invoke-RestMethod -Uri "$endpoint/protocol" -Method Put -ContentType 'application/json' `
            -Body $body -Headers $headers -NoProxy -TimeoutSec 30 | Out-Null
        $deadline = (Get-Date).AddSeconds(30)
        do {
            $observed = Invoke-RestMethod -Uri $endpoint -Headers $headers -NoProxy -TimeoutSec 5
            if ($observed.sunshinePid -gt 0 -and $observed.sunshinePid -ne $previous) { break }
            Start-Sleep -Seconds 1
        } while ((Get-Date) -lt $deadline)
        if ($observed.sunshinePid -le 0 -or $observed.sunshinePid -eq $previous) {
            if ($protocol -eq 'Moonlight') {
                Invoke-RestMethod -Uri "$endpoint/protocol" -Method Put -ContentType 'application/json' `
                    -Body '{"protocol":"Both"}' -Headers $headers -NoProxy -TimeoutSec 30 | Out-Null
            }
            throw 'OpenStreamMS did not restart Sunshine after publishing the catalogue.'
        }
    }
}
$current.apps | Select-Object name
