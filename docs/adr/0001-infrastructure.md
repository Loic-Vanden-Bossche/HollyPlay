# ADR 0001 · Structure d’infrastructure de HollyFilms V3

**Statut** — Acceptée pour la future implémentation.

HollyFilms V3 regroupe ses ressources Kubernetes dans `apps/infrastructure`, avec des modules `database`, `app` et `domain`, un état séparé par application et un déploiement par digests GHCR. Son Job de migration s’exécute avant le rollout. Reprendre ce vocabulaire et ce cycle permet d’exploiter HollyGaming avec les mêmes outils. [Infrastructure HollyFilms V3](https://github.com/Loic-Vanden-Bossche/HollyFilmsV3/tree/master/apps/infrastructure)

Utiliser Terraform comme source des ressources applicatives Kubernetes. Exiger un contexte de cluster explicite et un état propre à HollyGaming. Le backend distant est configurable à l’initialisation. Le cluster, l’identité et les services d’exploitation restent sous la responsabilité de la plateforme. L’état Terraform contient des références de Secrets et doit lui aussi rester protégé. Les valeurs sont injectées hors de Terraform.

Choisir Gateway API sur un Gateway maintenu pour la future entrée publique. Cilium est le premier candidat sur le cluster existant, sous réserve de confirmer sa version, ses CRD, Envoy, son mode kube-proxy et la manière dont le Gateway reçoit une adresse publique. Le module `domain` gère les routes et le certificat applicatifs. L’intégration TLS dépend de la configuration du Gateway et de cert-manager partagés. Ingress NGINX a été retiré en mars 2026. [Kubernetes](https://kubernetes.io/blog/2026/01/29/ingress-nginx-statement/), [prérequis Cilium](https://docs.cilium.io/en/stable/network/servicemesh/gateway-api/gateway-api/)

Le choix de Terraform évite de maintenir deux descriptions des mêmes ressources. L’environnement local utilisera Compose pour les dépendances de développement. Les migrations, les règles réseau et les tests de restauration arrivent avec les premiers conteneurs applicatifs, après le jalon de faisabilité.
