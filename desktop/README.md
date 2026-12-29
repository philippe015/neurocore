# NeuroCore Windows v1.71.0

Version portable Windows 10/11 x64, basée directement sur les quatre fichiers de `www/` utilisés par l’application Android. Le moteur de simulation et le schéma de sauvegarde Android 1.70.0 restent inchangés. Adaptation Windows de la synthèse vocale uniquement.

## Lancement
Après compilation, ouvrir `NeuroCore-1.71.0-Windows-x64.exe`. Pas d'installation ni de compte. Le moteur et l'interface fonctionnent hors ligne ; la recherche Web nécessite Internet. F11 bascule le plein écran. Une seule instance du programme est autorisée.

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
