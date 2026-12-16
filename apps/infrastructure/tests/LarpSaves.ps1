#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\scripts\LarpSaves.ps1"
$test = Join-Path ([IO.Path]::GetTempPath()) ('HollyPlay-' + [guid]::NewGuid().ToString('N'))
$native = "$test\native"
$remote = "$test\remote"
$private = "$test\private"
$parent = '0009000000000001\00000000-0000-0000-0000-00007952987a'
$player = "$parent\Player~1111111111111111\v1"
$slot = "$parent\SARC0001~2222222222222222\v2"
function Assert-Rejected([scriptblock]$Operation, [string]$Expected) {
    try { & $Operation } catch {
        if ($_.Exception.Message -like $Expected) { return }
        throw
    }
    throw "Accepted unsafe operation: $Expected"
}
try {
    [void][IO.Directory]::CreateDirectory($private)
    foreach ($dir in $player, $slot) {
        [void][IO.Directory]::CreateDirectory("$native\$dir")
        foreach ($file in '0','manifest') { [IO.File]::WriteAllText("$native\$dir\$file",'v1') }
    }
    $initial = Get-LarpSnapshot $native
    Copy-LarpSnapshot $initial $remote
    [IO.File]::WriteAllText("$private\last.sha256",$initial.Hash)
    [IO.File]::WriteAllText("$native\$slot\0",'v2')
    Sync-LarpSnapshot $native $remote $private begin
    if ([IO.File]::ReadAllText("$remote\$slot\0") -ne 'v2') { throw 'Native update lost' }
    [IO.File]::WriteAllText("$remote\$slot\0",'v3')
    Sync-LarpSnapshot $native $remote $private finish
    if ([IO.File]::ReadAllText("$native\$slot\0") -ne 'v3') { throw 'Remote update lost' }
    $extra = "$parent\SARC0002~3333333333333333\v1"
    [void][IO.Directory]::CreateDirectory("$native\$extra")
    foreach ($file in '0','manifest') { [IO.File]::WriteAllText("$native\$extra\$file",'new slot') }
    Sync-LarpSnapshot $native $remote $private begin
    [IO.Directory]::Move("$remote\$extra","$test\removed")
    Assert-Rejected { Sync-LarpSnapshot $native $remote $private finish } 'Save slot removed'
    [IO.Directory]::Move("$test\removed","$remote\$extra")
    [IO.File]::WriteAllText("$native\$slot\0",'v4')
    [IO.File]::WriteAllText("$remote\$slot\0",'v5')
    foreach ($action in 'begin','finish') {
        Assert-Rejected { Sync-LarpSnapshot $native $remote $private $action } 'Divergent saves'
    }
    if ([IO.File]::ReadAllText("$native\$slot\0") -ne 'v4' -or
        [IO.File]::ReadAllText("$remote\$slot\0") -ne 'v5') { throw 'Conflict overwritten' }
    [IO.File]::Delete("$remote\$slot\manifest")
    Assert-Rejected { Get-LarpSnapshot $remote } 'Incomplete save'
    New-Item -ItemType HardLink -Path "$remote\$slot\manifest" -Target "$native\$slot\manifest" | Out-Null
    Assert-Rejected { Get-LarpSnapshot $remote } 'Unsafe save file'
    [IO.File]::WriteAllText("$native\$slot\file.exe",'x')
    Assert-Rejected { Get-LarpSnapshot $native } 'Unexpected save layout'
    function Get-Process { 'fake game' }
    Assert-Rejected { Sync-LarpSnapshot $native $remote $private begin } 'Game active'
    'PASS native to HollyPlay, HollyPlay to native, conflict, removed slot, missing manifest, hard link, unexpected file, busy game'
} finally {
    $expected = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (([IO.Path]::GetDirectoryName($test) + '\') -eq $expected -and
        [IO.Path]::GetFileName($test) -match '^HollyPlay-[a-f0-9]{32}$') {
        Assert-LarpPath $test
        Remove-Item -LiteralPath $test -Recurse -Force
    }
}
