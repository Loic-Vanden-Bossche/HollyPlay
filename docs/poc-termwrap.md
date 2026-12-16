# POC TermWrap et OpenStreamMultiSeat

Le prototype exécute une seule partie sur le PC Windows 11 Famille, dans une session RDP séparée du bureau personnel. TermWrap 0.7 fournit le service RDP à OpenStreamMultiSeat 2.3.2, qui lance le Sunshine WebRTC livré avec sa release.

## Résultats du 11 décembre 2026

| Vérification | Résultat |
| --- | --- |
| TermWrap | La DLL x64 installée, version `34029fcd`, est identique à celle de la release 0.7. Le module est chargé dans `TermService`. |
| RDP | Le service écoute sur TCP 3389 et accepte une connexion via `127.0.0.1`. NLA est active. Des règles entrantes bloquent TCP et UDP 3389 hors boucle locale. |
| Deux sessions Windows | OpenStreamMS rapporte deux sessions actives. Console personnelle en session `1`, compte de jeu isolé et Sunshine en session `2`. |
| Écran et encodage | Sunshine capture le bureau RDP de 1920 × 1080 et détecte `h264_amf`, `hevc_amf` et `av1_amf` sur la RX 7900 XTX. Le test FFmpeg H.264 à 60 images/s sur l’hôte passe. |
| Jeux | Onze titres Steam installés sont publiés à partir de leurs AppID. Les fichiers de jeu restent dans les bibliothèques d’origine. Les six utilitaires détectés et les redistribuables Steam sont écartés. |
| Accès | Le serveur GameStream répond à `/serverinfo` et le port WebRTC 8000 écoute. Le panel OpenStreamMS, RDP et les ports de streaming sont réservés au PC pour la qualification. |
| Qualification restante | Connexion au compte Steam de jeu, parties Moonlight et WebRTC, comportement des sauvegardes, audio, manette, révocation, accès depuis un autre appareil. |

Microsoft fournit des éditions Windows compatibles avec l’hébergement RDP. Sur Famille, le POC dépend de TermWrap et doit être vérifié après les mises à jour Windows. Vérifier les droits de connexion applicables et les licences Steam/éditeurs avant tout accès tiers. [TermWrap 0.7](https://github.com/llccd/TermWrap/releases/tag/v0.7) · [Microsoft Learn](https://learn.microsoft.com/en-us/windows-server/remote/remote-desktop-services/remotepc/remote-desktop-allow-access) · [Conditions Windows](https://www.microsoft.com/fr-fr/useterms)

## Reproduire sur le PC de jeu

1. Depuis la racine du dépôt, relever la configuration avec `corepack yarn check:host -CheckAmdEncoder`. Si TermWrap 0.7 x64 est déjà enregistré et que RDP est arrêté, exécuter `./apps/infrastructure/scripts/enable-local-rdp.ps1` dans PowerShell 7 administrateur. Exiger ensuite `corepack yarn check:host -RequireRdp`. Le script vérifie le SHA-256 de la DLL, NLA, le pare-feu, l’écoute locale et le chargement effectif du module.
2. Télécharger `OpenStreamMS-Setup-2.3.2.exe` et comparer son SHA-256 à `47b0f95b16ea9621c460355106964d0a656f1b4d9a5a91c0927e397949e88cae`. Extraire les fichiers du programme avec un outil compatible Inno Setup. En PowerShell 7 administrateur, appeler `install-openstream-poc.ps1 -ExtractedDirectory <dossier contenant OpenStreamMS.exe>`. L’installation utilise le service Windows en démarrage manuel, l’affichage RDP standard et le pare-feu. Les pilotes de test RemoteIdd et OsmsPad sont écartés de cette qualification. [Release OpenStreamMS](https://github.com/OpenstreamCo/OpenStreamMultiSeat/releases/tag/v2.3.2) · [Comportement de l’installateur amont](https://github.com/OpenstreamCo/OpenStreamMultiSeat/blob/v2.3.2/Core/Installer/setup.iss)
3. Créer l’administrateur OpenStreamMS depuis la console locale à `http://127.0.0.1:5000/setup.html`. Appeler `start-openstream-poc.ps1 -Credential (Get-Credential)` depuis le dossier des scripts. Le compte du joueur est créé automatiquement. Il conserve son profil entre deux parties.
4. Générer les applications via `new-installed-steam-catalog.ps1 -OutputPath <fichier JSON> -IncludeAppId <liste des AppID approuvés>`. Publier avec `publish-openstream-catalog.ps1 -Credential (Get-Credential) -CatalogPath <fichier JSON> -BackupPath <copie locale de l’ancien catalogue>`. Republier et relire le catalogue après chaque démarrage de la session, avant de l’ouvrir à un joueur. OpenStreamMS rétablit certaines entrées intégrées au démarrage.
5. Appairer Moonlight et le client OpenstreamCo WebRTC depuis le PC. Se connecter avec le compte Steam prévu dans la session de jeu. Tester au moins deux jeux déjà installés, l’audio et les entrées, la sauvegarde après arrêt et la confidentialité du bureau personnel. Valider séparément un pilote de manette avec une signature compatible avec l’hôte si nécessaire. [Client WebRTC OpenstreamCo](https://github.com/OpenstreamCo/moonlight-webrtc-web)

Les scripts PowerShell se trouvent dans [`apps/infrastructure/scripts`](../apps/infrastructure/scripts/). Le compte d’administration du POC existant est conservé dans `.local/termwrap-qualification/openstream-admin.dpapi.xml`, lisible avec `Import-Clixml` dans la session Windows qui l’a créé. Les identifiants sont exclus du dépôt.

## Catalogue et réseau

Le portail HollyPlay lance les titres approuvés via le script `Start-SteamGame.ps1` et le paramètre Steam `-applaunch`. Le lancement dépend du compte Steam utilisé, des permissions, des dépendances du titre et de l’anti-triche. [Publication du catalogue](hollyplay.md)

Le profil de jeu est un compte Windows standard. Les entrées Sunshine limitent les raccourcis visibles. Avant d’ouvrir l’accès à une autre personne, vérifier ses accès Windows depuis le jeu et les dialogues de fichiers. Le lanceur Steam se détache du processus Sunshine. Vérifier et arrêter le jeu lui-même dans sa session lorsque la partie se termine.

Les règles du POC bloquent l’accès hors boucle locale aux ports RDP et d’administration et au média. Pour un essai LAN, définir un périmètre joueur distinct pour GameStream et WebRTC, puis vérifier depuis un second appareil que les ports 3389, 5000 et 47990 restent injoignables. L’ouverture Internet et l’intégration Kubernetes suivent après les essais locaux.
