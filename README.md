# NeuroCore v1.19.0 — Compagnon Android SNN

### Journal personnel

Dans le dialogue du Gremlin ou en plein écran, écrivez **Retiens que je révise le SSIAP** avec l’apprentissage activé. Retrouvez vos notes avec **Mes souvenirs**, **Rappelle-moi le SSIAP**, **Mes souvenirs d’hier** ou **Mes souvenirs aujourd’hui**. **Et avant ?** parcourt les réponses précédentes de la même recherche, de la plus récente à la plus ancienne.

**Corrige le dernier souvenir : je révise le SSIAP 2** remplace la dernière note enregistrée et garde sa date. Ouvrez le journal pour effacer une note après confirmation.

Les commandes du journal au clavier ne sont ni lues à haute voix ni envoyées au réseau neuronal. Les échanges ordinaires et le micro ne créent pas de notes. Le journal conserve les 120 dernières notes de 300 caractères maximum. Les sauvegardes du cerveau les incluent en clair. Les copies déjà exportées conservent les anciennes notes. Les sauvegardes sans journal restent compatibles.

### Historique

### Nouveautés v1.18.0
- **Écoute par le microphone du téléphone (OFF par défaut)** : permission Android `RECORD_AUDIO` à la demande, plugin natif `GremlinNativePlugin` (`SpeechRecognizer` français + repli `AudioRecord` énergie sonore ambiante) et repli navigateur Web Speech / Web Audio.
- **Deux modes d'écoute** : *Dialogue vocal (FR)* (transcription temps réel injectée dans le Gremlin SNN avec apprentissage STDP/STC) et *Écoute ambiante* (réaction locale au volume et aux pics sonores sans dictée externe, 100 % hors ligne).
- **Anti-écho / anti-larsen TTS** : pause automatique du micro pendant la parole du Gremlin, délai de refroidissement et filtre de similarité ; bouton micro également accessible en mode plein écran, zéro audio enregistré sur disque et arrêt propre en arrière-plan.
- **Benchmarks 24/24** et APK Android **v1.18.0 (`versionCode 23`)** signé avec la même clé fixe pour une mise à jour directe par-dessus `v1.16.0`.

### Nouveautés v1.13.0
- **Parole libre autonome SNN (100 % locale, zéro LLM externe)** : nouveau générateur probabiliste `SequenceLearner.generateFreeSequence` avec échantillonnage à température (modulé par l’humeur, la dopamine et la noradrénaline), filtrage top-k / noyau (top-p), pénalité anti-répétition, rupture de boucles de bigrammes et nettoyage grammatical français.
- **3 modes de parole & pensées vivantes** : **Guidé (Q→R)**, **Libre (SNN + vécu)** et **Créatif — SNN pur**, tissant librement les associations synaptiques SNN, la mémoire de travail active, les objets étiquetés à la caméra (`visionLabels`), les découvertes Wikipédia FR, l’humeur/ambiance et des questions ouvertes — avec tampon anti-répétition sur les 16 dernières phrases.
- **Prise de parole spontanée réglable & éteinte au démarrage** : bascule `🗣 Parole libre : OFF / ON` (toujours **OFF** au démarrage à froid pour éviter tout son imprévu), cadence réglable (`20 s`, `45 s`, `90 s`), curseur de créativité (`0.2` → `1.3`), pause propre pendant le sommeil et en arrière-plan.
- **Journal des pensées libres interactif** : étiquettes de source honnêtes (`SNN`, `Mémoire`, `Vision`, `Web`, `Humeur`, `Question`), réécoute (`▶`), et notation `👍` / `👎` qui renforce (capture **STC**) ou atténue directement les vraies arêtes synaptiques ayant produit la phrase.
- **Plein écran enrichi & 20/20 benchmarks** : bouton `💭 Libre`, sélecteur de mode et bascule `🗣 Auto` dans le tiroir plein écran, mini-PiP caméra dégagé des pastilles supérieures, et `TEST 20` complet dans `bench.js`.

