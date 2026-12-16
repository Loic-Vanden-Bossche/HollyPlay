# HollyPlay · développement et déploiement

Pour une nouvelle installation, suivre le [guide de reconstruction](reconstruction.md). Pour une mise à niveau, conserver les identités existantes.

**Déploiement après audit.** Préparer [les certificats des relais et les Secrets Kubernetes](suivi-audit.md#mise-en-service) avant de mettre à niveau Windows et le portail. Les anciens relais HTTP sont incompatibles avec ce déploiement.

Le [compte rendu du 16 décembre 2026](mise-en-production-2026-12-16.md) indique les versions en service et les échéances des certificats privés.

## Vérifications locales

Utiliser Node 24, Corepack, Chrome et Docker. Les tests navigateur interceptent les appels de réveil et de lancement. Aucun identifiant Google réel n’est nécessaire.

```sh
corepack yarn install --immutable
corepack yarn check
corepack yarn test:postgres
python -B -m unittest discover -s apps/worker/tests
terraform -chdir=apps/infrastructure fmt -check -recursive
terraform -chdir=apps/infrastructure/app/publication test
```

`check` compile les workspaces, vérifie ESLint, Prettier et TypeScript, puis lance Vitest, les tests de l’API et Playwright. `test:postgres` lance un PostgreSQL jetable sur une adresse de bouclage, vérifie les migrations, les conflits de réservation et l’import de profils synthétiques. Le conteneur est arrêté à la fin. Utiliser `corepack yarn format` pour reformater les fichiers de l’application.

## Architecture en production

- `apps/web/src` réunit le portail React, les modules TypeScript du lecteur, les commandes et le relais WebHID. Vite produit les fichiers du frontal. Terraform rend les modèles HTML de `apps/web/public` et la configuration Nginx. Le serveur de développement seul ne fournit pas la passerelle.
- L’image web construit l’adaptateur Moonlight dans `apps/web/moonlight/compile.mjs`. Une empreinte SHA-256 et des vérifications de structure protègent cette étape. Pour le flux WebSocket, `audio.mjs` fait jouer les trames Opus décodées par WebCodecs ou WebAssembly sur l’horloge Web Audio. La file vise 40 ms et élimine les données en excès au-delà de 90 ms. Ces valeurs excluent le réseau et la sortie audio de l’appareil.
- `apps/gateway` reconstruit uniquement le serveur Moonlight Web 3.0.2. Le correctif de numérotation RTP empêche les paquets audio et les données de récupération du cycle précédent de réapparaître après 65 536 trames. `docker build -t hollyplay-gateway:local apps/gateway` vérifie les sources par SHA-256, applique le correctif et teste le flux chiffré sur 13 cycles ainsi que les paquets perdus et désordonnés. Lors d’une montée de version, réexaminer les deux Dockerfiles, les sources et les correctifs, puis mettre à jour l’image officielle de secours dans `apps/infrastructure/main.tf`. Pour revenir à la version officielle, retirer uniquement la clé `images.gateway` du fichier de digests et vérifier le plan Terraform avant application. Pour revenir aussi au lecteur précédent, rétablir son digest `images.web`.
- `apps/api/src` gère les routes Fastify et les WebSockets. Garder une seule réplique de `hollygaming-ui` car le flux, les observateurs et la prise de contrôle partagent un processus. La base arbitre l’accès exclusif au PC.
- `packages/contracts` partage les schémas de validation et types. `packages/database` porte Prisma pour les comptes, profils, sessions, réservations, historiques et événements. Les sauvegardes des jeux restent sur Windows.
- `apps/worker` enrichit le catalogue à partir du manifeste autorisé. Le catalogue et les images ont leurs propres volumes. Le worker Python et le relais de réveil utilisent la même image avec des commandes distinctes.

## Base du portail

Le namespace `hollygaming` doit exister. Pour une installation neuve, créer d’abord le namespace avec la ressource de la racine principale. Initialiser et contrôler le plan de la racine indépendante `apps/infrastructure/portal-database` avant son application. Elle provisionne le PostgreSQL privé, son volume et le Secret Kubernetes `hollyplay-postgres`. Les mots de passe éphémères utilisent le champ Terraform en écriture seule. Ne changer `data_wo_revision` que lors d’une rotation coordonnée des rôles et du Secret.

Depuis la racine du dépôt avec PowerShell 7.4 ou ultérieur sur Windows, appliquer les migrations compatibles avant de déployer une API qui les utilise.

```powershell
./scripts/Initialize-HollyPlayNotifications.ps1
./scripts/Migrate-HollyPlayDatabase.ps1
```

Le script ouvre temporairement un tunnel local sur `127.0.0.1:55437` vers le contexte `kubernetes-admin@kubernetes`. Il exécute Prisma avec le rôle `migrator`, applique `permissions.sql` puis ferme le tunnel. L’API utilise le rôle restreint `portal`. Mettre à jour les droits avec chaque nouvelle table.

## Livraison sur le cluster mono-nœud

La configuration du registre en lecture seule et son unité systemd utilisateur sont dans `apps/infrastructure/registry`. Sur le nœud, le binaire Linux amd64 de Distribution 3, `config.yml` et le répertoire `data/` résident sous `~/.local/share/hollyplay-registry/`. L’unité `~/.config/systemd/user/hollyplay-registry.service` doit rester active après déconnexion. Vérifier la persistance du gestionnaire utilisateur et le service avec `systemctl --user status hollyplay-registry`. Le registre écoute sur la boucle locale du nœud. Ajouter un autre nœud nécessitera un registre accessible depuis les deux.

Les commandes suivantes utilisent Docker Desktop et une connexion SSH déjà approuvée. Le registre temporaire de publication écoute sur la boucle locale du PC. Les objets sont copiés via SSH puis chaque manifeste distant est vérifié. Conserver une copie des digests précédents avant publication.

```powershell
$node = 'utilisateur@noeud'
docker run -d --name hp-release-registry -p 127.0.0.1:5297:5000 registry:3@sha256:478f5cb50b0be69cec368703677c25cfc92f69b47dc35ad0d79f797f461f00d2
./scripts/Publish-HollyPlayImages.ps1 -Node $node
docker rm -f -v hp-release-registry
```

Pour une mise à jour partielle, ajouter par exemple `-Names web`. Le script conserve les autres digests dans `apps/infrastructure/images.auto.tfvars.json`. Ce fichier local est régénérable. Les changements de code applicatif nécessitent une nouvelle image. Pour le manifeste et les visuels, suivre [la procédure d’export](hollyplay.md). Ne pas effacer `.local/library` ni les paramètres locaux d’accès et de déploiement.

```powershell
terraform -chdir=apps/infrastructure init
terraform -chdir=apps/infrastructure plan -out=hollyplay.tfplan
```

Vérifier le plan, le contexte et l’absence de joueur ou d’observateur connecté dans l’administration avant application. Le remplacement de la réplique interrompt les flux web. Arrêter la procédure en cas de suppression inattendue.

```powershell
terraform -chdir=apps/infrastructure apply hollyplay.tfplan
kubectl -n hollygaming rollout status deploy/hollygaming-ui
kubectl -n hollygaming get deployments
node scripts/check-portal.mjs https://hollyplay.chbrx.com
```

Le dernier contrôle compare les modules publics au dernier build local et vérifie que les API privées refusent les requêtes anonymes. Vérifier ensuite la connexion Google et une partie réelle. Supprimer le plan après application.

## Sauvegarde et retour arrière

Avant une migration, sauvegarder PostgreSQL et les profils Windows de manière cohérente. Tester la restauration dans une base isolée et vérifier les identifiants, les rôles et les correspondances des profils. En cas de régression applicative avec un schéma compatible, remettre les digests précédents puis refaire le plan et le déploiement. Conserver les objets du registre nécessaires au retour arrière.

La bascule SQLite vers PostgreSQL a été effectuée le 14 décembre 2026. Les anciens volumes `hollygaming-users` et `hollygaming-ui-history` sont déconnectés et conservés pour récupération. L’importateur `apps/api/src/import.ts` est réservé à une copie hors ligne vers une base vide. Il exclut les connexions et la réservation. Ne jamais le rejouer sur le portail actif. Les anciennes copies ne contiennent pas les nouvelles écritures PostgreSQL.

## Agent d’approbation Windows

La racine Terraform `notification-secrets` crée le Secret `hollyplay-notifications` avec des entrées éphémères et des champs en écriture seule. Le script d’initialisation conserve les clés existantes. Sauvegarder le Secret via le dispositif de sauvegarde du cluster. Le remplacer invalide les abonnements et la clé de l’agent.

Exécuter `./scripts/Install-HollyPlayApproval.ps1` dans le compte Windows personnel du propriétaire. La clé de décision est protégée par DPAPI pour cet utilisateur. L’agent démarre via `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, sans élévation. L’application interroge le portail en HTTPS sortant. Aucun port entrant supplémentaire n’est ouvert. Pour vérifier l’activité, lancer `HollyPlayApproval.exe --probe` dans `%LOCALAPPDATA%\HollyPlay\Approval`. Le code 0 indique une session active, le code 2 une absence.

Le portail utilise une seule réplique de l’API. Une demande attend au maximum 32 secondes côté serveur sans retenir le verrou de la place. Toute réponse tardive ou réutilisée est rejetée. L’état de présence est conservé en mémoire. Après perte de contact avec un agent récemment actif, la dernière activité reste protégée cinq minutes. Après redémarrage de l’API, les demandes invitées nécessitant une décision restent bloquées jusqu’au premier signal authentifié de l’agent ou pendant cinq minutes au maximum. Au-delà de cette période sans signal, le propriétaire est considéré absent. Les décisions antérieures sont invalidées. Contrôler l’indicateur de connexion dans Administration. L’approbation de lancement complète les contrôles d’accès permanents des comptes et des jeux.
