# ADR 0002 · Qualification de l’hôte de jeu

**Statut** — TermWrap et OpenStreamMultiSeat retenus pour le prototype Windows 11 Famille. Deux sessions Windows actives observées le 11 décembre 2026.

Une session de jeu distante doit avoir un contexte graphique indépendant de la console, un compte standard et des données isolées. Les permissions locales, les entrées, l’affichage et l’audio doivent être vérifiés pendant une vraie partie. Un écran virtuel ou un lanceur plein écran seul ne fournit pas cette garantie. Les limites d’une session Windows partagée doivent être évaluées sur les versions et logiciels de l’hôte retenu.

TermWrap 0.7 fournit la session RDP à OpenStreamMultiSeat 2.3.2. L’installation appelle le service avec les exécutables de la release vérifiée et utilise l’affichage virtuel RDP standard. Le POC s’exécute en boucle locale. Microsoft limite la prise en charge du rôle hôte RDP aux éditions compatibles. L’usage avec des tiers demeure soumis aux licences Windows et des jeux. [POC TermWrap](../poc-termwrap.md) · [Conditions Windows](https://www.microsoft.com/fr-fr/useterms)

L’agent n’active une configuration de jeu qu’après vérification du compte, de la session et des capacités attendues. Les opérations doivent rester valables pour une session de test indépendante ou pour un hôte dédié. Tant que le contrôle matériel, la licence et l’isolation restent bloqués, limiter le code au diagnostic de faisabilité.
