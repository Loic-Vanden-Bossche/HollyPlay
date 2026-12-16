# Architecture cible

Le portail actuellement déployé utilise une passerelle WebSocket Kubernetes vers Sunshine et le catalogue Sunshine sur Windows. Voir [le déploiement HollyPlay](hollyplay.md) pour le chemin réseau et la procédure suivie en production.

Le MVP admet un joueur distant à la fois sur un hôte qualifié. Il exige deux environnements graphiques simultanés, le bureau Windows personnel et l’environnement de jeu distant. Le propriétaire doit pouvoir naviguer, développer et utiliser ses applications pendant la partie. Le control plane traite les commandes et les droits. Le flux vidéo, l’audio et les entrées empruntent le chemin de streaming.

## Composants

```mermaid
flowchart LR
    Browser[Portail et client WebRTC] --> Edge[Frontal HTTPS]
    Edge --> Web[Next.js]
    Edge --> API[NestJS et Fastify]
    Browser --> Identity[Authentik]
    API --> Identity
    API --> DB[(PostgreSQL)]
    API --> Wake[Relais Wake-on-LAN]
    Agent[Agent Windows] -->|Canal prive authentifie| API
    Agent --> MultiSeat[OpenStreamMultiSeat sur loopback]
    MultiSeat -->|RDP via TermWrap| Session[Session Windows de jeu et instance Sunshine]
    Edge --> Signaling[Proxy de signalisation WSS]
    Signaling --> Session
    Browser <-->|Media et entrees WebRTC| Session
    Moonlight[Moonlight natif] <-->|GameStream| Session
```

### Control plane

- **Web et API.** Next.js et NestJS/Fastify derrière une origine publique unique. L’API gère le catalogue, les permissions et la réservation. Authentik fournit la connexion OIDC avec code d’autorisation, PKCE, `state` et `nonce`. L’identité locale utilise `(issuer, subject)`. L’API valide les droits sur chaque ressource, protège les mutations par contrôle d’origine et jeton CSRF, et émet un cookie de session `HttpOnly`, `Secure` et `SameSite=Lax`. Les permissions d’administration restent explicites dans l’application.
- **Orchestration.** PostgreSQL conserve les réservations, commandes et événements. Un worker du control plane peut reprendre une commande via un bail expirant. L’agent interroge le control plane sur un canal TLS authentifié par hôte, reçoit uniquement des opérations typées et déduplique leurs identifiants. Le heartbeat rapporte les capacités et l’état réellement observés. Redis reste facultatif tant que PostgreSQL suffit à l’admission et à la reprise.
- **Wake-on-LAN.** Le worker appelle un relais interne sur le réseau de diffusion de l’hôte. Le relais n’accepte que les hôtes configurés. Après envoi, le worker attend un heartbeat et un état prêt, avec échéance. L’arrêt automatique de la machine est désactivé par défaut. Les joueurs disposent seulement d’une action d’arrêt de leur partie.
- **Catalogue.** HollyGaming conserve l’autorité sur la visibilité et les règles de lancement. Le worker enrichit le catalogue à partir des données IGDB et SteamGridDB. L’agent résout les identifiants de jeux vers des configurations approuvées par l’administration. Une configuration porte un exécutable ou interpréteur autorisé, un dossier de travail, des arguments structurés, une liste de variables autorisées et une stratégie de suivi et d’arrêt. Un script approuvé reçoit des arguments sans interpolation shell. Les URI sont limitées aux schémas et destinations validés. Journaliser les changements de configuration et transmettre à l’agent une version déterminée de la définition.

### Hôte de jeu

