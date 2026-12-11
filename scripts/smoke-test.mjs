// Recette de bout en bout de l'API, sur un serveur local (« npm run dev ») avec un compte admin local.
// Usage : ADMIN_EMAIL=… ADMIN_PASSWORD=… npm test   (BASE_URL par défaut : http://127.0.0.1:8787)
// À ne jamais lancer contre le site en ligne : la recette crée des comptes, commandes et réservations de test.

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const ADMIN = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
const CAISSE_TOKEN = process.env.CAISSE_TOKEN || 'jeton-caisse-local-de-test'; // valeur de .dev.vars en local
if (!ADMIN.email || !ADMIN.password) throw new Error('Définir ADMIN_EMAIL et ADMIN_PASSWORD (compte admin local).');
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) throw new Error('La recette ne doit viser que le serveur local.');

let passed = 0;
const failures = [];
function check(label, condition, detail = '') {
  if (condition) passed++;
  else failures.push(`${label}${detail ? ' → ' + detail : ''}`);
}

function client() {
  let cookie = '';
  return async (path, { method = 'GET', body, headers = {}, raw } = {}) => {
    const h = { origin: BASE, ...headers };
    if (cookie) h.cookie = cookie;
    let payload = body;
    if (body && !(body instanceof FormData) && !raw) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data, headers: res.headers };
  };
}

const paris = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const tomorrow = new Date(paris + 'T12:00:00Z'); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const DATE = tomorrow.toISOString().slice(0, 10);
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

// Adresse IP de test (le serveur local la prend dans l'en-tête ; en ligne, c'est l'hébergeur qui l'impose).
let ipSeq = 0;
const runTag = Date.now() % 200;
const testIp = () => ({ 'cf-connecting-ip': `10.${runTag}.${Math.floor(ipSeq / 200)}.${ipSeq++ % 200}` });
const signup = (body) => ({ method: 'POST', body: { elapsed: 6000, ...body }, headers: testIp() });

const guest = client();
const customer = client();
const admin = client();

// Public
let r = await guest('/api/content');
check('contenu', r.status === 200 && r.data.content.restaurantName === "Le P'tit Resto 29" && r.data.slides.length >= 3);
check('services publics', r.data.services?.clickCollect?.enabled === true && r.data.services?.hours?.openWeekdays?.length > 0);
r = await guest('/api/catalog');
check('carte publique', r.status === 200 && r.data.products.length >= 42, String(r.data.products?.length));
const products = r.data.products;
r = await guest('/api/session');
check('session vide', r.status === 200 && r.data.user === null);
r = await guest('/api/slots?kind=pickup&date=' + DATE);
check('créneaux sans compte → 401', r.status === 401);

// Pages
for (const path of ['/', '/exposition', '/admin', '/compte', '/connexion', '/mentions-legales', '/affiche-avis', '/app.js', '/carousel/burger-double-bacon.webp']) {
  r = await guest(path);
  check(`page ${path}`, r.status === 200, String(r.status));
}

// Référencement : robots, plan du site, fiche Restaurant, adresses canoniques
const html = (res) => new TextDecoder().decode(res.data);
r = await guest('/robots.txt');
check('robots.txt', r.status === 200 && html(r).includes(`Sitemap: ${BASE}/sitemap.xml`));
r = await guest('/sitemap.xml');
check('plan du site', r.status === 200 && (r.headers.get('content-type') || '').includes('xml') && html(r).includes(`<loc>${BASE}/exposition</loc>`) && !html(r).includes('/admin'));
r = await guest('/');
{
  const page = html(r);
  const ld = page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let data = null;
  try { data = JSON.parse(ld[1]); } catch { /* vérifié ci-dessous */ }
  check('fiche Restaurant (JSON-LD)', data?.['@type'] === 'Restaurant' && data.openingHoursSpecification?.length > 0 && data.hasMenu?.hasMenuSection?.length > 0 && !('aggregateRating' in data));
  check('adresse canonique', page.includes(`<link rel="canonical" href="${BASE}/">`) && !page.includes('noindex'));
}
r = await guest('/admin');
check('pages privées hors de Google', r.headers.get('x-robots-tag') === 'noindex' && html(r).includes('<meta name="robots" content="noindex">'));
r = await guest('/exposition');
check('titre de la page Exposition', /<title>L’exposition · /.test(html(r)));
for (const [from, to] of [['/index.html', '/'], ['/exposition/', '/exposition'], ['/ancienne-page-du-site', '/']]) {
  r = await guest(from);
  check(`${from} → 301 vers ${to}`, r.status === 301 && r.headers.get('location') === BASE + to, `${r.status} ${r.headers.get('location')}`);
}

// Compteur de visites : sans cookie, origine vérifiée, réservé à l'admin en lecture
r = await guest('/api/admin/stats');
check('fréquentation sans compte → 401', r.status === 401);
r = await guest('/admin');
check('en-têtes de sécurité', (r.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));

// Inscription
const email = `client-${Date.now()}@test.local`;
r = await customer('/api/auth/register', signup({ name: 'Client Test', phone: '06 12 34 56 78', email, password: 'court' }));
check('mot de passe trop court → 400', r.status === 400);
r = await customer('/api/auth/register', signup({ name: 'Client Test', phone: '06 12 34 56 78', email, password: 'un-mot-de-passe-solide' }));
check('inscription', r.status === 201 && r.data.user.role === 'customer' && r.data.user.verified === false);
const customerId = r.data.user?.id;
r = await guest('/api/auth/register', signup({ name: 'Doublon', phone: '0612345678', email, password: 'un-mot-de-passe-solide' }));
check('e-mail déjà utilisé → 409', r.status === 409);

// Anti-spam à l'inscription
r = await guest('/api/auth/register', { method: 'POST', body: { name: 'Robot', phone: '0612345678', email: `robot-${Date.now()}@test.local`, password: 'un-mot-de-passe-solide', elapsed: 6000, website: 'https://spam.test' }, headers: testIp() });
check('champ piège rempli → refus', r.status === 400);
r = await guest('/api/auth/register', { method: 'POST', body: { name: 'Robot', phone: '0612345678', email: `robot-${Date.now()}@test.local`, password: 'un-mot-de-passe-solide', elapsed: 400 }, headers: testIp() });
check('formulaire envoyé trop vite → refus', r.status === 400 && /trop vite/.test(r.data.error));
r = await guest('/api/auth/register', signup({ name: 'Promo www.spam.test', phone: '0612345678', email: `lien-${Date.now()}@test.local`, password: 'un-mot-de-passe-solide' }));
check('lien dans le nom → refus', r.status === 400 && /lien/.test(r.data.error));
{
  const ip = { 'cf-connecting-ip': `192.0.2.${runTag}` };
  const flood = client();
  const codes = [];
  for (let i = 0; i < 6; i++) {
    const res = await flood('/api/auth/register', { method: 'POST', body: { name: 'Inscription en masse', phone: '0612345678', email: `masse-${Date.now()}-${i}@test.local`, password: 'un-mot-de-passe-solide', elapsed: 6000 }, headers: ip });
    codes.push(res.status);
  }
  check('6e inscription depuis la même connexion → 429', codes.slice(0, 5).every((c) => c === 201 || c === 429) && codes[5] === 429, codes.join(','));
}
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('client non validé → 403', r.status === 403);
r = await customer('/api/admin/overview?period=day&date=' + DATE);
check('client sur API admin → 403', r.status === 403);

