#Requires -Version 7.5
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_.@-]*$')][string]$Node)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$source = "$PSScriptRoot/../apps/infrastructure/registry"
$image = 'registry:3@sha256:478f5cb50b0be69cec368703677c25cfc92f69b47dc35ad0d79f797f461f00d2'
$stage = [IO.Directory]::CreateTempSubdirectory('hp-registry-').FullName
$id = docker create --platform linux/amd64 $image
try {
    docker cp "${id}:/bin/registry" "$stage/registry"
    foreach ($file in 'config.yml','hollyplay-registry.service') {
        $text = (Get-Content -LiteralPath "$source/$file" -Raw).Replace("`r`n","`n")
        [IO.File]::WriteAllText("$stage/$file",$text)
    }
    $install = (Get-Content "$source/install.sh" -Raw).Replace("`r","")
    tar cf - -C $stage registry config.yml hollyplay-registry.service | ssh -o BatchMode=yes -o StrictHostKeyChecking=yes $Node $install
} finally {
    docker rm -v $id | Out-Null
    foreach ($file in 'registry','config.yml','hollyplay-registry.service') {
        if (Test-Path -LiteralPath "$stage/$file") { Remove-Item -LiteralPath "$stage/$file" }
    }
    [IO.Directory]::Delete($stage)
}
