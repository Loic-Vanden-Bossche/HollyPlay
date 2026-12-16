# HollyPlay · Suivi des corrections du 16 décembre 2026

Ce document décrit les vérifications locales avant publication. Le [compte rendu de mise en production](mise-en-production-2026-12-16.md) couvre la bascule et les essais réels ultérieurs.

Les 22 constats de [l’audit initial](audit-complet.md) ont reçu des modifications dans le dépôt. La validation porte sur des données locales et des périphériques simulés. Aucun déploiement, réveil de PC, changement de certificat système ni accès à une base existante.

**Avant publication**, préparer le déploiement coordonné des relais. Sans leurs nouveaux certificats, les commandes distantes échoueront. La politique CSP complète est encore en observation.

## P1

| ID | Modification | Vérification locale |
|---|---|---|
| S1 | [Accès protégé](../apps/web/src/access.ts) commun au portail, au lecteur et aux périphériques. Au premier 401, annulation des requêtes, retrait immédiat du contenu privé et retour à la connexion. La connexion anonyme reste séparée. | Révocation simulée en administration, disparition de la liste et de l’adresse. Contrôle serveur des sessions et des flux révoqués. |
| U1 | [Cartes](../apps/web/src/features/library/Shelf.tsx) et [navigation](../apps/web/src/features/library/navigation.ts) donnent la priorité au bouton focalisé. Le survol ne déplace plus sa cible. | Entrée, Espace et validation manette après survol du voisin donnent chacun une seule demande pour le premier jeu. Aucune réservation sur une carte indisponible. |
| S2 | [Relais Windows](../services/RelayTransport.cs), [Nginx](../apps/infrastructure/app/ui-nginx.conf) et [réveil](../services/wake-relay/wake-relay.py) en TLS mutuel. Identités clientes distinctes. La clé de commande reste réservée au contrôle de session. | Compilation des deux services, test du contrôle des empreintes, validation Nginx avec et sans relais. Le vrai serveur de réveil isolé accepte deux clients autorisés successifs et rejette un client absent, une autre autorité et les identités de commande. Seul le point de santé est interrogé. |

## P2

| ID | Résultat et vérification |
|---|---|
| S3 | [Destinataires push](../packages/database/src/index.ts) filtrés au moment de l’envoi selon la session du même compte, sa date d’expiration et les droits du propriétaire. Nettoyage des abonnements orphelins à la connexion. Test PostgreSQL de l’expiration sans reconnexion. Un message déjà confié à un fournisseur peut rester en transit. |
| S4 | ESLint 10 et résolution ciblée d’Effect 3.22.1 pour Prisma dans [package.json](../package.json). Retirer la résolution quand Prisma demandera directement une version corrigée. Installation immuable et deux audits Yarn réussis. Aucun répertoire Effect ou ESLint trouvé dans les fichiers applicatifs des images API et Web. |
| R1 | [Préférences](../apps/web/src/library.tsx) filtrées champ par champ. Valeurs nulles, tableau, JSON tronqué et anciens champs invalides testés. |
| R2 | [Requêtes](../apps/web/src/access.ts) bornées et [commandes](../apps/web/src/features/library/dialogs.tsx) avec messages distincts. Délai de 9 s au démarrage et 50 s pour la réservation, décision humaine de 32 s incluse. En cas de résultat incertain, l’action proposée recharge l’état. Tests de 401, 403, 409, 503, coupure et requête suspendue. |
| R3 | Une lecture de disponibilité à la fois, nouvelle échéance après réponse. À 5,6 s de retard simulé, le premier état apparaît avant 7 s. |
| R4 | [Validation des métadonnées](../apps/api/src/catalog.ts) et [repli côté navigateur](../apps/web/src/catalog-locale.ts). Genre mal typé, chemin invalide, image absente, cache corrompu et préservation des droits testés. |
| A1 | Le nom affiché ouvre le nom accessible du compte. Les initiales de l’avatar restent décoratives. Contrôle axe en français et anglais. |
| A2 | Les raccourcis F, I et / exigent le focus sur les jeux ou leurs actions. F sur le compte ne modifie aucun favori. |
| A3 | [Indication de recherche](../apps/web/public/library.css) opaque en `#d7d4e4`. Ratios recalculés de 12,53 et 12,95 pour 1 sur les deux fonds de l’audit. Couleur vérifiée à 320 px. |
| U2 | [Recherche](../apps/web/src/features/library/Search.tsx) vide ou ambiguë suivie d’Entrée sans réservation. Le premier résultat reçoit le focus. Un résultat unique exige une saisie non vide. |
| U3 | [Présence Windows](../apps/web/src/features/account/Notifications.tsx) relue à la demande et toutes les 10 s à l’écran, indépendamment de l’abonnement push. Trois états testés, connecté, hors ligne et inconnu. |
| PERF1 | Favoris indexés et rendu limité au-delà de 100 jeux. La sélection, ses voisins et les extrémités restent montés. Saut en fin de catalogue et déplacement du jeu 1 999 au jeu 2 000 testés. |
| PERF2 | Instantané commun des seules métadonnées, chargé au démarrage puis vérifié hors requête toutes les 5 s. Contrôles d’images asynchrones par groupes de 16 jeux, revalidation à 60 s même sans nouvelle publication et conservation du dernier instantané valide. Historique et permissions calculés par compte. |
| T1 | [Décisions du propriétaire](../apps/api/src/notifications.ts) protégées au redémarrage jusqu’au premier signal authentifié ou pendant cinq minutes. Échéance, annulation et refus de réutiliser un ancien accord testés avec horloge simulée. Conserver une seule réplique de l’API. Un redémarrage interrompt encore les flux en mémoire. |
| T2 | Journaux API par phase avec identifiant de requête et durée, événement de fermeture du flux, dernière erreur de l’agent dans `approval-health.log`. En panne simulée de base, `/ready` renvoie 503 et `/live` reste à 200. Test de saturation et restauration chronométrée. |
| T3 | [CI](../.github/workflows/check.yml) étendue aux cinq racines Terraform, à Nginx, à Windows, à axe et à PostgreSQL 18.7 avec rôle `portal`. Les contrôles ont été exécutés localement. Le workflow hébergé n’a pas été déclenché. |