// Administration
r = await admin('/api/auth/login', { method: 'POST', body: { email: ADMIN.email, password: 'mauvais-mot-de-passe' } });
check('connexion admin refusée', r.status === 401);
r = await admin('/api/auth/login', { method: 'POST', body: ADMIN });
check('connexion admin', r.status === 200 && r.data.redirect === '/admin');
r = await admin('/api/admin/overview?period=day&date=' + paris);
check('vue admin', r.status === 200 && r.data.customers.some((c) => c.id === customerId && !c.verified));
const originalSettings = r.data.settings;
r = await admin('/api/admin/customers/' + customerId, { method: 'PATCH', body: { verified: true } });
check('validation du client', r.status === 200);
r = await admin('/api/admin/settings', { method: 'PATCH', body: { ...originalSettings, slotIntervalMinutes: 15, reservationCapacity: 1, pickupCapacity: 2, lunchStartMinutes: 720, lunchEndMinutes: 810, dinnerStartMinutes: 1140, dinnerEndMinutes: 1260, openWeekdays: [0, 1, 2, 3, 4, 5, 6] } });
check('réglages des créneaux', r.status === 200);
r = await admin('/api/admin/settings', { method: 'PATCH', body: { ...originalSettings, lunchStartMinutes: 900, lunchEndMinutes: 800 } });
check('réglages incohérents → 400', r.status === 400);

// Click & collect
r = await customer('/api/session');
check('client validé', r.data.user?.verified === true);
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('créneaux de retrait', r.status === 200 && r.data.slots.length === 14 && r.data.slots[0].time === '12:00', JSON.stringify(r.data.slots?.slice(0, 2)));
// Premier créneau libre : la recette peut être rejouée sur la même base locale.
const PICKUP = r.data.slots.find((s) => s.available)?.time;
const burger = products.find((p) => p.slug === 'le-p-tit-cheese');
const gourmand = products.find((p) => p.slug === 'le-gourmand');
const items = [{ productId: burger.id, quantity: 2 }, { productId: gourmand.id, quantity: 1 }];
const REQUEST = `essai-${Date.now()}`;
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: PICKUP, note: 'Sans oignons', items, requestId: REQUEST } });
check('commande', r.status === 201 && r.data.order.subtotalCents === burger.priceCents * 2 + gourmand.priceCents, JSON.stringify(r.data));
const orderId = r.data.order?.id;
check('commande : identifiant produit renvoyé', r.data.order?.items?.[0]?.productId === burger.id);
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: PICKUP, note: 'Sans oignons', items, requestId: REQUEST } });
check('double envoi → même commande, pas de doublon', r.status === 200 && r.data.duplicate === true && r.data.order.id === orderId, JSON.stringify(r.data));
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: PICKUP, note: '', items, requestId: 'x' } });
check('identifiant de requête invalide → 400', r.status === 400);
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: PICKUP, note: '', items: [{ productId: burger.id, quantity: 1 }] } });
check('2e commande sur le créneau', r.status === 201);
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: PICKUP, note: '', items: [{ productId: burger.id, quantity: 1 }] } });
check('créneau de retrait complet → 409', r.status === 409);
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: '12:07', note: '', items } });
check('heure hors grille → 400', r.status === 400);
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: '12:15', note: '', items: [{ productId: 'inconnu', quantity: 1 }] } });
check('produit inconnu → 400', r.status === 400);
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('créneau complet affiché', r.data.slots.find((s) => s.time === PICKUP)?.available === false);

// Délai de préparation : aujourd'hui, aucun retrait possible dans les minutes qui viennent.
r = await customer('/api/slots?kind=pickup&date=' + paris);
{
  const now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const nowMin = Number(now.slice(0, 2)) * 60 + Number(now.slice(3, 5));
  const lead = originalSettings.pickupLeadMinutes ?? 15;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const coherent = r.status === 200 && r.data.slots.every((s) => (toMin(s.time) <= nowMin ? !s.available
    : toMin(s.time) <= nowMin + lead ? !s.available && s.reason === 'trop tôt' : true));
  check('délai de préparation respecté', coherent, JSON.stringify(r.data.slots?.slice(0, 4)));
}

// Produit épuisé aujourd'hui
r = await customer(`/api/admin/products/${burger.id}/soldout`, { method: 'PATCH', body: { soldOut: true } });
check('épuisé : réservé au restaurant → 403', r.status === 403);
r = await admin(`/api/admin/products/${burger.id}/soldout`, { method: 'PATCH', body: { soldOut: true } });
check('épuisé aujourd’hui (admin)', r.status === 200 && r.data.soldOutIds.includes(burger.id));
r = await guest('/api/catalog');
check('épuisé visible sur la carte', r.data.products.find((x) => x.id === burger.id)?.soldOut === true);
r = await customer('/api/orders', { method: 'POST', body: { date: paris, time: '12:00', note: '', items: [{ productId: burger.id, quantity: 1 }] } });
check('commande du jour avec produit épuisé → 409', r.status === 409 && /épuisé/.test(r.data.error), JSON.stringify(r.data));
r = await admin(`/api/admin/products/${burger.id}/soldout`, { method: 'PATCH', body: { soldOut: false } });
r = await guest('/api/catalog');
check('épuisé retiré', r.data.products.find((x) => x.id === burger.id)?.soldOut === false);

// Réservations
r = await customer('/api/slots?kind=reservation&date=' + DATE);
const TABLE = r.data.slots.find((s) => s.available && s.time >= '19:00')?.time;
const BOOKING_REQUEST = `table-${Date.now()}`;
r = await customer('/api/reservations', { method: 'POST', body: { phone: '06 12 34 56 78', guests: 4, date: DATE, time: TABLE, note: 'Poussette', requestId: BOOKING_REQUEST } });
check('réservation', r.status === 201 && r.data.reservation.status === 'CONFIRMED');
const bookingId = r.data.reservation?.id;
r = await customer('/api/reservations', { method: 'POST', body: { phone: '06 12 34 56 78', guests: 4, date: DATE, time: TABLE, note: 'Poussette', requestId: BOOKING_REQUEST } });
check('double envoi de réservation → même réservation', r.status === 200 && r.data.duplicate === true && r.data.reservation.id === bookingId);
r = await customer('/api/reservations', { method: 'POST', body: { phone: '06 12 34 56 78', guests: 2, date: DATE, time: TABLE, note: '' } });
check('créneau de réservation complet → 409', r.status === 409);
r = await customer('/api/reservations', { method: 'POST', body: { phone: '06 12 34 56 78', guests: 40, date: DATE, time: '19:45', note: '' } });
check('trop de couverts → 400', r.status === 400);

// Historique client
r = await customer('/api/me/history');
check('historique client', r.status === 200 && r.data.reservations.length === 1 && r.data.orders.length === 2 && r.data.orders.some((o) => o.items.length === 2));

