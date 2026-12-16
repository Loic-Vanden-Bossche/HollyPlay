#Requires -Version 5.1

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
if ($env:USERNAME -notmatch '^osms-[a-f0-9]+$') {
    throw 'LarpCity streaming requires the dedicated Windows game account.'
}

$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'larpcity.json') -Raw | ConvertFrom-Json
$binary = Join-Path $PSScriptRoot 'LarpCity/bin/larp.exe'
if (!(Test-Path -LiteralPath $binary -PathType Leaf) -or
    !(Test-Path -LiteralPath $config.gameExecutable -PathType Leaf)) {
    throw 'The LarpCity runtime or the existing game installation is unavailable.'
}

$sync = 'C:\ProgramData\HollyPlay-Larp'
$managed = Test-Path -LiteralPath (Join-Path $PSScriptRoot 'LarpCity\managed') -PathType Leaf
$account = $null
$profile = Join-Path $env:LOCALAPPDATA 'HollyGaming/LarpCity'
$marker = Join-Path $env:ProgramFiles 'HollyGaming/SessionControl/Profiles/active'
if (Test-Path -LiteralPath $marker -ErrorAction Stop) {
    $account = [IO.File]::ReadAllText($marker)
    if ($account -cne 'owner') {
        if ($account -cnotmatch '^[a-f0-9]{32}$') { throw 'Invalid gaming profile.' }
        $profile = Join-Path $env:LOCALAPPDATA "HollyGaming/Players/$account/LarpCity"
    }
}
$logs = Join-Path $profile 'logs'
$env:LARP_GAME_DIR = Split-Path -Parent $config.gameExecutable
$env:LARP_CACHE_DIR = Join-Path $profile 'cache'
$env:LARP_DATA_DIR = Join-Path $profile 'data'
if ($managed) {
    if (!$account) { throw 'No authenticated game profile.' }
    if (Test-Path -LiteralPath "$PSScriptRoot\larp-maintenance") { throw 'LarpCity update in progress.' }
    $env:LARP_CACHE_DIR = "$sync\Cache"
    if ($account -ceq 'owner') { $env:LARP_DATA_DIR = "$sync\Owner\data" }
}
$env:LARP_RESOLUTION = '1080p'
$env:LARP_DISPLAY_MODE = 'borderless'
$env:LARP_FRAME_RATE = '60'
$env:LARP_UPSCALER = 'fsr'
$env:LARP_UPSCALER_SCALE = 'quality'
$env:LARP_HDR = '0'
$env:LARP_PRESENT_QUEUE = '1'
$env:LARP_DEFER_LISTS = '1'
foreach ($directory in $logs, $env:LARP_CACHE_DIR, $env:LARP_DATA_DIR) {
    if (!(Test-Path -LiteralPath $directory -PathType Container)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }
}

function Invoke-LarpSync([string]$Action) {
    $request = "$Action $token"
    [IO.File]::WriteAllText("$sync\request", $request)
    for ($i = 0; $i -lt 100; $i++) {
        Start-Sleep -Milliseconds 150
        $result = [IO.File]::ReadAllText("$sync\Status\reply")
        if ($result -ceq "$request ok") { return }
        if ($result -ceq "$request blocked") { throw 'LarpCity save conflict. Both copies retained.' }
    }
    throw 'LarpCity save service unavailable.'
}

$syncOwner = $managed -and $account -ceq 'owner'
$token = [guid]::NewGuid().ToString('N')
if ($syncOwner) { Invoke-LarpSync begin }
if ($managed -and ([IO.File]::ReadAllText($marker) -cne $account -or
    (Test-Path -LiteralPath "$PSScriptRoot\larp-maintenance") -or
    (Get-Process -Name larp -ErrorAction SilentlyContinue))) { throw 'LarpCity launch cancelled.' }
$arguments = @('run', ('"{0}"' -f $config.gameExecutable), '--execute')
$game = Start-Process -FilePath $binary -WorkingDirectory $profile -ArgumentList $arguments -PassThru -Wait `
    -RedirectStandardOutput (Join-Path $logs 'play.log') -RedirectStandardError (Join-Path $logs 'play.err')
if ($syncOwner -and $game.ExitCode -eq 0) { Invoke-LarpSync finish }
exit $game.ExitCode
