# LarpCity sur HollyPlay

## Mettre à jour la version Windows

Fermer le jeu sur le PC et attendre l’arrêt de la session de jeu Windows. Depuis la racine du dépôt, dans PowerShell 7.4 ou ultérieur ouvert en administrateur, exécuter la commande suivante.

```powershell
.\apps\infrastructure\scripts\Update-LarpCity.ps1
```

La source est `%LOCALAPPDATA%\CNF-Larp-Community`. L’outil vérifie le nouveau binaire, ses bibliothèques et les ressources de rendu. Il prépare une copie de `cache\shaders` et de `cache\pipelines`, puis contrôle les différences avec Robocopy. Prévoir la taille d’un cache supplémentaire. Les anciennes versions se trouvent sous `C:\ProgramData\HollyPlay-Larp\Archive`. Les sauvegardes, options et variables personnelles restent hors de ce processus.

## Jouer avec sa progression

Lancer le jeu localement comme d’habitude ou utiliser la fiche LarpCity dans HollyPlay avec le compte Google propriétaire. Terminer la partie et quitter le jeu avant de changer de client. Fermer uniquement l’onglet peut laisser le jeu ouvert. Ne pas lancer deux parties en parallèle.

La tâche Windows `HollyPlay Larp Save Sync` s’exécute sous le compte local du propriétaire, sans élévation. Elle recopie le dossier `data\7952987A\saves` au lancement du profil propriétaire et répercute les modifications à la fermeture du jeu. Les paramètres graphiques, journaux, temps de jeu, fichiers de succès et caches ne font pas partie des sauvegardes synchronisées. Les invités ont leur propre dossier de données. Le cache graphique de la session de jeu Windows est commun.

## Récupération

Si les deux copies ont changé, si un emplacement a disparu côté HollyPlay ou si des fichiers sont incomplets, la synchronisation se bloque. Fermer le jeu, conserver les deux arborescences et consulter `C:\ProgramData\HollyPlay-Larp\Private\errors.log`. Les instantanés précédents sont dans ce même répertoire privé. La copie HollyPlay se trouve dans `C:\ProgramData\HollyPlay-Larp\Owner\data\7952987A\saves`. Vérifier les deux versions avant toute restauration. Le fichier `last.sha256` est la dernière empreinte commune.

Le script `Install-LarpSync.ps1 -ExpectedOwner $owner` doit être lancé dans le compte Windows du propriétaire, avec son adresse Google vérifiée dans `$owner`. Il est réservé au provisionnement initial. Il refuse de réinitialiser une installation existante. Les sauvegardes HollyPlay de la première bascule sont conservées sous `Archive\first-install`.

## Fenêtre en arrière-plan

Pendant un flux de jeu web, HollyPlay tente trois fois de réactiver la fenêtre de LarpCity si Windows la réduit ou si une autre application prend le premier plan. Si elle reste en arrière-plan, choisir **Restaurer la fenêtre du jeu** à la souris ou avec la flèche gauche puis ✕ / A. La partie reste ouverte. Le relais vérifie la session, l’exécutable et l’instance avant de demander le premier plan. Cette action est indisponible sur le bureau sécurisé, dans le mode bureau et en observation. Le chargement reste affiché tant que la fenêtre et les nouvelles images du flux ne sont pas confirmées.
