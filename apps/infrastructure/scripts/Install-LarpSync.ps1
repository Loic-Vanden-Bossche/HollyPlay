#Requires -Version 7.4
#Requires -RunAsAdministrator
[CmdletBinding()]
param([Parameter(Mandatory)][string]$ExpectedOwner, [switch]$ArchiveExistingSaves)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\LarpSaves.ps1"
$base = 'C:\ProgramData\HollyPlay-Larp'
$hostDir = "$env:ProgramFiles\HollyGaming\GameHost"
$personal = "$env:LOCALAPPDATA\CNF-Larp-Community\data\7952987A\saves"
$remote = "$base\Owner\data\7952987A\saves"
$private = "$base\Private"
$taskName = 'HollyPlay Larp Save Sync'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if (!(Get-LocalUser -SID $owner -ErrorAction Ignore) -or $env:USERNAME -like 'osms-*') { throw 'Run as the local Windows owner' }
$users = @(Get-LocalUser -Name 'osms-*')
if ($users.Count -ne 1) { throw 'Expected one game account' }
$gameSid = $users[0].SID.Value
$profileHome = (Get-CimInstance Win32_UserProfile | Where-Object SID -eq $gameSid).LocalPath
if ($profileHome -ne ('C:\Users\' + $users[0].Name)) { throw 'Unknown gaming profile' }
$profiles = "$profileHome\AppData\Local\HollyGaming"
$powerShell = "$PSHOME\pwsh.exe"
if ($powerShell -notlike 'C:\Program Files\PowerShell\*\pwsh.exe') { throw 'Install using PowerShell 7 under Program Files' }
$access = Get-Content -Raw -LiteralPath "$PSScriptRoot\..\access.auto.tfvars.json" | ConvertFrom-Json
if (!$ExpectedOwner -or $access.google_access.owner -cne $ExpectedOwner) { throw 'Unexpected HollyPlay owner' }

function Set-LarpPermissions([string]$Path, [string]$Local, [string]$Game) {
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($pair in @(@('S-1-5-18','FullControl'),@('S-1-5-32-544','FullControl'),@($owner,$Local),@($gameSid,$Game))) {
        if (!$pair[1]) { continue }
        $sid = [Security.Principal.SecurityIdentifier]::new($pair[0])
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $sid, $pair[1], 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    Set-Acl -LiteralPath $Path -AclObject $acl
}

. "$PSScriptRoot/../scripts/RelayMaintenance.ps1"
function Assert-OfflineInstall {
    Assert-LarpIdle
    $relay = Get-Content -LiteralPath "$env:ProgramFiles\HollyGaming\SessionControl\relay.json" -Raw | ConvertFrom-Json
    $state = Invoke-RestMethod -Certificate (Get-RelayMaintenanceCertificate $relay.urls) ($relay.urls + '/api/game-session') -Headers @{
        'X-HollyGaming-Session-Key' = $relay.'relay-key'
    } -NoProxy -TimeoutSec 5
    if ($state.state -ne 'stopped') { throw 'Windows gaming session is not stopped' }
}

Assert-OfflineInstall
Assert-LarpPath $profiles
Assert-LarpPath "$hostDir\LarpCity"
if ((Test-Path -LiteralPath "$hostDir\LarpCity\managed") -or (Test-Path -LiteralPath $base) -or
    (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) {
    throw 'Existing sync installation. Use Update-LarpCity.ps1 for runtime updates.'
}
$initial = Get-LarpSnapshot $personal
New-Item -ItemType Directory -Path $base | Out-Null
Set-LarpPermissions $base ReadAndExecute ReadAndExecute
foreach ($part in 'Archive','Owner','Private','Status','Service') {
    New-Item -ItemType Directory -Path "$base\$part" | Out-Null
}
Set-LarpPermissions "$base\Archive" ReadAndExecute ''
Set-LarpPermissions $private Modify ''
Set-LarpPermissions "$base\Status" Modify ReadAndExecute
Set-LarpPermissions "$base\Owner" Modify Modify
[IO.File]::WriteAllText("$base\request", '')
& "$env:SystemRoot\System32\icacls.exe" "$base\request" /grant ("*"+$gameSid+':(R,W)') | Out-Null
if ($LASTEXITCODE) { throw 'Request ACL failed' }
New-Item -ItemType Directory -Path "$base\Owner\data\7952987A" -Force | Out-Null
Copy-LarpSnapshot $initial "$private\first-native"
Copy-LarpSnapshot $initial $remote
[IO.File]::WriteAllText("$private\last.sha256",$initial.Hash)
foreach ($file in 'LarpSaves.ps1','Start-LarpSync.ps1') {
    Copy-Item -LiteralPath "$PSScriptRoot\$file" -Destination "$base\Service"
}
Copy-Item -LiteralPath "$hostDir\Start-LarpCity.ps1" -Destination "$base\Archive\Start-LarpCity.ps1"
$action = New-ScheduledTaskAction -Execute $powerShell -Argument (
    '-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $base + '\Service\Start-LarpSync.ps1"')
$principal = New-ScheduledTaskPrincipal -UserId $owner -LogonType S4U -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings | Out-Null
Start-ScheduledTask -TaskName $taskName
for ($i=0; $i -lt 60 -and ![IO.File]::Exists("$base\Status\reply"); $i++) { Start-Sleep -Milliseconds 250 }
if (![IO.File]::Exists("$base\Status\reply")) { throw "Sync task could not start: $((Get-ScheduledTaskInfo -TaskName $taskName).LastTaskResult)" }
$probe = 'probe ' + [guid]::NewGuid().ToString('N')
[IO.File]::WriteAllText("$base\request", $probe)
for ($i=0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    if ([IO.File]::ReadAllText("$base\Status\reply") -ceq "$probe ok") { break }
}
if ($i -eq 30) { throw 'Sync read-only probe failed' }
Write-Output 'Verified limited owner sync task, initial save copies and permissions'
& "$PSScriptRoot\Update-LarpCity.ps1"
Assert-OfflineInstall
if ((Get-LarpSnapshot $personal).Hash -cne $initial.Hash) { throw 'Native saves changed during setup' }

$paths = @("$profiles\LarpCity")
if (Test-Path -LiteralPath "$profiles\Players") {
    Assert-LarpPath "$profiles\Players"
    foreach ($dir in Get-ChildItem -LiteralPath "$profiles\Players" -Directory -Force) {
        if ($dir.Name -cnotmatch '^[a-f0-9]{32}$') { throw 'Unexpected player folder' }
        $paths += "$($dir.FullName)\LarpCity"
    }
}
$backup = "$base\Archive\first-install"
New-Item -ItemType Directory -Path $backup | Out-Null
$changes = [Collections.Generic.Stack[object]]::new()
try {
    if ($ArchiveExistingSaves) {
        foreach ($path in $paths) {
            $saves = "$path\data\7952987A\saves"
            if (!(Test-Path -LiteralPath $saves -PathType Container)) { continue }
            Assert-LarpPath $saves
            if (!$saves.StartsWith("$profiles\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Outside game profile' }
            $name = if ($path -eq $paths[0]) { 'owner' } else { [IO.Directory]::GetParent($path).Name }
            $to = Join-Path $backup $name
            Assert-OfflineInstall
            [IO.Directory]::Move($saves, $to)
            $changes.Push(@($saves,$to))
            Set-LarpPermissions $to ReadAndExecute ''
        }
    }
    Assert-OfflineInstall
    Copy-Item -LiteralPath "$PSScriptRoot\Start-LarpCity.ps1" -Destination "$hostDir\Start-LarpCity.ps1" -Force
    if ((Get-FileHash "$hostDir\Start-LarpCity.ps1").Hash -ne (Get-FileHash "$PSScriptRoot\Start-LarpCity.ps1").Hash) {
        throw 'Launcher mismatch'
    }
    [IO.File]::WriteAllText("$hostDir\LarpCity\managed",'1')
} catch {
    Copy-Item -LiteralPath "$base\Archive\Start-LarpCity.ps1" -Destination "$hostDir\Start-LarpCity.ps1" -Force
    while ($changes.Count) {
        $move = $changes.Pop()
        [IO.Directory]::Move($move[1], $move[0])
        Set-LarpPermissions $move[0] '' Modify
    }
    throw
}
Write-Output "Ready. Archived save directories: $($changes.Count). Native SHA256: $($initial.Hash)"