## P3

| ID | Résultat et vérification |
|---|---|
| S5 | Scripts intégrés retirés des modèles. Attributs de script bloqués. Politique complète en mode `Report-Only`, comptage des rapports sans journaliser leur contenu. [Test Chrome](../tests/e2e/regressions.cjs) avec cette politique imposée sur la bibliothèque, l’administration et la recherche mobile. |
| T4 | [Publication](../apps/infrastructure/app/publication/main.tf) contrôlée en octets. Quatre tests Terraform passent pour un lot de 1 Mio, le découpage à 1 Mio + 1 octet, le refus d’une image indivisible trop lourde et le refus d’un manifeste UTF-8 trop volumineux. |
| T5 | [Arbitrage](../apps/api/src/seat.ts) sur un instantané et [reprise du lecteur](../apps/web/src/recovery.ts) avec transport et échéance injectables. Tests de changement de génération, expiration, deux lectures successives sans activité, perte de place, concurrence, reprise et prise de contrôle. |

## Mesures et contrôles

[Mesures après intervention](audit-complet/apres-corrections.json) sur le même poste, sous Chrome 158 avec réponses interceptées, sans médias réels. Trois chargements par taille et huit commandes par chargement. Les écarts absolus varient selon la charge de la machine.

| Jeux | DOM avant → après | LCP médian avant → après | Clavier médian avant → après |
|---:|---:|---:|---:|
| 5 | 133 → 133 | 80 → 56 ms | 17 → 17 ms |
| 500 | 1 123 → 160 | 144 → 56 ms | 17 → 17 ms |
| 2 000 | 4 123 → 160 | 372 → 56 ms | 25 → 17 ms |

Aucune tâche longue observée sur ces neuf chargements. À 2 000 titres, la construction initiale du cache d’images manquantes a pris environ 209 ms sur un essai. Les cinq vérifications à chaud ont pris de 0,06 à 0,12 ms. La construction initiale coûte davantage que l’ancienne lecture. Elle intervient maintenant au démarrage de l’API et lors des mises à jour en arrière-plan.

