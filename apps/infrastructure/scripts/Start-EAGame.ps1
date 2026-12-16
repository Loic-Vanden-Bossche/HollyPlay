#Requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^ea[1-9][0-9]{0,15}$')][string]$GameId)

$ErrorActionPreference = 'Stop'
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
if ($session -le 0 -or $env:USERNAME -notmatch '^osms-[a-f0-9]+$') {
    throw 'The launcher is reserved for the isolated game account.'
}
$games = Get-Content -LiteralPath "$PSScriptRoot\ea-games.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$approved = @($games | Where-Object { $_.Id -ceq $GameId })
if ($approved.Count -ne 1) { throw 'Unapproved EA game.' }
$path = $approved[0].Executable
if ($path -notmatch '^[a-z]:\\.+\.exe$' -or !(Test-Path -LiteralPath $path -PathType Leaf)) {
    throw 'EA installation unavailable.'
}
# The EA app can route launches to another Windows session. Never close another user's client.
if (Get-Process -Name EADesktop -ErrorAction SilentlyContinue | Where-Object SessionId -ne $session) {
    throw 'Quit the EA app in the other Windows session first.'
}

# EA may restart the executable after its entitlement check. Track the retail
# process in this session by path, not the original PID or an EA login window.
$name = [IO.Path]::GetFileNameWithoutExtension($path)
function Get-RetailGame {
    Get-Process -Name $name -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $session -and $_.Path -eq $path } |
        Select-Object -First 1
}
if (!(Get-RetailGame)) {
    Start-Process -FilePath $path -WorkingDirectory (Split-Path -Parent $path)
}
$deadline = [DateTime]::UtcNow.AddSeconds(90)
do {
    Start-Sleep -Milliseconds 500
    $game = Get-RetailGame
    if (!$game -or !$game.MainWindowHandle) { continue }
    # Bring the game forward once, never reactivate it during play or administration.
    $shell = New-Object -ComObject WScript.Shell
    for ($i = 0; $i -lt 8 -and !$game.HasExited; $i++) {
        if ($shell.AppActivate([int]$game.Id)) { break }
        Start-Sleep -Milliseconds 500
    }
    if ($game.HasExited) { continue }
    $game.WaitForExit()
    exit 0
} while ([DateTime]::UtcNow -lt $deadline)
throw 'EA did not open the approved game window in time.'