### Nouveautés v1.12.0
- **Vision caméra du téléphone 100 % locale (`CameraVisionEngine`)** : permet au Gremlin SNN d'observer notre monde en temps réel via la caméra avant/arrière du téléphone (ou par import/prise de photo), **éteinte par défaut au démarrage** (0 requête réseau, 0 accès matériel non sollicité, coupure automatique en arrière-plan sur `visibilitychange` et Android `appPause`).
- **Apprentissage & reconnaissance d'objets réels** : encodage local en grille **12×12** (contraste + Sobel), entraînement WTA/STDP + **STC**, étiquetage d'objets (`🏷 Apprendre cet objet`, ex. *Tasse*, *Clavier*) avec mémoire de travail et fiche dialogue Q→R sûre (sans jamais écraser les réponses enseignées par l'utilisateur).
- **Détection de mouvement / changement de scène** : différence inter-images L1 injectée dans `AnomalyDetector` déclenchant un vrai pic de noradrénaline (NA) et une réaction immédiate du Gremlin, avec **mini-PiP caméra en plein écran** (`📷 Caméra`) et mise à jour directe du cadre 12×12 de l'habitat.
- **Android natif** : permission `android.permission.CAMERA` (+ `uses-feature required="false"`), méthodes Capacitor `checkCameraPermission` / `requestCameraPermission` dans `GremlinNativePlugin.java`, `allowBackup="false"`, **Benchmarks 19/19** et APK Android **v1.12.0 (`versionCode 13`)**.

### Nouveautés v1.11.0
- **Synaptic Tagging & Capture (STC)** : synapses SNN à double échelle temporelle (`w` labile + ancre consolidée `wBase`, consolidation `consol` et étiquette `tag`) résistant à l'oubli catastrophique lors d'apprentissages séquentiels.
- **STDP triplet, métaplasticité BCM & normalisation hétérosynaptique douce** : seuil glissant `bcmTheta`, bornage quadratique anti-saturation et protection des voies consolidées.
- **R-STDP à double trace d'éligibilité (`e` + `eSlow`)**, élagage intelligent respectant les synapses consolidées, bourgeonnement de sauvetage et bandeau **⚡ Synapses SNN (STC · BCM)** en direct.
- **Benchmarks 18/18** et APK Android **v1.11.0 (`versionCode 12`)**.

### Nouveautés v1.10.0
- **Anti-répétition stricte & persistante** : normalisation canonique (`canonicalTopicKey` sans accents/underscores/URI), suivi des redirections Wikipédia et empreinte FNV-1a d'extrait (jusqu'à 800 sujets mémorisés), filtrage des pages méta/homonymies/listes/dates et compteur de doublons évités.
- **Curiosité multi-domaines & sérendipité** : pool de **64 sujets / 16 domaines**, découvertes aléatoires Wikipédia FR (`list=random`), pénalité anti-boucle sur les radicaux & domaines récents, sélection stochastique pondérée, 3 modes (**Équilibré**, **Explorateur**, **Aléatoire**) et bouton **🎲 Sujet surprise** (panneau Curiosité + plein écran).
- **Synthèse Q→R automatique** : chaque article découvert enrichit directement `dialogueMemory` sans jamais écraser les réponses enseignées par l'utilisateur.
- **Benchmarks 17/17** et APK Android **v1.10.0 (`versionCode 11`)**.

### Nouveautés v1.9.0
- **Mode plein écran du Gremlin SNN** : bouton **⛶ Plein écran**, overlay CSS plein écran (safe-area, `100dvh`), Fullscreen API si disponible, mode immersif Android natif (`setImmersiveMode`), sortie par **✕**, `Escape` ou bouton Retour, option **Ouvrir en plein écran au démarrage** (OFF par défaut, persistée).
- **Interactions tactiles** (`GremlinTouchController`) : suivi du doigt, caresse par glissement, tapotements tête/corps, double-tap pour parler, appui long pour déposer une friandise, lancer de balle/friandise, HUD en verre dépoli et mini-dialogue sans quitter le plein écran.
- **Benchmarks 16/16** et APK Android **v1.9.0 (`versionCode 8`)**.

### Nouveautés v1.6.0
- **Curiosité autonome sur Wikipédia FR (`CuriosityEngine`)** :
  - **OFF par défaut** (zéro requête réseau au démarrage), contrôlable par bouton **ON / OFF**, **Chercher maintenant** et **Stop**, avec budget de session (`1–20` pages), délai entre pages (`10–120 s`), et pause automatique en arrière-plan (`visibilitychange` + Android `appPause`).
  - **File de curiosité réelle** alimentée par les mots nouveaux/surprenants du dialogue (`converse()`), les liens internes Wikipédia FR des articles lus, et des centres d'intérêt configurables — avec affichage honnête de la **Prochaine piste** et de la **raison exacte** du choix.
  - Apprend le texte (STDP), la miniature Wikimedia Commons en **12×12** (Vision SNN), raconte sa découverte à voix haute, et alimente le **Journal des découvertes** persisté via `NeuroSaveManager`.
