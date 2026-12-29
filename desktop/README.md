# NeuroCore Windows v1.74.0

Version portable Windows 10/11 x64, basée directement sur les quatre fichiers de `www/` utilisés par l’application Android. Le moteur Android 1.70.0 reste inchangé ; le moteur Windows ajoute des champs cognitifs facultatifs compatibles avec les anciennes sauvegardes. Adaptations Windows : synthèse vocale, autonomie, sauvegardes et dialogue IA en option.

## Lancement
Après compilation, ouvrir `NeuroCore-1.74.0-Windows-x64.exe`. Pas d'installation ni de compte. Le moteur et l'interface fonctionnent hors ligne ; la recherche Web nécessite Internet. F11 bascule le plein écran. Une seule instance du programme est autorisée.

Les sauvegardes automatiques sont dans `%APPDATA%\NeuroCore` (ne pas supprimer ce dossier). Pour transférer une partie Android, exporter le cerveau JSON dans Android, puis importer ce fichier dans NeuroCore Windows. Faire une sauvegarde avant toute mise à jour. La caméra, le microphone, la reconnaissance vocale et les voix dépendent de leur disponibilité dans Electron/Windows. L’EXE n’est pas signé ; Windows peut afficher SmartScreen. Ne télécharger que depuis la release officielle et vérifier SHA-256.

## Compilation
Sur Windows, Node.js 22 et npm sont requis pour les développeurs uniquement.

```powershell
cd desktop
npm install
npm run dist
```

Le workflow GitHub Actions compile le portable, teste l'interface, le moteur et le stockage local puis publie l'EXE et son SHA-256.

## Voix Windows
Les voix SAPI et OneCore sont détectées sans modifier le registre Windows. Gizemo utilise une voix masculine et Nova une voix féminine, avec priorité au français. Si aucune voix du genre demandé n'est disponible, l'application emploie une voix de secours plus grave ou plus aiguë afin de ne pas rester silencieuse. Cette voix de secours n'est pas une véritable voix du genre demandé. Installez une voix française masculine/féminine dans les paramètres Windows pour une distinction naturelle. Le test du duo indique les voix et l'éventuel recours au secours. Les voix ne sont pas téléchargées par NeuroCore.

## Windows Évolution
Le centre Windows permet d’activer l’autonomie de la planète même carte fermée ou fenêtre réduite. Un tour toutes les cinq secondes, sans rendu ni recherche Web en arrière-plan. Le bouton Pause de l'île reste prioritaire. Pas de progression lorsque le PC est en veille ou l'application fermée. Les sauvegardes natives sont dans `%APPDATA%\NeuroCore\Backups` : état courant, trois rotations, dernière copie JSON et historique de 48 archives automatiques espacées de cinq minutes. Les archives manuelles et pré-restauration sont conservées. SHA-256 vérifié avant restauration.


## IA locale (facultative)
Ouvrir « IA locale · Dialoguer avec Gizmo et Nova ». Démarrer au préalable un modèle de dialogue via llama-server (port 8080 par défaut) ou Ollama (11434). L’API doit exposer /v1/models et /v1/chat/completions sans authentification. Cliquer sur Tester / détecter les modèles, choisir Gizmo ou Nova et envoyer un message. Le mode rapide limite à 64 jetons ; les modes normal et détaillé autorisent 128 et 256. Annuler interrompt la requête côté NeuroCore ; le serveur peut continuer le calcul selon son implémentation. Délai maximum 90 secondes.

Seule la boucle locale 127.0.0.1 est autorisée pour cette fonction, sans redirection ni proxy ; le serveur doit être de confiance et rester local. Le contexte facultatif envoie uniquement le tour, la population, les œufs, le bois et les cristaux avec le dialogue. Les conversations IA ne sont ni exportées ni stockées dans le cerveau : historique limité en mémoire pendant la session et séparé pour chaque personnage. Le dialogue ne commande pas la simulation et ne remplace pas le moteur neuronal. Le modèle et le serveur ne sont pas inclus dans le portable. Aucun appel IA en arrière-plan.

## Évolution cognitive Windows
Chaque profil apprend à comparer ses prévisions existantes avec les résultats d’expériences proches (faim, fatigue, jour/nuit, état du chantier et maturité des fruits). Jusqu’aux 128 derniers épisodes sont examinés. Au moins quatre exemples proches sont nécessaires, puis cinq comparaisons avant d’accorder un poids à la mémoire contextuelle. Ce poids (0 à 60 %) dépend de l’erreur observée et peut diminuer. L’influence sur les courants du réseau est limitée à ±0,045 et réservée aux situations non urgentes (faim inférieure à 45 %, énergie supérieure à 50 %, plusieurs choix, hors repas/repos). Les deux profils possèdent leurs propres statistiques, conservées dans la sauvegarde ; le panneau affiche les estimations, résultats et écarts. L’option peut être désactivée. Ce mécanisme ne dépend pas du modèle de dialogue IA local et ne constitue pas une preuve de conscience. Android ignore ces nouveaux champs lors d’un import ; son réexport ne conservera pas les données propres à cette extension Windows.

## Planète interactive 3D
Ouvrir « Planète Nova · Explorateur 3D ». Le globe WebGL utilise une géométrie procédurale originale (sans modèles externes) et les huit régions, 48 terrains, constructions, météo, reliefs, voies ferrées, train, œufs et habitants du monde existant. Glisser pour tourner, molette ou curseur pour zoomer, choisir une région et « Approcher le village ». Les touches fléchées et +/− fonctionnent lorsque le canevas a le focus. Le sélecteur de terrain et le bouton carte ouvrent l’interface classique. Le globe ne modifie pas le moteur ni les sauvegardes ; les positions sont représentées à chaque tour, sans animation physique du train. Le rendu ne travaille que lorsque le panneau est ouvert et la fenêtre visible. WebGL dépend du pilote graphique ; si indisponible, utiliser la carte classique.
