# HollyGaming

HollyPlay permet d’accéder depuis un navigateur aux jeux déjà installés sur un PC Windows. Le portail lance directement les jeux dans une session dédiée. Sunshine encode la vidéo et la passerelle Kubernetes la transmet au navigateur. Moonlight natif ouvre le bureau de jeu Windows via « Desktop ».

[Reconstruction depuis un dépôt vierge](docs/reconstruction.md) · [Exploitation TLS](docs/rotation-tls.md) · [Déploiement](docs/monorepo.md)

## État du projet

**Portail** · [hollyplay.chbrx.com](https://hollyplay.chbrx.com). Après connexion Google et approbation par le propriétaire, le joueur accède au catalogue, même quand le PC est éteint. Sélectionner une jaquette réveille le PC si nécessaire et prépare la session OpenStreamMultiSeat. [Comptes, administration et limites des profils](docs/hollyplay.md#accès-et-administration)

Le monorepo Yarn sépare le portail, les services et Terraform. Les comptes et l’historique sont dans PostgreSQL. Voir [Développement, tests et livraison des images par digest](docs/monorepo.md).

## Dépôt

| Chemin | Contenu |
| --- | --- |
| [apps/web](apps/web/) | Interface React, Vite et client de streaming. |
| [apps/api](apps/api/) | Fastify, identité et contrôle du flux. |
| [apps/worker](apps/worker/) | Catalogue, illustrations et métadonnées. |
| [packages](packages/) | Contrats TypeScript, Prisma et migrations. |
| [services](services/) | Services Windows et Wake-on-LAN. |
| [tests/e2e](tests/e2e/) | Parcours navigateur Playwright. |
| [`apps/infrastructure`](apps/infrastructure/) | Workspace d’infrastructure, diagnostic Windows et mise en service du POC. |
| [`docs/architecture.md`](docs/architecture.md) | Architecture cible, flux réseau, cycle de vie, modèle relationnel et observabilité. |
| [`docs/feasibility.md`](docs/feasibility.md) | Versions examinées, constats et protocole de validation. |
| [`docs/poc-termwrap.md`](docs/poc-termwrap.md) | Session RDP isolée, catalogue local et procédure de qualification. |
| [`docs/hollyplay.md`](docs/hollyplay.md) | Bureau de jeu, catalogue Steam et déploiement du portail HTTPS. |
| [`docs/adr`](docs/adr/) | Décisions sur le déploiement, l’isolation Windows et le streaming. |

## Relever la configuration du PC de jeu

Depuis la racine du dépôt, sur le PC Windows avec PowerShell 7, dans un terminal utilisateur standard :

```powershell
pwsh -NoProfile -File apps/infrastructure/scripts/check-windows-host.ps1
```

Avec Corepack et Yarn, `corepack yarn check:host -RequireRdp -CheckAmdEncoder` vérifie également l’écoute RDP locale et exécute le test H.264 avec FFmpeg. La création d’une session graphique et le streaming sont vérifiés séparément dans le POC.
