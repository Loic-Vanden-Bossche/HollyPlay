#Requires -Version 7.0
[CmdletBinding()]
param([string]$Context = (kubectl config current-context), [string]$Namespace = 'hollygaming', [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$kubectl = (Get-Command kubectl.exe -CommandType Application).Source
$target = @('--context', $Context, '--namespace', $Namespace)
$null = & $kubectl @target get deployment hollygaming-ui -o name
if ($LASTEXITCODE) {throw 'HollyPlay introuvable dans ce contexte.'}
function Save-ProviderKeys([hashtable]$Data) {
    $directory = (Resolve-Path (Join-Path $PSScriptRoot '../catalog-secrets')).Path
    if ($env:TF_LOG -or $env:TF_LOG_PROVIDER -or $env:TF_LOG_CORE) {throw 'Désactive les journaux de débogage Terraform.'}
    $terraform = (Get-Command terraform.exe -CommandType Application).Source
    & $terraform "-chdir=$directory" init -input=false -no-color -lockfile=readonly *> $null
    if ($LASTEXITCODE) {throw 'Initialisation Terraform impossible.'}
    $revision = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $start = [Diagnostics.ProcessStartInfo]::new($terraform)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($arg in "-chdir=$directory",'apply','-input=false','-auto-approve','-no-color') {
        $start.ArgumentList.Add($arg)
    }
    $start.Environment['TF_VAR_context']=$Context
    $start.Environment['TF_VAR_namespace']=$Namespace
    $start.Environment['TF_VAR_revision']=[string]$revision
    $start.Environment['TF_VAR_provider_keys']=($Data | ConvertTo-Json -Compress)
    $process=[Diagnostics.Process]::Start($start)
    $start.Environment.Remove('TF_VAR_provider_keys') | Out-Null
    $output=$process.StandardOutput.ReadToEndAsync()
    $errors=$process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    if ($process.ExitCode) {throw 'Échec de la mise à jour Terraform.'}
}
$form = [Windows.Forms.Form]@{
    Text='HollyPlay · Métadonnées'; StartPosition='CenterScreen'; ClientSize=[Drawing.Size]::new(570,487)
    FormBorderStyle='FixedDialog'; MaximizeBox=$false; Font=[Drawing.Font]::new('Segoe UI',10)
    BackColor=[Drawing.Color]::FromArgb(26,25,36); ForeColor=[Drawing.Color]::White
}
function Add-ProviderLabel([string]$Text,[int]$Y) {
    $form.Controls.Add([Windows.Forms.Label]@{Text=$Text;Left=24;Top=$Y;Width=520;Height=26})
}
function Add-SecretField([string]$Label,[int]$Y) {
    Add-ProviderLabel $Label $Y
    $field=[Windows.Forms.TextBox]@{Left=24;Top=($Y+26);Width=520;UseSystemPasswordChar=$true}
    $form.Controls.Add($field)
    return $field
}
function Add-ProviderLink([string]$Text,[string]$Url,[int]$X) {
    $link=[Windows.Forms.LinkLabel]@{Text=$Text;Tag=$Url;Left=$X;Top=66;AutoSize=$true;LinkColor=[Drawing.Color]::LightPink}
    $link.add_LinkClicked({param($sender,$eventArgs) Start-Process -FilePath $sender.Tag})
    $form.Controls.Add($link)
}
Add-ProviderLabel "HollyPlay  /  $Context  /  $Namespace" 12
Add-ProviderLabel 'Les clés sont transmises à Terraform sans fichier intermédiaire.' 37
Add-ProviderLink 'Créer une application Twitch (IGDB)' 'https://dev.twitch.tv/console/apps' 24
Add-ProviderLink 'Obtenir la clé SteamGridDB' 'https://www.steamgriddb.com/profile/preferences/api' 312
$client=Add-SecretField 'Identifiant client Twitch' 105
$secret=Add-SecretField 'Secret client Twitch' 174
$grid=Add-SecretField 'Clé API SteamGridDB' 243
Add-ProviderLabel 'Terraform met à jour les trois valeurs ensemble.' 318
$status=[Windows.Forms.Label]@{Left=24;Top=350;Width=520;Height=58;ForeColor=[Drawing.Color]::LightPink}
$form.Controls.Add($status)
$save=[Windows.Forms.Button]@{Text='Enregistrer';Left=370;Top=419;Width=174;Height=42;ForeColor=[Drawing.Color]::Black;BackColor=[Drawing.Color]::LightPink}
$form.Controls.Add($save)
$form.AcceptButton=$save
$save.add_Click({
    $data=@{}
    try {
        $save.Enabled=$false
        if ([bool]$client.Text.Trim() -ne [bool]$secret.Text.Trim()) { $status.Text='Les deux champs Twitch sont nécessaires pour IGDB.'; return }
        foreach ($pair in @{TWITCH_CLIENT_ID=$client;TWITCH_CLIENT_SECRET=$secret;STEAMGRIDDB_KEY=$grid}.GetEnumerator()) {
            $value=$pair.Value.Text.Trim()
            if (!$value) {continue}
            if ($value -notmatch '^[A-Za-z0-9._~-]{12,256}$') {$status.Text='Vérifie le format des clés.'; return}
            $data[$pair.Key]=$value
        }
        if ($data.Count -ne 3) { $status.Text='Les trois champs sont nécessaires.'; return }
        $status.Text='Enregistrement en cours…'
        $form.Refresh()
        Save-ProviderKeys $data
        foreach ($box in $client,$secret,$grid) {$box.Clear()}
        $status.Text='Clés enregistrées. La synchronisation démarrera automatiquement après leur vérification. Tu peux fermer cette fenêtre.'
    } catch { $status.Text='Enregistrement incomplet. Vérifie la connexion et les droits Kubernetes.' }
    finally { $save.Enabled=$true; $data.Clear(); $value=$null }
})
try {if (!$CheckOnly) {[void]$form.ShowDialog()}} finally {$form.Dispose()}