- **Benchmarks 13/13** et APK Android **v1.6.0 (`versionCode 7`)**.

### Nouveautés v1.5.0
- **Parole du Gremlin (voix hybride + dialogue SNN)** :
  - Plugin Capacitor Android natif zéro-dépendance (`android-native/GremlinNativePlugin.java`) utilisant `android.speech.tts.TextToSpeech` + repli `window.speechSynthesis` (navigateur/desktop) + bip expressif Web Audio API piloté par l'humeur (DA/NA/5-HT).
  - Dialogue interactif `gremlin.converse(userText, { learn })` et parole spontanée `speakSpontaneous()` 100 % générés depuis `SequenceLearner`, animation synchrone de la bouche, tiroir **Voix & Parole** (Voix ON/OFF, événements, voix, pitch, rate, historique borné).
- **Sauvegarde automatique multi-couches & récupération (`NeuroSaveManager`)** :
  - Persistance sur **3 couches** : `IndexedDB` (`neurocore-db`), `localStorage`, et fichier interne Android natif atomique (`filesDir/neurocore_backups/`).
  - Rotation automatique `current → backup_1 → backup_2 → backup_3`, checksum FNV-1a, garde anti-écrasement vide, récupération automatique si `current` est corrompu, flush sur `visibilitychange` / `pagehide` / `beforeunload` / Android `onPause`, et tiroir **Mémoire & Sauvegardes** avec restauration par snapshot.
- **Benchmarks 12/12** et APK Android **v1.5.0 (`versionCode 6`)**.

### Nouveautés v1.4.0
- **Apprentissage de la vision sur le web (images → 12×12 → WTA+STDP)** : `WebLearner` extrait automatiquement les images de contenu (`<img src/data-src/srcset>`, `og:image`, `twitter:image`, miniatures Wikipédia/Wikimedia), filtre les trackers/icônes/SVG UI, décode et recadre au centre en champ récepteur **12×12** (contraste + Sobel), puis entraîne `PatternLearner` et le lobe **Vision** du Gremlin SNN.
- **Mini-galerie visuelle 12×12 & gestion CORS honnête** : intégrée dans le tiroir *Lire le web* du Gremlin et dans l'onglet *Texte & Web* (rendu 100% local depuis la signature neuronale stockée, zéro octet brut d'image dans `localStorage`/JSON, compteur explicite des images bloquées CORS).
- **Benchmarks 10/10** (Test 10 avec images BMP binaires + rétro-compatibilité JSON v1.0–v1.3) et APK Android **v1.4.0 (`versionCode 5`)**.

### Nouveautés v1.3.0
- **Gremlin SNN Cerveau complet (5 modules fusionnés)** : un seul moteur `NeuroCoreEngine` partagé relie en temps réel **Langage (`SequenceLearner`)**, **Vision 12×12 (`PatternLearner`)**, **Vigilance (`AnomalyDetector`)**, **Motricité (`AutonomousAgent` R-STDP)** et **Web (`WebLearner`)**.
- **Cortex 5 Lobes & Outils rapides** directement sur l'onglet **✦ Gremlin SNN** : 5 tuiles interactives avec indice d'entraînement réel, tiroirs rapides (*Montrer une forme*, *Tester vigilance*, *Lire le web*), réflexe d'alerte animé (`mood: alerte`), consolidation sommeil multi-modules et journal du cerveau en direct.
- **Benchmarks 9/9** (rétro-compatibilité JSON v1.0/v1.1/v1.2 vérifiée) et APK Android **v1.3.0 (`versionCode 4`)**.

### Nouveautés v1.2.0
- **Agent R-STDP enrichi** : 24 récepteurs sensoriels (gradient cible, murs, pièges, nouveauté locale/jouet, pulsions homéostatiques), triple neuromodulation (**DA / NA / 5-HT**), habituation anti-boucle, consolidation par sommeil (`consolidateSleep`) et deux arènes (**Classique 7×7** et **Riche 9×9** avec heatmap de visites).
- **Gremlin SNN interactif** (`GremlinCreature` + onglet **✦ Gremlin SNN**) : créature bio-numérique animée sur canvas Retina directement par les décharges motrices R-STDP et le vocabulaire STDP partagé (`Caresser`, `Nourrir`, `Jouer`, `Gronder`, `Dormir`, `Parler / Apprendre`), 100 % hors ligne et rétro-compatible avec les sauvegardes JSON v1.0/v1.1.
- **Benchmarks 8/8** et compilation APK Android **v1.2.0 (`versionCode 3`)**.

