# Audit complet de HollyPlay

**16 décembre 2026 · HollyGaming · État local avant correction**

Les lignes de code et captures correspondent à l’état initial. Voir le [suivi des 22 corrections et les vérifications après intervention](suivi-audit.md).

Le premier correctif devrait effacer les données privées dès qu’un navigateur perd sa session. Le deuxième devrait garantir que la validation au clavier lance bien le jeu qui a le focus. Côté infrastructure, il faut établir comment les commandes et les clés sont protégées entre le cluster et Windows avant d’élargir l’accès.

**Aucun défaut P0 confirmé dans le périmètre testé.** Parmi les 22 constats, 3 sont classés P1, 16 P2 et 3 P3. Deux des trois P1 ont été reproduits dans Chrome. Le troisième dépend de la protection du réseau effectivement déployé. Les contrôles serveur de réservation et de révocation testés ont réussi.

| Axe | Diagnostic | Priorité |
|---|---|---|
| Sécurité et confidentialité | L’API refuse les sessions révoquées. L’écran peut encore afficher des données privées. Les liaisons internes demandent une vérification de chiffrement. | P1 · S1 à S5 |
| Accessibilité | Le focus est visible, mais il peut désigner le mauvais jeu. Trois autres écarts concernent le nom accessible, les raccourcis et le contraste. | P1 · U1, A1 à A3 |
| Robustesse | Les tests de concurrence et de sauvegarde passent. L’affichage résiste moins bien aux erreurs HTTP, aux données inattendues et aux réponses lentes. | P2 · R1 à R4 |
| Performance | Sur cinq titres sans images, le rendu est rapide. À 2 000 titres, le chargement produit plusieurs tâches longues et la lecture du catalogue ralentit côté API. | P2 · PERF1, PERF2 |
| Architecture | L’hypothèse d’un seul joueur simplifie la réservation. Une partie de l’état n’existe que dans le processus API. | P2 · T1 à T5 |
| UX/UI | La hiérarchie des actions est lisible sur petits et grands écrans. Les changements de périphérique et les états de session restent ambigus. | P1 · U1 à U3 |

