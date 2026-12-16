#Requires -Version 7.0
# Only reviewed retail launchers. Never execute commands or arguments from the registry or XML.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$approved = @(
    @{
        Id = 'ea16050355'
        Name = 'It Takes Two'
        Key = 'Hazelight\ItTakesTwo'
        RelativePath = 'Nuts\Binaries\Win64\ItTakesTwo.exe'
    }
)
foreach ($game in $approved) {
    $directories = foreach ($base in 'HKLM:\SOFTWARE','HKLM:\SOFTWARE\WOW6432Node') {
        Get-ItemPropertyValue -LiteralPath "$base\$($game.Key)" -Name 'Install Dir' -ErrorAction SilentlyContinue
    }
    foreach ($directory in @($directories | Sort-Object -Unique)) {
        if ($directory -notmatch '^[A-Za-z]:\\') { continue }
        $manifest = Join-Path $directory '__Installer\installerdata.xml'
        $path = Join-Path $directory $game.RelativePath
        if (!(Test-Path -LiteralPath $manifest -PathType Leaf) -or !(Test-Path -LiteralPath $path -PathType Leaf)) { continue }
        $doc = [Xml.XmlDocument]::new()
        $doc.XmlResolver = $null
        $doc.Load($manifest)
        $id = $game.Id.Substring(2)
        $launchers = $doc.SelectNodes('/DiPManifest/runtime/launcher[trial="0"]')
        $match = $launchers | Where-Object {
            (($_.filePath -replace '^\[[^\]]+\]', '').TrimStart('\') -eq $game.RelativePath) -and
            [string]::IsNullOrWhiteSpace($_.parameters)
        }
        if (!$doc.SelectSingleNode("/DiPManifest/contentIDs/contentID[text()='$id']") -or !$match) {
            throw "EA manifest mismatch for $($game.Name)"
        }
        [pscustomobject]@{Id=$game.Id; Name=$game.Name; Executable=(Get-Item -LiteralPath $path).FullName}
        break
    }
}
