# HollyPlay · Mise en production du 16 décembre 2026

**[Portail public](https://hollyplay.chbrx.com) en service.** Le contrôle final a trouvé cinq déploiements prêts sur cinq, aucun redémarrage de conteneur dans les pods présents, aucune réservation active et la session Windows arrêtée. Un nouveau plan Terraform ne signale aucun écart.

## Livraison

| Composant | Version ou opération |
|---|---|
| API | Préfixe du digest SHA-256 `4310b0348236` |
| Web | `70f3a956f1b3` |
| Worker et relais de réveil | `ffc5a3a33893` |
| Passerelle Moonlight | `dd8cf4f40a30`, conservée |
| Windows | Relais de session et DualSense publiés en Release win-x64. Agent d’approbation mis à jour. |
| Terraform | Cinq ressources mises à jour, aucune création ni suppression dans le plan appliqué. Deux Secrets TLS provisionnés séparément. |
| Base | Aucun changement de schéma. Export PostgreSQL chiffré par DPAPI et vérification de la liste des sept tables de données dans l’archive. |

Le premier plan aurait supprimé une ConfigMap sans illustration. Le [module de publication](../apps/infrastructure/app/publication/main.tf) conserve désormais ce groupe vide. Les cinq tests de publication passent. Les scripts Windows sélectionnent les certificats valides avec le même mécanisme que les relais. L’installateur de l’agent attend la fin de l’ancien processus avant de remplacer son exécutable.

## Résultats observés

- Avant la bascule, connexion Google avec le compte propriétaire, agent présent, bureau isolé 1 920 × 1 080, fermeture puis nouvelle vérification de la disponibilité. Aucun jeu lancé.
- Deux négociations TLS 1.3 mutuelles avec l’identité de maintenance sous Windows. Dans un pod temporaire, validation de Nginx avec la configuration du plan et test du vrai serveur de réveil sur le bouclage. Seul le certificat client de réveil a été accepté. Pod supprimé après le test.
- Avant remplacement des services, vérification de l’absence de réservation et de l’arrêt d’OpenStream. Remplacement coordonné des deux relais, rotation de la clé de commande et application du plan approuvé. Les premières sondes de disponibilité ont échoué pendant le démarrage puis sont passées au vert.
- Après la bascule, [contrôle public](../scripts/check-portal.mjs) réussi sur 33 requêtes, dont 24 réponses 200, une redirection, sept refus 401 et un refus 403 attendus. Les modules comparés correspondent au build local. Depuis le pod Web, santé du réveil en HTTPS à 200, contrôle Windows refusé à 403 sans la clé complémentaire et accepté à 200 via l’API munie de la clé.
- Nouvelle session Windows depuis Chrome. Vidéo en 1 920 × 1 080, lecture en progression au-delà de 40 secondes, rechargement du lecteur, reprise au même format et fermeture depuis les options. Le relais interactif a répondu à la requête d’état et accepté une connexion WebSocket sans injection de commandes.
- Déconnexion du navigateur de test dans un second onglet. Le premier onglet a réaffiché la connexion et retiré les contrôles d’administration et la bibliothèque. Aucun rapport CSP ni erreur Nginx relevés dans le journal du nouveau pod pendant la vérification.

## Exploitation et échéances

La [rotation automatique des certificats privés](rotation-tls.md) est installée. Les sept identités privées expirent le **16 décembre 2027** et leur première rotation est prévue à partir du **17 août 2027**. La procédure conserve le modèle des autorités à usage unique. En cas de compromission, retirer immédiatement les empreintes et autorités concernées. Voir [la procédure des relais](suivi-audit.md#mise-en-service). Les deux certificats publics gérés par cert-manager étaient prêts, avec échéance au 13 mars 2027.

Les anciens digests, binaires, configurations protégées et l’archive de base sont conservés dans le répertoire local restreint `.local/release/mtls-20261216/`, exclu de Git. Les fichiers DPAPI nécessitent le compte Windows émetteur. Pour revenir en arrière, préserver les données de jeu, vérifier l’absence de joueur, coordonner les versions des relais, du protocole et de la clé de commande avec les images et le modèle Nginx compatibles. Un simple retour aux anciens digests laisserait les protocoles incompatibles. Ne pas restaurer la base pour un simple changement de version sans migration.

La politique CSP élargie reste en observation. Les vérifications n’incluent ni un réveil depuis une extinction physique, ni les effets sur une manette matérielle, ni la livraison d’une notification push sur un appareil externe. Le contrôle de capacité du volume a été exécuté ponctuellement. Aucune alerte externe n’a été créée.