- Le gestionnaire de session prépare un compte standard et un profil persistant par joueur. L’agent distingue une session de jeu de la session système et de la console personnelle avant tout lancement. La commande de jeu et les processus enfants s’exécutent sous le jeton du joueur dans son environnement graphique. Utiliser un Job Object lorsque le lanceur s’y prête. Pour un lanceur qui se détache, utiliser une règle validée de suivi par identité, session et processus pour éviter tout arrêt hors partie.
- OpenStreamMultiSeat crée un compte Windows local standard persistant et ouvre sa session RDP via TermWrap. Il lance le Sunshine WebRTC fourni avec la version dans cette session. L’agent vérifie l’identité et le numéro de session avant d’admettre le joueur. Les connexions RDP et l’administration restent en boucle locale. Le POC vérifie l’affichage RDP standard, les périphériques, la capture matérielle et la coexistence. [Qualification](poc-termwrap.md)
- Les fichiers Steam sont lus directement depuis les bibliothèques de l’hôte. HollyPlay lance les titres approuvés par AppID dans le client Steam du profil de jeu. Le propriétaire peut ouvrir le bureau de jeu via Moonlight natif. La licence du compte, les droits NTFS et les accès à l’écriture restent à qualifier par jeu. Les sauvegardes et réglages résident dans les profils ou des répertoires isolés par ACL.
- Le MVP part sur 1080p60 à 25 Mbit/s et mesure l’impact sur la console. L’ordre visé est AV1, HEVC puis H.264, selon l’encodage disponible et le décodage matériel du client. H.264 constitue la référence d’interopérabilité. Les profils, le framerate et le débit max servent à l’admission. L’accès à l’encodage matériel, la contention GPU et le comportement de la génération d’images sont des mesures sur l’hôte.

## Session

```mermaid
sequenceDiagram
    actor P as Joueur
    participant A as API
    participant D as PostgreSQL
    participant W as Relais Wake-on-LAN
    participant H as Agent Windows
    participant S as Sunshine de la session
    P->>A: Demander un jeu avec cle idempotente
    A->>D: Verifier les droits et reserver la capacite
    A-->>P: Retourner la session existante ou reservee
    opt Hote hors ligne
        A->>W: Demander le reveil de l hote configure
        H->>A: Signaler le demarrage et les capacites
    end
    H->>A: Recuperer la commande de provisionnement
    H->>S: Preparer la session et lancer le jeu
    H->>A: Confirmer la disponibilite de la session
    A-->>P: Fournir la connexion autorisee
    P->>S: Jouer via Moonlight ou WebRTC
    P->>A: Demander la fin de partie
    H->>A: Recuperer la commande d arret
    H->>S: Arreter le jeu et revoquer l acces
    H->>A: Confirmer la fermeture et la sauvegarde
    A->>D: Liberer la reservation
```

Le cycle nominal suit `REQUESTED`, `QUEUED` si nécessaire, `WAKING_HOST` si l’hôte est hors ligne, puis `PROVISIONING`, `STARTING`, `READY`, `CONNECTING`, `STREAMING`, `STOPPING` et `STOPPED`. `DISCONNECTED` ouvre une fenêtre de reconnexion sur la même session et conserve sa réservation. Les erreurs passent par `ERROR` et déclenchent la réconciliation. Une session dont l’état réel est inconnu conserve sa réservation jusqu’à confirmation de libération ou intervention opérateur. Les états de l’hôte (`OFFLINE`, `WAKING`, `ONLINE`, `AVAILABLE`, `BUSY`, `MAINTENANCE`, `ERROR`) sont calculés séparément.

L’API rend `POST` idempotent par utilisateur, clé et empreinte de la demande. Elle alloue la capacité sous transaction et associe chaque réservation à une génération. L’agent confirme la génération et refuse les commandes périmées, même après redémarrage. Les transitions écrivent un événement ordonné sous la même transaction. Une réconciliation compare régulièrement les réservations avec les sessions observées sur l’hôte. La sauvegarde et la révocation des droits de connexion précèdent la réutilisation d’une place.

## Déploiement et accès réseau

```mermaid
flowchart TB
    Player[Joueur sur Internet]
    subgraph K8s[Kubernetes auto-heberge]
        Gateway[Gateway HTTPS et cert-manager]
        subgraph HG[Namespace hollygaming]
            Apps[Web et API]
            Pg[(Service prive et PVC PostgreSQL)]
            WSS[Proxy WSS]
        end
        Monitor[Prometheus et Grafana]
        Auth[Authentik]
    end
    subgraph Lan[Reseau prive]
        Relay[Relais Wake-on-LAN]
        subgraph Windows[Hote de jeu Windows]
            Agent[Agent Windows]
            MS[OpenStreamMultiSeat et TermWrap en boucle locale]
            Sun[Sunshine de la session dediee]
        end
    end
    Player -->|HTTPS et WSS| Gateway
    Player -->|OIDC via HTTPS| Auth
    Gateway --> Apps
    Gateway --> WSS
    Apps --> Pg
    Monitor --> Apps
    Apps --> Relay
    Relay -->|Paquet de reveil LAN| Windows
    Agent -->|Sortant TLS prive| Apps
    Agent --> MS
    MS --> Sun
    WSS -->|Signalisation privee| Sun
    Player <-->|WebRTC direct ou GameStream| Sun
```

