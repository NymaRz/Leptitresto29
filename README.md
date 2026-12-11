# Le P'tit Resto 29

Site du P'tit Resto 29 (burgers maison, Fouesnant) : carte, click & collect avec créneaux de retrait, réservation de table, espace client avec fidélité, back-office du restaurant et connecteur pour la caisse L'Addition.

Ce dépôt remplace l'hébergement ChatGPT Sites. Le site tourne sur **Cloudflare Workers** (offre gratuite, usage commercial autorisé), avec une base **D1** (SQLite) et un espace **KV** pour les photos ajoutées depuis l'administration.

## Le site

- **Design** : identité « affiche de burger joint », dans la direction artistique d'origine (or `#e8bd4a`, crème `#f4ede1`, noir `#161412`) et avec ses textes. Tout le site est en **Futura** : titres en Futura Bold capitales, accents en Medium Oblique, texte courant en Book/Medium. Sur iPhone, iPad et Mac, c'est la vraie Futura du système ; ailleurs (Android, Windows), **Jost**, dessinée d'après la Futura, prend le relais (licence libre OFL, `public/fonts/jost-OFL.txt`, hébergée par le site : aucune requête vers Google). Le titre du burger sur la planche et le grand nom du pied de page se calent sur leur largeur réelle, quelle que soit la Futura servie. Aplats or et noir francs, contours et ombres nettes, bandeaux inclinés qui défilent, carte façon tableau noir, léger grain d'impression. Les animations se coupent si le téléphone le demande (« réduire les animations »).
- **Accueil** :
  - bandeau du haut : état d'ouverture **en direct avec compte à rebours** (« Ouvert · ferme dans 25 min ») et téléphone, sur toutes les pages ;
  - **en-tête** épuré : logo à gauche, rubriques au centre dans une pastille (La carte, Réserver si les réservations sont ouvertes, Le resto, Exposition), compte et « Commander » à droite si ces services sont allumés. La rubrique à l'écran s'allume en or pendant qu'on fait défiler l'accueil ; « Exposition » s'allume sur sa page. La barre de progression de lecture remplit le filet sous l'en-tête, sans trait en plus ;
  - **flèche « revenir en haut »** en bas à droite, une fois le premier écran passé (au-dessus de la barre du bas sur téléphone, et du bandeau du panier s'il est affiché) ;
  - premier écran : **la planche des burgers**. Une planche ronde en chêne (photo), vue de biais avec son épaisseur, tourne et présente jusqu'à **6 burgers détourés**, debout dessus en même temps, bien droits. Le burger mis en avant est **en grand, devant**, posé sur le bois. Les autres attendent **au fond**, serrés autour de lui en arc de cercle, à environ la moitié de sa taille et bien nets. **Aucun ne dépasse de la planche** (le bas du pain toujours sur le bois, rien qui déborde sur les côtés), ni à l'arrêt ni pendant la rotation, et **aucun n'en touche un autre à l'arrêt**. Pendant la rotation, chaque burger part à son heure (celui qui libère une place part avant celui qui la prend) : au pire, deux burgers se frôlent un instant, le plus proche devant. `public/js/planche.js` les place d'après leur vraie silhouette, pour 1 à 6 burgers. Le bois tourne au même rythme que les burgers du fond, qui ont l'air posés dessus. Les tailles sont calculées sur la place disponible : sur téléphone, la planche tient entière dans l'écran et aucun burger n'est jamais coupé. On passe de l'un à l'autre au clic sur un burger, aux flèches, au clavier, en glissant au doigt ou au pavé tactile. Un tour d'un burger à l'autre dure 0,76 s, avec une courbe qui démarre tout de suite et freine en douceur (pas de pointe de vitesse qui saccade). Le défilement automatique (toutes les 7 s) s'arrête dès qu'on touche à la planche. Le burger suivant attend au fond à droite : on glisse vers la gauche pour l'amener devant. À la première visite sur téléphone, une petite main montre le geste (la planche s'amorce de quelques degrés), puis disparaît. Elle ne revient plus une fois qu'on a tourné la planche. À gauche, le nom, la description, trois mots-clés et le prix, discret (la carte est juste en dessous). Le bouton **« Je le commande »** n'apparaît que si le click & collect est ouvert et que le burger est relié à un produit : il l'ajoute au panier en un geste. Sur téléphone et tablette en hauteur, le texte passe au-dessus et la planche en dessous. Le tout remplit l'écran et tient au-dessus de la barre du bas, même sur un petit téléphone (texte resserré, titre sur une ligne, description entière en plus petit, cachée seulement sur les écrans les plus bas), avec les flèches dans les coins du bas. Sous la planche, un segment par burger : celui affiché est doré et se remplit pendant le défilement automatique ; un clic sur un segment amène son burger. La place du texte est celle du plus long des burgers : la planche ne change pas de taille d'un burger à l'autre ;
  - **carte** en onglets par famille, sans texte d'introduction ni champ de recherche ; produits **épuisés du jour** signalés par un tampon. La ligne « Burger de la semaine » donne le nom du burger du moment (celui de la planche dont l'étiquette contient « semaine ») avec un lien **« Voir sur la planche »** qui remonte et fait tourner la planche jusqu'à lui ;
  - click & collect avec panier en forme de ticket et **étapes** (panier → créneau → validation) ; **le panier est mémorisé** (il reste là si on ferme la page), compteur dans l'en-tête, petite animation quand on ajoute un produit ;
  - créneaux de retrait et de réservation avec **places restantes** (« Plus que 2 », « Dernière place »), **revérifiés toutes les 45 secondes** : un créneau qui se remplit disparaît et le client est prévenu ;
  - après une commande ou une réservation : récapitulatif, avancement de la commande et bouton **« Ajouter à mon agenda »** (fichier .ics compatible iPhone, Android, Outlook) ;
  - **commande ou réservation en ligne en pause** : à la place du formulaire, un **bandeau d'appel** (« Un burger à emporter ? », « Une table à réserver ? », ou les deux) avec un grand bouton « Appeler » et le message de l'admin s'il y en a un. Le bandeau défilant noir n'annonce que les services ouverts ;
  - réservation sur fond or, bloc « Le resto » avec **chiffres** (ouvert depuis 2015, 100 % fait maison, 125 g de bœuf, fournisseurs locaux : pommes de terre, poulet, bière, leur nombre se règle dans *Textes du site*), horaires de la semaine et « Nous trouver » avec un **petit plan dessiné** de Fouesnant aux couleurs du site (pastille du resto, bouton Itinéraire) ;
  - **avis Google** en bas de l'accueil (si allumés) : la note de la fiche et jusqu'à 3 avis récents (voir *Avis Google* plus bas) ;
  - **chaque info pratique à un seul endroit** : état (ouvert / fermé), adresse et téléphone dans le bandeau du haut de toutes les pages ; horaires de la semaine, adresse, itinéraire et appel dans « Nous trouver » en bas de l'accueil (le bouton d'appel s'efface quand un bandeau d'appel est déjà affiché) ; pied de page court (une phrase, un bouton, Instagram et Facebook si leurs liens sont renseignés, le nom en grand, les liens). Les horaires affichés viennent toujours des réglages (plus de texte libre qui pourrait les contredire) ;
  - barre de raccourcis en bas d'écran sur mobile (Carte, Commander ou Appeler, Réserver, Expo, Horaires ou Compte) : icône dans une pastille, libellé dessous ; la pastille dorée marque la rubrique à l'écran, la pastille noire « Appeler ». Quand le click & collect est en pause, **« Appeler »** y prend la place de « Commander » (et le téléphone quitte le bandeau du haut, pour ne pas l'afficher deux fois). **« Horaires »** descend pile sur le tableau des horaires (juste sous l'en-tête), depuis n'importe quelle page ;
  - la photo du resto par défaut est la terrasse, **retouchée** (`public/photos/resto-terrasse.webp`) : recadrée sur les tables, couleurs plus naturelles (bambou moins fluo, voiture garée au fond atténuée), moins d'effet « HDR ». Elle se remplace en glissant une autre photo dessus (« Modifier les photos ») ;
  - **aperçu de partage** (WhatsApp, Facebook, SMS…) : titre, texte neutre qui reste juste quels que soient les services ouverts, et grande image ; les adresses de l'image et du site sont complétées par le serveur.
