#Requires -Version 7.4
#Requires -RunAsAdministrator
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\LarpSaves.ps1"
$source = "$env:LOCALAPPDATA\CNF-Larp-Community"
$hostDir = "$env:ProgramFiles\HollyGaming\GameHost"
$runtime = "$hostDir\LarpCity"
$root = 'C:\ProgramData\HollyPlay-Larp'
$version = [guid]::NewGuid().ToString('N')
$next = "$runtime\bin-$version"
$cache = "$root\cache-$version"
$archive = "$root\Archive\$version"
$lock = "$hostDir\larp-maintenance"
. "$PSScriptRoot/../scripts/RelayMaintenance.ps1"
function Assert-LarpOffline {
    Assert-LarpIdle
    $relay = Get-Content -LiteralPath "$env:ProgramFiles\HollyGaming\SessionControl\relay.json" -Raw | ConvertFrom-Json
    $session = Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $relay.urls) ($relay.urls + '/api/game-session') -Headers @{
        'X-HollyGaming-Session-Key' = $relay.'relay-key'
    } -NoProxy -TimeoutSec 5
    if ($session.state -ne 'stopped') { throw 'Close the Windows gaming session before updating.' }
}
function Copy-LarpCache([string]$Name) {
    $from = "$source\cache\$Name"
    $to = "$cache\$Name"
    Assert-LarpPath $from
    $options = [IO.EnumerationOptions]::new()
    $options.AttributesToSkip = [IO.FileAttributes]::ReparsePoint
    $options.RecurseSubdirectories = $true
    $options.IgnoreInaccessible = $false
    if (![IO.Directory]::EnumerateFiles($from, '*', $options).GetEnumerator().MoveNext()) {
        throw "Empty cache: $Name"
    }
    $options = @('/E','/COPY:DAT','/DCOPY:DAT','/XJ','/R:1','/W:1','/MT:16','/NP','/NFL','/NDL','/NJH','/NJS')
    # Robocopy returns 1 for a successful copy. A second dry run must have no differences.
    $PSNativeCommandUseErrorActionPreference = $false
    & "$env:SystemRoot\System32\robocopy.exe" $from $to @options
    if ($LASTEXITCODE -gt 1) { throw "Copy failed: $Name ($LASTEXITCODE)" }
    & "$env:SystemRoot\System32\robocopy.exe" $from $to @options /L
    if ($LASTEXITCODE -ne 0) { throw "Cache changed during copy: $Name" }
    Write-Output "Verified cache: $Name"
}
foreach ($directory in "$source\bin", "$runtime\bin", "$root\Archive") { Assert-LarpPath $directory }
$seat = @(Get-LocalUser -Name 'osms-*')
if ($seat.Count -ne 1) { throw 'Expected one Windows game account' }
$hash = (Get-FileHash -LiteralPath "$source\bin\larp.exe").Hash
if (Test-Path -LiteralPath "$source\BUILD.txt") {
    $build = Get-Content -LiteralPath "$source\BUILD.txt" -Raw
    if ($build -match '(?im)^larp\.exe SHA-256:\s*([a-f0-9]{64})' -and $Matches[1] -ne $hash) {
        throw 'BUILD.txt does not match larp.exe'
    }
}
Assert-LarpOffline
$guard = [IO.File]::Open($lock, 'CreateNew', 'Write', 'None')
try {
    foreach ($directory in $next,$cache,$archive) { New-Item -ItemType Directory -Path $directory | Out-Null }
    $files = Get-ChildItem -LiteralPath "$source\bin" -File -Recurse -Force | Where-Object {
        $_.FullName -eq "$source\bin\larp.exe" -or $_.Extension -in '.dll','.dxil','.interface','.views','.ini'
    }
    foreach ($file in $files) {
        Assert-LarpPath $file.FullName
        $target = Join-Path $next ([IO.Path]::GetRelativePath("$source\bin", $file.FullName))
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.File]::Copy($file.FullName, $target)
        if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $target).Hash) {
            throw 'Runtime verification failed'
        }
    }
    if ((Get-FileHash -LiteralPath "$next\larp.exe").Hash -ne $hash) { throw 'Source changed' }
    & "$env:SystemRoot\System32\icacls.exe" $cache /grant ("*"+$seat[0].SID.Value+':(OI)(CI)M') | Out-Null
    if ($LASTEXITCODE) { throw 'Cannot grant shader cache access' }
    Copy-LarpCache shaders
    Copy-LarpCache pipelines
    Assert-LarpOffline
    $moves = [Collections.Generic.Stack[object]]::new()
    function Move-LarpPart([string]$From, [string]$To) {
        Assert-LarpPath $From
        [IO.Directory]::Move($From, $To)
        $moves.Push(@($From, $To))
    }
    try {
        Move-LarpPart "$runtime\bin" "$archive\bin"
        if (Test-Path -LiteralPath "$root\Cache") { Move-LarpPart "$root\Cache" "$archive\Cache" }
        Move-LarpPart $next "$runtime\bin"
        Move-LarpPart $cache "$root\Cache"
        if ((Get-FileHash -LiteralPath "$runtime\bin\larp.exe").Hash -ne $hash) { throw 'Install verification failed' }
    } catch {
        while ($moves.Count) {
            $pair = $moves.Pop()
            [IO.Directory]::Move($pair[1], $pair[0])
        }
        throw
    }
    Write-Output "LarpCity $hash installed ($($files.Count) runtime files). Previous release: $archive"
} finally {
    $guard.Dispose()
    [IO.File]::Delete($lock)
}
