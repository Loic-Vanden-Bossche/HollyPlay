#Requires -Version 7.5
# Run once from the owner workstation. Never copy the operator's kubeconfig.
[CmdletBinding()]
param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ((kubectl config view --minify -o 'jsonpath={.clusters[0].cluster.server}') -ne 'https://192.168.8.58:6443') {
    throw 'Unexpected Kubernetes API'
}
$account = 'hollyplay-relay-rotation'
$ns = 'hollygaming'
$api = 'admissionregistration.k8s.io/v1'
$commands = Get-Content -Raw "$PSScriptRoot/commands.json" | ConvertFrom-Json -AsHashtable
$prefix = @{postgres='hollyplay-postgres-'; ui='hollygaming-ui-'; wake='hollygaming-wake-'}
$allowed = foreach ($cmd in $commands.Values) {
    $container = $cmd[0]
    $argv = ConvertTo-Json -InputObject $cmd[1..($cmd.Length-1)] -Compress
    "(request.name.startsWith('$($prefix[$container])') && object.container == '$container' && object.command == $argv)"
}
# RBAC alone cannot constrain pods/exec to a fixed set of commands and dynamic pod names.
$policy = @{
    apiVersion=$api; kind='ValidatingAdmissionPolicy'; metadata=@{name=$account}
    spec=@{
        failurePolicy='Fail'
        matchConstraints=@{resourceRules=@(@{
            apiGroups=@(''); apiVersions=@('v1'); operations=@('CONNECT'); resources=@('pods/exec')
        })}
        matchConditions=@(@{name='rotation-only';expression="request.userInfo.username == 'system:serviceaccount:${ns}:$account'"})
        validations=@(@{
            expression="request.namespace == '$ns' && (!has(object.stdin) || !object.stdin) && (!has(object.tty) || !object.tty) && (" + ($allowed -join ' || ') + ')'
            message='HollyPlay rotation command denied'
        })
    }
}
$binding = @{
    apiVersion=$api; kind='ValidatingAdmissionPolicyBinding'; metadata=@{name=$account}
    spec=@{policyName=$account; validationActions=@('Deny')}
}
$options = if (!$Apply) { '--dry-run=server' }
foreach ($rule in $policy,$binding) {
    $rule | ConvertTo-Json -Depth 14 -Compress | kubectl apply --server-side $options -f -
}
if ($Apply) {
    Start-Sleep 3
    $current = kubectl get validatingadmissionpolicy $account -o json | ConvertFrom-Json
    if ($current.status.typeChecking.expressionWarnings) { throw 'Review the command admission policy' }
}
kubectl apply --server-side $options -f "$PSScriptRoot/rbac.yaml"
