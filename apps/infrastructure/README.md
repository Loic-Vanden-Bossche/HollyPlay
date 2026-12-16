# Infrastructure HollyGaming

Les commandes de construction, de migration et de vérification figurent dans le [guide de livraison](../../docs/monorepo.md). Le [guide du PC de jeu](../../docs/hollyplay.md) décrit les relais Windows, le catalogue local et les paramètres de l’installation.

La [rotation des certificats TLS](../../docs/rotation-tls.md) couvre les relais privés Windows et Kubernetes ainsi que la surveillance des certificats publics.

Le [guide de reconstruction](../../docs/reconstruction.md) précise l’ordre des opérations et les entrées externes. Le profil de site, les flux réseau, la liste des jeux et les références d’images sont versionnés dans `site.json`, `network.json`, `games.json` et `release.json`.

## Ressources déployées

| Emplacement | Responsabilité |
| --- | --- |
| Racine | Namespace `hollygaming`, variables, modules et sorties. |
| `app/` | Passerelle Moonlight, frontal Nginx et API Fastify, catalogue, réveil, volumes et politiques réseau. |
| `domain/` | Ingress NGINX du portail et de l’administration et certificats via cert-manager. |
| `portal-database/` | Racine Terraform indépendante pour le PostgreSQL privé du portail, son volume et ses identifiants. |
| `access-secrets/`, `catalog-secrets/` | Provisionnement indépendant des secrets d’accès et des fournisseurs. |
| `registry/` | Configuration du registre local du nœud et de son service systemd utilisateur. |
| `scripts/`, `tests/` | Configuration, diagnostic et tests du PC de jeu. |

Les états locaux et les valeurs d’installation sont ignorés par Git. Conserver une sauvegarde protégée de chaque état et des paramètres locaux. Les déploiements utilisent les digests de `images.auto.tfvars.json` générés par `scripts/Publish-HollyPlayImages.ps1` à la racine du dépôt. La base du portail et le catalogue ont des volumes distincts. Les deux anciens volumes SQLite restent protégés et déconnectés.

## Vérification de l’infrastructure avant mise en service

1. Valider le format, la configuration et les tests Terraform hors production, puis générer un plan avec le contexte cible explicite. Inspecter le plan pour détecter les remplacements de volumes et les routes ou Services publics inattendus.
2. Sur un namespace de test, vérifier que les migrations échouées bloquent le rollout, qu’un redémarrage conserve les données et qu’une sauvegarde se restaure dans une base vierge.
3. Vérifier le DNS, le certificat, la connexion Google, les probes et les règles réseau avec un compte joueur et un compte administrateur. Vérifier séparément la signalisation, les flux natifs et les flux WebRTC depuis un réseau extérieur.
4. Journaliser les identifiants de corrélation des sessions. Pour diagnostiquer une indisponibilité, vérifier dans l’ordre le portail, l’API et PostgreSQL, le dernier heartbeat de l’agent, l’instance de streaming puis la paire ICE ou le chemin GameStream. [Séquence de validation](../../docs/feasibility.md#protocole)