- **Suivi de commande en direct** : dès qu'un client a une commande en cours, une barre sous l'en-tête affiche son avancement (**reçue → en cuisine → prête → retirée**). Elle se met à jour toute seule le jour du retrait (toutes les 20 secondes, et au retour sur la page) ; quand la commande est prête, le client est prévenu (message, vibration, notification s'il l'a acceptée).
- **Aucun paiement sur le site** : tout se règle au restaurant. Le site n'affiche que les montants (« Total »), sans aucune mention ni fonction de paiement.
- **Anti-spam et anti-abus** :
  - **validation des comptes** par le restaurant (activée) : un compte non validé ne peut ni commander ni réserver ;
  - inscription protégée : champ piège invisible (rempli seulement par les robots), formulaire envoyé en moins de 2,5 s refusé, **5 inscriptions par heure au plus depuis une même connexion**, pas de lien dans le nom ;
  - **3 commandes en cours et 3 réservations à venir au plus par compte** (au-delà : appeler le restaurant), 20 essais de commande ou de réservation par heure et par compte ;
  - connexion : 10 essais par e-mail et 30 par connexion sur 15 minutes ;
  - un client abusif se bloque en un clic (« Retirer la validation ») ou se supprime depuis l'administration.
- **Fiabilité** :
  - **aucune commande en double** : chaque envoi porte un identifiant ; un double clic ou un réseau qui coupe au mauvais moment renvoie la commande déjà créée (même chose pour les réservations) ;
  - **délai de préparation** réglable (15 minutes par défaut) : on ne peut pas commander un retrait dans les minutes qui viennent ;
  - **épuisés du jour** refusés par le serveur pour un retrait le jour même (toujours possibles pour un autre jour) ;
  - appels au serveur avec délai maximal et nouvel essai automatique pour les lectures ; **bandeau « hors connexion »** quand le réseau tombe ;
  - **installable comme une application** (manifeste + service worker) : carte et horaires consultables même sans réseau ; les comptes, commandes et l'administration ne sont jamais mis en cache ;
  - transitions fluides entre les pages (View Transitions) ; partage d'un burger de l'exposition (le lien ouvre directement ce burger en grand).
