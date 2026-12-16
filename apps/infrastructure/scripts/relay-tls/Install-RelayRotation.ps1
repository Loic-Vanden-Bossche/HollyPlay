#Requires -Version 7.5
#Requires -RunAsAdministrator
[CmdletBinding()]
param([switch]$RefreshAccessOnly)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$taskName = 'HollyPlay TLS Rotation'
$dest = "$env:ProgramFiles\HollyGaming\RelayTLS"
$pwsh = "$PSHOME\pwsh.exe"
if ($pwsh -notlike "$env:ProgramFiles\PowerShell\*\pwsh.exe") { throw 'Use an installed PowerShell 7.5+ under Program Files' }
$kubectl = "$env:ProgramFiles\Docker\Docker\resources\bin\kubectl.exe"
if ((& $kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Unexpected Kubernetes API' }
if (![Diagnostics.EventLog]::SourceExists('HollyPlay TLS')) {
    [Diagnostics.EventLog]::CreateEventSource('HollyPlay TLS','Application')
}
try {
    if ((Get-ScheduledTask -TaskName $taskName -ErrorAction Ignore).State -eq 'Running') { throw 'Task running' }
    if ($RefreshAccessOnly -and !(Test-Path "$dest\Invoke-RelayRotation.ps1")) { throw 'Not installed' }
    if (!$RefreshAccessOnly -and (Test-Path "$dest\pending.dpapi")) { throw 'Resume pending rotation before updating' }
    [void](New-Item -ItemType Directory -Force -Path $dest)
    foreach ($path in $dest,(Split-Path $dest)) {
        if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link' }
    }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    foreach ($id in 'S-1-5-18','S-1-5-32-544') {
        $sid = [Security.Principal.SecurityIdentifier]::new($id)
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    }
    Set-Acl -LiteralPath $dest -AclObject $acl
    foreach ($file in 'Identity.ps1','Cluster.ps1','Windows.ps1','Rotation.ps1','Invoke-RelayRotation.ps1','commands.json') {
        if ($RefreshAccessOnly) { break }
        Copy-Item -LiteralPath "$PSScriptRoot\$file" -Destination $dest -Force
    }
    $ca = & $kubectl config view --minify --flatten --raw -o 'jsonpath={.clusters[0].cluster.certificate-authority-data}'
    $token = & $kubectl -n hollygaming create token hollyplay-relay-rotation --duration=1h
    $config = @{
        apiVersion='v1';kind='Config';'current-context'='hp'
        clusters=@(@{name='hp';cluster=@{server='https://192.168.8.58:6443';'certificate-authority-data'=$ca}})
        users=@(@{name='rotation';user=@{token=$token}})
        contexts=@(@{name='hp';context=@{cluster='hp';user='rotation'}})
    }
    $config | ConvertTo-Json -Depth 10 -Compress | Set-Content -LiteralPath "$dest\cluster.json.new" -Encoding utf8
    [IO.File]::Move("$dest\cluster.json.new","$dest\cluster.json",$true)
    if ($RefreshAccessOnly) {
        Start-ScheduledTask -TaskName $taskName
        return
    }
    & "$dest\Invoke-RelayRotation.ps1" -Rehearse
    $action = New-ScheduledTaskAction -Execute $pwsh -WorkingDirectory $dest -Argument (
        '-NoProfile -NonInteractive -WindowStyle Hidden -File "{0}\Invoke-RelayRotation.ps1"' -f $dest)
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval ([timespan]::FromMinutes(30)) `
        -ExecutionTimeLimit ([timespan]::FromMinutes(45))
    $triggers = @(New-ScheduledTaskTrigger -AtStartup)
    foreach ($hour in 3,9,15,21) { $triggers += New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours($hour).AddMinutes(17)) }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Start-Sleep 4
    $task = Get-ScheduledTask -TaskName $taskName
    $result = Get-ScheduledTaskInfo -TaskName $taskName
    [Diagnostics.EventLog]::WriteEntry('HollyPlay TLS',"Installed $($task.Triggers.Count) triggers. $($task.State), result $($result.LastTaskResult), next $($result.NextRunTime.ToString('u')).",'Information',103)
} catch {
    $message = "Install failure line $($_.InvocationInfo.ScriptLineNumber) $($_.Exception.GetType().Name)"
    [Diagnostics.EventLog]::WriteEntry('HollyPlay TLS',$message,'Error',302)
    throw $message
}