[Résultats des tests](#verification) · [Mesures détaillées](#mesures) · [Plan de correction](#actions) · [Données de mesure JSON](audit-complet/mesures.json)

## Périmètre et architecture

L’audit porte sur une copie de 190 fichiers du répertoire de travail. Le dépôt ne contenait encore aucun commit. L’empreinte SHA-256 de la liste des chemins et de leurs empreintes est `FF6192FB8A8E480C7CBB9C4B5DBFDF2250E479000174BDF9B3FC519B0FD6F420`. Les 190 fichiers sources ont été comparés par empreinte après les essais. Les données locales ignorées par Git, secrets, sauvegardes, états Terraform et identifiants réels sont exclus.

La revue a suivi les flux depuis le navigateur jusqu’aux services Windows, puis les migrations, le catalogue, les scripts d’installation, les images et la CI. Elle porte sur l’implémentation actuelle. [L’architecture cible](architecture.md) décrit aussi des composants futurs comme Authentik et WebRTC.

```mermaid
flowchart LR
  B[Navigateur React] -->|HTTPS et WSS| N[Ingress et Nginx]
  N --> F[Fastify]
  F --> D[(PostgreSQL du portail)]
  F -->|WebSocket| M[Passerelle Moonlight]
  M --> S[Sunshine]
  F --> C[Contrôle de session Windows]
  C --> O[OpenStreamMultiSeat]
  F --> H[Relais fenêtre et DualSense]
  N -->|Après autorisation API| W[Relais de réveil]
  A[Agent du propriétaire] -->|HTTPS sortant| N
  F --> P[Services de notification]
  J[Worker Python] --> K[(Base du catalogue)]
  J --> V[Volume de métadonnées et images]
  V --> F
  V --> N
  L[Moonlight natif] --> S
```

**Frontière de confiance.** L’identité Google et les rôles concernent le portail. Le client natif ne porte pas cette identité et les profils de sauvegarde ne constituent pas une séparation complète de comptes Windows entre invités. La [limite documentée](hollyplay.md#accès-et-administration) reste déterminante pour un usage entre personnes de confiance. L’ouverture à des utilisateurs non approuvés demanderait une qualification distincte.

**Lecture des constats.** « Reproduit » correspond à une observation avec données fictives. « Code » désigne un comportement établi à la lecture. « Risque » précise une conséquence conditionnelle. P0 signifie intervention immédiate, P1 prochaine livraison, P2 prochain cycle et P3 amélioration planifiée. Les efforts incluent un test de régression. S représente au plus un jour, M deux à quatre jours et L au moins cinq jours de travail. Les estimations restent indicatives.

## Trois priorités avant livraison

### S1 · P1 · Données privées encore visibles après révocation · Reproduit · M

Dans Administration, charger un joueur fictif, puis simuler des réponses 401 sur les API et redonner le focus à la fenêtre. Après plus de cinq secondes, l’alerte « Reconnecte-toi à HollyPlay » côtoie toujours le nom, l’adresse et les boutons de décision. En bibliothèque, le catalogue reste visible et l’indicateur affiche « Vérification du PC… ». Cela expose l’affichage précédent sur un appareil partagé. Aucune commande postérieure à la révocation n’a été démontrée comme autorisée.

![Après le 401, l’alerte de reconnexion apparaît au-dessus de la liste qui contient encore le joueur fictif.](audit-complet/expired.png)

- **Preuve.** [AccountPage.tsx, lignes 170–200 et 330–341](../apps/web/src/features/account/AccountPage.tsx#L170) efface la place mais conserve la liste. [status.ts, lignes 6–10](../apps/web/src/features/library/status.ts#L6) absorbe aussi le 401. [stream.ts, lignes 87–114](../apps/api/src/stream.ts#L87) revérifie séparément le flux.
- **Correction et validation.** Centraliser la perte de session, annuler les requêtes en attente, démonter les vues privées et présenter la reconnexion. Révoquer un onglet depuis un second, puis vérifier qu’au premier 401 le DOM et l’arbre d’accessibilité ne contiennent plus de nom, d’adresse ni de commande privée. Vérifier également le retour sur un onglet masqué.

### U1 · P1 · Entrée peut lancer le jeu voisin · Reproduit · S

Donner le focus à Horizon, survoler North sans cliquer, puis appuyer sur Entrée. La carte Horizon garde le cadre blanc du focus. North reçoit le cadre rose de sélection. La demande interceptée porte l’identifiant **2**, celui de North. Sur un PC éteint, cette action peut déclencher une demande de lancement ou un réveil involontaire.

![Le focus blanc est sur Horizon, tandis que le jeu sélectionné en rose est North.](audit-complet/mixed.png)

- **Preuve.** [Shelf.tsx, lignes 26–35](../apps/web/src/features/library/Shelf.tsx#L26) sélectionne au survol. [navigation.ts, lignes 83–89](../apps/web/src/features/library/navigation.ts#L83) active le bouton global Jouer, qui utilise la sélection dans [library.tsx, lignes 315–322](../apps/web/src/library.tsx#L315).
- **Correction et validation.** Sur une carte, activer la carte focalisée et resynchroniser la sélection. Réserver la prévisualisation au survol sans changer la cible clavier. Vérifier Entrée, Espace et la validation manette après déplacement de souris, y compris si la carte focalisée est indisponible. Une seule demande doit partir, pour la bonne carte.

### S2 · P1 · Protection du transport entre le cluster et Windows · Risque · L

Le manifeste configure les relais en HTTP et le client WebSocket de l’API ouvre les connexions internes sans TLS. La commande de session transporte une clé partagée. Le relais interactif contrôle l’origine et le pare-feu limite la source. Une protection chiffrée extérieure au dépôt pourrait réduire ce risque. L’audit local ne permet pas de confirmer sa présence ni d’affirmer que le trafic de production a été exposé.

- **Preuve.** [ui.tf, lignes 130–150 et 419–449](../apps/infrastructure/app/ui.tf#L130), [server.ts, lignes 144–168](../apps/api/src/server.ts#L144), [stream.ts, lignes 52–59](../apps/api/src/stream.ts#L52), [relais Windows, lignes 24–54](../services/dualsense/Program.cs#L24) et [règle pare-feu, lignes 49–55](../apps/infrastructure/scripts/Install-DualSenseRelay.ps1#L49). Le [relais de réveil](../services/wake-relay/wake-relay.py#L43) utilise aussi la clé de session.
- **Correction et validation.** Documenter la protection de chaque liaison intermachine. À défaut de tunnel chiffré authentifié, adopter TLS avec authentification mutuelle pour les relais et séparer les clés par usage. En intégration isolée, valider le client autorisé, le rejet d’une identité inconnue et la rotation de chaque clé. Conserver les restrictions réseau. Voir les [recommandations OWASP sur le transport](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html#https).

## Confidentialité et dépendances

### S3 · P2 · Abonnement push conservé après expiration de la session navigateur · Reproduit · M

Avec le rôle PostgreSQL `portal` et les droits de [permissions.sql](../apps/infrastructure/portal-database/permissions.sql), inscrire un appareil fictif, faire expirer la session A, puis ouvrir et fermer une session B. La session A n’est plus valide, le compteur indique zéro autre connexion, mais `pushDevices()` renvoie toujours un destinataire. Résultat identique sur PostgreSQL 17 et 18. Aucun envoi réel. La déconnexion explicite de la session d’origine est, elle, correctement couverte par les tests.

- **Impact.** L’appareil peut rester destinataire du nom du joueur et du jeu. La persistance des alertes sur un appareil de confiance peut être souhaitée. Le compte ne permet pas de retrouver cet appareil via le compteur de sessions.
- **Preuve.** [Stockage, lignes 65–114](../packages/database/src/index.ts#L65), [schéma, lignes 72–83](../packages/database/prisma/schema.prisma#L72), [notification, lignes 168–183](../apps/api/src/notifications.ts#L168), [affichage sur appareil](../apps/web/public/sw.js#L4) et [bouton désactivé si le compteur vaut zéro](../apps/web/src/features/account/AccountPage.tsx#L399).
- **Correction et validation.** Par défaut, arrêter les alertes à l’expiration de la session associée, y compris en l’absence de nouvelle connexion. Si le propriétaire veut conserver des appareils de confiance, les rendre visibles et révocables séparément avec un consentement explicite. Rejouer A/B et vérifier la liste effective des destinataires.

### S4 · P2 · Avis de sécurité dans les outils Prisma et fin de support ESLint · Reproduit · M

`yarn npm audit --all --recursive` renvoie 1. Le verrou résout [Effect 3.20.0](../yarn.lock#L2513) via [@prisma/config 7.10.1](../yarn.lock#L734). L’[avis GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) classe le problème de traitement des expressions régulières comme élevé et indique une correction en 3.22.1. Le mode production de Yarn le remonte aussi. L’image API construite avec [workspaces focus](../apps/api/Dockerfile#L6) ne contient aucun répertoire `effect` sous `/workspace`. Aucune utilisation du traitement concerné sur une entrée utilisateur du portail n’a été établie.

L’autre signal concerne [ESLint 9.39.5](../yarn.lock#L2727), [en fin de support](https://eslint.org/version-support/). C’est une dépréciation. Mettre à jour la chaîne Prisma pour résoudre une version corrigée et migrer ESLint vers une version maintenue. Valider le verrou immuable, la génération Prisma, les migrations sur base vide, les contrôles CI et la disparition des deux alertes. Vérifier de nouveau le contenu des images.

### S5 · P3 · Politique de chargement des scripts à compléter · Code · M

[La CSP Nginx](../apps/infrastructure/app/ui-nginx.conf#L24) restreint notamment l’encadrement et les formulaires. Aucune directive `script-src` ou `default-src` ne limite les scripts dans ce modèle. Cela réduit la défense en profondeur. Aucune injection n’a été démontrée et une couche externe pourrait imposer des règles supplémentaires.

Commencer par une [politique en observation](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only), traiter les [scripts intégrés à la page](../apps/web/public/hollygaming.html#L22) et préciser les [sources de scripts](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src) nécessaires. Vérifier la connexion Google, la traduction, le lecteur, le décodage WebAssembly et le service worker avant activation.

## Robustesse et fonctionnement dégradé

| ID et effort | Observation et preuve | Correction et test d’acceptation |
|---|---|---|
| **R1 · P2 · S** | **Reproduit.** Une valeur JSON `null` dans la préférence de bibliothèque du compte synthétique produit une exception sur `favorites` puis un portail vide. [library.tsx, lignes 80–85, 110–135 et 388–397](../apps/web/src/library.tsx#L80) accepte tout JSON par assertion de type. | Accepter seulement un objet dont les listes contiennent des identifiants texte. Récupérer les champs valides et revenir aux valeurs par défaut pour les autres. Vérifier `null`, tableau, JSON tronqué, ancien format et stockage indisponible. |
| **R2 · P2 · M** | **Reproduit.** Un 503 sur `/api/user` affiche « Bienvenue » et Google. Une coupure réseau ou un 503 sur le catalogue affiche correctement « Bibliothèque indisponible ». Un 503 de réservation affiche [« Action refusée ou session expirée »](audit-complet/launch503.png). [Démarrage, lignes 456–480](../apps/web/src/library.tsx#L456) et [commandes, lignes 14–47 et 144–152](../apps/web/src/features/library/dialogs.tsx#L14) perdent le statut. | Conserver le code HTTP et distinguer session absente, accès interdit, conflit, panne et délai dépassé. Borner le démarrage et les mutations en tenant compte des 32 s de décision humaine. Tester 401, 403, 409, 503, panne réseau et requête suspendue. Une mutation incertaine exige de relire l’état avant de la répéter. |
| **R3 · P2 · S** | **Reproduit.** Avec des réponses 200 de `/api/seat` retardées de 5,6 s, la bibliothèque administrateur indique encore « Connexion au PC… » après 15,9 s. [library.tsx, lignes 146–168](../apps/web/src/library.tsx#L146) relance toutes les 5 s et invalide chaque réponse antérieure. Le délai réseau autorisé est de [9 s](../apps/web/src/session.ts#L11). | Limiter à une interrogation en vol et planifier la suivante après résolution. Reprendre le principe de [AccountPage](../apps/web/src/features/account/AccountPage.tsx#L168). Avec 5,6 s de latence, le premier état doit apparaître avant 7 s, sans chevauchement ni mise à jour après démontage. |
| **R4 · P2 · M** | **Reproduit avec métadonnée synthétique.** Un jeu dont `genres` est une chaîne rend toute la bibliothèque indisponible. [catalog.ts, lignes 17–41](../apps/api/src/catalog.ts#L17) limite les champs mais ne valide pas leurs types. [catalog-locale.ts, ligne 15](../apps/web/src/catalog-locale.ts#L15) attend un tableau. Le fournisseur normal fabrique bien une liste. | Valider les métadonnées optionnelles au chargement, ignorer le champ invalide et conserver la fiche de base. Tester un catalogue mixte. Un titre dégradé doit rester consultable et ne jamais modifier les droits de lancement. |

## Accessibilité et UX/UI

Les contrôles ont pris pour référence les [WCAG 2.2 niveaux A et AA](https://www.w3.org/TR/WCAG22/). Sur **21 analyses axe-core**, cinq remontent la même règle sur le compte. Le contraste reste partiellement indéterminé sur les 21 écrans à cause des fonds composés. Le contrôle visuel et les mesures de couleurs ont donc été faits séparément.

| ID et effort | Observation et preuve | Correction et test d’acceptation |
|---|---|---|
| **A1 · P2 · S** | **Reproduit.** Le bouton montre « Camille » mais l’arbre d’accessibilité annonce « Compte et session ». La règle `label-content-name-mismatch` remonte en français et anglais. [library.tsx, lignes 262–277](../apps/web/src/library.tsx#L262). | Inclure le nom affiché au début du libellé accessible quand il est visible. Conserver un libellé descriptif en mode icône. Vérifier la commande vocale par nom et la disparition de l’alerte sur les deux langues. [Critère 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html). |
| **A2 · P2 · S** | **Reproduit.** Quand le bouton Compte a le focus, taper F change le favori du jeu. F, I et / sont écoutés au niveau de la fenêtre dans [navigation.ts, lignes 140–176](../apps/web/src/features/library/navigation.ts#L140). | Limiter les raccourcis à un caractère au composant concerné ayant le focus ou permettre leur désactivation. Vérifier qu’aucun favori ne change hors de la bibliothèque de jeux et que la saisie de recherche reste intacte. [Critère 2.1.4](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html). |
| **A3 · P2 · S** | **Mesuré.** Sur [la recherche à 320 px](audit-complet/search320.png), « Nom du jeu » utilise `#757575` à 16 px. Sur deux échantillons de fond, `#171321` et `#10101d`, les rapports sont de **3,96 et 4,09 pour 1**. [Search.tsx, lignes 41–46](../apps/web/src/features/library/Search.tsx#L41), [library.css, lignes 591–610](../apps/web/public/library.css#L591). | Définir explicitement la couleur et l’opacité de `::placeholder`. Vérifier au minimum 4,5 pour 1 sur les parties les plus claires du champ, y compris avec illustration. [Critère 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). |
| **U2 · P2 · S** | **Reproduit.** Ouvrir la recherche vide puis valider par Entrée envoie la première demande de jeu. [Search.tsx, lignes 19–21 et 48–52](../apps/web/src/features/library/Search.tsx#L19) et [dialogs.tsx, lignes 426–438](../apps/web/src/features/library/dialogs.tsx#L426). | Avec une requête vide ou plusieurs résultats, transférer le focus au premier choix. Lancer uniquement après sélection explicite ou correspondance unique non vide. Vérifier qu’une simple ouverture suivie d’Entrée ne réserve rien. |
| **U3 · P2 · S** | **Reproduit.** Le bouton Actualiser relit le PC et les comptes, mais l’état « Agent connecté » reste inchangé après une déconnexion simulée. [Notifications.tsx, lignes 35–55 et 108–112](../apps/web/src/features/account/Notifications.tsx#L35) lit l’information au montage. [AccountPage.tsx, lignes 170–204](../apps/web/src/features/account/AccountPage.tsx#L170) ne la redemande pas. | Actualiser la présence avec la session et après un clic manuel, sans renouveler l’abonnement push. Tester connecté, hors ligne et indéterminé. La légende doit suivre la dernière réponse valide. |

**Lecture visuelle.** Le bouton Jouer domine bien la fiche. Le cœur, les informations et les filtres conservent leurs emplacements. Les cartes sans image restent identifiables. À 320 px, la barre de navigation passe sur deux lignes et conserve les actions principales. En paysage compact, le pied de page avec l’état du PC disparaît. Il serait utile de conserver un indicateur concis près de Jouer lorsque la place est occupée. La lisibilité à distance avec de vraies jaquettes reste à valider.

[Mobile 320 × 568](audit-complet/w320.png) · [Paysage 844 × 390](audit-complet/w844.png) · [Compte mobile](audit-complet/account320.png) · [Administration](audit-complet/admin.png)

<a id="mesures"></a>

## Performance et capacité

### PERF1 · P2 · Coût du rendu de la bibliothèque · Mesuré · M

Chrome 158, 1 280 × 720, français, animations réduites, réponses locales interceptées, sans images ni limitation réseau. Trois navigations par taille de catalogue, puis huit flèches gauche/droite par navigation après échauffement. Les médianes de rendu portent sur trois mesures. La colonne clavier mesure le temps depuis Playwright jusqu’à deux rappels `requestAnimationFrame`, commande incluse. Elle ne représente ni l’INP ni la latence manette-écran.

| Titres | Éléments DOM | LCP médian | Tâches longues par chargement | Clavier médian | Lecture API médiane¹ |
|---:|---:|---:|---:|---:|---:|
| 5 | 133 | 80 ms | 0 | 17 ms | 0,61 ms |
| 500 | 1 123 | 144 ms | 0 | 17 ms | 24,23 ms |
| 2 000 | 4 123 | 372 ms | 2 à 3 | 25 ms | 90,48 ms |

¹ Test séparé de la fonction d’enrichissement de l’API, décrit en PERF2. Ces temps ne s’additionnent pas avec ceux du navigateur.

Le CLS mesuré vaut 0 sur ces neuf chargements. La tâche la plus longue atteint **176 ms**. Le tas JavaScript observé varie de 25 à 61 Mo dans le contexte partagé entre les essais. Les variations du ramasse-miettes et les autres écrans visités empêchent de conclure à une fuite. Ces [mesures de laboratoire](https://web.dev/articles/vitals#measure_core_web_vitals_in_the_lab) ne prédisent pas le rendu avec les ressources réelles.

Les onze fichiers HTML, CSS et JS de la bibliothèque totalisent **386 266 octets** avant compression et **124 580 octets** après compression gzip locale par fichier, hors médias, OAuth et lecteur. Le module partagé représente 243 917 octets bruts. La compression réellement appliquée par le frontal public n’a pas été mesurée.

- **Preuve.** [library.tsx, lignes 126–136, 171–196 et 388–399](../apps/web/src/library.tsx#L388) crée toutes les cartes et cherche les favoris dans un tableau. [Shelf.tsx, lignes 13–45](../apps/web/src/features/library/Shelf.tsx#L13) diffère le chargement des images après les huit premières. Les éléments DOM restent tous créés.
- **Correction et validation.** Indexer les favoris avec un ensemble, puis limiter le rendu aux cartes visibles et à leurs voisines si les grands catalogues sont représentatifs. Garder la carte focalisée montée. Sur le même poste, viser moins de 100 ms pour la plus longue tâche à 2 000 titres et conserver la navigation rapide de bout en bout, y compris au clavier et à la manette.

### PERF2 · P2 · Vérifications synchrones d’images sur le processus du flux · Mesuré · M

[La lecture du catalogue](../apps/api/src/server.ts#L652) appelle [catalog.ts, lignes 17–41](../apps/api/src/catalog.ts#L17) à chaque chargement. Pour chaque titre, trois illustrations peuvent provoquer trois appels `existsSync`. Le même processus relaie les WebSockets.

Le test local appelle `catalog()` avec un fichier de métadonnées synthétique, trois noms d’illustrations valides par titre et des fichiers absents. Après un échauffement, cinq répétitions donnent de 86,89 à 93,48 ms pour 2 000 titres. La durée inclut la lecture asynchrone du JSON et son analyse. Elle ne mesure pas directement le blocage de la boucle Node ni une perte de trame.

Conserver un instantané validé, le renouveler hors du chemin des requêtes lors du remplacement atomique de [metadata.json](../apps/worker/enrich.py#L44), et borner les lectures asynchrones. Tester une image absente, une publication simultanée et un cache corrompu. À révision inchangée, éviter tout contrôle synchrone par image et vérifier que l’ordre et l’historique restent propres au compte.

## Architecture, exploitation et livraison

### T1 · P2 · Présence du propriétaire et retour après redémarrage · Risque documenté · M

[DesktopGate](../apps/api/src/notifications.ts#L14) conserve en mémoire la présence du propriétaire, le délai de protection et la décision en cours. Au redémarrage, sans nouveau signal, l’état initial vaut « absent ». [La réservation](../apps/api/src/server.ts#L587) accepte cette situation pour un joueur déjà autorisé. Le remplacement de [l’unique réplique](../apps/infrastructure/app/ui.tf#L100) interrompt également le flux. Ce comportement est [documenté](monorepo.md#agent-dapprobation-windows). Il ne supprime pas le contrôle des rôles et des jeux.

Si la présence doit protéger la console pendant une reprise, distinguer démarrage, absence confirmée et agent déconnecté. Conserver l’échéance de dernière présence active ou demander une première synchronisation bornée. Tester un redémarrage pendant une demande et pendant une partie. Aucun accord en attente ne doit être rejoué. Conserver une seule réplique tant que les connexions et la prise de contrôle restent locales au processus.

### T2 · P2 · Diagnostic et reprise après incident insuffisamment vérifiables · Code · M

[Fastify](../apps/api/src/server.ts#L224) transforme plusieurs erreurs en réponse vide 503 sans journal technique corrélé. [Le contrôleur de flux](../apps/api/src/stream.ts#L87) ferme la salle en cas d’erreur de validation, et [l’agent](../services/owner-approval/Program.cs#L155) réessaie sans journaliser la cause. Les événements métier et journaux Nginx apportent des éléments mais ne permettent pas toujours de relier une panne à sa dépendance.

Les [sondes de disponibilité](../apps/infrastructure/app/ui.tf#L178) et la [procédure de sauvegarde](monorepo.md#sauvegarde-et-retour-arrière) existent. Aucun exercice automatisé de restauration coordonnée PostgreSQL et profils Windows n’apparaît dans la CI. Le volume du portail est de [1 Gio](../apps/infrastructure/portal-database/main.tf#L63). La politique de conservation et les alertes externes n’ont pas été vérifiées.

Ajouter des journaux structurés sans identité, cookie ni clé, avec identifiant de requête, phase, durée et catégorie d’erreur. Suivre la saturation du volume, les erreurs de dépendances et les délais de lancement. Tester une indisponibilité de la base et un blocage du processus séparément. Éviter les redémarrages en cascade en distinguant [disponibilité et vivacité](https://kubernetes.io/docs/concepts/workloads/pods/probes/). Chronométrer une restauration sur données fictives avec contrôle des correspondances de profils.

### T3 · P2 · Écart entre la CI et les configurations déployables · Code · M

[Le banc PostgreSQL](../scripts/test-postgres.mjs#L17) démarre PostgreSQL 17 avec le rôle initial. [Terraform](../apps/infrastructure/portal-database/main.tf#L123) référence PostgreSQL 18.7 avec un rôle applicatif restreint. [La CI](../.github/workflows/check.yml#L25) valide trois racines Terraform sur cinq et les tests Windows ciblent surtout l’agent et les sauvegardes. Les builds .NET des deux services et les contrôles d’accessibilité ne figurent pas dans ce workflow.

Ajouter PostgreSQL 18.7 par digest avec le bon point de montage, appliquer les permissions et exercer le rôle `portal`. Conserver la version 17 si une compatibilité est requise. Ajouter les racines `access-secrets` et `catalog-secrets`, le contrôle du minuteur, les builds Windows avec dépendance HID qualifiée, le rendu Nginx et des tests axe sur les écrans critiques. Le résultat attendu est une CI sans accès cluster ni secrets réels qui reproduit les contrôles réussis ci-dessous et détecte les régressions S1, U1 et A1.

### T4 · P3 · Capacité de publication des illustrations · Risque · S

[Le script d’export](../apps/infrastructure/scripts/Export-HollyPlayLibrary.ps1#L27) limite les dimensions. [Terraform](../apps/infrastructure/app/ui.tf#L20) regroupe les fichiers par jeu ou par trois archives. Ce découpage ne garantit pas que la taille totale reste sous la [limite de 1 Mio par ConfigMap](https://kubernetes.io/docs/concepts/configuration/configmap/#configmap-object). Le manifeste complet est aussi stocké dans [une seule ConfigMap](../apps/infrastructure/app/access.tf#L10). Aucun dépassement réel n’a été mesuré.

Contrôler le poids cumulé des données avant publication et regrouper selon les octets. Vérifier deux lots encadrant la limite. Pour les gros catalogues, privilégier un volume ou un stockage d’objets avec les mêmes contrôles d’accès.

### T5 · P3 · Responsabilités concentrées dans le serveur et le lecteur · Code · L

[server.ts](../apps/api/src/server.ts#L74) compte 871 lignes et réunit intégration de la passerelle, identité, arbitrage et routes. [viewer.ts](../apps/web/src/viewer.ts#L211) en compte 833 et coordonne commandes, interface, reprise et surveillance du jeu. Le risque porte sur les transitions et les annulations lors d’un changement simultané de session. Le dépôt possède déjà des points de séparation utiles dans les contrats partagés et le module de flux.

Extraire progressivement l’arbitrage de place et la récupération du lecteur en modules testables avec une horloge et des transports injectables. Ne pas dupliquer le verrou ni l’état de salle. Conserver les routes et formats actuels. Rejouer les tests de concurrence, de reprise et de prise de contrôle à chaque extraction.

<a id="verification"></a>

## Vérifications réalisées

| Contrôle isolé | Résultat et portée |
|---|---|
| Copie et compilation | Node 24.12.0, Yarn 4.18.1, `install --immutable` puis `corepack yarn check` réussis. Yarn signale des dépendances complémentaires non satisfaites et des scripts d’installation désactivés. Génération Prisma, Vite, TypeScript, ESLint et Prettier réussis. |
| Contrats et API | 1 test Vitest et 6 tests API réussis. Identité, autorisations, concurrence, métadonnées, observation, prise de contrôle, révocation, décision Windows et notifications. |
| PostgreSQL | `corepack yarn test:postgres` réussi sur 17. Même suite rejouée sur l’image 18.7 du manifeste en adaptant le montage temporaire. Par version, 1 test d’import et 8 tests API/base réussis, avec recouvrement des tests API. Trois migrations sur chaque base vide. Cas S3 séparé avec les droits SQL applicatifs sur les deux versions. |
| Navigateur du projet | Cinq scripts Playwright réussis. Horloge audio, profils de qualité, FR/EN et langue de repli, avatar, approbation, consentement, observation, réveil simulé, reprise, manette et récupération après bureau protégé. |
| Navigateur complémentaire | Chrome 158.0.8127.108, Playwright et axe-core 4.14.1. 21 analyses, 9 chargements chronométrés et scénarios supplémentaires décrits dans les fiches. [Résultats détaillés](audit-complet/mesures.json). |
| Python | `python -B -m unittest discover -s apps/worker/tests` réussit les 3 tests des fournisseurs. Au moment du contrôle, les fiches PyPI des quatre versions de [providers.txt](../apps/worker/providers.txt) renvoient une liste d’avis vide. Cela ne couvre pas les bibliothèques système des images. |
| Windows | PowerShell 7.7.0. Tests PlayerProfiles, LarpSaves et LarpSync réussis avec fichiers jetables. Agent d’approbation compilé en mode `-BuildOnly` avec répertoire applicatif temporaire. |
| Services .NET | SDK 10.0.405 temporaire. Compilation de SessionControl et DualSense avec la référence HID disponible localement, sans erreur ni avertissement. Politique de 1 024 combinaisons de touches validée. Neuf contrôles du [minuteur](../services/session-control/SessionIdleTimer.cs#L6) avec horloge fictive, incluant la frontière à 600 s, une reconnexion, un compteur inconnu et un changement de processus. |
| Docker et Rust | Builds web, API, worker et gateway réussis. Après le premier build en cache, nouvelle exécution de l’étape Rust dans une copie avec quatre tâches Cargo. Les deux tests de [continuité et récupération audio](../apps/gateway/audio_rollover.rs) passent. |
| Infrastructure | `terraform fmt -check -recursive` réussi. Initialisation sans backend et `validate` réussis sur les cinq racines. `nginx -t` réussi dans l’image web sans réseau avec deux rendus synthétiques du modèle, réveil et appairage tous deux activés puis tous deux désactivés. Aucun plan ni déploiement. |
| Dépendances JavaScript | Les deux audits Yarn, toutes dépendances puis production, renvoient 1. Détails et vérification de l’image dans S4. |

### Comment relire les preuves

Les essais complémentaires utilisent le build Vite et le principe d’interception de [library.cjs](../tests/e2e/library.cjs#L133) et [administration.cjs](../tests/e2e/administration.cjs#L55). Toutes les requêtes applicatives du banc complémentaire ont été simulées ou interrompues. Les identités et titres des captures sont fictifs. L’absence de jaquettes dans ces captures est volontaire. Le banc additionnel était temporaire et ses scénarios sont décrits dans les fiches pour leur intégration ultérieure.

- **Affichage.** Bibliothèque FR et EN aux dimensions 320 × 568, 390 × 844, 844 × 390, 768 × 1 024, 1 280 × 720, 1 440 × 900, 1 920 × 1 080 et 3 840 × 2 160. Contrôle complémentaire à 640 × 360 et essai d’espacement du texte à 320 px. Pas de débordement détecté sur les contrôles principaux hors carrousel dans les deux langues. Les autres écrans ont été échantillonnés sur mobile et ordinateur.
- **Interaction.** Clavier, souris, toucher émulé et manette simulée. Avec une recherche remplie, le premier Échap efface le champ natif dans Chrome et le suivant ferme la boîte en restituant le focus à la recherche. Les dialogues et la réduction des animations sont à préserver.
- **Mesures.** Dans le JSON, `axeRuns` contient les règles en échec, les contrôles incomplets et le nombre de règles réussies. `browserRuns` donne les durées en millisecondes, la taille du tas en octets, le nombre d’éléments et le CLS sans unité. `ready` correspond à `loadEventEnd`, pas au moment où le catalogue est utilisable. `catalogMs` regroupe les cinq répétitions par taille pour PERF2.

### Points forts à préserver

- [Vérification Google](../apps/api/src/identity.ts#L52), nonce à usage unique, cookies `__Host-` sécurisés, contrôle d’origine des POST et authentification des WebSockets. Les jetons de session sont hachés en base.
- [Arbitrage transactionnel](../packages/database/src/index.ts#L142) de la place, refus des confirmations périmées, nouvelle vérification après l’accord humain et contrôle périodique des connexions actives.
- [Relais de réveil](../services/wake-relay/wake-relay.py#L43) avec cible configurée, temporisation et vérification de clé. [Contrôle Windows](../services/session-control/Program.cs#L135) sérialisé et seconde vérification avant fermeture automatique.
- [Publication atomique des métadonnées](../apps/worker/enrich.py#L44), restrictions sur les images et séparation de la politique de lancement. [Synchronisation des sauvegardes](../apps/infrastructure/scripts/LarpSaves.ps1#L73) avec contrôle des empreintes et refus des divergences.
- [Horloge audio](../apps/web/moonlight/audio.mjs#L46) avec correction progressive et traitement des excès, contrôle de la file WebSocket et [adaptation de la qualité](../apps/web/src/features/settings/quality.ts#L32) aux capacités du client.
- Conteneurs du portail et de la passerelle sans privilèges, droits SQL distincts, réseau filtré dans les manifestes, vérification des sources Moonlight et absence de cache de données privées dans le service worker.

### Limites de conclusion

Le travail local ne certifie ni la production ni la conformité WCAG complète. Il ne couvre pas une authentification Google réelle, la réception de notifications, le réseau du cluster, les politiques effectivement appliquées, une restauration des données réelles ou un audit exhaustif des dépendances natives. Le contrôle des secrets a porté sur leurs chemins et leur traitement dans les sources, sans lire les valeurs locales.

Restent à qualifier sur un environnement dédié, avec un propriétaire et un invité de test, la séparation réelle des bureaux, le basculement UAC, la coexistence Moonlight natif et web, l’arrêt après perte du réseau et la reprise de sauvegardes. Mesurer aussi la latence entrée-écran, les images perdues, le débit, les files audio et la charge GPU sur une vraie session. Tester avec une manette physique, NVDA ou VoiceOver, un zoom réel de 200 % et 400 %, Safari et Firefox. Aucun réveil, lancement de jeu, appel au portail public ou envoi de notification n’a été effectué.

<a id="actions"></a>

## Plan de correction

| Ordre | Responsable proposé et travaux | Condition de sortie |
|---|---|---|
| **1 · Avant livraison** | Web et API pour S1 et U1. Infrastructure et Windows pour S2. | Révocation sans données résiduelles, concordance entre focus et jeu demandé, protection intermachine démontrée ou corrigée. |
| **2 · Fiabilité et confidentialité** | Web, API et base pour S3, S4, R1 à R4 et U3. | Cycle de vie des appareils explicite, dépendances corrigées, erreurs différenciées, démarrage dégradé et état du PC fiables. |
| **3 · Accessibilité et commandes** | Web pour A1 à A3 et U2. | Rejouer les 21 analyses, mesurer les contrastes manuellement, vérifier les raccourcis et l’absence de lancement involontaire. |
| **4 · Exploitation et performances** | API, plateforme et web pour T1 à T3, PERF1 et PERF2. | Reprise et restauration testées, CI alignée sur les versions cibles, comparaison des mêmes mesures sans régression de navigation ou de flux. |
| **5 · Prévention** | Plateforme et équipe applicative pour S5, T4 et T5. | Politique navigateur validée, contrôle de capacité avant publication et extraction progressive sous couverture des tests. |

La phase d’audit initiale s’est limitée au rapport et aux preuves. Les changements ultérieurs sont consignés dans le [suivi](suivi-audit.md).
