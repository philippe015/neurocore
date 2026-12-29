# NeuroCore Windows v1.70.0

Version portable Windows 10/11 x64, basée directement sur les quatre fichiers de `www/` utilisés par l’application Android. Elle ne modifie ni le moteur ni le schéma de sauvegarde.

## Lancement
Après compilation, ouvrir `NeuroCore-1.70.0-Windows-x64.exe`. Pas d'installation ni de compte. Le moteur et l'interface fonctionnent hors ligne ; la recherche Web nécessite Internet. F11 bascule le plein écran. Une seule instance du programme est autorisée.

Les sauvegardes automatiques sont dans `%APPDATA%\NeuroCore` (ne pas supprimer ce dossier). Pour transférer une partie Android, exporter le cerveau JSON dans Android, puis importer ce fichier dans NeuroCore Windows. Faire une sauvegarde avant toute mise à jour. La caméra, le microphone, la reconnaissance vocale et les voix dépendent de leur disponibilité dans Electron/Windows. L’EXE n’est pas signé ; Windows peut afficher SmartScreen. Ne télécharger que depuis la release officielle et vérifier SHA-256.

## Compilation
Sur Windows, Node.js 22 et npm sont requis pour les développeurs uniquement.

```powershell
cd desktop
npm install
npm run dist
```

Le workflow GitHub Actions compile le portable, teste l'interface, le moteur et le stockage local puis publie l'EXE et son SHA-256.
