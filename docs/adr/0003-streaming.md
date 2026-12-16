# ADR 0003 · Chemins Moonlight et WebRTC

**Statut** — Moonlight retenu comme client natif. Intégration navigateur à qualifier.

Tester le client natif Moonlight avec appairage par instance et revérification de la révocation. Le portail présente l’adresse, la procédure d’appairage et de reprise, ainsi que les limites de qualité mesurées. Le CLI Qt existe. Une ouverture automatique via le navigateur dépend de la plateforme et des clients testés. [Versions et preuves](../feasibility.md#composants-examinés)

Pour WebRTC, commencer avec le build Sunshine livré par OpenStreamMultiSeat 2.3.2 et le client WebRTC OpenstreamCo en boucle locale. Qualifier Chrome ou Edge, l’appairage, les entrées, l’audio et la reprise. Moonlight-Web en mode passerelle reste une option si l’intégration navigateur le demande. Vérifier la licence de redistribution du client avant de l’héberger avec le portail. [POC TermWrap](../poc-termwrap.md)

Le média et les entrées circulent directement entre le joueur et le serveur de streaming lorsque le réseau le permet. La signalisation peut traverser le proxy WSS authentifié du portail. Coturn est facultatif et sert uniquement de relais si son intégration est validée. Tester l’accès natif depuis Internet avec les ports requis par les clients ciblés et une révocation confirmée. Un VPN facultatif peut protéger le natif. Le navigateur doit fonctionner depuis Internet sans VPN. Les interfaces d’administration restent privées.
