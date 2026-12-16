#Requires -Version 7.0
#Requires -RunAsAdministrator

[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $GameAccount,
    [string] $GameHostDirectory = (Join-Path $env:ProgramFiles 'HollyGaming/GameHost')
)

$ErrorActionPreference = 'Stop'
$account = Get-LocalUser -Name $GameAccount
if (!$account.Enabled -or $account.Name -notmatch '^osms-[a-f0-9]+$') {
    throw 'Select the enabled OpenStreamMultiSeat game account.'
}
if (Get-Process -Name 'HollyGaming.DualSense' -ErrorAction SilentlyContinue | Where-Object SessionId -ne 0) {
    throw 'Close the active DualSense relay before updating its Windows session startup.'
}

$directory = Join-Path $GameHostDirectory 'DualSense'
$null = Get-Item -LiteralPath (Join-Path $directory 'HollyGaming.DualSense.exe')
$config = Get-Content -LiteralPath (Join-Path $directory 'relay.json') -Raw | ConvertFrom-Json
$listen = [uri] $config.listen
$origin = [uri] $config.origin
if (!$listen.IsAbsoluteUri -or $listen.Scheme -ne 'https' -or $listen.Port -ne 48144 -or
    !$origin.IsAbsoluteUri -or $origin.Scheme -ne 'https' -or $origin.OriginalString -cne $origin.GetLeftPart([UriPartial]::Authority)) {
    throw 'The installed DualSense relay must have an HTTPS listener and an HTTPS portal origin.'
}

$taskName = 'HollyGaming DualSense Session Relay'
$user = "$env:COMPUTERNAME\$($account.Name)"
$runner = Join-Path $GameHostDirectory 'Start-DualSenseSessionRelay.ps1'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Start-DualSenseSessionRelay.ps1') -Destination $runner -Force
$shell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$action = New-ScheduledTaskAction -Execute $shell -WorkingDirectory $directory `
    -Argument ('-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "{0}"' -f $runner)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([timespan]::Zero) -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval ([timespan]::FromMinutes(1))

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Force | Out-Null

$gameProcesses = Get-CimInstance Win32_Process -Filter "Name='sunshine.exe'"
foreach ($process in $gameProcesses) {
    $owner = Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid -ErrorAction SilentlyContinue
    if ($owner.Sid -eq $account.SID.Value) {
        Start-ScheduledTask -TaskName $taskName
        $deadline = (Get-Date).AddSeconds(10)
        do {
            $listener = Get-NetTCPConnection -State Listen -LocalPort $listen.Port -LocalAddress $listen.Host -ErrorAction SilentlyContinue
            if ($listener) { break }
            Start-Sleep -Milliseconds 250
        } while ((Get-Date) -lt $deadline)
        if (!$listener) { throw 'The DualSense relay did not start listening in the Windows game session.' }
        break
    }
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Start-LarpCity.ps1') `
    -Destination (Join-Path $GameHostDirectory 'Start-LarpCity.ps1') -Force
Write-Output 'DualSense relay configured for the dedicated Windows game session.'
