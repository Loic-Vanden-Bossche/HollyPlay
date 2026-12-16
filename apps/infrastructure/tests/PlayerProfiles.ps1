#Requires -Version 7.0
# Execute the exact launcher's path selection in a temporary environment. No game is started.
$ErrorActionPreference='Stop'
$source=Get-Content (Join-Path $PSScriptRoot '../scripts/Start-LarpCity.ps1') -Raw
$start=$source.IndexOf('$profile = Join-Path')
$end=$source.IndexOf('$env:LARP_RESOLUTION')
if ($start -lt 0 -or $end -le $start) {throw 'Review the launcher selection logic'}
$choose=[scriptblock]::Create($source.Substring($start,$end-$start))
$dir=New-TemporaryFile
Remove-Item -LiteralPath $dir.FullName
$dir=New-Item $dir.FullName -ItemType Directory
$variables='ProgramFiles','LOCALAPPDATA','LARP_CACHE_DIR','LARP_DATA_DIR','LARP_GAME_DIR'
$old=@{}
foreach($key in $variables){$old[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
    $env:ProgramFiles=$dir.FullName
    $env:LOCALAPPDATA=$dir.FullName
    $config=@{gameExecutable=Join-Path $dir 'game.exe'}
    $profiles=New-Item (Join-Path $dir 'HollyGaming/SessionControl/Profiles') -ItemType Directory -Force
    $marker=Join-Path $profiles.FullName 'active'
    $managed=$true
    $sync=Join-Path $dir.FullName 'managed'
    $paths=@()
    $account=$null
    $rejected=$false
    try {& $choose} catch {$rejected=$_.Exception.Message -eq 'No authenticated game profile.'}
    if (!$rejected) {throw 'Missing marker granted access'}
    foreach($user in 'owner',('a'*32),('b'*32),('a'*32),'owner'){
        [IO.File]::WriteAllText($marker,$user)
        & $choose
        $paths+=$env:LARP_DATA_DIR
        if ($env:LARP_CACHE_DIR -ne (Join-Path $sync 'Cache')) {throw 'Wrong cache'}
        if ($user -ne 'owner' -and $env:LARP_DATA_DIR -ne (Join-Path $dir.FullName "HollyGaming/Players/$user/LarpCity/data")) {
            throw 'Unexpected guest save path'
        }
    }
    if (($paths | Sort-Object -Unique).Count -ne 3 -or $paths[0] -ne $paths[4] -or $paths[1] -ne $paths[3] -or
        $paths[0] -ne (Join-Path $sync 'Owner/data')) {throw 'Profile mapping failed'}
    [IO.File]::WriteAllText($marker,'..\owner')
    $rejected=$false
    try {& $choose} catch {$rejected=$_.Exception.Message -eq 'Invalid gaming profile.'}
    if (!$rejected) {throw 'An invalid profile was accepted'}
    'PASS owner directory, separate player data, returning player and invalid profile rejection'
} finally {
    foreach($key in $variables){[Environment]::SetEnvironmentVariable($key,$old[$key])}
    foreach($item in @($marker,$profiles.FullName,(Join-Path $dir 'HollyGaming/SessionControl'),(Join-Path $dir 'HollyGaming'),$dir.FullName)){
        if ($item -and (Test-Path -LiteralPath $item)) {Remove-Item -LiteralPath $item -Force}
    }
}
