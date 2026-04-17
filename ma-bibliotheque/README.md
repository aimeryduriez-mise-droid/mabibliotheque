# 📚 Ma Bibliothèque

Application personnelle de gestion de bibliothèque — livres, BD, comics, mangas.

## Stack technique

| Couche        | Technologie                          |
|---------------|--------------------------------------|
| Frontend      | React 18 + Vite, CSS inline          |
| Fonctions     | Vercel Serverless (dossier `/api`)   |
| Base de données | Upstash Redis (REST API)           |
| Vision IA     | Claude Vision (Anthropic)            |
| Métadonnées   | Google Books API                     |
| Déploiement   | GitHub → Vercel (auto)               |

## Fonctionnalités

- 📷 **Scan photo** : photographiez votre bibliothèque, Claude identifie automatiquement tous les ouvrages
- 🔍 **Métadonnées auto** : jaquette, auteur, résumé, détection de saga et numéro de tome via Google Books
- 📚 **4 catégories** : Livre, BD, Comic, Manga
- 🖼 **Vue avec/sans jaquettes** : basculez entre grille de couvertures et liste compacte
- ✏️ **CRUD complet** : modifier, supprimer chaque ouvrage
- 🔔 **Sagas incomplètes** : sous-menu dédié listant les tomes manquants
- 🔎 **Recherche** : par titre, auteur ou nom de saga
- 💾 **Persistance** : Upstash Redis + fallback localStorage

## Installation locale

```bash
git clone https://github.com/VOTRE_REPO/ma-bibliotheque
cd ma-bibliotheque
npm install
cp .env.example .env.local
# Remplir les clés dans .env.local
npm run dev
```

## Déploiement Vercel

```bash
# 1. Pusher sur GitHub
git add . && git commit -m "init" && git push

# 2. Importer le repo sur vercel.com
# 3. Ajouter les variables d'environnement dans Settings > Environment Variables :
#    ANTHROPIC_API_KEY
#    UPSTASH_REDIS_REST_URL
#    UPSTASH_REDIS_REST_TOKEN
#    GOOGLE_BOOKS_API_KEY  (optionnel)
```

## Architecture des fichiers

```
/api
  vision.js      ← Proxy Claude Vision (analyse photo)
  books.js       ← Proxy Google Books (métadonnées)
  data.js        ← CRUD Upstash Redis
/src
  App.jsx        ← Toute l'UI (React)
  main.jsx       ← Point d'entrée
index.html
vite.config.js
vercel.json      ← Routing
.env.example
```

## Flux de scan

1. Upload d'une photo de bibliothèque
2. `api/vision.js` → Claude Vision identifie titre + auteur + catégorie de chaque ouvrage visible
3. Pour chaque ouvrage → `api/books.js` → Google Books enrichit avec jaquette, résumé, info saga
4. Prévisualisation : l'utilisateur peut éditer/supprimer avant confirmation
5. Confirmation → sauvegarde dans Upstash Redis via `api/data.js`