- **Comptes clients** :
  - inscription avec téléphone obligatoire ;
  - validation par le restaurant, désactivable dans l'admin ;
  - historique et points de fidélité (1 point par euro sur chaque commande retirée) ;
  - **« Recommander »** : une ancienne commande remplit le panier en un geste (produits encore à la carte, option Gourmand comprise), il ne reste qu'à choisir le créneau ;
  - annulation en ligne d'une réservation, ou d'une commande pas encore en préparation ;
  - modification du nom, du téléphone et du mot de passe ; suppression du compte.
  - Mot de passe oublié : le restaurant génère un mot de passe provisoire depuis l'admin et le communique par téléphone.
- **Back-office** (`/admin`), pensé pour être compris sans mode d'emploi :
  - menu regroupé en trois parties (**Au quotidien** : Aujourd'hui, Cuisine en direct, Clients ; **Le site** : La carte, La planche des burgers, Exposition, Textes du site ; **Réglages** : Horaires & services, Caisse L'Addition, Mon compte), en tiroir sur téléphone ;
  - écran **Aujourd'hui** qui commence par « ce qu'il y a à faire » (clients à valider, commandes à préparer ou prêtes, prochaine table avec bouton d'appel), puis le suivi jour / semaine / mois, mis à jour automatiquement toutes les 30 secondes (nouvelles commandes, réservations et inscriptions signalées) ;
  - boutons avec du texte (« Valider », « Bloquer », « Mot de passe provisoire », « Passer à l'exposition »…), un seul sélecteur de statut coloré par ligne ;
  - **Cuisine en direct** : les commandes du jour en trois colonnes (à préparer, en préparation, prêtes), mises à jour toutes les 15 secondes ; un bouton fait avancer chaque commande (le client le voit aussitôt), commandes en retard signalées en rouge, **ticket imprimable** (format caisse 72 mm), **signal sonore** et notification à chaque nouvelle commande, total du jour ;
  - **épuisés aujourd'hui** : un geste depuis la Cuisine ou la Carte, remise à zéro automatique le lendemain ;
  - clients : liste « À valider » séparée des clients validés, recherche, blocage, mot de passe provisoire, suppression ;
  - services et créneaux : **interrupteurs click & collect et réservations en ligne** avec message affiché quand un service est fermé, horaires, capacités, délai de préparation, jours d'ouverture ;
  - **fermetures exceptionnelles** d'une journée ou d'un créneau ;
  - **Relier la caisse** : guide pas à pas écrit pour être suivi sans connaissances techniques, avec deux chemins au choix : **A. avec Chift** (conseillé, 9 étapes) ou **B. directement avec L'Addition** (5 étapes). Chaque étape dit où aller (L'Addition, Chift, le site), quoi faire, « c'est bon quand… » et « bloqué ? ». Messages prêts à copier pour Chift et L'Addition, codes Chift saisis dans l'étape même, test de connexion avec des messages d'erreur clairs, **code secret de la caisse créé en un clic** (affiché une seule fois, seule son empreinte est gardée). Le site coche lui-même les étapes qu'il peut vérifier, et la progression est enregistrée ;
  - **caisse L'Addition** : état réel de la liaison, seuils de fermeture, réglages techniques (Chift, envoi direct) rangés à part ;
  - carte avec recherche, ajout replié et photo par produit ; textes du site ; **exposition** ;
  - **la planche des burgers** (`/admin/planche`), en trois étapes :
    1. **Nouveau burger** : déposer une photo prise au téléphone (glisser-déposer ou appareil photo).
    2. **Détourage automatique** : le fond disparaît tout seul. Deux outils permettent de retoucher : **Gomme** (enlève un reste de fond) et **Restaurer** (repeint un morceau effacé par erreur). On règle la taille du pinceau, on peut annuler et recommencer, et voir le résultat sur la planche ou sur un damier.
    3. **Infos** : nom, petit titre, description, trois mots-clés, prix, et le produit de la carte à ajouter au panier. Puis **« Poser sur la planche »** ou **« Garder dans la galerie »**.
    - Sur la planche : **6 burgers au maximum**, ordre réglable avec les flèches, « Retirer » le renvoie dans la galerie.
    - La **galerie** garde tous les burgers déjà détourés (300 au maximum) : on les repose sur la planche en un clic, sans refaire de détourage.
  - **Mon compte** : changement du mot de passe administrateur.
- **Exposition** (`/exposition`) : page à part (onglet « Exposition » de l'en-tête et « Expo » de la barre du bas ; plus d'aperçu sur l'accueil), galerie des burgers de la semaine passés, avec agrandissement, flèches, clavier, balayage sur mobile et partage. Les photos s'y ajoutent depuis *Administration → Exposition* (plusieurs à la fois).
- **Détourage des burgers** : il se fait sur le serveur avec **Cloudflare Images** (liaison `IMAGES` dans `wrangler*.jsonc`, option `segment: foreground`). C'est gratuit jusqu'à 5 000 transformations par mois, et le site s'arrête à 150 détourages par jour. Si le détourage échoue, la photo entière est gardée et l'éditeur explique comment la nettoyer à la gomme. Une photo déjà détourée (PNG transparent) est reprise telle quelle. L'image finale suit un **cadrage commun** (`public/js/burger-frame.js`) : cadre de 1000 × 820 px, burger posé en bas, centré sur son pain, et mis à l'échelle pour que **le pain du dessus ait toujours la même largeur** (76 % du cadre). Tous les burgers ont ainsi la même taille sur la planche, quel que soit le cadrage de la photo. Elle est enregistrée en WebP. Pour changer la photo d'un burger sans toucher à ses infos ni à sa place : `POST /api/admin/burgers/:id/image` (l'entrée d'Exposition qui en vient suit). En local, `CUTOUT_MOCK=1` dans `.dev.vars` renvoie la photo sans détourage.
- **Photos par glisser-déposer** : connecté en administrateur, le bouton « Modifier les photos » du site permet de déposer une image directement sur un produit de la carte, une photo du resto ou de l'exposition. Sur téléphone, un bouton ouvre la galerie ou l'appareil photo. Les photos lourdes sont réduites avant l'envoi (2000 px maximum). Les burgers de la planche se gèrent, eux, dans *La planche des burgers* (lien « Modifier la planche » sur l'accueil).

Données reprises du site d'origine le 25/11/2026 : textes, carte complète (42 produits avec prix et descriptions) et logos. **Aucune photo de l'ancien site n'est conservée** : les photos viennent des publications Facebook du restaurant (reprises de la fiche publique de l'Office de tourisme de Fouesnant). Les autres photos Instagram et Facebook se déposent depuis l'administration : l'accès automatique à ces réseaux n'est pas possible. **Non récupérables depuis l'extérieur** : comptes clients, historique, compte administrateur. Les clients recréent leur compte. Le compte admin se crée avec `npm run admin:remote`.

