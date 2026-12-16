#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$GoogleJson,
    [Parameter(Mandatory)][string]$Owner,
    [string]$Context = 'kubernetes-admin@kubernetes',
    [string]$Origin = 'https://hollyplay.chbrx.com',
    [int]$Revision = 1
)
$ErrorActionPreference='Stop'
if ($env:TF_LOG -or $env:TF_LOG_PROVIDER -or $env:TF_LOG_CORE) { throw 'Disable Terraform tracing' }
$root=Split-Path $PSScriptRoot
$web=(Get-Content -LiteralPath $GoogleJson -Raw | ConvertFrom-Json).web
if ($web.client_id -notmatch '^[\w-]+\.apps\.googleusercontent\.com$' -or
    $Origin -notin $web.javascript_origins -or $Owner -notmatch '^[\w.+-]+@gmail\.com$') {throw 'Check Web client, JavaScript origin and owner'}
$cred=Import-Clixml (Join-Path $root '../../.local/game-host/portal-player.dpapi.xml')
if ($cred.UserName -ne 'hollygaming-player') {throw 'Expected the unprivileged Moonlight account'}
$dir=Join-Path $root 'access-secrets'
terraform "-chdir=$dir" init -input=false -no-color
if ($LASTEXITCODE) {throw 'Terraform init failed'}
try {
    $env:TF_VAR_gateway_keys=@{PLAYER=$cred.UserName; PASSWORD=$cred.GetNetworkCredential().Password} | ConvertTo-Json -Compress
    terraform "-chdir=$dir" apply -no-color -input=false -auto-approve "-var=context=$Context" -var=namespace=hollygaming "-var=revision=$Revision"
    if ($LASTEXITCODE) {throw 'Access secret provisioning failed'}
} finally {Remove-Item Env:TF_VAR_gateway_keys -ErrorAction SilentlyContinue}
@{google_access=@{client_id=$web.client_id; owner=$Owner}} | ConvertTo-Json | Set-Content (Join-Path $root 'access.auto.tfvars.json') -Encoding utf8NoBOM