// Suivi côté restaurant
r = await admin('/api/admin/overview?period=week&date=' + DATE);
check('vue semaine', r.status === 200 && r.data.orders.filter((o) => o.email === email).length === 2 && r.data.reservations.some((x) => x.email === email));
const reservation = r.data.reservations.find((x) => x.email === email);
check('vue admin : heure de statut', r.data.orders.every((o) => 'statusAt' in o && 'createdAt' in o));
r = await customer('/api/me/active');
check('suivi : commandes en cours', r.status === 200 && r.data.orders.length === 2 && r.data.orders.every((o) => o.status === 'TO_PREPARE' && o.statusAt));
r = await admin('/api/admin/orders/' + orderId, { method: 'PATCH', body: { status: 'READY' } });
check('commande prête', r.status === 200);
r = await customer('/api/me/active');
check('suivi : statut « prête » visible par le client', r.data.orders.find((o) => o.id === orderId)?.status === 'READY');
r = await admin('/api/admin/orders/' + orderId, { method: 'PATCH', body: { status: 'COLLECTED' } });
check('commande retirée', r.status === 200);
r = await admin('/api/admin/orders/' + orderId, { method: 'PATCH', body: { status: 'PREPARING' } });
check('commande clôturée → 409', r.status === 409);
r = await customer('/api/me/active');
check('suivi : commande retirée sortie du suivi', !r.data.orders.some((o) => o.id === orderId) && r.data.orders.length === 1);
r = await guest('/api/me/active');
check('suivi sans compte → 401', r.status === 401);
r = await customer('/api/session');
check('points de fidélité', r.data.user.loyaltyPoints === Math.floor((burger.priceCents * 2 + gourmand.priceCents) / 100), String(r.data.user.loyaltyPoints));
r = await admin('/api/admin/reservations/' + reservation.id, { method: 'PATCH', body: { status: 'CANCELLED' } });
check('refus sans motif → 400', r.status === 400);
r = await admin('/api/admin/reservations/' + reservation.id, { method: 'PATCH', body: { status: 'CANCELLED', reason: 'Fermeture exceptionnelle' } });
check('refus avec motif', r.status === 200);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('créneau libéré', r.data.slots.find((s) => s.time === TABLE)?.available === true);

// Carte
r = await admin('/api/admin/products', { method: 'POST', body: { name: 'Burger Recette', category: 'BURGER', description: 'Produit de recette.', priceCents: 1234, available: true } });
check('ajout produit', r.status === 201 && r.data.product.slug === 'burger-recette');
const productId = r.data.product?.id;
r = await guest('/api/catalog');
check('produit visible', r.data.products.some((p) => p.id === productId));
r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Masqué.', priceCents: 1300, available: false } });
check('modification produit', r.status === 200);
r = await guest('/api/catalog');
check('produit masqué', !r.data.products.some((p) => p.id === productId));
r = await admin('/api/admin/products');
check('produit masqué visible en admin', r.data.products.some((p) => p.id === productId && !p.available && p.priceCents === 1300));
r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Masqué.', priceCents: 1300, available: true, allergens: ['lait', 'gluten', 'moutarde'] } });
check('allergènes enregistrés', r.status === 200);
r = await guest('/api/catalog');
check('allergènes publiés dans l’ordre officiel', r.data.products.find((p) => p.id === productId)?.allergens?.join() === 'gluten,lait,moutarde');
r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Sans allergène précisé.', priceCents: 1300, available: true } });
r = await guest('/api/catalog');
check('allergènes inchangés si non envoyés', r.data.products.find((p) => p.id === productId)?.allergens?.length === 3);
r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Aucun.', priceCents: 1300, available: true, allergens: [] } });
r = await guest('/api/catalog');
check('aucun allergène (liste vérifiée vide)', Array.isArray(r.data.products.find((p) => p.id === productId)?.allergens) && r.data.products.find((p) => p.id === productId).allergens.length === 0);
for (const bad of [['arsenic'], 'gluten', ['lait', 42]]) {
  r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Aucun.', priceCents: 1300, available: true, allergens: bad } });
  check(`allergènes invalides (${JSON.stringify(bad)}) → 400`, r.status === 400);
}
r = await admin('/api/admin/products/' + productId, { method: 'PATCH', body: { name: 'Burger Recette', category: 'BURGER', description: 'Aucun.', priceCents: 1300, available: true, allergens: null } });
r = await guest('/api/catalog');
check('allergènes remis à « non renseignés »', r.data.products.find((p) => p.id === productId)?.allergens === null);
r = await admin('/api/admin/products/' + productId, { method: 'DELETE' });
check('suppression produit', r.status === 200);

// Contenu
r = await guest('/api/content');
const content = r.data.content;
r = await admin('/api/admin/content', { method: 'PATCH', body: { ...content, heroTitle: 'Titre de recette' } });
check('modification du contenu', r.status === 200);
r = await guest('/api/content');
check('contenu publié', r.data.content.heroTitle === 'Titre de recette');
await admin('/api/admin/content', { method: 'PATCH', body: content });

// Carrousel
let form = new FormData();
form.set('title', 'Photo de recette');
form.set('image', new Blob([PNG], { type: 'image/png' }), 'test.png');
r = await admin('/api/admin/carousel', { method: 'POST', body: form });
check('ajout photo', r.status === 201 && r.data.slide.image.startsWith('/media/'));
const slide = r.data.slide;
r = await guest(slide.image);
check('photo servie', r.status === 200 && r.headers.get('content-type') === 'image/png' && r.data.byteLength === PNG.length);
for (let i = 0; i < 5; i++) await admin('/api/admin/carousel/' + slide.id, { method: 'PATCH', body: { move: 'up' } });
r = await guest('/api/content');
check('photo remontée en tête', r.data.slides[0].id === slide.id, r.data.slides.map((s) => s.title).join(', '));
r = await admin('/api/admin/carousel/' + slide.id, { method: 'DELETE' });
check('suppression photo', r.status === 200);
r = await guest(slide.image);
check('photo supprimée', r.status === 404);
form = new FormData();
form.set('title', 'Faux');
form.set('image', new Blob([new TextEncoder().encode('<script>alert(1)</script>')], { type: 'image/png' }), 'faux.png');
r = await admin('/api/admin/carousel', { method: 'POST', body: form });
check('faux fichier image → 400', r.status === 400);

