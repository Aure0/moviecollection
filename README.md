# MovieCollection

Catalogue de films en page statique, alimenté en direct par une feuille Google Sheets et enrichi des
métadonnées TMDB (posters, synopsis, genres, notes, distribution, pays, langues).

## Utilisation

- **En ligne (GitHub Pages)** : ouvrez `https://aure0.github.io/moviecollection/`.
- **En local** : ouvrez simplement `index.html` dans un navigateur (aucun serveur requis).

À la première ouverture, collez votre **clé API TMDB v3** (gratuite, à créer sur
[themovodb.org/settings/api](https://www.themoviedb.org/settings/api)) dans la bannière prévue à cet effet.
La clé est stockée **uniquement dans le `localStorage` du navigateur** : elle n'est jamais écrite dans le
code, jamais commitée, et n'est envoyée qu'à `api.themoviedb.org`. Sans clé, le catalogue fonctionne quand
même avec les seules données de la feuille (pas de posters/notes/genres TMDB).

## Fonctionnalités

- **Données locales (léger, par défaut)** : au chargement, l'app lit d'abord le snapshot local
  `data/films.csv` (export CSV de la feuille, ~200 Ko) — via `fetch` sur GitHub Pages ou tout serveur,
  et via la copie embarquée `data/films.js` en `file://`. **Aucun appel à Google au démarrage.**
- **Synchro manuelle avec la feuille** : le bouton *Sync Google Sheets* relit la feuille en direct
  (endpoint gviz en JSONP, insensible au CORS, repli export CSV). Pour régénérer le snapshot :
  remplacer `data/films.csv` par un nouvel export de la feuille, puis `node tools/wrap-csv.js`
  (regénère `data/films.js`).
- **Une fiche par film** : chaque ligne de la feuille est un *fichier/version* rattaché à sa fiche film
  (appairage TMDB par titre + année, mis en cache localement). Les lignes sans correspondance TMDB restent
  listées et sont signalées « non identifié TMDB ».
- **Détail des fichiers** : résolution (2160p/1080p/…), source (BluRay REMUX, WEB-DL, WEBRip, HDTV…),
  codec (H.264/H.265/x264/MPEG-2…), audio (DTS-HD MA, DDP5.1, FLAC…), label (AMZN, Criterion, IMAX…),
  groupe scene, taille en Go, débit estimé (Mb/s), sous-titres EN, lien Archive.org — le tout parsé
  automatiquement depuis le nom du fichier, plus la taille et le lien de la feuille. Toute **colonne
  supplémentaire** ajoutée à la feuille est détectée et affichée automatiquement.
- **Catégories (facettes)** : genres TMDB, réalisateurs, qualité/source, pays/langue — multi-sélection.
- **Recherche avancée** : texte global (titre, titre original, synopsis, réalisateurs, acteurs, genres,
  noms de fichiers), année min/max, décennie, note TMDB min, nombre de votes min, durée min/max, pays,
  langue originale, réalisateur, source, codec, sous-titres EN, taille min/max (Go), statut TMDB,
  « plusieurs fichiers uniquement ».
- **Tris** : titre, année, note, popularité, votes, taille totale, nombre de fichiers, ajout récent.
- **Export CSV** de la vue courante (une ligne par fichier).

## Configuration

Dans `app.js`, en haut du fichier :

- `SHEET_ID` / `SHEET_GID` : identifiant de la feuille Google Sheets et onglet (gid) à lire. La feuille
  doit être partagée « accessible à toute personne disposant du lien » (lecture seule).
- Colonnes attendues (détectées automatiquement par leur nom) : `Film Name`, `Director`, `Year`,
  `Size (GB)`, `EN Subs?`, `Archive.org Link`. Toute autre colonne est conservée et affichée.

## Fichiers

- `index.html` — structure de la page
- `style.css` — thème sombre
- `app.js` — toute la logique (chargement données, parsing, TMDB, filtres, rendu), sans dépendance
- `data/films.csv` — snapshot CSV de la feuille (source embarquée, ~200 Ko)
- `data/films.js` — même CSV embarqué en JS (utilisé en `file://` quand `fetch` est indisponible)
- `tools/wrap-csv.js` — régénère `data/films.js` depuis `data/films.csv`
- `tests/` — tests Node (`node tests/logic.test.js`, `node tests/data.test.js`)

Aucune dépendance externe, aucun build : le site est servi tel quel par GitHub Pages.