**NeuroCore** est un véritable système numérique d'auto-apprentissage inspiré des neurones biologiques (**Spiking Neural Network — SNN**), conçu en JavaScript sans aucune dépendance externe et fonctionnant 100 % hors ligne sur ordinateur, serveur Node.js ou téléphone Android.

Contrairement à un simple simulateur visuel passif ou à un réseau de neurones artificiels classique par rétropropagation du gradient, NeuroCore apprend **localement et en ligne** à partir de potentiels d'action discrets et de règles de plasticité biologique.

---

## Fichiers du projet

- `neurocore.js` — Bibliothèque SNN autonome compatible **Node.js** (`module.exports`) et **navigateur / WebView Android** (`window.NeuroCore`).
- `neurocore-app.html` — Application web autonome en un seul fichier HTML hors ligne (avec `neurocore.js` embarqué, zéro CDN, zéro police distante), adaptée mobile et bureau.
- `learn-web.js` — Outil en ligne de commande Node.js (v1.1) pour apprendre automatiquement depuis des pages web ou Wikipédia.
- `bench.js` — Suite de 7 benchmarks reproductibles (graine déterministe) mesurant l'auto-apprentissage avant et après plasticité.
- `package.json`, `package-lock.json`, `capacitor.config.json`, `scripts/patch-android.js`, `.github/workflows/build-apk.yml` — projet Capacitor 7 et workflow GitHub Actions qui compilent l’APK Android sur GitHub (voir la section « Compiler l’APK Android sur GitHub »).

---

## Mécanismes biologiques implémentés

1. **Neurones impulsionnels à fuite (LIF adaptatif)** : potentiel membranaire `v`, constante de fuite `tauM`, période réfractaire absolue et relative.
2. **Homéostasie intrinsèque (seuil adaptatif `theta`)** : élève le seuil après chaque décharge pour éviter qu'un neurone ne monopolise l'activité et maintenir des taux de décharge physiologiques.
3. **Loi de Dale stricte** : populations excitatrices (`E`) et interneurones inhibiteurs (`I`) dédiés assurant une inhibition latérale compétitive **Winner-Take-All (WTA)**.
4. **STDP par paires** : traces exponentielles pré- et post-synaptiques (`A+`, `A-`, `tau+`, `tau-`), poids bornés dans `[0, wMax]`.
5. **Mise à l'échelle synaptique hétérosynaptique (L1 & L2 d'Oja)** : normalise les poids entrants excitateurs pour préserver la compétition et prévenir l'emballement ou le silence synaptique.
6. **Plasticité à court terme (STP)** : modèle Tsodyks-Markram simplifié (facilitation `u` et dépression vésiculaire `x`) pour la mémoire de travail transitoire.
7. **R-STDP modulée par dopamine** : traces d'éligibilité à décroissance lente modulées par récompense/surprise globale.
8. **Plasticité structurelle réelle** : élagage (`pruning`) des synapses faibles inutilisées et bourgeonnement (`sprouting`) de nouvelles synapses entre neurones co-actifs.
9. **Délais de conduction axonale** : tampon circulaire (`1..maxDelay` ticks) capturant réellement l'ordre temporel des impulsions.

---

## Les 4 modules d'auto-apprentissage

- **`SequenceLearner` (Texte & Mémoire)** : encode les mots en trains d'impulsions, apprend les transitions temporelles par STDP + délais axonaux, prédit les tokens suivants strictement à partir des décharges post-synaptiques et calcule un score de surprise.
- **`PatternLearner` (Motifs 2D 12×12)** : 144 neurones sensoriels reliés à une couche compétitive WTA + STDP découvrant des clusters sans étiquettes, généralisant à des variantes bruitées inédites, avec nommage libre et renforcement `✓` / `✗` par R-STDP.
- **`AnomalyDetector` (Flux & Anomalies)** : codage populationnel par champs récepteurs gaussiens, apprentissage en ligne d'une dynamique normale et détection d'anomalies par seuil adaptatif sur la surprise.
- **`AutonomousAgent` (Agent R-STDP)** : arène fermée `7×7` avec cible et obstacles où les mouvements `N/S/E/O` sont pilotés exclusivement par les décharges de 4 populations motrices impulsionnelles (zéro pathfinding codé en dur).

---

## Exécuter les benchmarks

```bash
node --check neurocore.js
node bench.js
```

---