// Planche des burgers : détourage, galerie, 6 burgers posés au plus
r = await guest('/api/admin/burgers');
check('galerie réservée à l\'admin', r.status === 401 || r.status === 403);
const plancheBefore = (await guest('/api/content')).data.planche;
const exhibitsBefore = new Set((await guest('/api/exhibits')).data.exhibits.map((x) => x.id));
check('planche publique', Array.isArray(plancheBefore));
form = new FormData();
form.set('image', new Blob([PNG], { type: 'image/png' }), 'photo.png');
r = await admin('/api/admin/burgers/cutout', { method: 'POST', body: form });
check('détourage (simulé en local)', r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('cache-control') === 'no-store', `HTTP ${r.status}`);
form = new FormData();
form.set('image', new Blob([new TextEncoder().encode('pas une image')], { type: 'image/jpeg' }), 'x.jpg');
r = await admin('/api/admin/burgers/cutout', { method: 'POST', body: form });
check('détourage d\'un faux fichier → 400', r.status === 400);
const cutoutForm = (name, extra = {}) => {
  const f = new FormData();
  f.set('image', new Blob([PNG], { type: 'image/png' }), 'burger.png');
  f.set('name', name);
  f.set('width', '1000'); f.set('height', '800');
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};
const madeBurgers = [];
for (let i = 1; i <= 7; i++) {
  r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm(`Recette ${i}`, { onBoard: 'true', label: 'Recette', tags: JSON.stringify(['Cheddar', 'Pickles']), priceCents: '1150', description: 'Burger de recette' }) });
  if (r.status === 201) madeBurgers.push(r.data.burger);
  else if (i + plancheBefore.length <= 6) check(`burger ${i} posé`, false, `HTTP ${r.status} ${r.data?.error || ''}`);
}
const posed = madeBurgers.filter((b) => b.position);
check('6 burgers au plus sur la planche', posed.length + plancheBefore.length === 6 || (plancheBefore.length >= 6 && posed.length === 0), `${posed.length} + ${plancheBefore.length}`);
r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette galerie', { label: 'Recette', tags: 'Bacon, Oignons' }) });
check('burger gardé en galerie', r.status === 201 && r.data.burger.position === null && r.data.burger.tags.join('|') === 'Bacon|Oignons' && r.data.burger.image.startsWith('/media/'));
const galleryOnly = r.data.burger;
r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Lien', { description: 'https://exemple.com' }) });
check('lien refusé dans un burger', r.status === 400);
form = cutoutForm('JPEG');
form.set('image', new Blob([PNG], { type: 'image/jpeg' }), 'x.jpg');
r = await admin('/api/admin/burgers', { method: 'POST', body: form });
check('image détourée en JPEG refusée', r.status === 400);
r = await guest(galleryOnly.image);
check('image détourée servie', r.status === 200 && r.headers.get('content-type') === 'image/png');
r = await admin('/api/admin/burgers');
check('galerie complète', r.status === 200 && r.data.maxBoard === 6 && r.data.burgers.some((b) => b.id === galleryOnly.id));
const board = r.data.burgers.filter((b) => b.position).sort((a, b) => a.position - b.position);
r = await admin('/api/admin/planche', { method: 'PUT', body: { ids: [galleryOnly.id, ...board.map((b) => b.id)] } });
check('7 burgers sur la planche → 400', r.status === 400);
r = await admin('/api/admin/planche', { method: 'PUT', body: { ids: [galleryOnly.id, galleryOnly.id] } });
check('burger posé deux fois → 400', r.status === 400);
const newOrder = [galleryOnly.id, ...board.slice(0, 5).map((b) => b.id).reverse()];
r = await admin('/api/admin/planche', { method: 'PUT', body: { ids: newOrder } });
check('planche réordonnée', r.status === 200 && r.data.planche.map((b) => b.id).join() === newOrder.join());
r = await guest('/api/content');
check('planche publiée dans l\'ordre', r.data.planche.map((b) => b.id).join() === newOrder.join() && r.data.planche[0].tags.length === 2);
r = await admin(`/api/admin/burgers/${galleryOnly.id}`, { method: 'PATCH', body: { name: 'Le Renommé', priceCents: null, tags: ['Un', 'Deux', 'Trois', 'Quatre'] } });
check('burger modifié', r.status === 200 && r.data.burger.name === 'Le Renommé' && r.data.burger.priceCents === null && r.data.burger.tags.length === 3);
form = new FormData();
form.set('image', new Blob([PNG], { type: 'image/png' }), 'nouvelle.png');
form.set('width', '1000'); form.set('height', '820');
r = await admin(`/api/admin/burgers/${galleryOnly.id}/image`, { method: 'POST', body: form });
check('nouvelle photo d\'un burger', r.status === 200 && r.data.burger.image !== galleryOnly.image && r.data.burger.height === 820 && r.data.burger.name === 'Le Renommé');
const replacedImage = galleryOnly.image;
galleryOnly.image = r.data.burger.image;
check('ancienne photo effacée', (await guest(replacedImage)).status === 404);
form = new FormData();
form.set('image', new Blob([PNG], { type: 'image/jpeg' }), 'x.jpg');
r = await admin(`/api/admin/burgers/${galleryOnly.id}/image`, { method: 'POST', body: form });
check('nouvelle photo en JPEG refusée', r.status === 400);
r = await guest(`/api/admin/burgers/${galleryOnly.id}/image`, { method: 'POST', body: form });
check('nouvelle photo réservée à l\'admin', r.status === 401 || r.status === 403);
r = await admin(`/api/admin/burgers/${galleryOnly.id}`, { method: 'PATCH', body: { productId: 'introuvable' } });
check('produit inconnu → 400', r.status === 400);
r = await admin(`/api/admin/burgers/${galleryOnly.id}`, { method: 'DELETE' });
check('burger supprimé de la galerie', r.status === 200);
r = await guest('/api/content');
check('planche renumérotée après suppression', r.data.planche.length === 5 && r.data.planche.every((b, i) => b.position === i + 1));
r = await guest(galleryOnly.image);
check('image du burger effacée', r.status === 404);
for (const b of madeBurgers) await admin(`/api/admin/burgers/${b.id}`, { method: 'DELETE' });
await admin('/api/admin/planche', { method: 'PUT', body: { ids: plancheBefore.map((b) => b.id) } });
r = await guest('/api/content');
check('planche d\'origine rétablie', r.data.planche.map((b) => b.id).join() === plancheBefore.map((b) => b.id).join());

// Burger de la semaine : le nouveau se pose en n°1, l'ancien rejoint l'Exposition (une seule fois)
{
  const weekly = [];
  r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette de la semaine', { onBoard: 'true' }) });
  if (r.status === 201) weekly.push(r.data.burger);
  check('nouveau burger de la semaine en n°1', r.status === 201 && r.data.burger.label === 'Burger de la semaine' && (await guest('/api/content')).data.planche[0]?.id === r.data.burger?.id);
  const first = r.data.exhibited;
  if (first) {
    const expo = (await guest('/api/exhibits')).data.exhibits.find((x) => !exhibitsBefore.has(x.id));
    check('ancien burger de la semaine exposé', expo?.title === first && expo.cutout === true && expo.image === plancheBefore[0]?.image, JSON.stringify(expo));
  } else check('pas d’exposition si l’ancien vient d’être posé', first === null);
  r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette de la semaine 2', { onBoard: 'true' }) });
  if (r.status === 201) weekly.push(r.data.burger);
  check('échange le jour même : pas d’exposition', r.status === 201 && r.data.exhibited === null);
  // Planche pleine : le plus ancien burger de la semaine retourne en galerie au lieu d'un refus.
  while (r.status === 201 && (await guest('/api/content')).data.planche.length < 6) {
    r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette de remplissage', { onBoard: 'true', label: 'Recette' }) });
    if (r.status === 201) weekly.push(r.data.burger);
  }
  const full = (await guest('/api/content')).data.planche;
  const lastWeekly = [...full].reverse().find((b) => /semaine/i.test(b.label || ''));
  r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette de la semaine 3', { onBoard: 'true' }) });
  if (r.status === 201) weekly.push(r.data.burger);
  const after = (await guest('/api/content')).data.planche;
  check('planche pleine : le plus ancien burger de la semaine cède sa place', r.status === 201 && after.length === 6 && after[0].id === r.data.burger.id && !after.some((b) => b.id === lastWeekly?.id), `${r.status} ${after.length}`);
  r = await admin('/api/admin/burgers', { method: 'POST', body: cutoutForm('Recette en trop', { onBoard: 'true', label: 'Recette' }) });
  check('planche pleine, burger ordinaire → 400', r.status === 400);
  for (const b of weekly) await admin(`/api/admin/burgers/${b.id}`, { method: 'DELETE' });
  await admin('/api/admin/planche', { method: 'PUT', body: { ids: plancheBefore.map((b) => b.id) } });
  for (const x of (await guest('/api/exhibits')).data.exhibits) if (!exhibitsBefore.has(x.id)) await admin(`/api/admin/exhibits/${x.id}`, { method: 'DELETE' });
  r = await guest('/api/content');
  check('planche et Exposition rétablies', r.data.planche.map((b) => b.id).join() === plancheBefore.map((b) => b.id).join() && (await guest('/api/exhibits')).data.exhibits.length === exhibitsBefore.size);
  for (const b of plancheBefore) {
    r = await guest(b.image);
    check(`image de ${b.name} intacte`, r.status === 200);
  }
}

