# Reconstruire HollyPlay depuis un dépôt vierge

Ce parcours installe une instance **neuve**, avec une base vide et de nouvelles identités. Pour récupérer les comptes, les sauvegardes, les appairages et les abonnements existants, consulter la section [Reprise des données](#reprise-des-données) avant de lancer les scripts. Les commandes partent de la racine du dépôt. Arrêter la procédure dès qu'une commande échoue.

## Ce que Git fournit

| Élément | Source de référence |
| --- | --- |
| Hôte Windows, nœud, fonctions et domaines | [site.json](../apps/infrastructure/site.json), [network.json](../apps/infrastructure/network.json) |
| Applications autorisées | [games.json](../apps/infrastructure/games.json), onze jeux Steam, un jeu EA et LarpCity |
| Versions réellement déployées | [release.json](../apps/infrastructure/release.json), quatre digests du registre privé. Un digest ne contient pas l'image. |
| Socle Kubernetes et registre | [cluster](../apps/infrastructure/cluster), [registry](../apps/infrastructure/registry) |
| Namespace, stockage, droits, services, déploiements, entrées et filtrage Cilium | [Terraform](../apps/infrastructure/main.tf), cinq racines avec leurs fichiers de verrouillage |
| Comptes, profils, sauvegardes, pilotes, pare-feu, catalogue et relais | [scripts Windows](../apps/infrastructure/scripts), [scripts de reconstruction](../scripts) |
| Premières identités et renouvellement | [amorçage](../apps/infrastructure/scripts/relay-tls/Bootstrap.ps1), [rotation TLS](rotation-tls.md) |

La configuration cible le réseau existant. Une réinstallation à d'autres adresses nécessite d'adapter le profil, les garde-fous sur l'API Kubernetes, les sondes TLS, les noms de domaine et les règles réseau. L'adresse interne Cilium peut changer après une réinstallation du même nœud. Le script de synchronisation la relit depuis le cluster.

## Entrées externes

- PC Windows compatible avec l'encodage AMD, RDP isolé déjà autorisé, OpenStreamMS 2.3.2 extrait et vérifié, jeux et clients installés, compte local du propriétaire, licences et accès aux fournisseurs. Activer le réveil Ethernet dans le firmware et le pilote. Ces opérations dépendent de la machine.
- PowerShell 7.5 ou supérieur installé sous Program Files, .NET SDK 10, Python 3, Node 24, Corepack, Chrome, Docker Desktop Linux amd64, OpenSSH, kubectl fourni par Docker Desktop, Terraform 1.15.8 ou compatible et Helm. La tâche TLS utilise les exécutables installés sous Program Files.
- Nœud Ubuntu amd64 avec containerd, accès SSH déjà approuvé, stockage durable et contexte privé `kubernetes-admin@kubernetes`. Ne pas placer le kubeconfig dans le dépôt. Le compte SSH doit avoir un gestionnaire systemd utilisateur persistant, activé par l'administrateur du nœud avec `loginctl enable-linger` pour ce compte.
- Contrôle du DNS et des routeurs. Configurer les deux domaines du [contrat réseau](../apps/infrastructure/network.json), les réservations DHCP et le chemin HTTP/HTTPS vers les NodePorts du contrôleur. Vérifier la validation HTTP-01. Les redirections Moonlight sont optionnelles et distinctes du portail. Ne pas exposer les ports privés. Les routeurs et le DNS externe ne sont pas modifiés par ces scripts.
- Un client Google Web autorisant l'origine HTTPS du portail, l'adresse Google du propriétaire, un compte administrateur OpenStreamMS et un administrateur Moonlight distinct. Les clés Twitch et SteamGridDB alimentent les enrichissements. Les obtenir via les consoles des fournisseurs et conserver les originaux dans un coffre externe.

## 1. Préparer le socle

Sur un cluster partagé existant, **ne pas réinitialiser Kubernetes**. Vérifier le contexte, Cilium, la classe `local-path`, un contrôleur compatible avec la classe `nginx` et le ClusterIssuer `letsencrypt-production`.

Pour un nœud neuf dédié, préparer l'OS, containerd, kubelet et kubeadm 1.36.3. Utiliser [kubeadm.yaml](../apps/infrastructure/cluster/kubeadm.yaml) avec `sudo kubeadm init --config kubeadm.yaml` sur ce nœud, sans journaliser les identifiants d'initialisation. Transférer le kubeconfig par un canal privé. Depuis Windows, la commande suivante installe Cilium, le stockage local, cert-manager et son émetteur ACME sur le cluster neuf. Sans `-Install`, elle contrôle les archives et rend les modèles localement.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
./scripts/Initialize-HollyPlayCluster.ps1 -Install -AcmeEmail (Read-Host 'Contact ACME')
```

**Entrée publique.** Le cluster actuel utilise ingress-nginx 4.15.1. [Kubernetes a arrêté sa maintenance en mars 2026](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/). Pour un laboratoire sans accès public, le paramètre supplémentaire `-IsolatedIngress` permet de reproduire la compatibilité des routes sur le cluster neuf. Les snippets sont désactivés dans ce profil. Pour un nouveau site public, fournir un contrôleur maintenu compatible, valider les redirections, les WebSockets, les délais de proxy, le TLS et les restrictions d'accès avant ouverture. La migration du contrôleur mutualisé est un chantier distinct [décrit dans l'ADR](adr/0001-infrastructure.md).

## 2. Construire les composants

```powershell
corepack yarn install --immutable
corepack yarn build
./scripts/Sync-HollyPlayNode.ps1 -Write
./scripts/Publish-HollyPlayRelays.ps1
$node = Read-Host 'Compte SSH et nœud sous la forme utilisateur@hôte'
# Seulement si le registre du nœud est absent
./scripts/Install-HollyPlayRegistry.ps1 -Node $node
docker run -d --name hp-release-registry -p 127.0.0.1:5297:5000 registry:3@sha256:478f5cb50b0be69cec368703677c25cfc92f69b47dc35ad0d79f797f461f00d2
try { ./scripts/Publish-HollyPlayImages.ps1 -Node $node }
finally { docker rm -f -v hp-release-registry }
```

Le registre du nœud écoute sur le bouclage. Les quatre images sont reconstruites puis transférées par SSH. Si les quatre digests de référence ont déjà été restaurés dans ce registre, omettre la construction Docker et utiliser `-UseRecordedImages` à l'étape 4. Une reconstruction du code courant peut produire de nouveaux digests. Après validation, `Test-HollyPlayDeployment.ps1 -RecordRelease` actualise le fichier de référence local à relire et versionner.

## 3. Préparer Windows et le catalogue

Lancer PowerShell administrateur sous le compte personnel du propriétaire. Utiliser le même compte pour les étapes qui lisent les fichiers protégés par DPAPI.

```powershell
$ops = './apps/infrastructure/scripts'
& "$ops/check-windows-host.ps1" -CheckAmdEncoder
& "$ops/enable-local-rdp.ps1"
& "$ops/install-openstream-poc.ps1" -ExtractedDirectory (Read-Host 'OpenStreamMS 2.3.2 extrait')
```

Terminer la création de l'administrateur local sur la page de configuration indiquée par le script. Vérifier le fournisseur de session RDP isolée déjà installé. Le script de démarrage vérifie son état, crée la session persistante 1080p60 et refuse une session locale ou éphémère. Laisser le démarrage automatique de la session de jeu décoché.

```powershell
$openStream = Get-Credential -Message 'Administration locale OpenStreamMS'
& "$ops/start-openstream-poc.ps1" -Credential $openStream
& "$ops/allow-gateway-gamestream.ps1" -GatewayAddress 192.168.8.58
./scripts/Initialize-HollyPlayGames.ps1 -OpenStreamCredential $openStream -LarpGameExecutable (Read-Host 'Exécutable du jeu LarpCity')
```

Adapter la liste autorisée aux installations effectives. Pour les visuels de LarpCity, les jeux possédés ou les fiches personnalisées, ajouter `-LarpArtworkDirectory`, `-OwnedGamesJson` ou `-CustomGamesJson`. Les données restent locales. Les fiches sans autorisation de lancement restent en consultation. Le nombre de fiches dépend du cache Steam et des données disponibles. Voir [le catalogue](hollyplay.md#mettre-à-jour-le-catalogue) et [l'accès Moonlight natif](hollyplay.md#moonlight-natif-depuis-lextérieur).

## 4. Amorcer la base et les identités

Arrêter la session de jeu via l'administration locale OpenStreamMS. Garder le service en marche. Ne pas utiliser cette procédure sur des volumes existants. La phase privée désactive les Ingress et le réveil et maintient les relais Windows. Utiliser un client OAuth téléchargé hors du dépôt. Seul l'identifiant public du client est utilisé.

```powershell
$owner = Read-Host 'Adresse Google du propriétaire'
./scripts/Initialize-HollyPlaySite.ps1 -GoogleJson (Read-Host 'Chemin du JSON Google hors dépôt') -Owner $owner
./scripts/Initialize-HollyPlayFoundation.ps1
./scripts/Install-HollyPlayRelays.ps1 -OpenStreamCredential $openStream
terraform -chdir=apps/infrastructure plan -out=private.tfplan
terraform -chdir=apps/infrastructure apply private.tfplan
Remove-Item -LiteralPath apps/infrastructure/private.tfplan
```

La fondation crée le namespace avant PostgreSQL, applique les migrations et droits, crée les identités VAPID et le joueur de la passerelle. Les scripts des relais émettent les sept certificats, installent les clés Windows avec leurs ACL, créent les deux Secrets TLS et la clé de commande commune. Les clés de signature ne sont pas archivées. En cas d'interruption de cette installation, relancer le script sous le même compte avec la même session arrêtée. Un fichier protégé permet de reprendre. Les identités étrangères ne sont pas écrasées.

## 5. Appairer avant publication

Vérifier que le namespace est privé. Le premier compte peut devenir administrateur pendant cette phase. Utiliser un mot de passe unique conservé au coffre. Le tunnel écoute uniquement sur le bouclage et est fermé en fin de commande.

```powershell
& "$ops/start-openstream-poc.ps1" -Credential $openStream
./scripts/Connect-HollyPlayGateway.ps1 -AdminCredential (Get-Credential -Message 'Nouvel administrateur de passerelle') -OpenStreamCredential $openStream
& "$ops/Set-HollyPlayProviders.ps1"
```

Arrêter la session de jeu. Configurer si nécessaire la [synchronisation des sauvegardes](larpcity.md) avec `Install-LarpSync.ps1 -ExpectedOwner $owner`. Vérifier les jeux accessibles avec le compte joueur. Ne poursuivre qu'après appairage réussi.

```powershell
./scripts/Initialize-HollyPlaySite.ps1 -Public
terraform -chdir=apps/infrastructure plan -out=public.tfplan
terraform -chdir=apps/infrastructure apply public.tfplan
Remove-Item -LiteralPath apps/infrastructure/public.tfplan
kubectl -n hollygaming rollout status deploy/hollygaming-ui --timeout=180s
kubectl -n hollygaming wait --for=condition=Ready certificate/hollygaming-tls certificate/hollygaming-admin-tls --timeout=300s
& "$ops/relay-tls/Set-RelayAccess.ps1" -Apply
& "$ops/relay-tls/Install-RelayRotation.ps1"
```

Installer l'agent d'approbation depuis une console personnelle **sans élévation**, puis vérifier le portail.

```powershell
./scripts/Install-HollyPlayApproval.ps1
./scripts/Test-HollyPlayDeployment.ps1
node scripts/check-portal.mjs https://hollyplay.chbrx.com
```

Tester connexion Google, approbation, refus d'accès anonyme, démarrage, image et audio, fermeture, reprise, manette et réveil sur le matériel cible. La [rotation TLS](rotation-tls.md) décrit les alertes et la reprise de la tâche planifiée.

## Reprise des données

Conserver hors de Git des sauvegardes chiffrées et testées des cinq états Terraform, des paramètres privés, de PostgreSQL, des volumes du catalogue et de la passerelle, des identités d'accès et de notification, des profils et sauvegardes Windows. Préserver les données de l'ancien hôte pour la restauration DPAPI. Sur une autre machine, réémettre les identités et refaire les appairages si leur restauration n'est pas possible. Remplacer les clés VAPID invalide les abonnements existants.

Les états Terraform décrivent les ressources. Ils ne remplacent ni les données SQL ni les secrets fournis en écriture seule. Ne pas réutiliser un état de production pour un cluster vide. Pour reprendre un cluster existant, restaurer ou importer son état avant tout plan. Avec les volumes existants, restaurer les identifiants associés avant de démarrer les services. Le [guide de livraison](monorepo.md) détaille les migrations et retours arrière.

## Contrôles effectués le 16 décembre 2026

- Depuis une copie limitée aux fichiers candidats de Git, installation Yarn immuable, compilation, tests Web et API, tests Python, restauration PostgreSQL isolée, construction des quatre images et des deux relais Windows, tests Nginx et mTLS positifs et négatifs.
- Cinq racines Terraform validées. Plans privé et public sur fournisseur simulé. Avec le catalogue régénéré de 94 fiches dont 13 lançables, plan principal sans état de 66 créations, aucune modification et aucune suppression. Aucune application de ce plan.
- En production, aucun écart signalé par les cinq plans Terraform. Pour les trois racines de clés, vérification des révisions avec des valeurs factices éphémères, sans application. Ces plans ne comparent pas les secrets en écriture seule. Comparaison des versions et des jeux, des noms des neuf Secrets utilisés, des certificats et des règles de rotation. Le Secret supplémentaire `hollygaming-admin-auth` ne figure dans aucun déploiement ou Ingress actif inspecté. Il reste en place pour analyse indépendante. La reconstruction ne le recrée pas.
- Analyse Gitleaks avec masquage intégral sur les fichiers et l'index. Comparaison en mémoire des fichiers avec les valeurs sensibles locales et Kubernetes, sans journaliser leur contenu. Aucune correspondance détectée. Les quatre ressources Secret de Terraform ont leurs champs de données absents ou vides dans les états inspectés. Ces vérifications ne garantissent pas la détection de toute valeur inconnue.
- Aucun déploiement ni remplacement de certificat lors de la vérification. Pas de réinstallation destructive du PC, des routeurs ou du cluster. Le test de restauration PostgreSQL porte sur des données synthétiques.
- Pour rejouer le test des deux plans, exécuter `./scripts/Test-HollyPlayRebuild.ps1` dans une extraction neuve de Git. Cette commande crée des entrées factices dans la copie de test. La CI vérifie aussi les secrets avec Gitleaks en mode masqué.
