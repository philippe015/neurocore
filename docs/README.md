# NeuroCore — site de présentation

Site statique en français pour **NeuroCore v1.15.0**, le compagnon Android propulsé par un réseau de neurones impulsionnels local créé par Philou Cyberpunk.

## Contenu

- `index.html` — page unique
- `css/styles.css` — styles mobile-first
- `js/app.js` — canevas neuronal, galerie, frise des versions
- `images/` — captures d’écran réelles de l’application

## Lancer en local

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Puis ouvrir `http://127.0.0.1:8000`.

Aucune dépendance, aucun cookie, aucun formulaire.

Le compteur de visites global utilise l’API publique Abacus (https://abacus.jasoncameron.dev, namespace philippe015-neurocore, clé visits). Il s’incrémente une fois par session navigateur (sessionStorage) et se contente de lire le total lors d’un rechargement dans la même session. Aucun cookie n’est déposé.