## Exemple d'utilisation de l'API (`neurocore.js`)

```js
const NeuroCore = require('./neurocore.js');
const brain = new NeuroCore.NeuroCoreEngine({ seed: 2026 });

// Apprentissage séquentiel en ligne
brain.sequence.learnSequence('le capteur incendie detecte une fumee dense.', { epochs: 5 });
console.log(brain.sequence.predictNext('le capteur', 3));

// Persistance complète (neurones, seuils, synapses, délais, STP, éligibilité, vocabulaire)
const etatJson = brain.exportBrain();
const clone = new NeuroCore.NeuroCoreEngine();
clone.importBrain(etatJson);
```

---

## Limites honnêtes par rapport au tissu biologique réel

NeuroCore reproduit de façon **fonctionnelle et mathématique** les règles clés de calcul et d'auto-apprentissage des neurones biologiques (impulsions discrètes, délais axonaux, loi de Dale, STDP, STP, homéostasie, R-STDP et plasticité structurelle), mais reste un programme numérique :
- Il ne possède pas de membrane lipidique réelle, de flux ioniques physiques (Na⁺/K⁺/Ca²⁺), de métabolisme énergétique ATP ni de neuromodulation biochimique continue.
- La dynamique est discrétisée en pas de temps (`dt = 1 ms`) et dimensionnée pour rester fluide en temps réel sur un téléphone Android (quelques centaines de neurones et quelques milliers de synapses, contre ~86 milliards de neurones dans un cerveau humain).

---

## Nouveauté v1.1 : apprentissage web automatique (`WebLearner`)

NeuroCore peut désormais **charger des pages internet tout seul et les apprendre** :

- **Extraction de texte brut uniquement** : suppression de `<script>`, `<style>`, `<noscript>`, `<svg>`, `<nav>`, `<header>`, `<footer>`, `<aside>` et des commentaires HTML ; décodage des entités ; conservation des phrases lisibles. Aucun script distant n'est exécuté et le texte n'est jamais injecté comme HTML.
- **Sécurité des URL** : seuls `http:` et `https:` sont acceptés ; `javascript:`, `mailto:`, `file:`, `data:`, les ancres et les fichiers binaires/médias sont ignorés ; liens relatifs résolus et dédoublonnés.
- **Apprentissage réel par STDP** : les phrases alimentent `SequenceLearner` ; la surprise de chaque page est mesurée **avant** puis **après** l'apprentissage.
- **Exploration en largeur (BFS)** : suit les liens (même domaine par défaut en mode URL), avec `maxPages` (défaut 3, plafond 25), `maxDepth`, délai poli, pages déjà vues ignorées et bouton/signal d'arrêt (`AbortSignal`).
- **Wikipédia sans proxy CORS** : l'API MediaWiki (`origin=*`) fonctionne directement dans le navigateur Android ou bureau, et fournit aussi les liens internes pour continuer l'exploration.
- **Persistance** : l'historique web (100 dernières pages), les pages visitées et les compteurs sont inclus dans `exportBrain()` / `importBrain()` et `localStorage`. Les cerveaux v1.0 (sans champ `web`) restent importables.

Dans l'application, la carte **« Apprentissage Web automatique »** se trouve dans l'onglet **Texte & Mémoire**. Aucune requête réseau n'est lancée au chargement : tout démarre uniquement avec **Démarrer l'apprentissage**.

### Ligne de commande (`learn-web.js`)

```bash
node learn-web.js https://philippe015.github.io/calepin-ssiap/presentation/ --max-pages 3 --brain brain.json
node learn-web.js --wiki "Sécurité incendie" --lang fr --max-pages 3 --brain brain.json
```