## Connecteur caisse L'Addition

### Via Chift (recommandé)

[Chift](https://docs.chift.eu) est une API unifiée de caisses qui dispose d'un connecteur L'Addition. Le site lit, pendant les services, les tickets du jour (heure, nombre de couverts) et les rattache aux créneaux. Les seuils de fermeture s'appliquent ensuite. Chift ne donne pas accès aux réservations futures : la fermeture automatique porte sur la journée en cours. Pour essayer le guide sans compte Chift, une fausse API locale peut être branchée en local avec `CHIFT_API_URL=http://127.0.0.1:…` dans `.dev.vars` (cette variable n'est jamais lue en ligne sur Netlify).

1. L'Addition Premium (nécessaire aux intégrations).
2. Compte Chift (sur devis), clé API sur `chift.app/api-keys` : **Account ID**, **Client ID**, **Client Secret**.
3. Dans Chift, créer le « consumer » du restaurant et le connecter à L'Addition. Côté L'Addition : reporting → « Activation partenaires » → tuile Chift → clé à coller dans Chift. Cela donne le **Consumer ID**.
4. *Administration → Caisse L'Addition* : renseigner les identifiants, puis « Tester la connexion », choisir le point de vente et activer la synchronisation.
   - Le secret est enregistré côté serveur et n'est jamais réaffiché. Il peut aussi être fourni avec `npx wrangler secret put CHIFT_CLIENT_SECRET`.
5. Synchronisation automatique toutes les 5 minutes pendant les services (tâche planifiée Cloudflare).
   - Facultatif : un webhook Chift `pos.order.completed` vers `/api/caisse/chift-webhook`, signé avec un secret partagé (HMAC-SHA256), la rend immédiate.

### Envoi direct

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
- Jeton : le plus simple est de le créer dans *Administration → Relier la caisse* (chemin B) ; renouveler le code invalide l'ancien. Il peut aussi être fourni par l'hébergeur (`npx wrangler secret put CAISSE_API_TOKEN`, ou `.dev.vars` en local, non versionné). À transmettre uniquement à L'Addition ou à l'intégrateur.

## Site d'information (réglage actuel)

Le click & collect, la réservation en ligne et les comptes clients restent dans le code, mais **le restaurant les a coupés** (*Administration → Horaires & services*) : le site est une **vitrine d'information**. Quand ces services sont coupés, le site ne montre **aucune invitation à commander, réserver ou créer un compte** : pas de bouton « Commander », « Réserver », « Mon compte » ni « Se connecter » ; la barre du bas sur téléphone devient **Carte · Appeler · Expo · Horaires** ; le bloc d'appel de l'Exposition ne propose que « Voir la carte ». Rallumer un service dans l'admin fait revenir ses boutons.

## Être trouvé sur Google (référencement)

- **Fiche « Restaurant » (schema.org, JSON-LD)** fabriquée par le serveur à chaque page indexable à partir des réglages : nom, adresse, position, téléphone, **horaires réels et fermetures exceptionnelles à venir**, carte complète avec prix (familles de `public/js/menu-groups.js`), réseaux sociaux. **Aucune note Google n'y figure** (interdit par les règles de Google pour ses propres avis).
- `robots.txt` et `sitemap.xml` (accueil, Exposition, mentions légales) servis par le Worker ; titre et description propres à l'Exposition ; adresse canonique sur chaque page.
- Pages privées (`/admin`, `/compte`, `/connexion`, affiche) marquées `noindex`.
- Anciennes adresses (`/index.html`, pages de l'ancien site, barre oblique finale) : **redirection 301** vers la bonne page, pour ne pas perdre ce que Google connaissait.
- Ces pages passent par le Worker avant les fichiers : `run_worker_first: true` dans `wrangler.jsonc` (en production, `scripts/build-static.mjs` embarque les fichiers et tout passe par `worker.fetch`).
- Une fois le nom de domaine acheté : déclarer le site dans **Google Search Console** et y soumettre `https://<domaine>/sitemap.xml`.

## Allergènes

- Chaque produit peut porter ses **allergènes parmi les 14 de la réglementation** (`public/js/allergens.js`, partagé par le site, l'admin et le serveur). Sur la carte, une ligne discrète sous chaque plat (« Allergènes : gluten, lait, moutarde ») et une note en bas de la carte qui renvoie vers l'équipe pour toute question.
- Trois états : **non renseigné** (rien n'est affiché pour ce plat), **liste vérifiée** (avec ou sans allergène), refus de toute valeur inconnue par le serveur.
- Dans *Administration → La carte* : bandeau « Renseigner les allergènes » qui ouvre **les produits non vérifiés un par un** ; un bouton **« Pré-cocher d'après la description »** propose des cases (simple aide : c'est au restaurant de vérifier, la liste n'est publiée comme vérifiée qu'une fois enregistrée).

## Plus d'avis Google

- Bouton **« Donnez votre avis »** sous les avis de l'accueil, ou en bandeau seul si les avis ne sont pas affichés. Il ouvre directement la fenêtre d'avis de la fiche Google.
- Lien utilisé : celui collé dans *Administration → Textes du site → Récolter des avis* (le lien « Demander des avis » de la fiche Google, `g.page/…`), sinon un lien fabriqué à partir de la fiche trouvée. Seuls les liens Google en `https` sont acceptés.
- **Affiche QR imprimable** (`/affiche-avis`, lien depuis l'admin) : une affiche A4, ou 4 cartes de table A6 sur une feuille A4 avec pointillés de découpe. Le QR code est fabriqué dans le navigateur par `public/js/qr.js`, **écrit pour le projet, sans bibliothèque extérieure** (mode octets, correction M, versions 1 à 40) et vérifié par `npm run test:qr` (155 contrôles : valeurs de référence de la norme et relecture complète de chaque code produit).

## Fréquentation (compteur maison, sans cookie)

- À l'ouverture du site, puis à chaque appel, demande d'itinéraire, clic vers les avis ou un réseau social, le navigateur envoie un simple « +1 » (`/api/stats`), **ajouté au total du jour** (table `visit_stats`). **Ni cookie, ni adresse IP, ni identifiant** : aucun bandeau de consentement n'est nécessaire, c'est expliqué dans les mentions légales.
- Ne comptent pas : les robots, les administrateurs connectés, les pages d'administration et de compte, les envois venant d'un autre site.
- *Administration → Fréquentation* : visites du jour, des 7 et 30 derniers jours (avec l'écart par rapport à la période d'avant), part des visites sur téléphone, histogramme des 30 jours (info-bulle au survol ou au toucher), appels et itinéraires, tableau détaillé. Les totaux de plus de 400 jours sont effacés.

## Burger de la semaine → Exposition, tout seul

- Le **burger de la semaine** est le premier burger de la planche dont l'étiquette contient « semaine » (étiquette par défaut).
- **Seul le burger de cette semaine a un prix.** Les autres burgers « de la semaine » posés sur la planche sont ceux des semaines passées : étiquette « Ancien burger de la semaine », prix barré et mention discrète « Pas à la carte cette semaine ». Un burger sans « semaine » dans son étiquette (burger permanent) garde son prix.
- **« Poser sur la planche »** un nouveau burger de la semaine le met **en n°1**. Si la planche est pleine, le plus ancien burger de la semaine repart dans la galerie au lieu d'un refus.
- Quand le burger de la semaine change, **l'ancien rejoint l'Exposition** avec la semaine où il était à l'affiche (même photo, rien à refaire). Une fois par burger, et un échange le jour même (essai, erreur) ne compte pas. Ces entrées se retirent de l'Exposition comme les autres, sans effacer la photo de la galerie.

## Avis Google

Le bloc « Avis » de l'accueil montre la **note de la fiche Google** (nombre d'avis compris) et **jusqu'à 3 avis de moins d'un an notés 4 ou 5 étoiles, du plus récent au plus ancien**, parmi les 5 que Google renvoie (Google les choisit par pertinence ; il n'existe pas de tri « les plus récents » dans son API). Une phrase sous les avis le dit, avec un lien vers les règles des avis Google.

- **Renouvelés tout seuls** : les avis sont demandés à Google (*Places API (New)*, Place Details) quand le bloc approche de l'écran, puis gardés en mémoire le temps de l'onglet. **Le site n'en garde aucune copie** : les règles de Google n'autorisent à enregistrer que l'identifiant de la fiche.
- **Affichage conforme aux règles de Google** : nom et photo de l'auteur avec le lien vers son profil, date relative, mois de la visite quand Google le donne, lien « Voir sur Google Maps » vers chaque avis, lien « Signaler », mention « Traduit par Google » avec accès au texte d'origine, mention « Google Maps » (police Roboto ou Arial, gris `#5E5E5E`, `translate="no"`).
- **Gratuit** : Google offre 1 000 appels par mois pour ce type de requête. Le site s'arrête à **30 appels par jour** (heure de Paris), compteur visible dans l'admin. Au-delà, le bloc se cache jusqu'au lendemain. Un appel ne part que si un visiteur descend jusqu'aux avis.
- **Photos des auteurs** servies par le site (`/api/reviews/avatar`, limité à `lhN.googleusercontent.com`) : le navigateur du visiteur ne contacte pas Google.
- **Réglage** dans *Administration → Textes du site → Avis Google* : coller la clé, enregistrer (le site trouve la fiche avec le nom et l'adresse du resto, et propose de choisir s'il y en a plusieurs), allumer, « Tester ». La clé n'est jamais renvoyée au navigateur. Elle peut aussi être fournie par l'hébergeur (`npx wrangler secret put GOOGLE_PLACES_KEY`).
- **Obtenir la clé** : sur console.cloud.google.com, créer un projet, lui ajouter un compte de facturation (demandé par Google même pour l'offre gratuite), activer *Places API (New)*, créer une clé API restreinte à cette seule API. Conseillé : un budget de 1 € avec alerte.
- En local, une fausse API peut être branchée avec `GOOGLE_PLACES_API_URL=http://127.0.0.1:…/v1` dans `.dev.vars`.

Sources : [Place Details (New)](https://developers.google.com/maps/documentation/places/web-service/place-details), [règles d'affichage](https://developers.google.com/maps/documentation/places/web-service/policies), [signalement des contenus](https://developers.google.com/maps/documentation/places/web-service/content-reporting), [tarifs](https://developers.google.com/maps/billing-and-pricing/pricing).

## Structure

| Chemin | Rôle |
| --- | --- |
| `public/` | Interface : `index.html`, `app.css`, `js/` (modules : accueil, connexion, espace client, administration), polices, images, page légale, en-têtes de sécurité (`_headers`) |
| `src/worker.js` | API : comptes, sessions, créneaux, commandes, réservations, services, fermetures, caisse, administration, photos |
| `migrations/` | Schéma de la base et données de départ |
| `scripts/create-admin.mjs` | Création du compte administrateur (le mot de passe n'est jamais stocké en clair) |
| `scripts/smoke-test.mjs` | Recette de bout en bout de l'API et des pages (251 contrôles : comptes, commandes, planche, burger de la semaine, allergènes, avis, fréquentation, référencement…), **uniquement en local** |
| `scripts/qr-test.mjs` | Vérification du générateur de QR code (`npm run test:qr`, 155 contrôles) |
| `public/js/allergens.js`, `menu-groups.js` | Les 14 allergènes et les familles de la carte, partagés par le site et le serveur |
| `public/js/qr.js`, `affiche.js`, `public/affiche-avis.html` | Générateur de QR code maison et affiche « Donnez votre avis » |
| `public/js/stats.js` | Compteur de visites maison (côté navigateur) |
| `scripts/build-plan.mjs` | Dessine le plan de « Nous trouver » (`public/photos/plan-fouesnant.svg`) à partir d'un export OpenStreetMap (Overpass) et donne la position du resto à reporter dans `PLAN_SPOT` (`public/js/pages/home.js`). Données © contributeurs OpenStreetMap, licence ODbL, crédit affiché sur le plan |

Sécurité :
- **Mots de passe et sessions** :
  - mots de passe hachés (PBKDF2-SHA256, 100 000 itérations) ;
  - cookie de session `HttpOnly` / `Secure` / `SameSite=Lax` ;
  - session d'administration limitée à 12 heures.
- **Accès à l'administration** :
  - toutes les routes d'administration (dont le dépôt de photos et les réglages Chift) sont vérifiées côté serveur ;
  - les requêtes venant d'un autre site sont refusées (`Origin` et `Sec-Fetch-Site`) ;
  - les tentatives de connexion sont limitées (10 par e-mail, 30 par IP, sur 15 min).
- **Photos et caisse** :
  - le contenu réel des images envoyées est vérifié ;
  - une photo remplacée est effacée du stockage dès que plus rien ne l'utilise ;
  - le jeton caisse et la signature Chift sont comparés à temps constant ;
  - les secrets Chift et la clé Google ne sont jamais renvoyés au navigateur.
- **Navigateur** : CSP stricte, aucun script externe.

À faire avant la mise en ligne : compléter les champs surlignés de `public/mentions-legales.html` (SIRET, forme juridique, responsable de publication, e-mail). Les e-mails de confirmation ne sont pas branchés (service d'envoi à choisir, par exemple Brevo ou Resend).

## Lancer en local

```bash
npm install
npm run db:migrate:local
npm run admin:local          # crée un compte admin local (e-mail + mot de passe demandés)
printf "CAISSE_API_TOKEN=un-jeton-local\nCUTOUT_MOCK=1\n" > .dev.vars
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
3. Initialiser la base en ligne, créer le compte admin (avec les identifiants communiqués en privé, à changer ensuite dans *Administration → Mon compte*) et le jeton caisse :
   ```bash
   npm run db:migrate:remote
   npm run admin:remote
   npx wrangler secret put CAISSE_API_TOKEN
   ```
4. Publier : `npm run deploy`. Le site répond sur `https://leptitresto29.<votre-sous-domaine>.workers.dev`.
5. Nom de domaine (optionnel) : dans Cloudflare, *Workers & Pages → leptitresto29 → Settings → Domains & Routes → Add custom domain*.

Une fois le site en ligne et vérifié, le site ChatGPT Sites peut être arrêté.

## Variante : mettre en ligne sur Netlify + Turso (gratuit)

**En production : Cloudflare + Turso** — https://leptitresto29.nymarz.workers.dev (`wrangler.turso.jsonc`, `src/platform/cloudflare-turso.js`, offre gratuite Workers). Mise en ligne : `npm run deploy:cloudflare` (les fichiers de `public/` sont embarqués dans le Worker par `scripts/build-static.mjs`, avec les en-têtes de `public/_headers`). Détails : le Worker sert le site et l'API, avec la **même base Turso** que la version Netlify (aucune donnée à recopier) et les photos dans Cloudflare KV ; une photo pas encore copiée est reprise automatiquement depuis l'ancien site (`MEDIA_FALLBACK_ORIGIN`). Déploiement : `npx wrangler kv namespace create MEDIA -c wrangler.turso.jsonc` (identifiant à reporter dans le fichier), `npx wrangler secret put TURSO_AUTH_TOKEN -c wrangler.turso.jsonc`, puis `npx wrangler deploy -c wrangler.turso.jsonc`. À noter : la vérification d'un mot de passe (PBKDF2, 100 000 itérations) prend environ 17 ms de calcul, au-delà des 10 ms par requête de l'offre gratuite Workers ; l'offre Workers Paid n'a pas cette limite.

La même API tourne aussi sur Netlify : `netlify/functions/api.mjs` branche `src/worker.js` sur une base **Turso** (libSQL, même SQL que D1) et sur **Netlify Blobs** pour les photos (`src/platform/`). La recette complète (196 contrôles) passe sur cette variante.

1. Créer une base Turso et une clé d'accès (`turso db create leptitresto29`, `turso db tokens create leptitresto29`).
2. Appliquer les migrations puis créer le compte admin :
   ```bash
   export TURSO_DATABASE_URL=libsql://…  TURSO_AUTH_TOKEN=…
   npm run db:migrate:turso
   ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run admin:turso
   ```
3. Créer le site Netlify, renseigner `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN` dans ses variables d'environnement, puis `npx netlify-cli deploy --prod`. `netlify.toml` décrit le reste (fichiers de `public/`, renvois vers l'application, synchronisation Chift planifiée).
