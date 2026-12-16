# Rotation TLS de HollyPlay

## État vérifié le 16 décembre 2026

| Périmètre | Gestion | Prochaine tentative | Échéance actuelle |
| --- | --- | --- | --- |
| Portail et administration | cert-manager, deux objets Certificate prêts | 11 février 2027 | 13 mars 2027 |
| Sept identités privées | Tâche Windows `HollyPlay TLS Rotation` | À partir du 17 août 2027 à 00 h 56 UTC | 16 décembre 2027 à 16 h 58 UTC |

La tâche s'exécute sous SYSTEM au démarrage et chaque jour à 03 h 17, 09 h 17, 15 h 17 et 21 h 17, heure du poste. Elle rattrape une exécution manquée et réessaie trois fois à 30 minutes d'intervalle après une erreur. La date de rotation privée correspond aux deux tiers de la durée réelle du premier certificat à renouveler. Ce choix reprend le [seuil par défaut de cert-manager](https://cert-manager.io/docs/usage/certificate/). La tâche surveille les certificats publics sans intervenir dans leur émission.

L'installation a validé le renouvellement du jeton dédié, les deux négociations mutuelles locales, la santé du réveil et du contrôle, les empreintes des fichiers projetés et quatre remplacements simulés par le serveur Kubernetes. Une commande extérieure à la liste a été refusée. La tâche a terminé avec le code 0. La bascule réelle et les redémarrages des relais restent à observer lors de la première échéance. Aucun certificat valide n'a été remplacé pendant l'installation.

## Déroulement

1. Vérifier les paires et les empreintes des trois serveurs, des trois clients Nginx et du client de maintenance. Reporter les étapes si une réservation existe, si OpenStream n'est pas arrêté, si un client est connecté ou si Sunshine ou le relais interactif fonctionne. Ces contrôles ne constituent pas un verrou sur les nouvelles réservations.
2. Produire des clés RSA 3 072 bits distinctes et des certificats de 365 jours. Créer trois autorités à usage unique et ne conserver aucune clé de signature. Valider les futures versions des deux Secrets en simulation. Enregistrer l'étape et les données de reprise sous DPAPI pour SYSTEM.
3. Étendre la confiance de Nginx, puis remplacer le serveur de réveil avec les deux autorités clientes. Attendre la [projection des Secrets](https://kubernetes.io/docs/concepts/configuration/secret/#using-secrets-as-files-from-a-pod) et comparer les condensats avant chaque rechargement. Nginx valide sa configuration puis effectue un [rechargement gracieux](https://nginx.org/en/docs/control.html).
4. Accepter les anciennes et nouvelles empreintes Windows, installer les certificats avec les permissions de chaque service, tester les négociations locales et relancer le contrôle de session. Le serveur DualSense interactif charge le certificat à la prochaine ouverture de session. Basculer les clients Nginx et vérifier le réveil, le proxy et la maintenance authentifiée.
5. Conserver les anciennes autorisations clientes au moins 24 heures. Retirer ensuite l'ancienne autorité cliente du réveil, les anciennes empreintes Windows puis les anciens certificats Windows identifiés par leurs empreintes. Le réveil et le contrôle peuvent être brièvement indisponibles lors de leurs redémarrages. La procédure ne redémarre ni le portail ni la passerelle vidéo.

En cas d'erreur pendant une bascule Kubernetes, le script tente de rétablir les données de l'étape précédente. Une modification concurrente inconnue bloque l'écriture. La prochaine exécution reprend au dernier point enregistré. Ne pas supprimer `pending.dpapi` et ne pas exécuter manuellement la rotation sous un autre compte. En cas de compromission, révoquer les accès concernés sans attendre la fenêtre normale.

## Surveillance et reprise

Consulter le journal Windows **Application**, source **HollyPlay TLS**. Les événements 100 à 103 signalent les contrôles, simulations, rotations et installations. Les événements 201 et 202 signalent un report ou un certificat public à vérifier. Les erreurs 301 et 302 indiquent un échec d'exécution ou d'installation. Les alertes restent locales. Aucun message externe n'est envoyé.

```powershell
Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='HollyPlay TLS'} -MaxEvents 10 |
    Select-Object TimeCreated,Id,Message
Get-ScheduledTaskInfo -TaskName 'HollyPlay TLS Rotation'
kubectl -n hollygaming get certificate
```

Dans une console administrateur, utiliser `Start-ScheduledTask -TaskName 'HollyPlay TLS Rotation'` pour relancer un contrôle. Si la tâche ne démarre plus, vérifier le chemin de PowerShell 7.5 ou supérieur sous Program Files, kubectl fourni par Docker Desktop et la connectivité au cluster. Le poste doit fonctionner régulièrement. Le jeton de 90 jours est renouvelé quand il reste moins de 60 jours. Après une indisponibilité dépassant la validité restante du jeton, utiliser un accès Kubernetes administrateur valide et lancer `Install-RelayRotation.ps1 -RefreshAccessOnly` depuis le répertoire des scripts pour le réamorcer sans écraser une reprise.

## Installation ou mise à jour

Les [scripts](../apps/infrastructure/scripts/relay-tls/) ciblent cette installation précise. Les droits et la règle d'admission sont indépendants de Terraform. Le compte de service peut lire et remplacer les deux Secrets TLS, lire les deux objets Certificate, renouveler son propre jeton et identifier les pods du namespace. La règle d'admission restreint les commandes dans les pods aux arguments exacts de [commands.json](../apps/infrastructure/scripts/relay-tls/commands.json) pour ce seul compte. En cas de désinstallation, retirer le RoleBinding avant la règle d'admission. Ni le fichier de configuration administrateur ni les clés privées ne doivent être copiés dans le dépôt.

Depuis la racine du dépôt, sur le PC hôte, dans PowerShell administrateur avec le contexte Kubernetes du portail, exécuter les commandes suivantes. Le premier appel de configuration vérifie le plan côté serveur. L'installateur vérifie les services avant d'enregistrer la tâche. Les fichiers installés dans `C:\Program Files\HollyGaming\RelayTLS` sont réservés aux administrateurs et à SYSTEM.

```powershell
./apps/infrastructure/tests/RelayRotation.ps1
./apps/infrastructure/scripts/relay-tls/Set-RelayAccess.ps1
./apps/infrastructure/scripts/relay-tls/Set-RelayAccess.ps1 -Apply
./apps/infrastructure/scripts/relay-tls/Install-RelayRotation.ps1
```

Le test isolé vérifie l'émission, le délai de rotation, la coexistence des autorités et des empreintes, le report pendant une partie, la restauration après une panne simulée du réveil, la reprise DPAPI et le retrait final. Il ne contacte aucun serveur.