Options : `--max-pages N`, `--max-depth N`, `--delay MS`, `--wiki "Sujet"`, `--lang fr|en`, `--brain chemin.json` (chargé s'il existe, puis sauvegardé de façon atomique), `--allow-external`, `--epochs N`, `--verbose`.

### Limite CORS du navigateur

Un navigateur n'autorise la lecture d'une page d'un autre site que si ce site l'accepte (CORS). Wikipédia et GitHub Pages l'acceptent ; beaucoup d'autres sites non. Dans ce cas, indiquez un proxy CORS dans l'option prévue, ou utilisez `node learn-web.js` sur ordinateur, qui n'a pas cette limite.

### Résultats du Test 7 (serveur HTTP local, 4 pages liées)

- 4/4 pages explorées automatiquement, 4 requêtes seulement : lien `javascript:`, `mailto:`, PDF, lien externe et doublon ignorés.
- Aucun résidu de script, style ou commentaire dans le vocabulaire.
- Surprise moyenne des pages : **0,737 → 0,124** après exploration.
- Historique web et prédictions identiques après `exportBrain()` → `importBrain()` ; cerveau v1.0 toujours importable.
- Arrêt par `AbortController` propre (1 page apprise puis arrêt).

---

## Version Android / Capacitor (`www/`)

- `www/index.html` et `www/neurocore.js` — fichiers corrigés prêts à remplacer dans le dossier web d'un projet Capacitor (`fr.neurocore.app`).
- `ANDROID-PATCH.md` — guide d'intégration (`npx cap sync android`), liste complète des correctifs appliqués (14 boutons réactivés, export JSON compatible WebView Android, zones sûres Android / `viewport-fit=cover`, cibles tactiles >= 40 px, favicon intégré, avertissement `http://`, correctif `clearHistory()` en cours de crawl) et recommandations pour le build release.

---

## Compiler l'APK Android sur GitHub (GitHub Actions)

Le workflow `.github/workflows/build-apk.yml` compile l'APK Android directement sur GitHub, sans Android Studio.

**Où télécharger l'APK (sur téléphone, en un toucher) :**

- Release **[NeuroCore v1.1.0 — APK Android](https://github.com/philippe015/neurocore/releases/tag/android-v1.1.0)** : touchez `neurocore-v1.1.0-debug.apk` pour le télécharger, puis ouvrez-le pour l'installer. Le fichier `neurocore-v1.1.0-debug.apk.sha256` donne son empreinte SHA-256.
- Ou dans l'onglet **Actions** du dépôt, ouvrez la dernière exécution « Build Android APK » et téléchargez l'artefact `neurocore-v1.1.0-debug-apk` (archive zip à décompresser, conservée 30 jours).

Le dépôt est public : le site de présentation est en ligne sur https://philippe015.github.io/neurocore/ et l’APK se télécharge sans connexion.

**Quand le build se lance :** à chaque push sur `main` qui modifie `www/`, `neurocore.js`, `bench.js`, `package.json`, `package-lock.json`, `capacitor.config.json`, `scripts/` ou le workflow lui-même ; à chaque push d'un tag `v*` ; ou manuellement depuis **Actions > Build Android APK > Run workflow**.

**Étapes du build :**

1. Node.js 20 et JDK 21, puis `npm ci` (Capacitor 7.6.11, versions figées par `package-lock.json`).
2. `node bench.js` : le build s'arrête si les 7 benchmarks ne réussissent pas.
3. `npx cap add android` génère le projet Android (le dossier `android/` n'est pas versionné), puis `node scripts/patch-android.js` et `npx cap sync android`.
4. `./gradlew assembleDebug` (Gradle 8.11.1, Android Gradle Plugin 8.7.2).
5. L'APK est renommé `neurocore-v1.1.0-debug.apk`, son SHA-256 est calculé, et il est vérifié : `www/index.html` et `www/neurocore.js` embarqués identiques à ceux du dépôt, paquet `fr.neurocore.app`, `versionCode 2`, `versionName 1.1.0`, `minSdk 23`, `targetSdk 35`.

**Réglages appliqués par `scripts/patch-android.js` :** `applicationId "fr.neurocore.app"`, `versionCode 2`, `versionName "1.1.0"`, `minSdkVersion 23`, `compileSdkVersion 35`, `targetSdkVersion 35`, permission `android.permission.INTERNET` conservée, et `android:allowBackup="false"` (l'APK d'origine avait `allowBackup="true"`) pour que le cerveau enregistré ne soit pas copié par les sauvegardes Android. Le script est sans risque s'il est relancé.

**Signature :** l'APK produit est une version *debug*, signée avec la clé de débogage générée sur le serveur GitHub. Cette signature diffère de celle d'un APK compilé localement dans Android Studio et peut changer d'une exécution à l'autre. Si Android refuse d'installer la mise à jour par-dessus l'application existante, **exportez d'abord votre cerveau (Exporter JSON)**, désinstallez l'ancienne version, installez le nouvel APK, puis réimportez le JSON. Pour une distribution stable, il faudrait signer une version *release* avec un keystore conservé dans les secrets GitHub.

**Build local (facultatif, nécessite Android SDK et JDK 21) :**

```bash
npm ci
npx cap add android
node scripts/patch-android.js
npx cap sync android
cd android && ./gradlew assembleDebug
```
