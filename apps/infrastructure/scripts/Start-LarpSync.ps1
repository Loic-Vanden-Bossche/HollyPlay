#Requires -Version 7.4
# Runs as the local owner (S4U, limited). No credentials or elevated file access.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\LarpSaves.ps1"
$base = 'C:\ProgramData\HollyPlay-Larp'
$private = "$base\Private"
$native = "$env:LOCALAPPDATA\CNF-Larp-Community\data\7952987A\saves"
$cloud = "$base\Owner\data\7952987A\saves"
$marker = "$env:ProgramFiles\HollyGaming\SessionControl\Profiles\active"
$pending = "$private\pending"
$reply = "$base\Status\reply"
$lastRequest = ''
function Write-LarpReply([string]$Text) {
    [IO.File]::WriteAllText("$reply.tmp", $Text)
    [IO.File]::Move("$reply.tmp", $reply, $true)
}
function Test-LarpOwner {
    return ([IO.File]::Exists($marker) -and [IO.File]::ReadAllText($marker) -ceq 'owner')
}
function Complete-LarpRound {
    Sync-LarpSnapshot $native $cloud $private finish
    [IO.File]::Delete($pending)
}
Assert-LarpPath $private
Assert-LarpPath "$base\Status"
# A restart must not replay a stale request.
$lastRequest = [IO.File]::ReadAllText("$base\request")
Write-LarpReply 'ready'
$observed = $false
$completed = ''
$quiet = 0
while ($true) {
    Start-Sleep -Milliseconds 450
    try {
        # Sunshine may terminate its launcher together with the game. Allow the
        # normal finish request first, then recover a stable save after exit.
        if ([IO.File]::Exists($pending)) {
            if (Get-Process -Name larp -ErrorAction SilentlyContinue) {
                $observed = $true
                $quiet = 0
            } elseif ($observed -and (++$quiet -ge 6)) {
                $observed = $false
                $id = [IO.File]::ReadAllText($pending)
                Complete-LarpRound
                $completed = $id
            }
        }
        $request = [IO.File]::ReadAllText("$base\request")
        if ($request -ceq $lastRequest -or $request -cnotmatch '^(begin|finish|probe) ([a-f0-9]{32})$') { continue }
        $lastRequest = $request
        $mode = $Matches[1]
        $token = $Matches[2]
        if ($mode -eq 'probe') {
            # Read-only verification of the deployed task and the two save trees.
            if ((Get-LarpSnapshot $native).Hash -cne (Get-LarpSnapshot $cloud).Hash) { throw 'Different snapshots' }
        } elseif ($mode -eq 'begin') {
            if (!(Test-LarpOwner)) { throw 'Owner profile required' }
            if ([IO.File]::Exists($pending)) {
                # Recover an interrupted session only if its starting copy still matches.
                Complete-LarpRound
            }
            Sync-LarpSnapshot $native $cloud $private begin
            if (!(Test-LarpOwner)) { throw 'Profile changed' }
            $observed = $false
            [IO.File]::WriteAllText($pending, $token)
        } else {
            if ($completed -ceq $token) { Write-LarpReply "$request ok"; continue }
            if ([IO.File]::ReadAllText($pending) -cne $token) { throw 'Stale request' }
            Complete-LarpRound
            $observed = $false
        }
        Write-LarpReply "$request ok"
    } catch {
        if ($lastRequest -ceq $request) {
            Add-Content -LiteralPath "$private\errors.log" -Value "$(Get-Date -Format o) $($_.Exception.Message)"
            Write-LarpReply "$request blocked"
        }
    }
}
