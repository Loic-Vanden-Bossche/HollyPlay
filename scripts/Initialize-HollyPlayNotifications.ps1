#Requires -Version 7.4
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:TF_LOG -or $env:TF_LOG_PROVIDER -or $env:TF_LOG_CORE) { throw 'Disable Terraform tracing' }
$existing = kubectl --context kubernetes-admin@kubernetes -n hollygaming get secret hollyplay-notifications --ignore-not-found -o name
if ($existing) { Write-Output 'Notification keys already provisioned.'; return }

Push-Location (Split-Path $PSScriptRoot -Parent)
$previous = $env:TF_VAR_keys
try {
    $root = '-chdir=apps/infrastructure/notification-secrets'
    terraform $root init -input=false -no-color
    terraform $root validate -no-color
    $env:TF_VAR_keys = node -e "const k=require('web-push').generateVAPIDKeys();console.log(JSON.stringify({VAPID_PUBLIC:k.publicKey,VAPID_PRIVATE:k.privateKey,DESKTOP_KEY:require('crypto').randomBytes(32).toString('hex')}))"
    terraform $root apply -auto-approve -input=false -no-color
} finally {
    $env:TF_VAR_keys = $previous
    Pop-Location
}
