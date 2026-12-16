#Requires -Version 7.4
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Node,[string[]]$Names=@('api','web','worker','gateway'))
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$registry='127.0.0.1:5297'
$digests=@{}
foreach ($name in $Names) {
  if ($name -notin 'api','web','worker','gateway') {throw 'Unknown build target'}
  $repo="hollyplay/$name"
  $tag="$registry/${repo}:release"
  $context = if ($name -eq 'gateway') { 'apps/gateway' } else { '.' }
  docker build --platform linux/amd64 --provenance=false -f "apps/$name/Dockerfile" -t $tag $context
  docker push $tag
  $headers=@{Accept='application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'}
  $result=Invoke-WebRequest -Method Head -Uri "http://$registry/v2/$repo/manifests/release" -Headers $headers
  $digest=$result.Headers['Docker-Content-Digest'][0]
  if($digest -notmatch '^sha256:[a-f0-9]{64}$'){throw 'Invalid manifest'}
  $digests[$name]="$registry/$repo@$digest"
}
# The destination registry is read-only. Transfer only immutable objects over SSH.
docker exec hp-release-registry tar cf - -C /var/lib/registry docker | ssh -o BatchMode=yes $Node 'umask 077; cd ~/.local/share/hollyplay-registry && mkdir -p data && tar xf - --exclude="*/_uploads/*" --exclude="*/tags/*" -C data'
foreach($image in $digests.Values) {
  $repo,$digest=$image.Split('@')
  $url='http://'+$registry+'/v2/'+$repo.Substring($registry.Length+1)+'/manifests/'+$digest
  ssh -o BatchMode=yes $Node "curl -fsS -H 'Accept: application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' -o /dev/null '$url'"
}
$path = 'apps/infrastructure/images.auto.tfvars.json'
$config = if (Test-Path -LiteralPath $path) {
  Get-Content -Raw -LiteralPath $path | ConvertFrom-Json -AsHashtable
} else {
  @{ images = @{} }
}
foreach ($name in $Names) { $config.images[$name] = $digests[$name] }
foreach ($name in 'api','web','worker','gateway') {
  if (!$config.images[$name]) { throw 'Build all four targets for the first release.' }
}
$config | ConvertTo-Json | Set-Content -LiteralPath $path -Encoding utf8NoBOM
