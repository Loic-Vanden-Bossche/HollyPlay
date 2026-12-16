# HollyPlay et bureau de jeu Windows

[HollyPlay](https://hollyplay.chbrx.com) affiche les jeux approuvés dès la connexion, même quand le PC de jeu est éteint. Cliquer sur une jaquette ou sur **Jouer** réveille le PC si nécessaire, ouvre la session Windows, vérifie le titre dans le catalogue Sunshine et lance directement le jeu. Les identifiants Sunshine sont résolus à chaque lancement. Le bouton en forme de lune **Jouer avec Moonlight** prépare la session pour ouvrir le bureau de jeu dans le client natif.

Les jeux installés apparaissent toujours en premier dans la bibliothèque, les favoris, les jeux récents et la recherche. Le tri par dernière partie s’applique séparément dans chaque groupe. Les jeux non installés sont grisés et restent accessibles dans la recherche et les favoris. Les sélectionner ne réveille pas le PC. Seuls les jeux installés avec un lanceur approuvé sont jouables. Les favoris restent propres au compte dans ce navigateur. Les écrans de connexion Steam, de choix de profil et les demandes de permission du navigateur peuvent nécessiter une intervention.

Les utilisateurs approuvés voient le même catalogue. À la première connexion, la bibliothèque suit l’ordre des dernières parties du propriétaire, y compris les dates importées de Steam. Les autres comptes reçoivent uniquement le classement. Dès qu’un joueur lance des jeux, ses propres parties passent en tête de chaque groupe, de la plus récente à la plus ancienne. L’onglet **Récents**, les dates et le compteur restent personnels.

Le serveur vérifie la fenêtre du jeu avant d’enregistrer une partie. Dans le bureau Windows ouvert par l’administrateur depuis le portail, le relais identifie également les jeux du catalogue lancés à la main. Le client Moonlight natif ne fournit pas d’identité Google. Les favoris sont propres au compte dans le navigateur. Les jeux installés dont le stockage privé reste à qualifier sont réservés au propriétaire.

## Demandes de jeu et notifications

Pour installer HollyPlay, ouvrir **Mon compte → Installer HollyPlay**. Sur iPhone ou iPad, utiliser **Partager → Sur l’écran d’accueil**, puis ouvrir l’app installée. Sur chaque appareil de confiance, ouvrir **Administration → Activer les notifications** avec le compte propriétaire. Le navigateur demande l’autorisation. Le nom du joueur et le titre du jeu peuvent apparaître sur l’écran verrouillé. Le même bouton permet de désactiver les notifications. La déconnexion explicite révoque les abonnements associés à cette connexion.

Le serveur envoie une notification à chaque demande autorisée d’un autre joueur, même quand le PC est éteint. Les doubles clics pour le même jeu sont filtrés pendant dix secondes. Toucher la notification ouvre l’administration. Seule la fenêtre de la session Windows personnelle permet d’autoriser une demande.

Si la session locale est déverrouillée et a reçu une entrée depuis moins de cinq minutes, choisir **Autoriser** ou **Refuser** dans les 30 secondes. Fermer la fenêtre, verrouiller le PC pendant la demande ou laisser le délai expirer entraîne un refus. Le joueur doit alors refaire une demande. Si le propriétaire est absent, la procédure de lancement habituelle continue, avec réveil du PC si nécessaire. Les lancements du propriétaire ne déclenchent aucune demande.

## Langue du portail

HollyPlay lit la langue principale du navigateur à chaque chargement. Les variantes de français utilisent le français. Toutes les autres langues utilisent l’anglais. La langue du jeu et celle de Windows restent indépendantes.

Les libellés anglais servent de clés à `apps/web/src/locale.ts`. Les fiches de `apps/worker/catalog-fr.json` utilisent les identifiants du catalogue. Les noms traduits servent à l’affichage et à la recherche. Sunshine reçoit toujours le titre d’origine. Pour ajouter un jeu, renseigner `fr.summary` et, si IGDB ne fournit aucun résumé, `en.summary`.

L’export de la bibliothèque exécute `scripts/Export-HollyPlayTranslations.ps1` pour retrouver les variantes Steam des jaquettes, bannières et logos. En l’absence de variante, le portail utilise l’illustration commune ou une composition avec un titre traduit (`caption` et `textLogo`). L’option `originalCover` privilégie la jaquette de la bibliothèque si l’image SteamGridDB contient du texte dans une autre langue.

| Action | DualSense | Xbox |
|---|---|---|
| Parcourir, saisir au clavier virtuel | Croix directionnelle ou stick gauche | Croix directionnelle ou stick gauche |
| Valider ou lancer | ✕ | A |
| Revenir ou annuler | ◯ | B |
| Favori | □ | X |
| Rechercher | △ | Y |
| Changer de collection | L1 / R1 | LB / RB |
| Paramètres dans la bibliothèque | PS ou Options | Xbox ou Menu |
| Ouvrir ou fermer les options en jeu | PS ou Création + Options | Xbox ou Vue + Menu |
| Revenir à la bibliothèque depuis le flux | L1 + R1 + Options pendant 1 s | LB + RB + Menu pendant 1 s |

Le Deployment `hollygaming-ui` sert les pages et le thème. Il reçoit aussi les commandes d’ouverture et de fermeture du portail. L’Ingress dirige toute l’application vers ce déploiement. Seul le serveur utilise le compte technique de la passerelle Moonlight.

## Accès et administration

Dans **Avatar → Mon compte**, chaque joueur retrouve son profil, ses favoris, ses jeux récents et ses réglages de diffusion. **Déconnecter les autres navigateurs** conserve la connexion en cours et interrompt les autres flux web du même compte. Le nom et la photo se mettent à jour à chaque connexion Google. Les comptes existants doivent se déconnecter puis se reconnecter une fois. Si la photo est absente ou inaccessible, HollyPlay affiche les initiales.

À la manette, la croix directionnelle ou le stick gauche déplace le focus. Valider avec **✕ / A** et revenir avec **○ / B**. Le propriétaire peut passer de **Mon compte** à **Administration** avec **L1 / R1** ou **LB / RB**.

Lorsqu’un flux web est actif, le propriétaire peut ouvrir **En direct** en bas de la bibliothèque avec **↓** depuis les jaquettes puis **✕ / A**. Dans **Administration → PC de jeu**, la carte affiche le joueur, son adresse Google, le jeu et l’heure de connexion dans le fuseau du navigateur. Elle s’actualise toutes les cinq secondes. Une connexion Moonlight native ne fournit pas d’identité Google.

- **Lancement en cours** indique une préparation ou un réveil du PC. Le navigateur confirme sa présence toutes les 15 secondes. En l’absence de confirmation, le verrou de lancement expire après une minute. La préparation est limitée à cinq minutes.
- **Session en attente** indique que Windows est ouvert sans joueur connecté. Le même compte peut reprendre depuis un autre navigateur si le profil Windows correspond. La fermeture automatique intervient après dix minutes sans client. Quitter le jeu seul laisse Windows ouvert.
- **Fermer la session de jeu** reste disponible pour l’administrateur même sans flux ou après expiration de la réservation. Quand un autre profil bloque le lancement, la boîte de dialogue propose aussi cette action. Sauvegarder avant de confirmer. Si le joueur ou la connexion a changé, actualiser la carte avant de réessayer.
- Si Windows est déjà fermé, **Annuler le lancement** libère une préparation en cours. Une ancienne réservation sans lancement actif ne bloque plus le prochain joueur.

1. Un joueur se connecte avec Google. Sa première connexion crée une demande. L’attente ne donne accès ni au catalogue, ni aux commandes, ni au flux.
2. Le propriétaire ouvre **Avatar → Administration**. Il peut approuver ou bloquer une adresse. Le blocage révoque toutes ses sessions web et interrompt le flux éventuel.
3. Quand un joueur est connecté en web, choisir **Observer en lecture seule**. Le joueur voit un indicateur. L’observateur reçoit uniquement la vidéo du flux déjà ouvert. **Prendre la main** déconnecte le joueur après confirmation. **Afficher le bureau** réduit les fenêtres du compte Windows de jeu.
4. Si le PC est libre, choisir **Bureau de jeu Windows** puis **Afficher le bureau**. Pour libérer immédiatement la place après avoir sauvegardé, fermer la session Windows. Quitter simplement le flux permet une reprise pendant la période d’inactivité.

Le service d’accès valide la signature, l’émetteur, l’audience, l’échéance, le nonce et l’adresse vérifiée du [jeton Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token). Le rôle propriétaire est lié à une adresse Gmail configurée puis à son identifiant Google stable. La base PostgreSQL `hollyplay-postgres` conserve les comptes, les décisions, l’historique par compte et la correspondance des profils. En conserver une sauvegarde cohérente avec les répertoires de sauvegardes. Une seule réplique de l’interface utilise cette base et distribue le flux.

**Bureau protégé et UAC.** Le rôle administrateur HollyPlay autorise le contrôle du bureau de jeu. Le compte Windows isolé reste standard. Quand le relais ne peut plus accéder au bureau d’entrée normal, par exemple lors d’une invite UAC, la passerelle suspend le flux et les commandes. Le lecteur masque la dernière image. Après le retour au bureau normal, la passerelle demande une image clé et le lecteur attend de nouvelles images. Si la vidéo ne reprend pas au bout de sept secondes, le lecteur peut tenter une reconnexion automatique du bureau de l’administrateur, au maximum une fois par minute. La reprise automatique de connexion ne s’applique ni à l’observation ni à la prise en main d’une partie.

Une invite UAC doit être traitée sur le bureau sécurisé de la session concernée ou expirer. Ne jamais saisir de mot de passe Windows dans le portail. Pour une installation nécessitant des droits administrateur, effectuer la maintenance localement avec le compte propriétaire, hors partie. Une invite UAC dans la session isolée ne s’affiche pas automatiquement sur le bureau personnel. [Fonctionnement de l’UAC](https://learn.microsoft.com/fr-fr/windows/security/identity-protection/user-account-control/how-user-account-control-works)

**Limites.** Le contrôle de premier plan et le blocage des raccourcis ne constituent pas une isolation Windows entre invités. Approuver uniquement des personnes de confiance. La prise en main web couvre la session isolée, sans élévation de privilèges. Le natif ne traverse pas le verrou web. Ne pas s’y connecter pendant une partie invitée.

Les données locales LarpCity des invités se trouvent sous `%LOCALAPPDATA%/HollyGaming/Players/<profil>/LarpCity` dans le compte de jeu. Le profil propriétaire utilise la [synchronisation locale de LarpCity](larpcity.md). Les identifiants aléatoires sont attribués par le serveur. Les trois jeux en ligne partagés sont Counter-Strike 2, HELLDIVERS 2 et Destiny 2. Le portail demande une confirmation avant lancement. Pour un autre jeu, qualifier le stockage des sauvegardes et la synchronisation [Steam Cloud](https://partner.steamgames.com/doc/features/cloud) avant d’étendre la politique de `apps/api/src/server.ts`.

## Session Windows à la demande

Dans le flux, déplacer le pointeur en bas au centre de l’écran, puis cliquer sur **Options**. Si le jeu capture le pointeur, appuyer sur **Échap** pour le libérer. **F2** ouvre ou ferme aussi le volet. Si le système intercepte le bouton PS ou Xbox, utiliser la combinaison de la manette indiquée ci-dessus.

Dans **GTA VI – LarpCity** sur le web, le curseur local disparaît dès que tu utilises la manette ou après 1,5 seconde sans mouvement de souris. Déplace la souris pour le retrouver. Le volet **Options**, le clavier virtuel et le bureau d’administration conservent leur pointeur.

Le volet s’ouvre en bas. **L1 / R1** ou **LB / RB** changent d’onglet, **haut / bas** parcourent les réglages et **gauche / droite** ajustent les valeurs. **Session** permet de régler le volume, d’afficher les statistiques, de passer en plein écran ou de revenir à la bibliothèque. **Image** conserve les préférences dans le navigateur et propose de reconnecter le flux pour les appliquer. **Commandes** regroupe la souris, le tactile, le clavier et l’inversion des boutons. **DualSense** propose les deux relais, USB et Bluetooth. Le navigateur peut demander un clic pour le plein écran ou la première autorisation WebHID.

**Image → Reconnecter le flux** conserve la partie ouverte. HollyPlay attend que la passerelle et le PC libèrent la connexion précédente avant de relancer le lecteur. Si le jeu est visible sur le PC mais que la vidéo ne démarre pas dans les 12 secondes, le navigateur réessaie une fois avec les mêmes réglages. En cas de nouvel échec, **Essayer en 720p** demande un flux temporaire à 60 images/s et 6 Mbit/s, en privilégiant H.264. Les préférences sont conservées. Pour les réappliquer, choisir à nouveau **Reconnecter le flux**.

**Bibliothèque** laisse le jeu ouvert. Choisir la même jaquette pour reprendre. **Quitter le jeu** est disponible à côté de **Reprendre** et dans **Options → Session**. Après confirmation, le relais demande au jeu de se fermer, puis force la fermeture de cette même instance après cinq secondes si nécessaire. Sauvegarder au préalable. **Fermer la session Windows** arrête tous les jeux du compte dédié et déconnecte ce compte.

### Détection de la fenêtre

Le chargement plein écran couvre le réveil, la connexion et le démarrage du jeu. Le relais interactif de la session dédiée vérifie le processus au premier plan et les dimensions de sa fenêtre. Le navigateur attend une fenêtre stable et de nouvelles images vidéo décodées avant d’afficher le flux. Si Steam réclame une connexion ou une mise à jour, intervenir sur le PC hôte. Un retour à la bibliothèque reste possible. Ce masquage côté navigateur est une fonction d’affichage. La source vidéo de Sunshine reste le bureau de la session isolée.

Les routes authentifiées `POST /api/game-window` et `POST /api/game-window/quit` utilisent le relais interactif sur le port 48144. Les chemins admissibles sont définis dans `services/dualsense/GameWindow.cs` et résolus depuis le catalogue approuvé. Vérifier ce fichier lors de l’ajout d’un jeu ou d’un changement de binaire. Les installations du portail avec lancement direct nécessitent ce relais, même si les joueurs utilisent une autre manette.

Pour mettre à jour le relais installé, publier le projet `services/dualsense/HollyGaming.DualSense.csproj` avec le SDK .NET 10 pour `win-x64` et la référence `HidMaestroDll`. En dehors d’une partie, lancer `apps/infrastructure/scripts/Update-HollyPlayGameRelay.ps1` dans PowerShell 7 administrateur avec `-PublishedDirectory` et `-ExpectedHash` (SHA-256 de la DLL publiée). Le script sauvegarde la DLL existante et vérifie le relais si la session est ouverte.

La session se ferme automatiquement après 10 minutes sans joueur connecté, même si le portail est fermé. Le relais surveille les connexions Moonlight et WebRTC. Une reconnexion annule le délai, qui repart de zéro quand le dernier joueur quitte.

Le service `OpenStreamMS` est en démarrage automatique différé. Dans OpenStreamMS, laisser **Session activée** décochée pour **HollyGaming POC** afin que le compte de jeu reste déconnecté au démarrage de Windows.

Pour redéployer le relais de session, publier `services/session-control/HollyGaming.SessionControl.csproj` pour `win-x64` avec le SDK .NET 10 et l’option `--self-contained`. Exécuter `scripts/Install-SessionControl.ps1` dans PowerShell 7 administrateur avec l’identifiant de la session isolée et les identifiants locaux d’OpenStreamMS. Le relais utilise un compte de service Windows et conserve sa configuration dans un fichier accessible à ce compte et aux administrateurs.

Lors d’une installation neuve, `scripts/Install-HollyPlayRelays.ps1` à la racine du dépôt crée le Secret Kubernetes `hollygaming-session-control` dans l’espace de noms `hollygaming`. Sa valeur `key` est la même clé aléatoire de 32 octets encodée en hexadécimal que celle passée à l’installateur. Activer le routage avec `-var 'session_control_enabled=true'` dans Terraform. Le portail vérifie la connexion du joueur avant de transmettre les commandes au relais sur le port TCP 48146.

## Wake-on-LAN

Configurer l’adresse Ethernet du PC et le nœud Kubernetes situé sur le même LAN dans les variables du déploiement. Par exemple, dans un fichier local `apps/infrastructure/hollyplay.auto.tfvars.json`, conserver les paramètres du déploiement HTTPS et ajouter ces valeurs en remplaçant le MAC d’exemple.

```json
{
  "gaming_host_cidr": "192.168.8.193/32",
  "publish_https": true,
  "session_control_enabled": true,
  "dualsense_enabled": true,
  "admin_hostname": "admin.hollyplay.chbrx.com",
  "wake_on_lan": {
    "node": "serveur-loic",
    "address": "10.0.0.147",
    "lan_address": "192.168.8.58",
    "subnet": "192.168.8.0/24",
    "mac": "02:00:00:00:00:01"
  }
}
```

Le relais Kubernetes écoute uniquement sur l’adresse interne `cilium_host` du nœud. Il utilise l’interface LAN de ce même nœud pour envoyer le paquet magique à l’adresse de diffusion sur UDP 9. L’API du portail exige une connexion et le relais contrôle l’origine et la clé interne avant l’envoi. Le serveur reste joignable quand Windows est éteint. La Bbox et le GL-MT3000 gardent leurs redirections Moonlight actuelles. La session Windows se ferme toujours après dix minutes sans joueur. Le réveil suppose que la carte Ethernet reste alimentée et accepte Wake-on-LAN dans l’état d’arrêt utilisé.

## Moonlight natif depuis l’extérieur

1. Se connecter au portail et cliquer sur **Jouer avec Moonlight**. Attendre **PC prêt**.
2. Dans l’application Moonlight, choisir **Ajouter un PC** et saisir `hollyplay.chbrx.com`. Le client se connecte directement à Sunshine, sans Tailscale.
3. Au premier accès sur chaque appareil, valider le PIN affiché par Moonlight sur [admin.hollyplay.chbrx.com](https://admin.hollyplay.chbrx.com) ou dans OpenStreamMS sur le PC hôte. Puis choisir **Desktop**.

La Bbox transfère TCP `47984, 47989, 48010` et UDP `47998–48000, 48002, 48010` à l’adresse WAN du GL‑MT3000 (`192.168.1.186`). Le GL‑MT3000 transfère ces mêmes ports vers le PC de jeu, dont le bail DHCP réserve `192.168.8.193`. Sa DMZ reste en priorité **Lowest**, ce qui laisse les redirections Moonlight prendre le dessus et conserve le nœud Kubernetes (`192.168.8.58`) comme destination par défaut. [Documentation GL.iNet](https://docs.gl-inet.com/router/en/4/interface_guide/port_forwarding/#dmz) · [Guide Moonlight](https://github.com/moonlight-stream/moonlight-docs/wiki/Setup-Guide#manual-port-forwarding-advanced)

Pour réappliquer la configuration sur l’hôte, exécuter `apps/infrastructure/scripts/Set-PublicMoonlight.ps1 -SessionId <ID-de-session> -ListenAddress 192.168.8.193` dans PowerShell 7 administrateur. Redémarrer la session Windows de jeu, puis relancer la même commande avec `-EnableFirewall`. Sunshine exige le chiffrement des flux WAN et réserve son administration au PC hôte. OpenStreamMS reste accessible en local sur le port TCP `5000`. [Configuration Sunshine](https://docs.lizardbyte.dev/projects/sunshine/v2026.319.132152/md_docs_2configuration.html#wan_encryption_mode)

L’adresse [admin.hollyplay.chbrx.com](https://admin.hollyplay.chbrx.com) ouvre le panneau Google du propriétaire. **Appairer un appareil Moonlight** exige la session Windows du propriétaire ouverte sans joueur connecté. Les appareils déjà appairés peuvent se connecter à Sunshine directement. Ne valider que ses appareils de confiance et révoquer dans OpenStreamMS tout appareil perdu. L’approbation Google concerne le web.

Sunshine publie **Desktop** sans commande de démarrage. Le bureau est celui du compte Windows de jeu isolé. Le portail réserve son accès au propriétaire. Moonlight natif repose sur les appareils appairés, qui doivent tous être de confiance. Le raccourci Moonlight local cible directement Desktop.

## Mettre à jour le catalogue

1. Depuis `apps/infrastructure`, fournir les identifiants Steam approuvés à `scripts/new-installed-steam-catalog.ps1` avec `-IncludeAppId`, `-OutputPath` et `-InventoryPath`. Ce dernier paramètre produit l’inventaire JSON partagé.
2. Exécuter `scripts/Install-HollyPlayGameHost.ps1 -InventoryPath <inventaire.json> -OutputPath ../../.local/game-host/sunshine.json` en administrateur. Pour régénérer uniquement le catalogue d’une installation existante, utiliser `scripts/New-HollyPlayCatalogue.ps1 -OutputPath ../../.local/game-host/sunshine.json`.
3. Exécuter `scripts/publish-openstream-catalog.ps1` avec le catalogue généré, le chemin de sauvegarde et les identifiants locaux OpenStreamMS. L’option `-RefreshWebRtc` redémarre la diffusion et exige une session sans joueur connecté.
4. Depuis la racine du dépôt, exporter le catalogue approuvé et les images avant le plan Terraform. Utiliser le même fichier JSON que pour Sunshine. Le dossier des visuels LarpCity contient les fichiers `hg-larpcity-{cover,hero}.jpg` et `hg-larpcity-logo.png`.

```powershell
pwsh -NoProfile -File apps/infrastructure/scripts/Export-HollyPlayLibrary.ps1 `
  -SunshineCataloguePath .local/game-host/sunshine.json `
  -LarpArtworkDirectory .local/game-host/artwork
corepack yarn build
terraform -chdir=apps/infrastructure plan -out=../../.local/library.tfplan
terraform -chdir=apps/infrastructure apply ../../.local/library.tfplan
```

L’export utilise Python 3 et les caches Steam locaux. Par défaut, il sélectionne le profil dont `localconfig.vdf` est le plus récent. Pour épingler le profil, fournir `-SteamAccountId` avec le numéro du dossier dans `userdata`. Les jeux masqués sont exclus. Le cache partagé de la machine est croisé avec l’historique et les métadonnées du profil. Cette approximation peut omettre des achats jamais chargés dans Steam ou inclure d’anciens accès. Pour utiliser un inventaire explicite, fournir `-OwnedGamesJson` avec la réponse [GetOwnedGames](https://partner.steamgames.com/doc/webapi/IPlayerService) incluant les noms. Le paramètre `-LarpLastPlayed` accepte la date Unix du dernier lancement de LarpCity.

Le dossier généré `.local/library` reste local. Kubernetes reçoit le manifeste et les visuels regroupés dans des ConfigMaps. L’accès à `/api/library.json` et `/api/art/` exige une connexion. Le fond de la page de connexion est public. Relancer l’export puis Terraform après un achat, une installation ou une désinstallation. Vérifier avec `corepack yarn check` et `corepack yarn test:postgres`.

### Fiches de jeu et illustrations

Le bouton ⓘ et la touche **I** ouvrent la fiche du jeu. À la manette, remonter vers les actions, choisir ⓘ, puis valider. Les flèches haut et bas parcourent une description longue. Le résumé conserve la langue fournie par IGDB. Les crédits indiquent les sources et les artistes.

Le déploiement `hollygaming-catalog` importe le catalogue dans PostgreSQL et publie les métadonnées et illustrations sur un volume persistant. PostgreSQL écoute uniquement sur un socket Unix dans le pod. Le portail monte le cache en lecture seule. La bibliothèque et les images restent accessibles aux joueurs authentifiés pendant une indisponibilité des fournisseurs. L’historique de jeu par compte réside dans [PostgreSQL côté portail](monorepo.md).

Le service recherche les jeux Steam par AppID. Les autres titres utilisent un identifiant explicite ou une seule correspondance exacte du nom normalisé. Les résultats restent en cache sept jours. Le service vérifie les entrées à actualiser toutes les heures et détecte les changements de clés. Les visuels locaux restent disponibles en cas d’absence de correspondance. LarpCity conserve ses images personnalisées.

Pour ajouter une fiche manuelle, fournir à l’export `-CustomGamesJson .local/custom-games.json`. Le fichier contient un tableau comme celui-ci.

```json
[
  {
    "id": "customexample",
    "title": "Mon jeu",
    "executable": "D:\\Jeux\\MonJeu\\jeu.exe",
    "lookupTitle": "Titre original"
  }
]
```

Les champs facultatifs `igdbId` et `steamGridId` permettent de fixer une correspondance. Le chemin de l’exécutable sert uniquement à contrôler sa présence sur le PC. Il ne quitte pas la machine. Une fiche ajoutée de cette manière reste non jouable tant que le jeu ne dispose pas d’un lanceur approuvé dans Sunshine et d’une prise en charge par le relais Windows.

### Clés IGDB et SteamGridDB

Le module Terraform indépendant `apps/infrastructure/catalog-secrets` gère le Secret Kubernetes `hollygaming-catalog-keys`. L’application et les déploiements courants fonctionnent sans fichier `.env`. Pour créer ou remplacer les trois valeurs ensemble, lancer la fenêtre Windows depuis la racine du dépôt.

```powershell
pwsh -STA -NoProfile -File apps/infrastructure/scripts/Set-HollyPlayProviders.ps1
```

Utiliser l’identifiant et le secret d’une application confidentielle [Twitch](https://dev.twitch.tv/console/apps) pour [IGDB](https://api-docs.igdb.com/) et la [clé SteamGridDB](https://www.steamgriddb.com/profile/preferences/api). La fenêtre transmet les valeurs au processus Terraform par une variable éphémère marquée sensible. L’attribut en écriture seule `data_wo` évite de les enregistrer dans les plans et l’état. Le numéro de révision pilote les rotations. Ne pas activer les traces Terraform pendant cette opération. Préserver l’état de ce module pour les rotations ultérieures. En cas de perte du Secret, les clés doivent être saisies de nouveau.

Pour contrôler la synchronisation sans lire les clés, exécuter les commandes suivantes.

```powershell
kubectl -n hollygaming logs deployment/hollygaming-catalog -c enrichment --tail=15
kubectl -n hollygaming exec deployment/hollygaming-catalog -c postgres -- psql -U catalog -d hollyplay -c "SELECT provider,count(*) FROM metadata WHERE data <> '{}' GROUP BY provider"
```

### EA app et It Takes Two

**It Takes Two** utilise l’installation EA complète déjà présente sur le PC. Tous les joueurs approuvés peuvent le lancer après avoir accepté la progression commune. L’identité EA, les sauvegardes et les modifications sont partagées. Seul l’administrateur peut ouvrir le bureau de jeu pour se connecter à EA ou valider une mise à jour.

1. Quitter EA sur le bureau personnel, y compris dans la zone de notification. Une mise à jour peut le relancer sur ce bureau. Laisser le service EA en fonctionnement.
2. Depuis **Administration → Bureau de jeu Windows → Afficher le bureau**, se connecter une fois à EA dans le compte Windows de jeu. Fermer le flux d’administration avant de lancer une partie depuis la bibliothèque.
3. Sélectionner **It Takes Two** puis **Jouer sur le compte partagé**. Le lecteur attend que la fenêtre du jeu soit au premier plan. Si le jeu reste masqué, vérifier la connexion EA et les mises à jour depuis le bureau d’administration.

Pour actualiser une installation existante, exécuter `apps/infrastructure/scripts/Install-HollyPlayEA.ps1` avec PowerShell 7 administrateur, hors partie. Redémarrer la session de jeu pour recharger l’inventaire. Régénérer et publier les catalogues Sunshine et web comme indiqué plus haut. La première installation nécessite la version du relais Windows qui lit `ea-games.json`.

`Get-HollyPlayEAGames.ps1` vérifie le chemin enregistré par Windows, l’identifiant de contenu EA et le lanceur complet dans le manifeste local. La version d’essai est exclue. Les chemins restent dans le dossier protégé GameHost. Chaque nouveau titre nécessite une entrée approuvée dans ce script et une décision explicite sur le partage de la progression dans `apps/api/src/server.ts`. Un titre sans règle de partage reste réservé à l’administrateur.

### GTA VI - LarpCity

Pour ajouter ou mettre à jour **GTA VI - LarpCity**, passer `-LarpRuntimeDirectory` avec le chemin du dossier LarpCity existant et `-LarpGameExecutable` avec le chemin de `game_scarlett_master.exe` à `Install-HollyPlayGameHost.ps1`. Le script installe les composants du runtime dont la session distante a besoin et réutilise le dossier du jeu. L’entrée reste dans le catalogue lors des mises à jour suivantes.

Le compte de jeu utilise ses propres dossiers `%LOCALAPPDATA%/HollyGaming/LarpCity/{cache,data,logs}`. Le profil démarre en 1080p SDR avec FSR et une cible de 60 images par seconde. LarpCity peut compiler les shaders au premier démarrage de ce profil. [Options LarpCity](https://github.com/larpcity/larp/blob/v1.3.0/docs/environment-variables.md)



### DualSense dans le navigateur

Le client web rétablit par défaut les positions standard des boutons de façade. Si un navigateur a déjà enregistré ses réglages et que les boutons restent inversés, activer **Inverser A et B** et **Inverser X et Y** sous **Contrôleur** dans les [réglages du streaming](https://hollyplay.chbrx.com/moonlight.html), puis rouvrir le flux. [Mappage des manettes dans le navigateur](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/mapping)

Sur l’ordinateur du joueur, associer la DualSense standard en Bluetooth et ouvrir HollyPlay dans Chrome ou Edge. Dans **Options → DualSense**, choisir **Connecter Bluetooth** et autoriser la manette une première fois. **Reconnexion automatique Bluetooth** réutilise cette autorisation quand le flux est rechargé ou que la manette se reconnecte. Si les deux transports sont autorisés et disponibles, la reconnexion automatique privilégie l’USB. La fermeture du volet laisse le relais actif.

Le relais Bluetooth transmet les vibrations classiques, les effets de gâchettes et les deux canaux de `PadHaptics` du jeu. Le signal haptique est converti au format Bluetooth expérimental à 3 kHz et prend la priorité sur les vibrations classiques pendant sa lecture. Quand le navigateur fournit les rapports HID complets, le relais les transmet aussi au jeu. Les commandes standard passent toujours par Moonlight. [Accès à la manette via WebHID](https://developer.chrome.com/docs/capabilities/hid) · [Format haptique Bluetooth](https://github.com/Jellybit/DualSense-Haptic-Designer#connecting-the-controller)

Dans **Options → DualSense**, choisir **Connecter USB** pour autoriser la manette une première fois dans Chrome ou Edge. Au rechargement du flux, une DualSense USB déjà autorisée se reconnecte automatiquement dès que la session de jeu est ouverte. Si plusieurs manettes autorisées sont branchées, sélectionner celle à utiliser. Le relais attend les commandes de la manette physique avant de créer sa DualSense virtuelle et se déconnecte si les commandes USB cessent. La [page USB](https://hollyplay.chbrx.com/dualsense.html) reste accessible depuis un autre client de streaming.

Le relais est disponible sur le bureau de jeu et dans les jeux lancés directement. Les jeux compatibles produisent leurs propres effets de gâchettes et retours haptiques. Moonlight conserve les commandes standard et les vibrations des jeux XInput. Si un jeu reçoit les commandes deux fois, **Déconnecter la DualSense** laisse uniquement la manette Moonlight active et désactive la **Reconnexion automatique** dans ce navigateur. [Compatibilité DualSense sur PC](https://www.playstation.com/fr-fr/support/hardware/pair-dualsense-controller-bluetooth/)

Pour déployer le relais, extraire `HIDMaestro.Core.dll` de la version 2.4.2 officielle. L’archive x64 a pour empreinte SHA-256 `3ad70c8e93a8984eb340faab3cbc72549432971cb8677b9c5eae5faa51a15f36`. Depuis la racine du dépôt, publier l’exécutable avec le SDK .NET 10, puis exécuter l’installation dans PowerShell 7 administrateur sur le PC hôte. [HIDMaestro 2.4.2](https://github.com/hifihedgehog/HIDMaestro/releases/tag/v2.4.2)

```powershell
dotnet publish services/dualsense/HollyGaming.DualSense.csproj -c Release -r win-x64 --self-contained `
  -p:HidMaestroDll=C:/path/to/HIDMaestro.Core.dll -o .local/dualsense/publish

./apps/infrastructure/scripts/Install-DualSenseRelay.ps1 -PublishedDirectory .local/dualsense/publish `
  -ListenAddress 192.168.8.193 -GatewayAddress 192.168.8.58 -Portal 'https://hollyplay.chbrx.com' `
  -GameAccount $gameAccount
```

Le pilote USB virtuel et sa tâche système créent la manette. Une seconde tâche démarre le relais à l’ouverture de la session Windows du compte de jeu. Le processus système reçoit les entrées via un canal local Windows limité à ce compte. Le pare-feu autorise le port TCP 48144 depuis le nœud Kubernetes et le portail vérifie la connexion du joueur avant de relayer le WebSocket. Ajouter `-var 'dualsense_enabled=true'` aux plans Terraform destinés à ce déploiement.

Pour mettre à jour le relais interactif, exécuter `scripts/Install-DualSenseSessionRelay.ps1 -GameAccount <compte-osms>` en administrateur, hors partie.

## Déployer sur le cluster

Pour une première installation, utiliser le [parcours de reconstruction complet](reconstruction.md), qui crée le compte de passerelle et les certificats initiaux avant les étapes ci-dessous.

Configurer un client Google Web avec l’origine exacte du portail, puis utiliser `scripts/Set-HollyPlayAccess.ps1 -GoogleJson <chemin> -Owner <adresse-Gmail>` depuis le dossier infrastructure. Le script importe le compte technique DPAPI déjà provisionné localement, utilise Terraform dans `access-secrets/` et écrit les paramètres publics dans `access.auto.tfvars.json`. Le secret OAuth du fichier Google reste hors du cluster. Pour une rotation, incrémenter `-Revision` et redémarrer le déploiement UI hors partie. Le déploiement nécessite les relais Windows avec profils et bureau, le Secret de session, le cache du catalogue et la [base PostgreSQL du portail](monorepo.md). Installer les deux builds Windows avec `scripts/Update-GameDesktop.ps1` après installation initiale des services. Pour les tests locaux, lancer `corepack yarn check` depuis la racine.

### Initialisation de la passerelle

Depuis la racine du dépôt, initialiser Terraform et examiner le plan privé. Configurer le pare-feu du PC par `scripts/allow-gateway-gamestream.ps1 -GatewayAddress 192.168.8.58` avec PowerShell 7 administrateur. Adapter les deux adresses si le PC ou le nœud change d’adresse sur le LAN.

```powershell
terraform -chdir=apps/infrastructure init
# Préparer les images et la base selon docs/monorepo.md avant le premier plan.
terraform -chdir=apps/infrastructure plan -var 'gaming_host_cidr=192.168.8.193/32' -out gateway-bootstrap.tfplan
terraform -chdir=apps/infrastructure apply gateway-bootstrap.tfplan
kubectl -n hollygaming port-forward svc/hollygaming 18770:8080 --address 127.0.0.1
```

Dans un autre terminal, initialiser l’administrateur et le joueur, puis appairer la passerelle. Les variables de l’exemple sont des objets `PSCredential`. Pour répéter l’opération, réutiliser les identifiants du déploiement. Sous Windows, `Export-Clixml` permet de les conserver chiffrés pour le compte courant.

```powershell
./apps/infrastructure/scripts/initialize-browser-gateway.ps1 `
  -Gateway http://127.0.0.1:18770 -GamingHost 192.168.8.193 -GatewayLanAddress 192.168.8.58 `
  -AdminCredential $admin -PlayerCredential $player -OpenStreamCredential $openStream

terraform -chdir=apps/infrastructure plan -var 'gaming_host_cidr=192.168.8.193/32' -var 'publish_https=true' -out gateway-public.tfplan
terraform -chdir=apps/infrastructure apply gateway-public.tfplan
kubectl -n hollygaming wait --for=condition=Ready certificate/hollygaming-tls --timeout=180s
```

Garder `publish_https=true` dans les plans suivants, ainsi que l’option `admin_hostname=admin.hollyplay.chbrx.com` si la page d’appairage est déployée. Le déploiement public désactive la création du premier administrateur. Pour une restauration, conserver ensemble une sauvegarde protégée de l’état Terraform et une du volume `hollygaming-gateway-data`. Le volume contient l’appairage Sunshine.

## Vérifier l’accès

Avec Chrome et le module Node `playwright` disponibles, exécuter `node tests/e2e/library.cjs` depuis la racine. Le test intercepte toutes les requêtes. Il simule une manette, le réveil, le démarrage Windows, la reprise et la préparation de Moonlight natif. Il vérifie qu’aucune consultation de la bibliothèque ne réveille le PC.

Vérifier que HTTPS répond, qu’un accès anonyme à `/api/hosts` reçoit le statut 401, que le compte joueur voit le catalogue et qu’un titre produit de la vidéo et de l’audio. À chaque connexion du lecteur web, HollyPlay estime la résolution, la fréquence et le débit cible (20 Mbit/s maximum) selon l’écran, les transferts récents et les indications du navigateur. Il privilégie un décodage fluide et économe, dans l’ordre AV1, HEVC puis H.264, selon les capacités du lecteur et les droits du compte. Le serveur peut sélectionner un autre codec compatible. Dans **Paramètres → Image**, le badge **Auto** accompagne chaque valeur calculée. En jeu, la ligne **Flux actuel** indique le codec négocié et la cible du flux. Les choix manuels sont propres au navigateur (`hollyplay.stream.preferences.v1`). Les changements vidéo s’appliquent à la prochaine connexion, les changements de commandes immédiatement. **Tout remettre en Auto** réinitialise ces deux onglets. Une coupure de la session Windows ou un changement d’adresse du PC interrompt le flux.

Le portail conserve WebSocket sur HTTPS. La passerelle Moonlight Web Stream 3.0.2 annonce l’adresse interne du conteneur dans sa réponse WebRTC, même avec une adresse publique configurée. Le test UDP a fonctionné sur le LAN avec l’adresse du nœud, puis le service UDP de test a été retiré après l’échec du test sur l’adresse publique. [Suivi du problème Moonlight Web Stream](https://github.com/MrCreativ3001/moonlight-web-stream/issues/202)

Après un redémarrage du PC, vérifier que le portail affiche le catalogue, puis qu’un clic sur une jaquette démarre Sunshine et affiche la vidéo du jeu. **Fermer la session de jeu** doit ensuite déconnecter le compte Windows dédié.

Le 11 décembre 2026, Chrome a affiché les 11 jeux et décodé le flux 1080p de Counter-Strike 2. Le processus du jeu a démarré dans la session Windows dédiée depuis l’installation Steam existante.



Le compte technique Moonlight reste interne. Communiquer aux joueurs uniquement le lien du portail.

## Raccourcis et perte de focus

Le relais interactif filtre les deux touches Windows, Alt+Tab, Alt+Échap, Alt+Espace, Alt+F4 et Ctrl+Échap (y compris Ctrl+Maj+Échap) sur le bureau du compte de jeu `osms-…`. Le filtre s’applique aussi à Moonlight natif quand le relais est actif. Il ne s’installe ni sur le compte personnel ni dans le processus SYSTEM. Sans relais actif, Moonlight natif ne dispose pas de cette protection.

Dans le navigateur, **F2** ouvre les options. **Plein écran** utilise la capture du clavier de Moonlight quand le navigateur l’autorise. Si le navigateur perd le focus en jeu, HollyPlay relâche les touches, neutralise les manettes et masque le flux. Le retour attend que la fenêtre du jeu soit au premier plan et que la vidéo progresse. Le système de l’appareil distant peut toujours intercepter un raccourci local.

Pour vérifier la politique de la DLL installée sans envoyer de frappes, lancer sous PowerShell 7.6 ou supérieur depuis la racine du dépôt.

```powershell
./apps/infrastructure/tests/GameShortcuts.ps1 -AssemblyPath "$env:ProgramFiles/HollyGaming/GameHost/DualSense/HollyGaming.DualSense.dll"
```

Le catalogue expose les applications approuvées. Le flux capture la session Windows standard dédiée, avec les permissions de ce compte. Le filtrage réduit les sorties accidentelles. Il ne constitue pas un mode kiosque sécurisé. Un jeu ou son lanceur peut encore ouvrir une autre fenêtre, et la vérification périodique du premier plan ne garantit pas la confidentialité de chaque image. Réserver l’accès aux joueurs de confiance.
