# NeuroCore — Correctifs de l'APK Android (guide d'intégration)

Ce dossier contient la version corrigée de l'application web embarquée dans l'APK NeuroCore (`fr.neurocore.app`, Capacitor, `androidScheme: "https"`).
Le point de départ est **exactement** le contenu de l'APK audité (`assets/public/`), afin de conserver toutes vos améliorations :
la carte **Apprentissage Web automatique** redessinée (fenêtre « Données Web en cours d'apprentissage », historique), la carte **Chat de test du réseau appris**, et le correctif de 4 lignes de `neurocore.js` (événement `content`, `setTimeout(0)`, vérification d'arrêt).

## Contenu

| Fichier | Rôle |
|---|---|
| `www/index.html` | Interface corrigée, charge `neurocore.js` via `<script src="neurocore.js"></script>` |
| `www/neurocore.js` | Moteur corrigé (correctif `clearHistory()` pendant un crawl) |
| `neurocore-app.html` | Version autonome hors ligne (moteur intégré dans la page), ouvrable directement sur téléphone ou ordinateur |
| `ANDROID-PATCH.md` | Ce guide |

## 1. Remplacer les fichiers dans le projet Capacitor

1. Dans votre projet Capacitor, remplacez les deux fichiers du dossier web (souvent `www/`) :
   - `www/index.html` ← `www/index.html` de ce dossier
   - `www/neurocore.js` ← `www/neurocore.js` de ce dossier
2. Copiez-les dans le projet Android puis recompilez :
   ```bash
   npx cap sync android
   npx cap open android
   ```
   Dans Android Studio : **Build > Generate Signed Bundle / APK**.
   La sauvegarde locale (`localStorage`) de l'ancienne version reste lisible : le format du cerveau n'a pas changé.

## 2. Correctifs appliqués

1. **14 boutons réactivés** — suppression du bloc `webOnlyLearningControls` qui désactivait : `btnSeqLearn`, `btnPatTrain`, `btnPatSample`, `btnPatGood`, `btnPatBad`, `btnAnoBaseline`, `btnAnoSpike`, `btnAnoPush`, `btnAnoCsvRun`, `btnAgentToggle`, `btnAgentStep`, `btnAgentFast`, `btnAgentDopaPlus`, `btnAgentDopaMinus`.
   Sous-titre : « SNN v1.1 · Hors ligne + Web auto ». Le texte « Mode Web uniquement… » de l'onglet Texte est remplacé par l'aide d'origine. Vos cartes Web et Chat sont conservées telles quelles.
2. **Export JSON compatible Android** — « Exporter JSON » ouvre une fenêtre **Exporter le cerveau (JSON)** :
   - nom du fichier `neurocore-cerveau-AAAA-MM-JJ.json`, taille, vocabulaire, pages web apprises, pas de l'agent ;
   - **Partager le fichier (.json)** : affiché seulement si `navigator.canShare({ files })` accepte le fichier (partage natif Android via la feuille de partage de la WebView, si disponible) ;
   - **Copier le JSON** : `navigator.clipboard.writeText`, sinon sélection + `document.execCommand('copy')`, avec un message qui dit honnêtement si la copie a réussi ;
   - **Télécharger (.json)** : téléchargement classique du navigateur, avec une note indiquant que la WebView Android peut l'ignorer sans plugin natif ;
   - zone de texte en lecture seule contenant tout le JSON, toujours sélectionnable et copiable à la main.
   La fenêtre se ferme avec **Échap**, le bouton Fermer ou un clic à l'extérieur. **Importer JSON** fonctionne toujours via `<input type="file">`.
3. **`clearHistory()` pendant un crawl** (`neurocore.js`) — avant, effacer l'historique web pendant un crawl en cours oubliait aussi les pages déjà connues, qui pouvaient alors être re-téléchargées et ré-apprises dans le même crawl. Désormais le crawl garde son propre ensemble de pages vues (pages connues au démarrage + pages vues pendant le crawl). Hors crawl, « Effacer l'historique » oublie toujours tout, comme avant.
4. **Bord à bord Android 15/16 (`targetSdk 35`)** — `viewport-fit=cover` ajouté au viewport ; marges `env(safe-area-inset-top/right/bottom/left)` sur le conteneur principal, les fenêtres modales et le message toast.
5. **Zones tactiles** — sur mobile (≤ 640 px) ou pointeur tactile, boutons, onglets, listes et champs ont une hauteur minimale de 40 px ; la case « même domaine » fait 20×20 px dans une étiquette cliquable d'au moins 44 px de haut.
6. **Favicon** — icône SVG intégrée (`data:`), plus d'erreur 404 `/favicon.ico`.
7. **Avertissement `http://`** — en mode URL directe, si l'adresse commence par `http://` (hors `localhost` / `127.0.0.1`), un avertissement non bloquant s'affiche : Android bloque les URL `http://` non chiffrées par défaut (privilégier `https://`).
8. **Inchangé** — échappement anti-XSS, `touch-action: none` sur la grille de dessin, sauvegarde automatique `localStorage`, aucune requête réseau à l'ouverture.

## 3. Améliorations natives facultatives (Android Studio)

- **Export natif fiable** : installer `@capacitor/filesystem` + `@capacitor/share`
  (`npm i @capacitor/filesystem @capacitor/share && npx cap sync android`), puis écrire le JSON dans le cache et ouvrir la feuille de partage. Autre option minimale : dans `MainActivity`, ajouter un `DownloadListener` qui enregistre le fichier (les URL `blob:` ne sont toutefois pas gérées par `DownloadManager`, un plugin reste préférable).
- **Barres système** : `enableEdgeToEdge()` est implicite avec `targetSdk 35` ; vous pouvez régler la couleur/teinte des barres (plugin `@capacitor/status-bar`) pour un bon contraste avec le fond sombre.
- **Sauvegarde** : dans `AndroidManifest.xml`, passer `android:allowBackup="false"` si vous ne voulez pas que le cerveau soit copié par les sauvegardes Android.
- **Version de distribution** : générer une version **release** signée avec votre propre keystore au lieu de la version debug (`android:debuggable="true"`, certificat « Android Debug »).

## 4. Vérifications effectuées

- `node --check` : OK sur `www/neurocore.js` et sur les scripts intégrés de `www/index.html` et `neurocore-app.html`.
- `bench.js` sur le moteur corrigé : **7/7 réussis**.
- Test ciblé `test-clearhistory.js` : avec le moteur d'origine, effacer l'historique pendant le 2e crawl ré-apprenait 3 pages déjà connues ; avec le moteur corrigé, 0.
- Interface vérifiée dans Chrome (émulation mobile 390×844 et ordinateur 1280×800), pour `www/` et pour la version autonome. Aucun test sur un téléphone Android réel, et l'APK n'a pas été recompilé ici.
