# NeuroCore Web v1.91.0

## Immersion totale

Ouvrez **Entrer dans leur monde → Caméra**. Chaque région indique son nombre de Grimlis éclos. Choisissez un habitant, puis une vue. Les boutons **Voir par ses yeux** et **Le suivre en 3D** sont aussi accessibles depuis sa fiche dans **Nids et Grimlis**.

- **Ses yeux** place la caméra à hauteur du petit ou de l’adulte. Le regard suit son mouvement. En classe, les élèves regardent leur professeur. Glissez pour regarder autour de vous.
- **Suivre** centre la caméra sur le Grimli marqué par un cercle turquoise. Glissez pour tourner autour de lui et pincez pour vous rapprocher.
- **Libre** permet de parcourir chaque village, même sans habitant. Sélectionnez une région pour changer de paysage. Déplacez le disque tactile et utilisez les boutons ↑ et ↓ pour monter ou descendre.
- Au clavier, placez le focus sur la vue. Utilisez ZQSD ou WASD pour vous déplacer, E et C pour monter ou descendre, les flèches pour regarder autour de vous, + et − pour zoomer, 0 pour réinitialiser le zoom et Début pour recentrer.
- Le pincement et la molette permettent de zoomer jusqu’à 4× dans les nouvelles vues. Le bouton ↺ rétablit la position de départ. Le bouton Carte quitte la caméra.

Les commandes restent disponibles en pause. Le plein écran s’active manuellement. La caméra lit la position des Grimlis à chaque image et reste indépendante de la sauvegarde. Sur mobile, la résolution et les détails éloignés sont réduits. Une vue fixe en pause ne recalcule plus la scène à chaque image. Le rendu logiciel prend le relais quand WebGL est indisponible.

## Société et générations

Ouvrez **Entrer dans leur monde → Nids et Grimlis → École et générations**. Le bouton « Voir l’école sur la carte » centre la vue à 200 %. Le registre regroupe les 24 derniers cours et les 24 dernières études de la région. Les anciennes sauvegardes conservent leurs cerveaux et leurs bâtiments. Les liens de visite excluent le registre et les relations.

- Au tour 12 de chaque journée, un adulte ayant au moins six expériences et 48 % d’énergie peut enseigner à un ou deux petits disposant d’au moins 35 % d’énergie. Un observatoire ou un refuge habité accueille le cours. L’enseignant dépense huit points d’énergie, chaque élève en dépense deux et demi. L’élève apprend par observation et garde ses propres poids neuronaux.
- Au tour 16, un observatoire peut consigner une activité vécue le jour même. Les adultes ayant le moins publié passent en premier. Trois études positives sur la même activité, signées par au moins deux adultes, font émerger une tradition parmi les études conservées. L’ange gardien la transmet un atelier sur quatre.
- Les signaux reçus et les participations aux cours alimentent les liens des habitants. Le tableau distingue les Grimlis de même parent et les voisins. Deux voisins de parents différents deviennent amis après douze échanges. Ce classement décrit une règle de simulation.
- La case du panneau suspend les cours, les nouvelles études, le suivi des liens et la transmission des traditions dans tous les villages. Les soins des anges et l’apprentissage ordinaire conservent leurs réglages.

## Versions précédentes

Intelligence neuronale avancée : chaque Grimli conserve 48 expériences réelles et 8 contextes (fatigue, météo, compagnie). Le gain de plasticité du réseau décisionnel s’adapte à l’erreur (0,10–0,34). Les poids existants sont conservés ; au maximum deux rejeux correctifs par nuit, ciblant les expériences dont l’erreur peut effectivement diminuer. Les adultes transmettent des résultats observés, distincts des expériences individuelles. Les préférences évoluent lentement. Les liens de visite ne contiennent ni poids ni mémoires privées.

Civilisation autonome : les adultes bâtisseurs actifs construisent ou rénovent une parcelle par jour, avec priorité aux besoins des villages et un plafond de cinq niveaux pour les rénovations communautaires (les compagnons conservent leurs propres règles). Une route maximum par jour, entre villages voisins actifs. Les productions de bois et cristal peuvent être transférées du stock commun aux dépôts locaux (12 de chaque), puis transportées sur les routes ; la réserve de survie et le chantier des compagnons sont protégés. Les voies ferrées historiques restent inchangées.

Monde naturel vivant : populations régionales persistantes (oiseaux, herbivores et poissons), renouvellement quotidien limité selon les habitats, croissance visuelle de la végétation, niveau et gel des eaux, faune animée sur la carte et en vue subjective. Les animaux ne modifient pas les réserves des Grimlis. Les anciennes sauvegardes reçoivent une population initiale proportionnée à leur biome.

Graphismes procéduraux : palettes des 16 biomes, terrain cartographique texturé, côtes et relief du globe, eau sinueuse, rochers, arbres et éclairage du jour et de la nuit dans les vues subjectives. Les modèles et couleurs sont calculés localement ; les positions, parcelles, réseaux neuronaux et règles de simulation sont inchangés. Le rendu logiciel demeure disponible.

La planète fictive redevient le seul monde jouable : retrait de la carte terrestre et de ses requêtes. Les cerveaux, bâtiments et habitants déjà enregistrés restent intacts. Le registre « Civilisation · Vie des villages » présente les 16 régions et permet de les ouvrir directement. À midi (tour 18 du jour), les adultes actifs et reposés produisent au plus une unité par métier et par région, si un atelier ou un jardin existe. Le bâtisseur récolte un fruit mûr ; le stock reste plafonné à 12. Les métiers, l’énergie, les ressources et la progression sont sauvegardés par le moteur existant, y compris via le Worker. La production autonome est désactivable. Les versions antérieures partent avec des compteurs nuls.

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
