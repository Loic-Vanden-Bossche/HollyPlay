#Requires -Version 7.5
# Render without cluster access by default. Installation is only for a NEW, dedicated cluster.
[CmdletBinding()]
param([switch]$Install,[switch]$IsolatedIngress,[string]$AcmeEmail)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$src = "$PSScriptRoot/../apps/infrastructure/cluster"
$site = Get-Content "$src/../site.json" -Raw | ConvertFrom-Json
$ctx = $site.kubeconfig_context
if ($Install) {
    if ((kubectl config current-context) -ne $ctx -or
        (kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') { throw 'Unexpected Kubernetes API' }
    if ($AcmeEmail -notmatch '^[^@\s]+@[^@\s]+$') { throw 'ACME email required' }
    $others = (kubectl get namespace -o name) | Where-Object { $_ -notin 'namespace/default','namespace/kube-system','namespace/kube-node-lease','namespace/kube-public' }
    if ($others -or (kubectl -n kube-system get daemonset -o name)) { throw 'Not an empty kubeadm cluster. Refusing installation.' }
}
$cache = [IO.Directory]::CreateTempSubdirectory('hp-charts-').FullName
function Receive-Artifact($File,$Url,$Digest) {
    Invoke-WebRequest -Uri $Url -OutFile "$cache/$File" -TimeoutSec 90
    if ((Get-FileHash "$cache/$File").Hash -ne $Digest) { throw "Invalid $File checksum" }
}
function Invoke-Chart($Name,$Chart,$Namespace,$Options) {
    $chartPath = "$cache/$Chart"
    helm template $Name $chartPath --namespace $Namespace --kube-version 1.36.3 @Options | Out-Null
    if ($Install) {
        helm install $Name $chartPath --namespace $Namespace --kube-context $ctx --create-namespace --wait --timeout 8m @Options
    }
}
try {
    Receive-Artifact 'cilium.tgz' 'https://helm.cilium.io/cilium-1.19.6.tgz' '21c43cf53841f9ab0375047d95aa4c64051ea52bbd2c679416e6408f5f1c9179'
    Receive-Artifact 'cert-manager.tgz' 'https://charts.jetstack.io/charts/cert-manager-v1.21.0.tgz' '9c2c6fabf3cf8fe14dacb016f37c819b66bc2c79e8b7acde4573d45ec141fb97'
    Receive-Artifact 'local-path.yaml' 'https://raw.githubusercontent.com/rancher/local-path-provisioner/v0.0.36/deploy/local-path-storage.yaml' 'a5b4b057e4e400a2ca7188b03dc11303f874bfe600fc837d5446d86b3d13e26c'
    if ($IsolatedIngress) {
        Receive-Artifact 'ingress.tgz' 'https://github.com/kubernetes/ingress-nginx/releases/download/helm-chart-4.15.1/ingress-nginx-4.15.1.tgz' '3eff0bd18151d6e6b1c441463410571443dda1ac78292cb189346628de784f0c'
    }
    Invoke-Chart 'cilium' 'cilium.tgz' 'kube-system' @('-f',"$src/cilium.yaml")
    if ($Install) { kubectl --context $ctx create -f "$cache/local-path.yaml" }
    Invoke-Chart 'cert-manager' 'cert-manager.tgz' 'cert-manager' @('--set','crds.enabled=true')
    if ($IsolatedIngress) {
        Write-Warning 'Retired ingress-nginx compatibility version. Keep this lab isolated from the Internet.'
        Invoke-Chart 'ingress-nginx' 'ingress.tgz' 'ingress-nginx' @('-f',"$src/ingress-compat.yaml")
    }
    if ($Install) {
        @{
            apiVersion='cert-manager.io/v1';kind='ClusterIssuer';metadata=@{name='letsencrypt-production'}
            spec=@{acme=@{email=$AcmeEmail;server='https://acme-v02.api.letsencrypt.org/directory'
                privateKeySecretRef=@{name='letsencrypt-production'}
                solvers=@(@{http01=@{ingress=@{ingressClassName='nginx'}}})}}
        } | ConvertTo-Json -Depth 10 | kubectl --context $ctx create -f -
    } else { 'PASS dependency checksums and Helm rendering. No cluster modifications.' }
} finally {
    foreach ($file in 'cilium.tgz','cert-manager.tgz','local-path.yaml','ingress.tgz') {
        if (Test-Path -LiteralPath "$cache/$file") { Remove-Item -LiteralPath "$cache/$file" }
    }
    [IO.Directory]::Delete($cache)
}
