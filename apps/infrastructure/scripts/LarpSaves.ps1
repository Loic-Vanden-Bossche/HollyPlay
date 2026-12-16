#Requires -Version 7.4
# Only Larp's versioned save containers. No executable files, settings or host paths from the player.
function Assert-LarpPath([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -cne $Path -or $full -notmatch '^[A-Za-z]:\\') { throw 'Unexpected path' }
    for ($p = $full; $p.Length -gt 3; $p = [IO.Path]::GetDirectoryName($p)) {
        if ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) { throw 'Link rejected' }
    }
}

function Assert-LarpIdle {
    if (Get-Process -Name larp,game_scarlett_master -ErrorAction SilentlyContinue) { throw 'Game active' }
}

function Get-LarpSnapshot([string]$Path) {
    Assert-LarpPath $Path
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Path)
    $files = [ordered]@{}
    $slots = @{}
    $total = 0L
    $count = 0
    while ($pending.Count) {
        foreach ($item in [IO.DirectoryInfo]::new($pending.Pop()).EnumerateFileSystemInfos()) {
            if (++$count -gt 4096 -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe save tree' }
            $name = [IO.Path]::GetRelativePath($Path, $item.FullName)
            $parts = $name.Split('\')
            $patterns = @('^0009000000000001$', '^00000000-0000-0000-0000-00007952987a$',
                '^[a-zA-Z0-9_-]+~[0-9a-f]{16}$', '^v[0-9]+$', '^(manifest|blobs|[0-9]+)$')
            if ($parts.Length -gt 5 -or $item.Name -cnotmatch $patterns[$parts.Length-1]) { throw 'Unexpected save layout' }
            if ($item -is [IO.DirectoryInfo]) {
                if ($parts.Length -ge 5) { throw 'Invalid container' }
                $pending.Push($item.FullName)
                continue
            }
            $total += $item.Length
            if ($parts.Length -ne 5 -or $total -gt 256MB -or $item.Length -eq 0 -or $item.LinkType) { throw 'Unsafe save file' }
            $files[$name] = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
            $slot = $item.DirectoryName
            if (!$slots[$slot]) { $slots[$slot] = @{} }
            $slots[$slot][$item.Name] = $true
        }
    }
    foreach ($set in $slots.Values) {
        if (!$set.manifest -or !$set['0']) { throw 'Incomplete save' }
    }
    $names = @($files.Keys | Sort-Object -CaseSensitive)
    $groups = @($names | ForEach-Object { $_.Split('\')[2] } | Sort-Object -Unique)
    if (!($groups -cmatch '^Player~') -or !($groups -cmatch '^SARC[0-9]+~')) { throw 'Missing player or save slot' }
    $rows = foreach ($name in $names) { $name + '=' + $files[$name] }
    $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(($rows -join '|'))))
    [pscustomobject]@{ Path=$Path; Files=$names; Hash=$hash; Groups=$groups }
}

function Copy-LarpSnapshot($Snapshot, [string]$Destination) {
    Assert-LarpPath ([IO.Path]::GetDirectoryName($Destination))
    if (Test-Path -LiteralPath $Destination) { throw 'Destination already exists' }
    [void][IO.Directory]::CreateDirectory($Destination)
    foreach ($name in $Snapshot.Files) {
        $target = [IO.Path]::Combine($Destination, $name)
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        $inputFile = [IO.File]::OpenRead([IO.Path]::Combine($Snapshot.Path, $name))
        try {
            $outputFile = [IO.File]::Open($target, 'CreateNew', 'Write', 'None')
            try { $inputFile.CopyTo($outputFile); $outputFile.Flush($true) }
            finally { $outputFile.Dispose() }
        } finally { $inputFile.Dispose() }
    }
    if ((Get-LarpSnapshot $Destination).Hash -cne $Snapshot.Hash) { throw 'Copy verification failed' }
}

function Set-LarpSnapshot($Source, $Target, [string]$BackupDir) {
    if ($Target.Hash -ceq $Source.Hash) { return }
    $id = [guid]::NewGuid().ToString('N')
    $next = $Target.Path + '.stage-' + $id
    $old = $Target.Path + '.old-' + $id
    Copy-LarpSnapshot $Target (Join-Path $BackupDir $id)
    Copy-LarpSnapshot $Source $next
    Assert-LarpIdle
    if ((Get-LarpSnapshot $Target.Path).Hash -cne $Target.Hash -or
        (Get-LarpSnapshot $Source.Path).Hash -cne $Source.Hash) { throw 'Concurrent changes' }
    Assert-LarpIdle
    [IO.Directory]::Move($Target.Path, $old)
    try {
        if ((Get-LarpSnapshot $old).Hash -cne $Target.Hash) { throw 'Concurrent changes' }
        [IO.Directory]::Move($next, $Target.Path)
    } catch {
        if (![IO.Directory]::Exists($Target.Path)) { [IO.Directory]::Move($old, $Target.Path) }
        throw
    }
    if ((Get-LarpSnapshot $Target.Path).Hash -cne $Source.Hash) { throw 'Post-write verification failed' }
    # Keep the original in a private location. Never delete or traverse a replaced tree.
    [IO.Directory]::Move($old, (Join-Path $BackupDir "$id.original"))
}

function Sync-LarpSnapshot([string]$Native, [string]$Cloud, [string]$Private, [string]$Mode) {
    Assert-LarpIdle
    Assert-LarpPath $Private
    $record = Join-Path $Private 'last.sha256'
    $local = Get-LarpSnapshot $Native
    $remote = Get-LarpSnapshot $Cloud
    $last = [IO.File]::ReadAllText($record)
    if ($last -cnotmatch '^[A-F0-9]{64}$') { throw 'Invalid sync history' }
    if ($local.Hash -cne $remote.Hash) {
        if ($remote.Hash -ceq $last -and $Mode -eq 'begin') {
            Set-LarpSnapshot $local $remote $Private
        } elseif ($local.Hash -ceq $last -and $Mode -eq 'finish') {
            if (@($local.Groups | Where-Object { $_ -cnotin $remote.Groups }).Count) { throw 'Save slot removed' }
            Set-LarpSnapshot $remote $local $Private
        } else {
            throw 'Divergent saves'
        }
    }
    $hash = (Get-LarpSnapshot $Native).Hash
    if ($hash -cne (Get-LarpSnapshot $Cloud).Hash) { throw 'Sync verification failed' }
    [IO.File]::WriteAllText("$record.new", $hash)
    [IO.File]::Move("$record.new", $record, $true)
}