// Interrupteur click & collect
r = await admin('/api/admin/services', { method: 'PATCH', body: { clickCollectEnabled: false, clickCollectMessage: 'Pause hivernale' } });
check('click & collect désactivé', r.status === 200);
r = await guest('/api/content');
check('click & collect fermé côté public', r.data.services.clickCollect.enabled === false && r.data.services.clickCollect.message === 'Pause hivernale');
r = await customer('/api/auth/login', { method: 'POST', body: { email, password: 'un-mot-de-passe-solide' } });
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('créneaux de retrait fermés → 409', r.status === 409 && r.data.error === 'Pause hivernale');
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: '12:15', note: '', items: [{ productId: burger.id, quantity: 1 }] } });
check('commande refusée service fermé → 409', r.status === 409);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('réservations toujours ouvertes', r.status === 200 && r.data.slots.some((x) => x.available));
r = await admin('/api/admin/services', { method: 'PATCH', body: { clickCollectEnabled: true } });
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('click & collect réactivé', r.status === 200 && r.data.slots.some((x) => x.available));

// Fermetures manuelles
r = await admin('/api/admin/blocks', { method: 'POST', body: { date: DATE, time: '19:45', kind: 'reservation', reason: 'Groupe privé' } });
check('fermeture d\'un créneau', r.status === 201);
const blockId = r.data.block?.id;
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('créneau fermé aux réservations', r.data.slots.find((x) => x.time === '19:45')?.reason === 'fermé');
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('même créneau pas fermé au retrait', r.data.slots.find((x) => x.time === '19:45')?.reason !== 'fermé'); // il peut être complet si la base locale a déjà servi
await admin('/api/admin/blocks/' + blockId, { method: 'DELETE' });
const beforeDay = JSON.stringify((await customer('/api/slots?kind=reservation&date=' + DATE)).data.slots.map((x) => [x.time, x.available]));
r = await admin('/api/admin/blocks', { method: 'POST', body: { date: DATE, kind: 'all', reason: 'Fermeture exceptionnelle' } });
const dayBlock = r.data.block?.id;
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('journée fermée', r.data.slots.length > 0 && r.data.slots.every((x) => !x.available));
r = await guest('/api/content');
check('fermeture annoncée', r.data.services.closures.some((c) => c.date === DATE));
r = await admin('/api/admin/blocks');
check('liste des fermetures', r.data.blocks.some((b) => b.id === dayBlock));
await admin('/api/admin/blocks/' + dayBlock, { method: 'DELETE' });
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('journée rouverte (créneaux comme avant la fermeture)', JSON.stringify(r.data.slots.map((x) => [x.time, x.available])) === beforeDay);

