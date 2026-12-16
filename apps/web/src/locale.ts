// Load synchronously before the launch overlay and the Moonlight bundle.
// English source strings double as fallbacks. Only app-owned copy goes through t().
(() => {
  const preferred = navigator.languages?.[0] || navigator.language || 'en';
  const base = preferred.split(/[-_]/)[0]!.toLowerCase();
  const language = base === 'fr' ? 'fr' : 'en';
  let locale = language;
  if (base === language) {
    try {
      locale = Intl.getCanonicalLocales(preferred)[0] || language;
    } catch {}
  }
  document.documentElement.lang = language;
  const french: Record<string, string> = {
    'The PC owner declined this request.': 'Le propriétaire du PC a refusé la demande.',
    'No reply from the PC owner. The game was not started.':
      'Le propriétaire du PC n’a pas répondu. Le jeu n’a pas été lancé.',
    'Cannot reach the PC owner right now.': 'Le propriétaire du PC est injoignable.',
    'Please wait a few seconds before asking again.': 'Patiente quelques secondes avant de réessayer.',
    'Checking availability and waiting for the owner if active…':
      'Vérification du PC et demande d’accord si le propriétaire est actif…',
    'Notifications unavailable.': 'Notifications indisponibles.',
    'Allow notifications in your browser settings.':
      'Autorise les notifications dans les réglages du navigateur.',
    'Notifications disabled on this device.': 'Notifications désactivées sur cet appareil.',
    'Game requests will appear on this device.': 'Cet appareil recevra les demandes de jeu.',
    'Disable notifications': 'Désactiver les notifications',
    'Enable notifications': 'Activer les notifications',
    'Install HollyPlay or use a compatible browser.':
      'Installe HollyPlay ou utilise un navigateur compatible.',
    'Game requests on this device': 'Demandes de jeu sur cet appareil',
    'Windows approval agent connected': 'Demandes sur Windows · Agent connecté',
    'Windows approval agent status unknown': 'Demandes sur Windows · État inconnu',
    'Access denied.': 'Accès refusé.',
    'Request timed out.': 'Délai de réponse dépassé.',
    'Check the current state before trying again.': 'Vérifie l’état actuel avant de réessayer.',
    'Windows approval agent offline': 'Demandes sur Windows · Agent hors ligne',
    'Use your browser menu to install HollyPlay.':
      'Utilise le menu du navigateur pour installer HollyPlay.',
    'Browser menu → Install app, or Share → Add to Home Screen.':
      'Menu du navigateur → Installer, ou Partager → Sur l’écran d’accueil.',
    'Install HollyPlay': 'Installer HollyPlay',
    'Your Google name and photo refresh when you sign in.':
      'Ton nom et ta photo Google sont mis à jour à chaque connexion.',
    'Sign out and back in with Google to load your name and photo.':
      'Déconnecte-toi puis reconnecte-toi avec Google pour récupérer ton nom et ta photo.',
    'Only this browser will stay signed in. Other web streams on your account will disconnect.':
      'Seul ce navigateur restera connecté. Les autres flux web de ton compte seront interrompus.',
    'Sign out elsewhere?': 'Déconnecter les autres navigateurs ?',
    'Sign out?': 'Se déconnecter ?',
    'Sign out other browsers': 'Déconnecter les autres navigateurs',
    'Other active sessions: {count}': 'Autres sessions actives · {count}',
    'Only this browser is signed in.': 'Seul ce navigateur est connecté.',
    'Checking sessions…': 'Vérification des connexions…',
    'Sessions and security': 'Sessions et sécurité',
    'Streaming and controls': 'Streaming et commandes',
    Preferences: 'Préférences',
    'Games played': 'Jeux joués',
    'Member since {date}': 'Membre depuis le {date}',
    'Gaming PC': 'PC de jeu',
    'Current session': 'Session en cours',
    Live: 'En direct',
    'Launch in progress': 'Lancement en cours',
    'Session on standby': 'Session en attente',
    'Cancel launch': 'Annuler le lancement',
    'Confirm cancellation': 'Confirmer l’annulation',
    'Launch cancelled.': 'Lancement annulé.',
    'This will release the pending launch.': 'Le lancement en attente sera annulé et la place libérée.',
    'A web player is connected.': 'Un joueur est connecté via le navigateur.',
    'A Moonlight device is connected.': 'Un appareil Moonlight est connecté.',
    'Windows is still open for another profile. No player is connected.':
      'Windows est encore ouvert sur un autre profil. Aucun joueur connecté.',
    'Another player is starting a session.': 'Un autre joueur démarre une session.',
    'The PC is unreachable. The previous session could not be verified.':
      'PC injoignable. Impossible de vérifier la session précédente.',
    'Checking Moonlight connections. Try again in a moment.':
      'Vérification des connexions Moonlight en cours. Réessaie dans un instant.',
    'PC available': 'PC disponible',
    'No gaming session is open.': 'Aucune session de jeu ouverte.',
    'No player connected': 'Aucun joueur connecté',
    'Windows is still open. No stream is active.': 'Windows reste ouvert sans diffusion en cours.',
    'Web stream': 'Navigateur',
    'Player connected': 'Joueur connecté',
    'Just now': 'À l’instant',
    '{count} min': '{count} min',
    'The session changed. Nothing was closed.': 'La session a changé. Aucune fermeture effectuée.',
    'Connected since {time}': 'Connecté depuis {time}',
    'No active web stream': 'Aucun flux web actif',
    'Native device · No Google identity': 'Appareil natif · Compte Google non identifié',
    'No accounts in this view.': 'Aucun compte à afficher.',
    All: 'Tous',
    Blocked: 'Bloqués',
    Administrator: 'Administrateur',
    Player: 'Joueur',
    Players: 'Joueurs',
    'Choose a device': 'Choisir un appareil',
    'Pairing…': 'Appairage en cours…',
    'Device paired. Select Desktop in Moonlight to open the Windows gaming desktop.':
      'Appareil appairé. Sélectionne « Desktop » dans Moonlight pour ouvrir le bureau de jeu Windows.',
    'Several devices are waiting for a PIN. Choose yours.':
      'Plusieurs appareils attendent un PIN. Choisis le tien.',
    'Incorrect PIN. Check the code in Moonlight.':
      'Le PIN a été refusé. Vérifie le code affiché dans Moonlight.',
    'No pending requests. Select the PC in Moonlight and keep the PIN on screen.':
      'Aucune demande en attente. Sélectionne le PC dans Moonlight et garde le PIN affiché.',
    'The gaming session is closed. Select Play with Moonlight in HollyPlay.':
      'La session de jeu est fermée. Sélectionne « Jouer avec Moonlight » dans HollyPlay.',
    'Pairing is unavailable. Try again in a moment.':
      'Appairage indisponible. Réessaie dans un instant.',
    'HollyPlay settings': 'Options HollyPlay',
    'Now playing': 'Partie en cours',
    Settings: 'Paramètres',
    'Close settings': 'Fermer les options',
    General: 'Général',
    Video: 'Image',
    Controls: 'Commandes',
    'Saved. Reconnect to apply your changes.': 'Enregistré pour la prochaine connexion au flux.',
    'Saved on this device.': 'Enregistré sur cet appareil.',
    'This browser couldn’t save your settings.': 'Enregistrement impossible dans ce navigateur.',
    Custom: 'Personnalisé',
    'Moonlight app': 'Moonlight natif',
    'Quit game': 'Quitter le jeu',
    'My account': 'Mon compte',
    'Full screen': 'Plein écran',
    'Advanced settings': 'Réglages avancés',
    'In a game, open this panel with PS, Xbox, View + Menu, F2, or the button at the bottom of the screen.':
      'En jeu, ouvre ce panneau avec PS ou Xbox, Vue + Menu, F2 ou le bouton en bas de l’écran.',
    'Game volume': 'Volume du jeu',
    Mute: 'Couper le son',
    Unmute: 'Rétablir le son',
    Resume: 'Reprendre',
    'Windowed mode': 'Mode fenêtré',
    Statistics: 'Statistiques',
    Library: 'Bibliothèque',
    'End Windows session': 'Fermer la session Windows',
    'Your game stays open for ten minutes after the last player disconnects.':
      'La bibliothèque garde la partie ouverte pendant dix minutes sans joueur.',
    'Click Full screen or press F11 to enter full screen.':
      'Le navigateur demande un clic sur Plein écran ou la touche F11.',
    'The game window hasn’t been detected yet.': 'La fenêtre du jeu n’est pas encore détectée.',
    'Quit {title}? You may lose unsaved progress. The Windows session will stay open.':
      'Quitter {title} ? La progression non sauvegardée peut être perdue. La session Windows restera ouverte.',
    Cancel: 'Annuler',
    'Confirm quit': 'Confirmer la sortie',
    'Closing game…': 'Fermeture du jeu…',
    'Couldn’t confirm that the game closed. Check your library.':
      'Impossible de confirmer la fermeture du jeu. Vérifie la bibliothèque.',
    'End the Windows gaming session? All games will close and you may lose unsaved progress.':
      'Fermer la session Windows de jeu ? Tous ses jeux seront arrêtés. Ta progression non sauvegardée peut être perdue.',
    'End session': 'Confirmer la fermeture',
    'Ending session…': 'Fermeture de la partie…',
    'Couldn’t end the session. Return to the library to manage it.':
      'Fermeture impossible. Reviens à la bibliothèque pour gérer la session.',
    'Loading account settings…': 'Lecture des réglages du compte…',
    Resolution: 'Résolution',
    'Frame rate': 'Fréquence',
    '{value} fps': '{value} i/s',
    Bitrate: 'Débit',
    '{value} Mbps': '{value} Mbit/s',
    Yes: 'Oui',
    No: 'Non',
    'Start in full screen': 'Plein écran au départ',
    'Reconnect stream': 'Reconnecter le flux',
    'Current stream': 'Flux actuel',
    'Target {rate}': 'Cible {rate}',
    'Connecting…': 'Connexion…',
    'Reset all to Auto': 'Tout remettre en Auto',
    'Video changes take effect when you reconnect.':
      'Les changements d’image prennent effet à la reconnexion.',
    'Changes take effect the next time you launch a game.':
      'Les changements s’appliquent au prochain lancement.',
    'Applied to this game and saved on this device.':
      'Appliqué à la partie et enregistré sur cet appareil.',
    'Local cursor': 'Curseur local',
    Drag: 'Glisser',
    Mouse: 'Souris',
    Follow: 'Suivi',
    Touchscreen: 'Écran tactile',
    'Relative movement': 'Relatif',
    Touch: 'Tactile',
    'Swap A / B': 'Inverser A / B',
    'Swap X / Y': 'Inverser X / Y',
    'Applied to your controller.': 'Appliqué à la manette.',
    'Capture mouse': 'Capturer la souris',
    'On-screen keyboard': 'Clavier virtuel',
    'Send a key': 'Envoyer une touche',
    'Press Esc to release the pointer or F2 to open settings.':
      'Échap libère le pointeur. F2 ouvre les options.',
    'These settings apply to your controller in the game.':
      'Ces réglages concernent la manette dans le jeu.',
    Reconnect: 'Reconnexion',
    'Auto-reconnect on': 'Reconnexion activée',
    'Auto-reconnect off': 'Reconnexion désactivée',
    'Allow USB or Bluetooth access in your browser the first time you connect.':
      'La première autorisation USB ou Bluetooth passe par le navigateur.',
    'WebHID is unavailable. Use Chrome or Edge for DualSense effects.':
      'WebHID indisponible. Utilise Chrome ou Edge pour les effets DualSense.',
    Tabs: 'Onglets',
    Select: 'Valider',
    Back: 'Retour',
    Adjust: 'Ajuster',
    Enter: 'Entrée',
    Esc: 'Échap',
    'Account settings are unavailable. Close and reopen settings.':
      'Réglages du compte indisponibles. Ferme et rouvre les options.',
    'Connect DualSense via {transport}': 'Connecter la DualSense {transport}',
    'USB input was lost. The relay has disconnected.':
      'Les commandes USB ont été perdues. Le relais a été déconnecté.',
    'Trigger effect sent to the DualSense via {transport}.':
      'Effet de gâchette envoyé à la DualSense {transport}.',
    'Chrome couldn’t send the effect to the DualSense.':
      'Chrome n’a pas pu écrire l’effet sur la DualSense.',
    'Couldn’t open the DualSense HID interface.': 'Impossible d’ouvrir l’interface HID de la DualSense.',
    'Chrome couldn’t send the DualSense USB HID report.':
      'Chrome n’a pas pu écrire le rapport HID USB de la DualSense.',
    'Chrome couldn’t send the DualSense Bluetooth HID report.':
      'Chrome n’a pas pu écrire le rapport HID Bluetooth de la DualSense.',
    'Multiple DualSense controllers detected via {transport}. Choose one to use.':
      'Plusieurs DualSense {transport} détectées. Sélectionne celle à utiliser.',
    'Select the DualSense connected via USB.': 'Sélectionne la DualSense branchée en USB.',
    'Select the DualSense connected via Bluetooth.': 'Sélectionne la DualSense connectée en Bluetooth.',
    'The DualSense relay is already in use in this browser.':
      'Le relais DualSense est déjà utilisé dans ce navigateur.',
    'Couldn’t connect to the DualSense relay.': 'Impossible d’ouvrir la connexion au relais DualSense.',
    'Disconnect DualSense': 'Déconnecter la DualSense',
    'USB trigger relay connected.': 'Relais des gâchettes USB connecté.',
    'DualSense connected to the gaming session.': 'DualSense connectée à la session de jeu.',
    'Waiting for USB input. Move a stick on your DualSense.':
      'En attente des commandes USB. Bouge un stick de la DualSense.',
    'DualSense detected. Waiting for the game relay…':
      'DualSense accessible. En attente du relais de jeu…',
    'DualSense effects disabled.': 'Effets DualSense désactivés.',
    'Chrome received no USB input from the DualSense. The relay remains off.':
      'Chrome n’a reçu aucune commande USB de la DualSense. Le relais reste désactivé.',
    'Session expired. Sign in to HollyPlay again.':
      'Session expirée. Reconnecte-toi au portail HollyGaming.',
    'The relay responded, but the virtual controller didn’t start.':
      'Le relais a répondu, mais la manette virtuelle n’a pas démarré.',
    'Waiting for the gaming session relay…': 'En attente du relais de la session de jeu…',
    'Couldn’t reach the DualSense relay. Check that the gaming session is open.':
      'Impossible de joindre le relais DualSense. Vérifie que la session de jeu est ouverte.',
    'Connecting DualSense…': 'Connexion de la DualSense…',
    'The browser didn’t grant access to the DualSense.':
      'Le navigateur n’a pas donné accès à la DualSense.',
    'DualSense disconnected.': 'DualSense déconnectée.',
    'Open this page in Chrome or Edge to use the DualSense.':
      'Ouvre cette page dans Chrome ou Edge pour accéder à la DualSense.',
    'Game session not found.': 'Partie introuvable.',
    'The game is still running.': 'Le jeu est encore ouvert.',
    'Launching game': 'Lancement du jeu',
    'Gaming session': 'Session de jeu',
    'Back to library': 'Retour à la bibliothèque',
    'Connecting to game…': 'Connexion au jeu…',
    'Preparing session…': 'Préparation de la session…',
    'The game is taking longer than usual to start. Check whether it can launch on the PC.':
      'Le lancement prend du temps. Vérifie que le jeu peut démarrer.',
    'Action · Open world': 'Action · Monde ouvert',
    'Action · Co-op': 'Action · Coopération',
    'Adventure · Story-driven': 'Aventure · Narratif',
    'FPS · Sci-fi': 'FPS · Science-fiction',
    'RPG · Open world': 'RPG · Monde ouvert',
    'Driving · Simulation': 'Conduite · Simulation',
    'FPS · Competitive': 'FPS · Compétitif',
    'Horror · Co-op': 'Horreur · Coopération',
    'Adventure · Co-op': 'Aventure · Coopération',
    'Space · Simulation': 'Espace · Simulation',
    'Custom game': 'Jeu personnalisé',
    'Remove from favorites': 'Retirer des favoris',
    'Add to favorites': 'Ajouter aux favoris',
    Unavailable: 'Indisponible',
    'Not installed': 'Non installé',
    Play: 'Jouer',
    'Shared progress': 'Progression commune',
    'Personal local data': 'Données locales personnelles',
    'Owner only': 'Réservé au propriétaire',
    'Last played on {date}': 'Dernière partie le {date}',
    'No play history': 'Aucune partie enregistrée',
    'All games': 'Tous les jeux',
    'Recently played': 'Jeux récents',
    'My favorites': 'Mes favoris',
    'The library is empty.': 'Le catalogue est vide.',
    'Games you launch here will appear in this section.':
      'Les jeux que tu lances ici apparaîtront dans cette section.',
    'Select the heart on a game to add it here.': 'Sélectionne le cœur d’un jeu pour l’ajouter ici.',
    Platform: 'Plateforme',
    Availability: 'Disponibilité',
    'Ready to play': 'Prêt à jouer',
    Developer: 'Studio',
    'Release year': 'Sortie',
    'IGDB rating': 'Note IGDB',
    'Last played': 'Dernière partie',
    'Connection interrupted.': 'Connexion interrompue.',
    'Sign in again': 'Se reconnecter',
    'Try again': 'Réessayer',
    'Closing session…': 'Fermeture de la session…',
    'The PC is in use. Wait for the session to end.':
      'Le PC est occupé. Attends que la session se termine.',
    'Access denied or session expired.': 'Action refusée ou session expirée.',
    'Everyone uses the same online account for this game. Other players will see your changes and progress.':
      'Ce jeu utilise le même compte en ligne pour tous. Les changements et la progression seront visibles par les autres joueurs.',
    'Play on the shared account': 'Jouer sur le compte partagé',
    'Checking the PC…': 'Vérification du PC…',
    'Another game': 'Un autre jeu',
    '{title} is still running. Save and quit before switching games.':
      '{title} est encore ouvert. Sauvegarde et quitte le jeu avant de changer.',
    'Resume {title}': 'Reprendre {title}',
    'Switch games': 'Changer de jeu',
    'Switch games?': 'Changer de jeu ?',
    'The Windows gaming session will restart. You’ll lose any unsaved progress.':
      'La session de jeu Windows va redémarrer. Toute progression non sauvegardée sera perdue.',
    'End session and prepare {title}': 'Fermer la session et préparer {title}',
    'PC ready. Select Desktop in Moonlight to open the Windows gaming desktop.':
      'PC prêt. Sélectionne « Desktop » dans Moonlight pour ouvrir le bureau de jeu Windows.',
    'Starting stream…': 'Ouverture du flux…',
    'End gaming session': 'Fermer la session de jeu',
    'End session?': 'Fermer la session ?',
    'All running games will close. Save your progress first.':
      'Les jeux ouverts seront arrêtés. Pense à sauvegarder ta partie.',
    'Session ended.': 'Session fermée.',
    'Sign out': 'Se déconnecter',
    'Signing out': 'Déconnexion',
    'In game': 'En jeu',
    'Session open': 'Session ouverte',
    Available: 'Disponible',
    'PC offline': 'PC hors ligne',
    'Watch only': 'Observer en lecture seule',
    'Windows gaming desktop': 'Bureau de jeu Windows',
    'Pair a Moonlight device': 'Appairer un appareil Moonlight',
    Refresh: 'Actualiser',
    Pending: 'En attente',
    Approved: 'Approuvé',
    'Access blocked': 'Accès bloqué',
    Approve: 'Approuver',
    Block: 'Bloquer',
    'Approve access?': 'Approuver cet accès ?',
    'Block access?': 'Bloquer cet accès ?',
    'No access requests.': 'Aucune demande d’accès.',
    'Quit game?': 'Quitter le jeu ?',
    '{title} will close. You may lose unsaved progress. The Windows session will stay open.':
      '{title} va se fermer. La progression non sauvegardée peut être perdue. La session Windows restera ouverte.',
    'Game closed.': 'Jeu fermé.',
    Password: 'Mot de passe',
    Username: 'Identifiant',
    Shift: 'Maj',
    Space: 'Espace',
    Search: 'Rechercher',
    'Game title': 'Nom du jeu',
    'No games found.': 'Aucun jeu trouvé.',
    Favorite: 'Favori',
    Find: 'Recherche',
    Browse: 'Parcourir',
    'Quit {title}': 'Quitter {title}',
    'Session ready': 'Session prête',
    'Starting up': 'Démarrage en cours',
    'Shutting down': 'Fermeture en cours',
    'PC online': 'PC en ligne',
    'Wake on launch': 'Réveil au lancement',
    'PC in use': 'PC occupé',
    'Awaiting approval': 'Accès en attente',
    '{email} · Request sent. Your library will open once the owner approves your account.':
      '{email} · Ta demande a bien été envoyée. La bibliothèque s’ouvrira dès que le propriétaire aura validé ton compte.',
    'Switch accounts': 'Changer de compte',
    'Sign-in failed or access is blocked. Refresh the page to try again.':
      'Connexion impossible ou accès bloqué. Actualise la page pour réessayer.',
    'Administration and account': 'Administration et compte',
    'Library unavailable': 'Bibliothèque indisponible',
    'Sign in to HollyPlay again.': 'Reconnecte-toi à HollyPlay.',
    'Service unavailable. Try again in a moment.': 'Service indisponible. Réessaie dans un instant.',
    'Session controls are unavailable.': 'La commande de session est indisponible.',
    'Another session command is running. Try again in a moment.':
      'Une commande de session est déjà en cours. Réessaie dans un instant.',
    'The Windows session didn’t reach the requested state.':
      'La session Windows n’a pas atteint l’état demandé.',
    'Waking the gaming PC…': 'Réveil du PC de jeu…',
    'The Wake-on-LAN relay is unavailable. Try again in a moment.':
      'Le relais Wake-on-LAN est indisponible. Réessaie dans un instant.',
    'Waiting for the gaming PC to start…': 'En attente du démarrage du PC de jeu…',
    'The gaming PC or its session service isn’t responding.':
      'Le PC de jeu ou son service de session ne répond pas.',
    'Starting Windows session…': 'Démarrage de la session Windows…',
    'Connecting to Sunshine…': 'Connexion à Sunshine…',
    'Game missing from Sunshine. Refresh the PC’s game catalog.':
      'Jeu absent de Sunshine. Actualise le catalogue du PC.',
    'Sunshine isn’t responding. Check the gaming session and portal pairing.':
      'Sunshine ne répond pas. Vérifie la session de jeu et l’appairage du portail.',
    'Take control': 'Prendre la main',
    'Show desktop': 'Afficher le bureau',
    'Opening desktop…': 'Ouverture du bureau…',
    'Windows is using a protected desktop. The stream will resume when the prompt closes.':
      'Windows affiche un écran protégé. Le flux reprendra à la fermeture de l’invite.',
    'Restoring the Windows desktop…': 'Rétablissement du bureau Windows…',
    'The video did not resume. Reconnect to the stream.': 'La vidéo n’a pas repris. Reconnecte le flux.',
    'Windows is waiting for the host. The game will resume automatically.':
      'Windows attend une intervention de l’hôte. Le jeu reprendra automatiquement.',
    'Desktop visible': 'Bureau affiché',
    'Couldn’t confirm desktop · Try again': 'Bureau non confirmé · Réessaie',
    'Desktop unavailable': 'Bureau indisponible',
    'Disconnect the player and take control of the gaming desktop?':
      'Déconnecter le joueur et prendre le contrôle du bureau de jeu ?',
    'Waiting for the first frame…': 'Attendons la première image…',
    'Gaming desktop · Admin control': 'Bureau de jeu · Contrôle administrateur',
    'View only · {player}': 'Lecture seule · {player}',
    'The administrator is watching this session': 'L’administrateur observe la partie',
    'EA is open in another Windows session. Ask the host to quit EA, then relaunch the game.':
      'EA est déjà ouverte dans une autre session Windows. Demande à l’hôte de quitter EA, puis relance le jeu.',
    'Waiting for EA. Ask the host to check sign-in and updates on the gaming desktop.':
      'En attente d’EA. Demande à l’hôte de vérifier la connexion au compte et les mises à jour sur le bureau de jeu.',
    'Checking game…': 'Vérification de la partie…',
    'The game isn’t visible yet. Check the launcher on the PC.':
      'Le jeu n’est pas encore visible. Vérifie le lanceur sur le PC.',
    'Game not found in the library.': 'Jeu introuvable dans la bibliothèque.',
    'Restore game window': 'Restaurer la fenêtre du jeu',
    'The game is running in the background.': 'Le jeu est ouvert en arrière-plan.',
    'Waiting for LarpCity to display the game window…': 'En attente de la fenêtre de LarpCity…',
    'Bringing the game to the foreground…': 'Mise au premier plan du jeu…',
    'Starting game…': 'Démarrage du jeu…',
    'Waiting for the previous stream to disconnect…': 'Fermeture de la connexion précédente…',
    'The previous connection is still busy. Try reconnecting in a moment.':
      'La connexion précédente est encore occupée. Réessaie dans un instant.',
    'Unable to load the video player.': 'Impossible de charger le lecteur vidéo.',
    'No video received. Try a temporary 720p stream without changing your settings.':
      'Aucune image reçue. Essaie un flux temporaire en 720p sans modifier tes réglages.',
    'Try 720p': 'Essayer en 720p',
    'Connecting to video stream…': 'Connexion au flux vidéo…',
    'Preparing video…': 'Préparation de l’image…',
    'Checking game window…': 'Vérification de la fenêtre de jeu…',
    'Reconnecting to game…': 'Reconnexion à la partie…',
    'HollyPlay · Library': 'HollyPlay · Bibliothèque',
    Recent: 'Récents',
    Favorites: 'Favoris',
    'Play with Moonlight': 'Jouer avec Moonlight',
    'Account and session': 'Compte et session',
    'Selected game': 'Jeu sélectionné',
    'Game details': 'Fiche du jeu',
    'Game details · I': 'Fiche du jeu · I',
    'Previous game': 'Jeu précédent',
    'Next game': 'Jeu suivant',
    'Connecting to PC…': 'Connexion au PC…',
    Welcome: 'Bienvenue',
    'Sign in with Google. The administrator reviews each access request and can watch or take control of a game.':
      'Connecte-toi avec Google. L’administrateur valide chaque nouvel accès et peut observer ou reprendre une partie.',
    Close: 'Fermer',
    'Enable JavaScript to open HollyPlay.': 'Active JavaScript pour ouvrir HollyPlay.',
    'HollyPlay · In game': 'HollyPlay · En jeu',
    'Stream controls': 'Commandes du streaming',
    'Connect DualSense via Bluetooth': 'Connecter la DualSense Bluetooth',
    'Auto-reconnect via Bluetooth': 'Reconnexion automatique Bluetooth',
    'DualSense USB triggers': 'Gâchettes DualSense USB',
    'Game settings': 'Options de jeu',
    'Game settings · F2': 'Options de jeu · F2',
    'DualSense USB triggers · HollyPlay': 'Gâchettes DualSense USB · HollyPlay',
    'Start a gaming session, then connect your DualSense via USB. Keep this tab open for controls and trigger effects.':
      'Ouvre la session de jeu, puis connecte la DualSense branchée en USB. Garde cet onglet ouvert pour transmettre les commandes et les effets de gâchettes.',
    'Connect DualSense via USB': 'Connecter la DualSense USB',
    'Auto-reconnect': 'Reconnexion automatique',
    'Gaming portal': 'Portail de jeu',
    'Open portal': 'Ouvrir le portail',
    'Moonlight pairing · HollyPlay': 'Appairage Moonlight · HollyPlay',
    'Moonlight pairing': 'Appairage Moonlight',
    'PIN shown in Moonlight': 'PIN affiché dans Moonlight',
    'Device name (optional)': 'Nom de l’appareil (facultatif)',
    'Pending device': 'Appareil en attente',
    Pair: 'Appairer',
    'Open gaming portal': 'Ouvrir le portail de jeu',
    'HollyPlay · Sign in': 'HollyPlay · Connexion',
    'Sign in': 'Se connecter',
    'Connecting to HollyPlay…': 'Connexion à HollyPlay…',
    'Incorrect username or password.': 'Identifiant ou mot de passe incorrect.',
    'Sign-in is unavailable. Try again in a moment.':
      'Connexion indisponible. Réessaie dans un instant.',
    Adventure: 'Aventure',
    Fighting: 'Combat',
    "Hack and slash/Beat 'em up": 'Beat ’em up',
    Indie: 'Indépendant',
    Platformer: 'Jeu de plateformes',
    'Point-and-click': 'Pointage et clic',
    Puzzle: 'Réflexion',
    Racing: 'Course',
    'Role-playing (RPG)': 'Jeu de rôle (RPG)',
    Shooter: 'Tir',
    Simulator: 'Simulation',
    Strategy: 'Stratégie',
    Tactical: 'Tactique',
    'Turn-based strategy (TBS)': 'Stratégie au tour par tour',
  };
  function t(english: string, values?: Record<string, string | number>) {
    const message = language === 'fr' && Object.hasOwn(french, english) ? french[english]! : english;
    return values ? message.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])) : message;
  }

  // This runs once on static HTML, before account data or game titles are inserted.
  function localize(root: Document) {
    if (language === 'en') return;
    for (const element of root.querySelectorAll('[data-i18n]')) {
      for (const child of element.childNodes) {
        if (!(child instanceof Text) || !child.data.trim()) continue;
        child.data = child.data.replace(/\S.*\S|\S/u, (text) => t(text.trim()));
      }
      for (const name of ['title', 'aria-label', 'placeholder']) {
        if (element.hasAttribute(name)) element.setAttribute(name, t(element.getAttribute(name)!));
      }
    }
  }
  if (self !== top && location.pathname === '/dualsense.html')
    document.documentElement.classList.add('hg-dualsense-embedded');
  if (document.readyState === 'loading')
    document.addEventListener('readystatechange', () => localize(document), { once: true });
  else localize(document);
  window.HollyLocale = Object.freeze({ language, locale, t, localize });
})();
