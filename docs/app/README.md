# NeuroCore Web v1.74.0

PWA à /neurocore/app/. Même origine, mêmes clés de sauvegarde v1.72.0. Le centre Planète autonome continue la simulation carte fermée tant que la page est active ; si le navigateur suspend l’application, la progression en veille rattrape jusqu’à 8 heures. L’option doit être activée et la pause reste prioritaire. Une seule instance ouverte est recommandée.

Le dialogue IA optionnel est indépendant du moteur, avec serveur OpenAI compatible sur 127.0.0.1 uniquement. Le navigateur peut refuser l’accès local (CORS, politique de réseau local). Aucun appel automatique, aucun proxy, aucun modèle inclus ; le contexte est facultatif et désactivé par défaut. Les voix disponibles dépendent du système.

Génération : node scripts/stage-android.js, node scripts/stage-background-android.js puis node scripts/stage-web.js. Les fichiers web supplémentaires sont versionnés dans docs/app/. Incrémenter la clé du cache SW avant chaque modification des ressources. Le cache de ressources ne modifie ni IndexedDB ni localStorage. Sauvegarder avant de recharger.