// Connecteur caisse (L'Addition)
const caisse = (path, opts = {}) => fetch(BASE + path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } }).then(async (res) => ({ status: res.status, data: await res.json() }));
r = await caisse('/api/caisse/v1/creneaux', { method: 'PUT', body: JSON.stringify({ date: DATE, slots: [] }) });
check('caisse sans jeton → 401', r.status === 401);
r = await caisse('/api/caisse/v1/creneaux', { method: 'PUT', headers: { authorization: 'Bearer mauvais' }, body: JSON.stringify({ date: DATE, slots: [] }) });
check('caisse mauvais jeton → 401', r.status === 401);
const auth = { authorization: 'Bearer ' + CAISSE_TOKEN };
// Créneau du soir encore libre sur le site : la recette reste valable quand la base locale a déjà servi.
r = await customer('/api/slots?kind=reservation&date=' + DATE);
const plusMinutes = (t, m) => { const x = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + m; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const CT = r.data.slots.filter((x) => x.available && x.time >= '19:00').map((x) => x.time)[0] || r.data.slots.find((x) => x.available)?.time;
const CT5 = plusMinutes(CT, 5);
const CTN = plusMinutes(CT, 15);
const pickupBefore = (await customer('/api/slots?kind=pickup&date=' + DATE)).data.slots.find((x) => x.time === CT)?.available;
r = await caisse('/api/caisse/v1/creneaux', { method: 'PUT', headers: auth, body: JSON.stringify({ date: DATE, slots: [{ time: CT, reservations: 3, couverts: 10 }, { time: CT5, reservations: 2, couverts: 6 }] }) });
check('caisse : envoi des créneaux', r.status === 200 && r.data.slots === 2);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('connecteur désactivé : créneau ouvert', r.data.slots.find((x) => x.time === CT)?.available === true);
const freeNext = r.data.slots.find((x) => x.time === CTN)?.available; // dépend des recettes déjà jouées sur la base locale
r = await admin('/api/admin/caisse', { method: 'PATCH', body: { enabled: true, reservationThreshold: 4, coversThreshold: 0, blockReservations: true, blockPickup: false } });
check('seuils caisse', r.status === 200);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('créneau saturé en caisse fermé (2 envois dans le créneau = 5 résas)', r.data.slots.find((x) => x.time === CT)?.reason === 'complet' && r.data.slots.find((x) => x.time === CTN)?.available === freeNext);
r = await customer('/api/slots?kind=pickup&date=' + DATE);
check('retrait non concerné', r.data.slots.find((x) => x.time === CT)?.available === pickupBefore);
r = await customer('/api/reservations', { method: 'POST', body: { phone: '06 12 34 56 78', guests: 2, date: DATE, time: CT, note: '' } });
check('réservation refusée sur créneau saturé → 409', r.status === 409);
r = await caisse('/api/caisse/v1/creneaux?date=' + DATE, { headers: auth });
check('caisse : vue des créneaux', r.status === 200 && r.data.slots.find((x) => x.time === CT)?.motif === 'caisse');
r = await caisse('/api/caisse/v1/reservations?date=' + DATE, { headers: auth });
check('caisse : réservations du site', r.status === 200 && Array.isArray(r.data.reservations));
r = await caisse('/api/caisse/v1/commandes?date=' + DATE, { headers: auth });
check('caisse : commandes du site', r.status === 200 && r.data.commandes.some((c) => c.articles.length));
r = await admin('/api/admin/caisse');
check('admin : état du connecteur', r.status === 200 && r.data.tokenConfigured === true && r.data.lastSync?.date === DATE && r.data.days.some((d) => d.date === DATE));
r = await caisse('/api/caisse/v1/creneaux', { method: 'PUT', headers: auth, body: JSON.stringify({ date: DATE, reservations: [{ time: CT, couverts: 2 }] }) });
check('caisse : format liste', r.status === 200);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
check('créneau rouvert sous le seuil', r.data.slots.find((x) => x.time === CT)?.available === true);
await caisse('/api/caisse/v1/creneaux', { method: 'PUT', headers: auth, body: JSON.stringify({ date: DATE, slots: [] }) });
await admin('/api/admin/caisse', { method: 'PATCH', body: { enabled: false, reservationThreshold: 4, coversThreshold: 0, blockReservations: true, blockPickup: true } });

// Code secret de la caisse créé depuis l'admin (guide « Relier la caisse », chemin B)
{
  const read = (token) => caisse('/api/caisse/v1/creneaux?date=' + DATE, { headers: { authorization: 'Bearer ' + token } });
  r = await customer('/api/admin/caisse/token', { method: 'POST' });
  check('code secret : réservé à l\'admin', r.status === 403);
  r = await admin('/api/admin/caisse/token', { method: 'POST' });
  const first = r.data.token;
  check('code secret créé depuis l\'admin', r.status === 201 && /^pr29_[\w-]{30,}$/.test(first || ''));
  check('code secret accepté par l\'API caisse', (await read(first)).status === 200);
  r = await admin('/api/admin/caisse');
  check('code secret jamais réaffiché', r.data.tokenConfigured === true && r.data.tokenHint === first.slice(-4) && !JSON.stringify(r.data).includes(first) && r.data.endpoint.endsWith('/api/caisse/v1/creneaux'));
  r = await admin('/api/admin/caisse/token', { method: 'POST' });
  const second = r.data.token;
  check('nouveau code : l\'ancien est refusé', (await read(first)).status === 401 && (await read(second)).status === 200);
  check('le code de l\'hébergeur reste valable', (await read(CAISSE_TOKEN)).status === 200);
  await admin('/api/admin/caisse/token', { method: 'DELETE' });
  check('code supprimé → refusé', (await read(second)).status === 401);
}

// Progression du guide « Relier la caisse »
r = await admin('/api/admin/caisse/guide', { method: 'PATCH', body: { path: 'chift', done: ['premium', 'chift-compte', 'premium'] } });
check('guide : progression enregistrée', r.status === 200 && r.data.guide.path === 'chift' && r.data.guide.done.length === 2);
r = await admin('/api/admin/caisse');
check('guide : progression relue', r.data.guide?.path === 'chift' && r.data.guide.done.includes('chift-compte'));
r = await admin('/api/admin/caisse/guide', { method: 'PATCH', body: { path: 'autre', done: [] } });
check('guide : chemin inconnu → 400', r.status === 400);
r = await admin('/api/admin/caisse/guide', { method: 'PATCH', body: { path: '', done: ['<script>'] } });
check('guide : étape invalide → 400', r.status === 400);
r = await customer('/api/admin/caisse/guide', { method: 'PATCH', body: { path: '', done: [] } });
check('guide : réservé à l\'admin', r.status === 403);
await admin('/api/admin/caisse/guide', { method: 'PATCH', body: { path: '', done: [] } });

// Compte client : profil, mot de passe, annulations
r = await customer('/api/me', { method: 'PATCH', body: { name: 'Client Modifié', phone: '07 00 00 00 01' } });
check('profil modifié', r.status === 200 && r.data.user.phone === '07 00 00 00 01');
r = await customer('/api/me/password', { method: 'PATCH', body: { currentPassword: 'faux-mot-de-passe', newPassword: 'nouveau-mot-de-passe' } });
check('mot de passe actuel faux → 403', r.status === 403);
r = await customer('/api/me/password', { method: 'PATCH', body: { currentPassword: 'un-mot-de-passe-solide', newPassword: 'nouveau-mot-de-passe' } });
check('mot de passe changé', r.status === 200);
r = await customer('/api/slots?kind=reservation&date=' + DATE);
const freeTable = r.data.slots.find((x) => x.available)?.time;
r = await customer('/api/reservations', { method: 'POST', body: { phone: '07 00 00 00 01', guests: 2, date: DATE, time: freeTable, note: '' } });
const myResa = r.data.reservation?.id;
r = await customer(`/api/me/reservations/${myResa}/cancel`, { method: 'POST' });
check('réservation annulée par le client', r.status === 200);
r = await customer(`/api/me/reservations/${myResa}/cancel`, { method: 'POST' });
check('double annulation → 409', r.status === 409);
r = await customer('/api/me/history');
check('motif d\'annulation visible', r.data.reservations.find((x) => x.id === myResa)?.cancelReason === 'Annulée par le client');
r = await customer('/api/slots?kind=pickup&date=' + DATE);
const freePickup = r.data.slots.find((x) => x.available)?.time;
r = await customer('/api/orders', { method: 'POST', body: { date: DATE, time: freePickup, note: '', items: [{ productId: burger.id, quantity: 1 }] } });
r = await customer(`/api/me/orders/${r.data.order?.id}/cancel`, { method: 'POST' });
check('commande annulée par le client', r.status === 200);
r = await customer(`/api/me/orders/${orderId}/cancel`, { method: 'POST' });
check('commande déjà retirée → 409', r.status === 409);
r = await guest(`/api/me/orders/${orderId}/cancel`, { method: 'POST' });
check('annulation sans compte → 401', r.status === 401);

// Mot de passe provisoire donné par le restaurant
r = await admin(`/api/admin/customers/${customerId}/password`, { method: 'POST' });
const temp = r.data.password;
check('mot de passe provisoire', r.status === 200 && /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(temp || ''));
r = await customer('/api/session');
check('client déconnecté après réinitialisation', r.data.user === null);
r = await customer('/api/auth/login', { method: 'POST', body: { email, password: temp } });
check('connexion avec le mot de passe provisoire', r.status === 200);

// Validation automatique des nouveaux comptes, puis suppression par le restaurant
await admin('/api/admin/services', { method: 'PATCH', body: { requireValidation: false } });
const auto = client();
r = await auto('/api/auth/register', signup({ name: 'Client Auto', phone: '06 22 33 44 55', email: `auto-${Date.now()}@test.local`, password: 'un-mot-de-passe-solide' }));
check('compte validé automatiquement', r.status === 201 && r.data.user.verified === true);
const autoId = r.data.user?.id;
await admin('/api/admin/services', { method: 'PATCH', body: { requireValidation: true } });
r = await auto('/api/slots?kind=pickup&date=' + DATE);
const autoSlot = r.data.slots.find((x) => x.available)?.time;
r = await auto('/api/orders', { method: 'POST', body: { date: DATE, time: autoSlot, note: '', items: [{ productId: burger.id, quantity: 1 }] } });
check('commande du compte auto', r.status === 201);
r = await admin(`/api/admin/customers/${autoId}`, { method: 'DELETE' });
check('compte supprimé par le restaurant', r.status === 200);
r = await auto('/api/session');
check('session du compte supprimé fermée', r.data.user === null);
r = await admin('/api/admin/overview?period=day&date=' + DATE);
check('commandes du compte supprimé effacées', !r.data.orders.some((o) => o.name === 'Client Auto'));

// Suppression de son propre compte
const leaving = client();
const leavingEmail = `depart-${Date.now()}@test.local`;
await leaving('/api/auth/register', signup({ name: 'Client Départ', phone: '06 33 44 55 66', email: leavingEmail, password: 'un-mot-de-passe-solide' }));
r = await leaving('/api/me', { method: 'DELETE', body: { password: 'mauvais-mot-de-passe' } });
check('suppression avec mauvais mot de passe → 403', r.status === 403);
r = await leaving('/api/me', { method: 'DELETE', body: { password: 'un-mot-de-passe-solide' } });
check('compte supprimé par le client', r.status === 200);
r = await leaving('/api/auth/login', { method: 'POST', body: { email: leavingEmail, password: 'un-mot-de-passe-solide' } });
check('connexion impossible après suppression', r.status === 401);
r = await admin('/api/me', { method: 'DELETE', body: { password: ADMIN.password } });
check('compte admin non supprimable → 403', r.status === 403);

// Photos du site, exposition et emplacements (administrateur)
r = await guest('/api/content');
check('photos du site', r.data.photos?.restoMain?.startsWith('/photos/') && r.data.slides.every((x) => !x.image.startsWith('/carousel/')));
r = await guest('/api/exhibits');
check('exposition publique', r.status === 200 && r.data.exhibits.length >= 7);
const expoCount = r.data.exhibits.length;
const photoForm = (slot, extra = {}) => {
  const f = new FormData();
  f.set('slot', slot);
  f.set('image', new Blob([PNG], { type: 'image/png' }), 'photo.png');
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};
r = await customer('/api/auth/login', { method: 'POST', body: { email, password: temp } });
r = await customer('/api/admin/photo', { method: 'POST', body: photoForm(`product:${burger.id}`) });
check('dépôt de photo refusé à un client → 403', r.status === 403);
r = await guest('/api/admin/photo', { method: 'POST', body: photoForm(`product:${burger.id}`) });
check('dépôt de photo sans compte → 401', r.status === 401);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm(`product:${burger.id}`), headers: { 'sec-fetch-site': 'cross-site' } });
check('dépôt depuis un autre site → 403', r.status === 403);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm(`product:${burger.id}`) });
check('photo d\'un produit', r.status === 201 && r.data.image.startsWith('/media/'));
const productPhoto = r.data.image;
r = await guest('/api/catalog');
check('photo visible sur la carte', r.data.products.find((x) => x.id === burger.id)?.image === productPhoto);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm(`product:${burger.id}`) });
r = await guest(productPhoto);
check('ancienne photo effacée au remplacement', r.status === 404);
r = await admin(`/api/admin/photo?slot=${encodeURIComponent(`product:${burger.id}`)}`, { method: 'DELETE' });
check('photo du produit retirée', r.status === 200);
r = await guest('/api/catalog');
check('produit sans photo', r.data.products.find((x) => x.id === burger.id)?.image === null);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm('site:restoMain') });
r = await guest('/api/content');
check('photo du resto remplacée', r.data.photos.restoMain.startsWith('/media/'));
await admin(`/api/admin/photo?slot=${encodeURIComponent('site:restoMain')}`, { method: 'DELETE' });
r = await guest('/api/content');
check('photo du resto rétablie', r.data.photos.restoMain === '/photos/resto-terrasse.webp');
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm('slide:new', { title: 'Burger de recette' }) });
check('nouveau burger de la semaine', r.status === 201);
r = await guest('/api/content');
const newSlide = r.data.slides.find((x) => x.title === 'Burger de recette');
r = await admin(`/api/admin/carousel/${newSlide.id}`, { method: 'PATCH', body: { title: 'Burger renommé' } });
r = await guest('/api/content');
check('burger renommé', r.data.slides.some((x) => x.id === newSlide.id && x.title === 'Burger renommé'));
r = await admin(`/api/admin/carousel/${newSlide.id}/archive`, { method: 'POST', body: {} });
check('burger passé à l\'exposition', r.status === 201 && r.data.exhibit.weekOf);
const archived = r.data.exhibit;
r = await guest('/api/exhibits');
check('exposition enrichie', r.data.exhibits.length === expoCount + 1 && r.data.exhibits.some((x) => x.id === archived.id));
r = await guest(archived.image);
check('photo conservée après exposition', r.status === 200);
r = await admin(`/api/admin/exhibits/${archived.id}`, { method: 'PATCH', body: { title: 'Le Burger Recette', weekOf: '2025-05-12' } });
check('exposition : nom et semaine', r.status === 200);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm('exhibit:new', { title: 'Expo directe' }) });
check('ajout direct à l\'exposition', r.status === 201);
const direct = (await guest('/api/exhibits')).data.exhibits.find((x) => x.title === 'Expo directe');
await admin(`/api/admin/exhibits/${direct.id}`, { method: 'DELETE' });
r = await admin(`/api/admin/exhibits/${archived.id}`, { method: 'DELETE' });
check('retrait de l\'exposition', r.status === 200);
r = await guest(archived.image);
check('photo effacée après retrait', r.status === 404);
r = await admin('/api/admin/photo', { method: 'POST', body: photoForm('product:new') });
check('emplacement inconnu → 400', r.status === 400);

