#Requires -Version 7.0

[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [string]$MoonlightExecutable
)

$ErrorActionPreference = 'Stop'
$executable = Get-Item -LiteralPath $MoonlightExecutable
$portable = $executable.DirectoryName
$ini = Join-Path $portable 'Moonlight Game Streaming Project/Moonlight.ini'
if ($executable.Name -ne 'Moonlight.exe' -or
    !(Test-Path -LiteralPath (Join-Path $portable 'portable.dat') -PathType Leaf) -or
    !(Test-Path -LiteralPath $ini -PathType Leaf)) {
    throw 'Expected an existing portable Moonlight installation with a paired host.'
}
if (Get-Process -Name Moonlight -ErrorAction SilentlyContinue | Where-Object Path -eq $executable.FullName) {
    throw 'Close this Moonlight installation before editing its portable profile.'
}

$config = Get-Content -LiteralPath $ini -Raw
$hostDefinitions = [regex]::Matches($config, '(?m)^(\d+)\\hostname=([^\r\n]*)\r?$')
if ($hostDefinitions.Count -ne 1 -or $hostDefinitions[0].Groups[2].Value -ne 'HollyGaming POC') {
    throw 'Expected exactly one saved HollyGaming POC host in this dedicated portable profile.'
}
$hostNumber = $hostDefinitions[0].Groups[1].Value
$addresses = @{
    localaddress = '127.0.0.1'
    manualaddress = '127.0.0.1'
    remoteaddress = ''
    ipv6address = ''
}
foreach ($key in $addresses.Keys) {
    $prefix = "$hostNumber\$key="
    $line = '(?m)^' + [regex]::Escape($prefix) + '[^\r\n]*'
    if ($config -notmatch $line) { throw "Moonlight profile is missing $key." }
    $config = $config -replace $line, ($prefix + $addresses[$key])
}
if ($config -notmatch '(?m)^mdns=') { throw 'Moonlight profile is missing its discovery setting.' }
$config = $config -replace '(?m)^mdns=[^\r\n]*', 'mdns=false'
if (!$PSCmdlet.ShouldProcess($ini, 'Pin the existing HollyGaming pairing to loopback')) { return }

$temporary = Join-Path (Split-Path -Parent $ini) ('moonlight-' + [guid]::NewGuid().ToString('N') + '.tmp')
[IO.File]::WriteAllText($temporary, $config)
[IO.File]::Move($temporary, $ini, $true)

$desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
$shortcutPath = Join-Path $desktop 'HollyGaming - Moonlight.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $executable.FullName
$shortcut.WorkingDirectory = $portable
$shortcut.Arguments = 'stream 127.0.0.1 Desktop'
$shortcut.Description = 'Ouvre le bureau Windows de jeu dans Moonlight'
$shortcut.Save()

[pscustomobject]@{Address='127.0.0.1'; Host='HollyGaming POC'; Shortcut=$shortcutPath}
