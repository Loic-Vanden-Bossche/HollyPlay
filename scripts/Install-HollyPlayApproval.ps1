#Requires -Version 7.4
[CmdletBinding()]
param([switch]$BuildOnly)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $PSScriptRoot '../services/owner-approval/Program.cs'
$dir = Join-Path $env:LOCALAPPDATA 'HollyPlay\Approval'
$exe = Join-Path $dir 'HollyPlayApproval.exe'
$build = Join-Path $dir 'build.exe'
New-Item -Path $dir -ItemType Directory -Force | Out-Null
& $compiler /nologo /target:winexe /optimize+ /utf8output /codepage:65001 /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Net.Http.dll /r:System.Web.Extensions.dll /r:System.Security.dll "/out:$build" $source
if ($BuildOnly) { return }
$encoded = kubectl --context kubernetes-admin@kubernetes -n hollygaming get secret hollyplay-notifications -o 'jsonpath={.data.DESKTOP_KEY}'
$key = [Convert]::FromBase64String($encoded)
if ($key.Length -lt 32) { throw 'Invalid desktop key.' }
$protected = [Security.Cryptography.ProtectedData]::Protect($key, $null, 'CurrentUser')
[Array]::Clear($key)
Get-Process -Name HollyPlayApproval -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | ForEach-Object {
    Stop-Process -InputObject $_
    if (!$_.WaitForExit(10000)) { throw 'The previous approval agent is still running.' }
}
[IO.File]::WriteAllBytes((Join-Path $dir 'key.dpapi'), $protected)
[IO.File]::Move($build, $exe, $true)
New-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name HollyPlayApproval -Value ('"' + $exe + '"') -PropertyType String -Force | Out-Null
Start-Process -FilePath $exe -WindowStyle Hidden