// Session d'administration courte
r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(ADMIN) });
check('session admin de 12 h', /Max-Age=43200/.test(r.headers.get('set-cookie') || ''));

// Connecteur Chift (préparation)
r = await admin('/api/admin/chift');
check('Chift : état initial', r.status === 200 && r.data.webhookUrl.endsWith('/api/caisse/chift-webhook'));
r = await admin('/api/admin/chift', { method: 'PATCH', body: { enabled: true, accountId: '', clientId: '', consumerId: '' } });
check('Chift : activation incomplète → 400', r.status === 400);
r = await admin('/api/admin/chift', { method: 'PATCH', body: { enabled: false, accountId: '11111111-2222-3333-4444-555555555555', clientId: 'client-recette', clientSecret: 'secret-de-recette', consumerId: '66666666-7777-8888-9999-000000000000', locationId: '', webhookSecret: 'signature-de-recette' } });
check('Chift : réglages enregistrés', r.status === 200 && !JSON.stringify(r.data).includes('secret-de-recette'));
r = await admin('/api/admin/chift');
check('Chift : secrets jamais renvoyés', r.data.secretSet === true && r.data.webhookSecretSet === true && !JSON.stringify(r.data).includes('secret-de-recette'));
r = await admin('/api/admin/chift/test', { method: 'POST' });
check('Chift : identifiants de recette refusés proprement', r.status >= 400 && typeof r.data.error === 'string', `${r.status} ${r.data.error}`);
r = await customer('/api/admin/chift');
check('Chift : réservé à l\'admin', r.status === 403);
const hookBody = JSON.stringify({ event: 'pos.order.completed', consumerid: 'x' });
r = await fetch(BASE + '/api/caisse/chift-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-chift-signature': 'mauvaise' }, body: hookBody });
check('webhook Chift : signature fausse → 401', r.status === 401);
const { createHmac } = await import('node:crypto');
r = await fetch(BASE + '/api/caisse/chift-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-chift-signature': createHmac('sha256', 'signature-de-recette').update(hookBody).digest('hex') }, body: hookBody });
check('webhook Chift : signature valide', r.status === 200);
r = await admin('/api/admin/chift');
check('Chift : échec du test enregistré', r.data.status?.ok === false && typeof r.data.status.error === 'string');
await admin('/api/admin/chift', { method: 'PATCH', body: { enabled: false, accountId: '', clientId: '', consumerId: '', locationId: '', clearSecrets: true } });
r = await admin('/api/admin/chift');
check('Chift : secrets effacés', r.data.secretSet === false && r.data.webhookSecretSet === false);

// Protections
r = await admin('/api/admin/content', { method: 'PATCH', body: content, headers: { origin: 'https://exemple-malveillant.test' } });
check('autre origine → 403', r.status === 403);
r = await customer('/api/auth/logout', { method: 'POST' });
r = await customer('/api/session');
check('déconnexion', r.data.user === null);

