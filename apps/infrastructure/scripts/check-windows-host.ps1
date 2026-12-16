#Requires -Version 7.0

[CmdletBinding()]
param(
    [switch]$CheckAmdEncoder,
    [switch]$RequireRdp
)

$ErrorActionPreference = 'Stop'

if (-not $IsWindows) {
    throw 'Run this inventory on the Windows gaming host.'
}

$windows = Get-CimInstance -ClassName Win32_OperatingSystem
$currentVersion = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$processors = @(Get-CimInstance -ClassName Win32_Processor | ForEach-Object { $_.Name.Trim() })
$videoControllers = @(Get-CimInstance -ClassName Win32_VideoController | ForEach-Object {
    [ordered]@{
        name = $_.Name
        driverVersion = $_.DriverVersion
    }
})

$terminalServer = 'HKLM:/SYSTEM/CurrentControlSet/Control/Terminal Server'
$listenerKey = "$terminalServer/WinStations/RDP-Tcp"
$service = Get-CimInstance Win32_Service -Filter "Name='TermService'"
$serviceDll = Get-ItemPropertyValue -LiteralPath 'HKLM:/SYSTEM/CurrentControlSet/Services/TermService/Parameters' -Name ServiceDll
$wrapperPath = [Environment]::ExpandEnvironmentVariables($serviceDll)
$wrapperExists = [IO.Path]::GetFileName($wrapperPath) -ieq 'TermWrap.dll' -and
    (Test-Path -LiteralPath $wrapperPath -PathType Leaf)
$termwrapVersion = if ($wrapperExists) { (Get-Item -LiteralPath $wrapperPath).VersionInfo.FileVersion }
$termwrapSha256 = if ($wrapperExists) { (Get-FileHash -LiteralPath $wrapperPath -Algorithm SHA256).Hash }
$rdpEnabled = (Get-ItemPropertyValue -LiteralPath $terminalServer -Name fDenyTSConnections) -eq 0
$rdpPort = Get-ItemPropertyValue -LiteralPath $listenerKey -Name PortNumber
$nla = (Get-ItemPropertyValue -LiteralPath $listenerKey -Name UserAuthentication) -eq 1
$rdpListening = [bool](Get-NetTCPConnection -LocalPort $rdpPort -State Listen -ErrorAction SilentlyContinue |
    Where-Object OwningProcess -eq $service.ProcessId | Select-Object -First 1)

$loopbackReachable = $false
if ($rdpListening) {
    $connection = [System.Net.Sockets.TcpClient]::new()
    try {
        $pending = $connection.ConnectAsync('127.0.0.1', $rdpPort)
        $loopbackReachable = $pending.Wait([TimeSpan]::FromSeconds(3)) -and $connection.Connected
    } catch {
        $loopbackReachable = $false
    } finally {
        $connection.Dispose()
    }
}

$rdpAssessment = if (!$wrapperExists) { 'termwrap-missing' }
    elseif (!$rdpEnabled) { 'rdp-disabled' }
    elseif ($service.State -ne 'Running') { 'termservice-not-running' }
    elseif (!$loopbackReachable) { 'loopback-unreachable' }
    elseif (!$nla) { 'nla-disabled' }
    else { 'listener-ready' }

$encoderProbe = [ordered]@{
    status = 'not-run'
    encoder = 'h264_amf'
    resolution = '1920x1080'
    fps = 60
    frames = 360
}
if ($CheckAmdEncoder) {
    $ffmpeg = Get-Command ffmpeg.exe -CommandType Application -ErrorAction SilentlyContinue
    if (!$ffmpeg) {
        $encoderProbe.status = 'unavailable'
        $encoderProbe.detail = 'FFmpeg is missing from PATH.'
    } else {
        $output = & $ffmpeg.Source -hide_banner -loglevel error -f lavfi -i testsrc2=size=1920x1080:rate=60 `
            -frames:v 360 -an -c:v h264_amf -f null NUL 2>&1
        if ($LASTEXITCODE -eq 0) {
            $encoderProbe.status = 'passed'
        } else {
            $encoderProbe.status = 'failed'
            $encoderProbe.detail = ($output | Out-String).Trim()
        }
    }
}

[ordered]@{
    collectedAtUtc = [DateTime]::UtcNow.ToString('o')
    windows = [ordered]@{
        caption = $windows.Caption
        editionId = $currentVersion.EditionID
        displayVersion = $currentVersion.DisplayVersion
        build = "$($currentVersion.CurrentBuild).$($currentVersion.UBR)"
    }
    processors = $processors
    videoControllers = $videoControllers
    remoteDesktop = [ordered]@{
        assessment = $rdpAssessment
        termWrapPath = $wrapperPath
        termWrapInstalled = $wrapperExists
        termWrapFileVersion = $termwrapVersion
        termWrapSha256 = $termwrapSha256
        enabled = $rdpEnabled
        serviceState = $service.State
        port = $rdpPort
        nlaEnabled = $nla
        listenerOwnedByTermService = $rdpListening
        loopbackReachable = $loopbackReachable
    }
    amdEncoderProbe = $encoderProbe
} | ConvertTo-Json -Depth 4

if (($CheckAmdEncoder -and $encoderProbe.status -ne 'passed') -or
    ($RequireRdp -and $rdpAssessment -ne 'listener-ready')) {
    exit 1
}