Le seul frontal public du control plane dessert le portail, l’API utilisateur et la signalisation authentifiée. L’API d’agent est séparée des routes publiques au niveau du service et du routage. Restreindre les flux avec les politiques réseau et le pare-feu hôte. L’administration Sunshine, les routes OpenStreamMultiSeat, RDP et la découverte locale des hôtes restent en réseau privé. Le proxy WebSocket vérifie l’origine et les droits à l’ouverture, associe le joueur à une destination générée côté serveur et coupe la connexion lors de la révocation. Valider aussi côté flux la capacité à empêcher l’accès après révocation.

Tester le chemin direct WebRTC avec ICE. Coturn peut relayer le média chiffré sans transcodage, si la version intégrée sait utiliser les identifiants TURN et se connecter avec le proxy de signalisation. Le relais nécessite une adresse publique joignable, une plage média bornée, des identifiants temporaires et des limites de débit. Pour Moonlight, valider par client l’ajout manuel et les ports, puis la joignabilité publique et la révocation de l’appairage. WireGuard ou Tailscale restent des options séparées pour Moonlight si le trafic direct est impraticable. [ADR streaming](adr/0003-streaming.md)

## Données

Utiliser des UUID et `timestamptz` en UTC. Les lignes modifiables ont `created_at` et `updated_at`. `SessionEvent` et `AuditLog` ont des horodatages immuables. Mettre un index sur chaque FK utilisée pour une recherche ou une jointure et borner la rétention des événements. Les entités historiques gardent leurs références jusqu’à la purge, avec pseudonymisation des comptes lorsque nécessaire.

| Entités | Relations et contraintes |
| --- | --- |
| `User`, `Role`, `UserPermission` | Identité OIDC unique `(issuer, subject)`. Attribution de rôle ou permission directe, unique par sujet et portée. La révocation désactive le compte ou retire le droit. |
| `Game`, `GameMetadata`, `GameInstallation`, `GameLaunchConfiguration` | Métadonnées par jeu et langue. Installation unique par jeu et hôte pour le MVP. Configurations versionnées et immuables après usage. Archivage des jeux associés à un historique. |
| `GameAccess`, `GameFavorite`, `UserGameProfile`, `GameSave` | Droits et favoris uniques par utilisateur et jeu, profil unique par utilisateur, jeu et installation. Version de sauvegarde unique par profil. Les suppressions de favoris et droits sont indépendantes de la rétention des sauvegardes. |
| `GamingHost`, `StreamingInstance`, `StreamingProfile`, `StreamingDevice` | Identité d’agent unique par hôte. Instance rattachée à une session et à un hôte. Allocation de ports unique par hôte, protocole et port tant qu’elle est active. Identifiants d’accès des appareils référencés par hôte et joueur, avec révocation datée. |
| `GameSession`, `SessionReservation`, `SessionEvent` | Index des sessions par utilisateur et date, et par hôte et état. Index unique partiel sur la place de l’hôte pour les réservations non libérées. Un seul bail actif par session. Événement unique `(session_id, sequence)`. |
| `GamingHostMetrics`, `AuditLog` | PostgreSQL conserve le dernier heartbeat et les informations de diagnostic peu fréquentes. Prometheus conserve les séries de mesures. Audit indexé par date et ressource avec acteur, action, résultat et identifiant de corrélation. |

## Exploitation et tests

Prometheus relève l’état de l’hôte, les sessions actives, les durées de démarrage et de partie, les échecs de lancement, le CPU, la RAM, le GPU, la VRAM, les températures et le débit lorsque l’agent les fournit. Grafana distingue les données absentes des zéros mesurés. Les métriques client disponibles alimentent les diagnostics ICE, jitter, pertes et décodage. Les identifiants de session et d’utilisateur restent dans les journaux corrélés, sans jetons ni chaînes de connexion.

Après la qualification, démarrer par les tests unitaires des droits et transitions. Tester les réservations concurrentes, la perte d’agent et la reprise contre PostgreSQL. Vérifier de bout en bout avec deux comptes, le portail HTTPS, un réveil depuis le LAN, une partie WebRTC et une partie Moonlight, le passage entre les deux sur la même session, les sauvegardes séparées et l’indépendance du poste personnel. Ajouter le catalogue étendu, l’interface complète et la possibilité d’admettre plusieurs joueurs distants après le MVP technique.