// Anti-accaparement : 3 commandes et 3 réservations à venir au plus par compte
{
  const greedy = client();
  r = await greedy('/api/auth/register', signup({ name: 'Client Gourmand', phone: '06 44 55 66 77', email: `gourmand-${Date.now()}@test.local`, password: 'un-mot-de-passe-solide' }));
  const greedyId = r.data.user?.id;
  await admin('/api/admin/customers/' + greedyId, { method: 'PATCH', body: { verified: true } });
  const pickups = (await greedy('/api/slots?kind=pickup&date=' + DATE)).data.slots.filter((x) => x.available).map((x) => x.time);
  const codes = [];
  for (const time of pickups.slice(0, 4)) codes.push((await greedy('/api/orders', { method: 'POST', body: { date: DATE, time, items: [{ productId: burger.id, quantity: 1 }] } })).status);
  r = await greedy('/api/orders', { method: 'POST', body: { date: DATE, time: pickups[4] || pickups[0], items: [{ productId: burger.id, quantity: 1 }] } });
  check('4e commande en cours → refus', codes.slice(0, 3).every((c) => c === 201) && codes[3] === 409, codes.join(','));
  const tables = (await greedy('/api/slots?kind=reservation&date=' + DATE)).data.slots.filter((x) => x.available).map((x) => x.time);
  const bookings = [];
  for (const time of tables.slice(0, 4)) bookings.push((await greedy('/api/reservations', { method: 'POST', body: { phone: '06 44 55 66 77', guests: 2, date: DATE, time } })).status);
  check('4e réservation à venir → refus', bookings.slice(0, 3).every((c) => c === 201) && bookings[3] === 409, bookings.join(','));
  await admin('/api/admin/customers/' + greedyId, { method: 'DELETE' }); // libère les créneaux pour les prochaines recettes
}

// Avis Google (sans appel à Google : seules les vérifications du site sont testées)
r = await guest('/api/content');
check('indicateur des avis publié', typeof r.data.reviews === 'boolean');
r = await guest('/api/reviews');
check('avis publics : réponse JSON', r.status === 200 && 'reviews' in r.data);
r = await guest('/api/reviews/avatar?u=' + encodeURIComponent('https://exemple.test/a.png'));
check('photo d’avis hors Google → 400', r.status === 400);
r = await guest('/api/admin/google');
check('réglages Google sans compte → 401', r.status === 401);
r = await admin('/api/admin/google');
check('réglages Google admin', r.status === 200 && typeof r.data.keySet === 'boolean' && r.data.usage?.limit === 30 && !('apiKey' in r.data.config));
r = await admin('/api/admin/google', { method: 'PATCH', body: { apiKey: 'pas une clé !' } });
check('clé Google mal formée → 400', r.status === 400);
{
  const savedReview = (await admin('/api/admin/google')).data.config.reviewUrl || '';
  for (const bad of ['https://exemple.test/avis', 'http://g.page/r/abc/review', 'g.page/r/abc']) {
    r = await admin('/api/admin/google/review-link', { method: 'PATCH', body: { reviewUrl: bad } });
    check(`lien d’avis refusé (${bad}) → 400`, r.status === 400);
  }
  r = await customer('/api/admin/google/review-link', { method: 'PATCH', body: { reviewUrl: 'https://g.page/r/recette/review' } });
  check('lien d’avis réservé à l’admin', r.status === 401 || r.status === 403);
  r = await admin('/api/admin/google/review-link', { method: 'PATCH', body: { reviewUrl: 'https://g.page/r/recette/review' } });
  check('lien d’avis enregistré', r.status === 200 && r.data.custom === true && r.data.reviewLink === 'https://g.page/r/recette/review');
  r = await guest('/api/content');
  check('lien d’avis publié', r.data.reviewUrl === 'https://g.page/r/recette/review');
  r = await admin('/api/admin/google/review-link', { method: 'PATCH', body: { reviewUrl: savedReview } });
  check('lien d’avis restauré', r.status === 200 && (await admin('/api/admin/google')).data.config.reviewUrl === savedReview);
}

// Compteur de visites maison
{
  const day = (await admin('/api/admin/stats')).data;
  const total = (k) => day.days.find((d) => d.date === day.today)?.[k] ?? -1;
  const before = { visit: total('visit'), mobile: total('visit_mobile'), call: total('call') };
  check('fréquentation : 60 jours', day.days.length === 60 && day.days.at(-1).date === day.today);
  const send = (body, origin = BASE) => fetch(BASE + '/api/stats', { method: 'POST', headers: { 'content-type': 'text/plain', origin }, body: JSON.stringify(body) });
  const res = await send({ e: 'visit', mobile: true });
  check('visite comptée (204, sans cookie)', res.status === 204 && !res.headers.get('set-cookie'));
  await send({ e: 'call' });
  await send({ e: 'pirate' });
  await send({ e: 'visit' }, 'https://exemple-malveillant.test');
  const now = (await admin('/api/admin/stats')).data;
  const t = (k) => now.days.find((d) => d.date === now.today)?.[k];
  check('fréquentation : totaux du jour', t('visit') === before.visit + 1 && t('visit_mobile') === before.mobile + 1 && t('call') === before.call + 1 && !('pirate' in now.days[0]), JSON.stringify(now.days.at(-1)));
  r = await customer('/api/admin/stats');
  check('fréquentation réservée à l’admin', r.status === 401 || r.status === 403);
}

// Réseaux et chiffres (champs facultatifs du contenu)
const siteContent = (await guest('/api/content')).data.content;
r = await admin('/api/admin/content', { method: 'PATCH', body: { ...siteContent, instagramUrl: 'https://exemple.test/page' } });
check('lien Instagram hors instagram.com → 400', r.status === 400);
r = await admin('/api/admin/content', { method: 'PATCH', body: { ...siteContent, suppliers: 'cinq' } });
check('nombre de fournisseurs non numérique → 400', r.status === 400);
r = await admin('/api/admin/content', { method: 'PATCH', body: { ...siteContent, suppliers: '6', instagramUrl: 'https://www.instagram.com/test.local/' } });
check('réseaux et fournisseurs enregistrés', r.status === 200 && (await guest('/api/content')).data.content.suppliers === '6');
r = await admin('/api/admin/content', { method: 'PATCH', body: { ...siteContent, suppliers: siteContent.suppliers || '', instagramUrl: siteContent.instagramUrl || '', facebookUrl: siteContent.facebookUrl || '' } });
check('contenu restauré', r.status === 200 && r.data.content.instagramUrl === (siteContent.instagramUrl || ''));

// Remise des réglages d'origine
r = await admin('/api/admin/settings', { method: 'PATCH', body: originalSettings });
check('réglages restaurés', r.status === 200);

// Limitation des tentatives (en dernier)
const attacker = client();
const target = `inconnu-${Date.now()}@test.local`;
for (let i = 0; i < 10; i++) await attacker('/api/auth/login', { method: 'POST', body: { email: target, password: 'x'.repeat(12) } });
r = await attacker('/api/auth/login', { method: 'POST', body: { email: target, password: 'x'.repeat(12) } });
check('trop de tentatives → 429', r.status === 429);

console.log(`${passed} contrôles réussis, ${failures.length} en échec.`);
for (const f of failures) console.log('ÉCHEC : ' + f);
process.exit(failures.length ? 1 : 0);
