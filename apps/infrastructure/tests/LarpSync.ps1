#Requires -Version 7.4
# Exercise the real launcher handshake and broker against a disposable game profile.
$ErrorActionPreference='Stop'
. "$PSScriptRoot\..\scripts\LarpSaves.ps1"
Assert-LarpIdle
$base = Join-Path ([IO.Path]::GetTempPath()) ('LarpSync-' + [guid]::NewGuid().ToString('N'))
$native = "$base\Native\saves"
$cloud = "$base\Owner\data\7952987A\saves"
$marker = "$base\active"
$sync = $base
$process = $null
$source = "$PSScriptRoot\..\scripts"
try {
    foreach ($path in "$base\Status","$base\Private","$base\Owner\data\7952987A") {
        [void][IO.Directory]::CreateDirectory($path)
    }
    $player = '0009000000000001\00000000-0000-0000-0000-00007952987a'
    foreach ($slot in 'Player','SARC0000') {
        $leaf = "$player\$slot~1111111111111111\v1"
        [void][IO.Directory]::CreateDirectory("$native\$leaf")
        [IO.File]::WriteAllText("$native\$leaf\manifest", 'manifest')
        [IO.File]::WriteAllText("$native\$leaf\0", 'v1')
    }
    $first = Get-LarpSnapshot $native
    Copy-LarpSnapshot $first $cloud
    [IO.File]::WriteAllText("$base\Private\last.sha256", $first.Hash)
    [IO.File]::WriteAllText("$base\request", '')
    Copy-Item -LiteralPath "$source\LarpSaves.ps1" -Destination $base
    $code = Get-Content -Raw -LiteralPath "$source\Start-LarpSync.ps1"
    $code = $code.Replace('C:\ProgramData\HollyPlay-Larp', $base).
        Replace('$env:LOCALAPPDATA\CNF-Larp-Community\data\7952987A\saves', $native).
        Replace('$env:ProgramFiles\HollyGaming\SessionControl\Profiles\active', $marker)
    if ($code -match 'ProgramData|ProgramFiles|CNF-Larp-Community|C:\\Users\\loic\\AppData\\Local\\CNF') {
        throw 'Test isolation failed'
    }
    [IO.File]::WriteAllText("$base\test.ps1", $code)
    $process = Start-Process -FilePath "$PSHOME\pwsh.exe" -WindowStyle Hidden -PassThru -ArgumentList (
        '-NoProfile -NonInteractive -File "' + $base + '\test.ps1"')
    for ($i=0; $i -lt 50 -and ![IO.File]::Exists("$base\Status\reply"); $i++) { Start-Sleep -Milliseconds 200 }
    $launcher = Get-Content -Raw -LiteralPath "$source\Start-LarpCity.ps1"
    $block = $launcher.Substring($launcher.IndexOf('function Invoke-LarpSync')).Split('$syncOwner =')[0]
    . ([scriptblock]::Create($block))
    $token = [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($marker, ('a'*32))
    try { Invoke-LarpSync begin; throw 'Guest allowed' }
    catch { if ($_.Exception.Message -notlike '*save conflict*') { throw } }
    $token = [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($marker, 'owner')
    [IO.File]::WriteAllText("$native\$leaf\0", 'v2')
    Invoke-LarpSync begin
    if ([IO.File]::ReadAllText("$cloud\$leaf\0") -ne 'v2') { throw 'Pre-launch sync failed' }
    [IO.File]::WriteAllText("$cloud\$leaf\0", 'v3')
    Invoke-LarpSync finish
    if ([IO.File]::ReadAllText("$native\$leaf\0") -ne 'v3') { throw 'Post-game sync failed' }
    'PASS broker denied guest, owner handshake, pre-launch and post-game sync'
} finally {
    if ($process -and !$process.HasExited) { Stop-Process -InputObject $process; $process.WaitForExit() }
    if (([IO.Path]::GetDirectoryName($base) + '\') -eq [IO.Path]::GetFullPath([IO.Path]::GetTempPath()) -and
        [IO.Path]::GetFileName($base) -match '^LarpSync-[a-f0-9]{32}$') {
        Assert-LarpPath $base
        Remove-Item -LiteralPath $base -Recurse -Force
    }
}