- `corepack yarn check` réussit avec compilation, lint, format, types, tests et scénarios Chrome. Les 21 analyses axe 4.14.1 remontent zéro violation. Le contrôle automatisé du contraste reste incomplet sur les fonds composés.
- `corepack yarn install --immutable` et les audits récursifs complets et de production réussissent. Yarn signale toujours des dépendances homologues de Prisma Studio et mysql2 concernant React et les types Node.
- [Banc PostgreSQL](../scripts/test-postgres.mjs) avec migrations, import et neuf tests API/base. Une restauration locale avec vérification des rôles et correspondances de profils fictifs a pris 681 ms. Ce temps ne prédit pas celui d’une restauration des vraies sauvegardes.
- Quatre images Docker construites. Trois tests Python du worker, cinq validations Terraform, format récursif, [tests de transport](../tests/relay-transport.py), minuteur Windows, raccourcis, compilation de l’agent, profils et synchronisation des sauvegardes réussis. Les 43 fichiers PowerShell passent l’analyse syntaxique.

## Mise en service

Prévoir une fenêtre sans joueur. Les certificats et clés réels restent hors dépôt et hors état Terraform. Les Secrets ci-dessous doivent être fournis dans le namespace du portail avant le déploiement.

1. Émettre un certificat serveur par relais. Pour Windows, utiliser le sujet exact `CN=control.hollyplay.internal` ou `CN=controller.hollyplay.internal`, avec le nom DNS correspondant et l’adresse IP de maintenance dans les SAN. Installer dans `LocalMachine\My`, faire approuver les chaînes et limiter la lecture des clés privées respectivement à Local Service et au compte de jeu concerné, en plus des administrateurs.
2. Préparer le Secret `hollyplay-relay-client` avec `ca.crt` pour la vérification des serveurs, et les paires PEM `control-client.crt/key`, `controller-client.crt/key`, `wake-client.crt/key` pour les fonctions activées. Par exemple la première paire se compose de `control-client.crt` et `control-client.key`. Utiliser des clés distinctes. Pour le réveil, préparer aussi `hollyplay-wake-server` avec `server.crt` pour `wake.hollyplay.internal`, `server.key` et `client-ca.crt`. Réserver cette autorité cliente au seul réveil.
3. Pour chaque relais Windows, préparer dans son répertoire de publication un fichier `relay-clients.txt` avec les empreintes SHA-256 autorisées, une par ligne de 64 chiffres hexadécimaux sans séparateur. N’y mettre que son client Nginx et le certificat client de maintenance `CN=maintenance.hollyplay.internal` installé dans `LocalMachine\My`. Protéger le fichier contre l’écriture par le compte de jeu. Redéployer les services et leur configuration HTTPS avec les installateurs mis à jour. Renouveler ensemble la clé de commande Windows et le Secret `hollygaming-session-control`.
4. Réinitialiser Terraform pour charger le module local de publication. Vérifier le plan, les volumes et l’emplacement de la passerelle. Les proxys API utilisent le bouclage du pod. La passerelle Moonlight reste en HTTP et WebSocket sur le même nœud, avec affinité obligatoire et trafic de service local. Le portail et ses volumes doivent pouvoir y être planifiés. PostgreSQL reste sur le réseau privé du cluster. Les liens externes au dépôt, le réseau hôte et le protocole natif de streaming restent à qualifier.
5. Pour une rotation, autoriser temporairement les deux empreintes ou les deux autorités nécessaires, recharger les serveurs, remplacer les certificats clients puis redémarrer les consommateurs. Vérifier une connexion de santé autorisée avant de retirer l’ancienne identité et de confirmer son rejet. Ne pas rétablir les relais HTTP pour contourner un échec.
6. Sur un environnement dédié, vérifier connexion Google, push, démarrage Windows, lecteur WebAssembly, manette physique, reprise et refus d’un ancien certificat. Observer les événements `csp_report` et les directives dans la console du navigateur. Après validation, basculer la politique observée en application effective en conservant les restrictions existantes.
7. Suivre `launch_phase`, `request_failed`, `dependency_unavailable` et `stream_closed`. Programmer [le contrôle du volume](../scripts/check-portal-volume.sh) dans la supervision du conteneur PostgreSQL. Il renvoie 1 à partir de 80 % du budget de 1 Gio ou sous 100 Mio libres, 2 si les mesures sont absentes. Garder cette alerte indépendante des redémarrages. L’intégration au système d’alerte externe reste à effectuer.
