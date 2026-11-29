# Le P'tit Resto 29

Site du P'tit Resto 29 (burgers maison, Fouesnant) : carte, click & collect avec créneaux de retrait, réservation de table, espace client avec fidélité, back-office du restaurant et connecteur pour la caisse L'Addition.

Ce dépôt remplace l'hébergement ChatGPT Sites. Le site tourne sur **Cloudflare Workers** (offre gratuite, usage commercial autorisé), avec une base **D1** (SQLite) et un espace **KV** pour les photos ajoutées depuis l'administration.

## Le site

- **Design** : refait de zéro en gardant la direction artistique d'origine (moutarde `#e8bd4a`, encre `#171717`, crème `#f7efdf`), ses textes et ses photos. Typographies Fraunces et DM Sans, hébergées par le site (aucune requête vers Google).
- **Accueil** :
  - photo du burger de la semaine dès le premier écran, état d'ouverture en direct (« Ouvert · jusqu'à 13h30 ») et bandeau d'infos pratiques ;
  - carte par familles à onglets ;
  - click & collect avec panier en forme de ticket, réservation avec choix du jour et des créneaux en un geste ;
  - récapitulatif clair après chaque commande ou réservation ;
  - barre de raccourcis en bas d'écran sur mobile.
- **Comptes clients** :
  - inscription avec téléphone obligatoire ;
  - validation par le restaurant, désactivable dans l'admin ;
  - historique et points de fidélité (1 point par euro sur chaque commande retirée) ;
  - annulation en ligne d'une réservation, ou d'une commande pas encore en préparation ;
  - modification du nom, du téléphone et du mot de passe ; suppression du compte.
  - Mot de passe oublié : le restaurant génère un mot de passe provisoire depuis l'admin et le communique par téléphone.
- **Back-office** (`/admin`) :
  - tableau de bord jour / semaine / mois avec suivi des statuts, mis à jour automatiquement toutes les 30 secondes (nouvelles commandes, réservations et inscriptions signalées) ;
  - clients : validation, mot de passe provisoire, suppression ;
  - services et créneaux : **interrupteurs click & collect et réservations en ligne** avec message affiché quand un service est fermé, horaires, capacités, jours d'ouverture ;
  - **fermetures exceptionnelles** d'une journée ou d'un créneau ;
  - **caisse L'Addition** ;
  - carte, contenu et carrousel.

Données reprises du site d'origine le 25/11/2026 : textes, carte complète (42 produits avec prix et descriptions), carrousel, logos et photos (7 Mo d'images ramenés à 0,5 Mo). **Non récupérables depuis l'extérieur** : comptes clients, historique, compte administrateur. Les clients recréent leur compte. Le compte admin se crée avec `npm run admin:remote`.

## Connecteur caisse L'Addition

Quand la caisse signale beaucoup de réservations sur un créneau, ce créneau se ferme automatiquement sur le site. Les seuils se règlent dans *Administration → Caisse L'Addition* : nombre de réservations et/ou de couverts, et services concernés (réservation, click & collect).

L'API de L'Addition n'est pas publique : elle est réservée à ses partenaires techniques, avec l'offre Premium et une activation depuis l'espace reporting (« Activation partenaires »). Le site expose donc une API que L'Addition, ou un intégrateur relié à L'Addition, appelle :

```http
PUT /api/caisse/v1/creneaux
Authorization: Bearer <CAISSE_API_TOKEN>
Content-Type: application/json

{ "date": "2026-12-04", "slots": [ { "time": "19:30", "reservations": 5, "couverts": 18 } ] }
```

- Format accepté aussi : `{ "date": "…", "reservations": [ { "time": "19:30", "couverts": 4 } ] }`. Chaque envoi remplace la journée.
- Chaque réservation de la caisse est rattachée au créneau du site qui contient son heure.
- Lecture côté caisse (même jeton) : `GET /api/caisse/v1/creneaux?date=…` (état de chaque créneau), `/reservations?date=…` et `/commandes?date=…` (ce qui a été pris sur le site).
- Jeton : `npx wrangler secret put CAISSE_API_TOKEN` en ligne, fichier `.dev.vars` en local (non versionné). À transmettre uniquement à L'Addition ou à l'intégrateur.

## Structure

| Chemin | Rôle |
| --- | --- |
| `public/` | Interface : `index.html`, `app.css`, `js/` (modules : accueil, connexion, espace client, administration), polices, images, page légale, en-têtes de sécurité (`_headers`) |
| `src/worker.js` | API : comptes, sessions, créneaux, commandes, réservations, services, fermetures, caisse, administration, photos |
| `migrations/` | Schéma de la base et données de départ |
| `scripts/create-admin.mjs` | Création du compte administrateur (le mot de passe n'est jamais stocké en clair) |
| `scripts/smoke-test.mjs` | Recette de bout en bout de l'API (110 contrôles), **uniquement en local** |

Sécurité : mots de passe hachés (PBKDF2-SHA256, 100 000 itérations), cookie de session `HttpOnly` / `Secure` / `SameSite=Lax`, refus des requêtes venant d'un autre site, limitation des tentatives de connexion (10 par e-mail, 30 par IP, sur 15 min), vérification du contenu réel des images envoyées, jeton caisse comparé à temps constant, CSP stricte (aucun script externe).

À faire avant la mise en ligne : compléter les champs surlignés de `public/mentions-legales.html` (SIRET, forme juridique, responsable de publication, e-mail). Les e-mails de confirmation ne sont pas branchés (service d'envoi à choisir, par exemple Brevo ou Resend).

## Lancer en local

```bash
npm install
npm run db:migrate:local
npm run admin:local          # crée un compte admin local (e-mail + mot de passe demandés)
echo "CAISSE_API_TOKEN=un-jeton-local" > .dev.vars
npm run dev                  # http://127.0.0.1:8787
ADMIN_EMAIL=… ADMIN_PASSWORD=… CAISSE_TOKEN=un-jeton-local npm test   # recette, dans un second terminal
```

## Mettre en ligne sur Cloudflare (gratuit)

1. Créer un compte sur [dash.cloudflare.com](https://dash.cloudflare.com), puis : `npx wrangler login`.
2. Créer la base et l'espace photos :
   ```bash
   npx wrangler d1 create leptitresto29
   npx wrangler kv namespace create MEDIA
   ```
   Recopier les deux identifiants affichés dans `wrangler.jsonc` (`database_id` et `id`).
3. Initialiser la base en ligne, créer le compte admin et le jeton caisse :
   ```bash
   npm run db:migrate:remote
   npm run admin:remote
   npx wrangler secret put CAISSE_API_TOKEN
   ```
4. Publier : `npm run deploy`. Le site répond sur `https://leptitresto29.<votre-sous-domaine>.workers.dev`.
5. Nom de domaine (optionnel) : dans Cloudflare, *Workers & Pages → leptitresto29 → Settings → Domains & Routes → Add custom domain*.

Une fois le site en ligne et vérifié, le site ChatGPT Sites peut être arrêté.
