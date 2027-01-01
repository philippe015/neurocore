# NeuroCore Web v1.84.0

Civilisation terrestre v1.84.0 : après chargement d’une zone OSM, « Transférer leur civilisation ici » conserve en IndexedDB une copie locale du territoire. Les 96 terrains et 16 secteurs sont implantés virtuellement sur la carte ; mêmes bâtiments, habitants, œufs, anges, stocks, chantiers et cerveaux que le monde d’origine, sans double simulation. La carte et ses implantations restent schématiques ; les actions utilisent le moteur d’écologie existant, pas un nouveau modèle d’urbanisme ou d’itinéraires piétons des habitants. « Reprendre leur territoire » restaure la carte sans requête Internet ; les sauvegardes du cerveau restent dans leur format habituel. Aucun changement de la carte OSM publique.

Exploration 3D v1.83.0 : après avoir chargé une zone, choisissez Carte 2D, Monde 3D ou Yeux de Gizmo/Nova. Projection perspective sur Canvas 2D (sans WebGL), bâtiments issus des contours OSM, hauteurs renseignées ou estimées, caméra suivant les déplacements simulés, geste à un doigt pour orienter la caméra et pincement pour zoomer. Les scènes sont des reconstitutions schématiques, pas des images Street View ni des perceptions neuronales brutes. Carte et mémoire antérieures conservées.

Exploration terrestre v1.82.0 : depuis « Planète autonome », charger volontairement un extrait OSM de 800 m via Overpass ; Gizmo et Nova explorent les arêtes piétonnes et mémorisent des éléments cartographiés. Les faits alimentent les réseaux de langage existants, sans inventer des découvertes. L'option photo interroge Wikimedia Commons sur demande et entraîne le réseau visuel 12×12 de Gizmo (motifs, pas de compréhension sémantique). Journal séparé local, données OSM sous ODbL, photos créditées. Aucun appel Google, aucune clé API. La disponibilité des services publics n'est pas garantie. Les arêtes ne garantissent pas la praticabilité réelle ; progression suspendue quand le panneau est fermé.

Correctif v1.81.1 : démarrage et entrée dans le monde en fenêtre normale ; le plein écran est désormais uniquement manuel, même si une ancienne sauvegarde contient une préférence automatique.

Nouveauté v1.81.0 : zoom tactile interne 1–4× sur carte/globe, zoom optique 1–3× dans les vues subjectives, zoom progressif et reprise du doigt restant en globe 3D, molette/clavier et réinitialisation. Un pincement ne déclenche pas de visite ni de changement de terrain.

Nouveauté v1.80.0 : bouton Entrer dans leur monde, plein écran navigateur si disponible, vue épurée, pause et accès immédiat aux réglages sans quitter le monde. Repli plein écran CSS sur mobile.

Nouveauté v1.79.0 : anges gardiens dans les 16 régions. Soins équitables, repos, ateliers d’éveil, maturation jusqu’à 12 tours plus tôt, statistiques et sauvegardes. Carte, vues subjectives et planète 3D. Désactivables dans Nids et Grimlis.

Correctif v1.78.1 : vue subjective GIZEMO/Nova, contexte WebGL compatible et rendu logiciel de secours, contrôle des erreurs et de la capacité du tampon géométrique.

PWA à /neurocore/app/. Même origine, mêmes clés de sauvegarde v1.72.0–v1.74.0. Le cerveau SNN et la simulation de Planète Nova tournent désormais dans un Web Worker dédié (avec repli automatique sur le thread principal si indisponible) afin de garder la planète 3D fluide sur mobile.

Évolutions v1.78.0 :
- Bac à sable étendu à 96 terrains (16 secteurs), dont huit nouveaux biomes aux climats distincts. Les anciens terrains, bâtiments, souvenirs, positions et observations saisonnières sont migrés.
- Les compagnons privilégient les secteurs encore inconnus lorsqu’ils choisissent d’explorer. Ils peuvent construire, étudier, récolter et se reposer dans les nouvelles régions ; les expéditions sont possibles à pied.
- Cartes 2D, globe et 3D élargis ; commandes « Secteur inexploré » et « Terrain libre ». Le réseau historique de huit gares est préservé. Liens de visite v2, lecture des liens v1 conservée.

Évolutions v1.77.0 :
- Archives indépendantes de 192 expériences significatives de l’île par compagnon, avec tour, case, action, résultat et trace réelle.
- Deux rejeux correctifs maximum par entrée au refuge, sur les poids contextuels bornés ; seuls les rejeux qui réduisent l’erreur du souvenir sont comptés.
- Les anciennes sauvegardes démarrent avec une archive vide (aucun souvenir reconstruit), sans perdre les mémoires existantes. Les archives sont incluses dans le cerveau JSON, pas dans les liens de visite.

Évolutions v1.76.0 :
- STDP/R-STDP existantes modulées par un gain homéostatique borné à 0,65–1,35 ; fenêtre de 128 ticks apprenants.
- Échantillon maximal de 512 synapses : variation de poids observée (non assimilée exclusivement à la STDP), gain et compteurs par réseau ; cumul et poids sauvegardés dans le JSON existant.
- Worker : calcul de la décision motrice, transfert de l’état neuronal complet vers le cerveau principal ; le comportement de la créature et le sommeil restent sur le thread principal pour conserver leurs interactions et leurs apprentissages. Les sauvegardes existantes démarrent avec un gain neutre.

Fonctions conservées de v1.75.0 :
- **Web Worker SNN** : déporte les pas SNN, les tours de planète et le rattrapage d’absence hors du thread principal.
- **IA intégrée au navigateur (WebGPU, facultative)** : exécution d’un petit modèle quantifié dans le navigateur via WebLLM (@mlc-ai/web-llm@0.2.79) en complément du serveur local 127.0.0.1. Désactivée par défaut : aucun appel réseau ni téléchargement avant clic explicite, barre de progression, annulation et suppression du cache incluses.
- **Lien de visite de ma planète (lecture seule)** : génère un lien #visite=… compressé (ou un fichier .json) ne contenant que l’état public de la planète (terrains, villages, Grimlis, Gizemo/Nova, statistiques) sans aucune donnée privée ni poids du cerveau. Le mode visite bloque toute écriture pour préserver la sauvegarde du visiteur.
- **Écoute micro Web** : reconnaissance vocale Web Speech API (fr-FR) pour parler à Gizemo ou Nova, désactivée par défaut, avec appui pour parler, mode continu facultatif et pause automatique pendant la synthèse vocale (anti-écho).

Génération : node scripts/stage-android.js, node scripts/stage-background-android.js puis node scripts/stage-web.js. Les fichiers web supplémentaires sont versionnés dans docs/app/. Incrémenter la clé du cache SW avant chaque modification des ressources. Le cache de ressources ne modifie ni IndexedDB ni localStorage. Sauvegarder avant de recharger.
