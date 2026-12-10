// Le P'tit Resto 29 : API du site (Cloudflare Workers + D1 + KV).
// Public : contenu, carte, comptes, créneaux, commandes, réservations.
// Administration : suivi, clients, services, fermetures, caisse, carte, contenu, carrousel.
// Caisse (L'Addition ou son intégrateur) : /api/caisse/v1/*, authentifiée par jeton.

import { groupProducts } from '../public/js/menu-groups.js';
import { cleanAllergens } from '../public/js/allergens.js';

const SESSION_COOKIE = 'pr29_session';
const SESSION_DAYS = 30;
const ADMIN_SESSION_HOURS = 12; // session d'administration plus courte
const DEFAULT_PHOTOS = {
  restoMain: { image: '/photos/resto-terrasse.webp', objectKey: null },
  restoInset: { image: '/photos/burger-oignons.webp', objectKey: null },
};
const SITE_PHOTO_SLOTS = ['restoMain', 'restoInset'];
// Anciennes photos par défaut remplacées par une version retouchée (un réglage enregistré peut encore les citer).
const RETIRED_PHOTOS = { '/photos/terrasse.webp': '/photos/resto-terrasse.webp' };
const sitePhoto = (image) => RETIRED_PHOTOS[image] || image;
// Allégé (choix du restaurant) pour tenir dans les 10 ms de calcul par requête de l'offre gratuite Cloudflare Workers.
// Les anciens mots de passe (100 000 itérations) restent valables et sont convertis à la connexion suivante.
const PBKDF2_ITERATIONS = 20000;
const LOGIN_MAX_FAILURES = { email: 10, ip: 30 };
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_SLIDES = 20;
// Planche des burgers de l'accueil : 6 burgers posés au plus, galerie des détourés réutilisables.
const MAX_BOARD = 6;
const MAX_CUTOUTS = 300;
const CUTOUTS_PER_DAY = 150; // détourages automatiques par jour (offre gratuite Cloudflare Images : 5 000 par mois)
const BOOKING_HORIZON_DAYS = 90;
const CATEGORIES = ['BURGER', 'ACCOMPAGNEMENT', 'BOISSON', 'DESSERT'];
const ORDER_STATUSES = ['TO_PREPARE', 'PREPARING', 'READY', 'COLLECTED', 'CANCELLED'];
const RESERVATION_STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
const FINAL_STATUSES = ['COLLECTED', 'CANCELLED', 'COMPLETED'];
const CONTENT_FIELDS = {
  restaurantName: 80, town: 80, address: 160, phone: 30, openingHours: 160,
  heroEyebrow: 80, heroTitle: 160, heroText: 500,
  suppliers: 2, instagramUrl: 200, facebookUrl: 200,
};
// Champs facultatifs : un champ absent de la requête garde sa valeur.
const OPTIONAL_CONTENT = {
  suppliers: { label: 'Nombre de fournisseurs', check: (v) => /^\d{1,2}$/.test(v) || 'Nombre de fournisseurs : un nombre, par exemple 5.' },
  instagramUrl: { label: 'Lien Instagram', check: (v) => socialUrl(v, ['instagram.com']) || 'Lien Instagram : collez l’adresse de la page, par exemple https://www.instagram.com/votrecompte.' },
  facebookUrl: { label: 'Lien Facebook', check: (v) => socialUrl(v, ['facebook.com', 'fb.com']) || 'Lien Facebook : collez l’adresse de la page, par exemple https://www.facebook.com/votrepage.' },
};
function socialUrl(value, hosts) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) && u.pathname.length > 1;
  } catch { return false; }
}
const DEFAULT_SETTINGS = {
  slotIntervalMinutes: 15, reservationCapacity: 1, pickupCapacity: 5,
  pickupLeadMinutes: 15, // délai minimum entre la commande et le retrait
  lunchStartMinutes: 720, lunchEndMinutes: 810, dinnerStartMinutes: 1140, dinnerEndMinutes: 1260,
  openWeekdays: [2, 3, 4, 5],
  requireValidation: true,
  clickCollectEnabled: true, clickCollectMessage: '',
  reservationsEnabled: true, reservationsMessage: '',
};
const DEFAULT_CAISSE = { enabled: false, reservationThreshold: 4, coversThreshold: 0, blockReservations: true, blockPickup: true };
// Avis Google (Places API New). Google interdit de stocker les avis : ils sont demandés à Google à chaque affichage,
// et seuls l'identifiant de la fiche (autorisé) et un compteur d'appels sont gardés.
// 30 appels par jour au plus : environ 930 par mois, sous les 1 000 appels mensuels gratuits de Google pour les avis.
const GOOGLE_PLACES_API = 'https://places.googleapis.com/v1';
const STAT_EVENTS = new Set(['visit', 'call', 'directions', 'review', 'social']);
const DEFAULT_GOOGLE = { enabled: false, placeId: '', reviewUrl: '' };
const REVIEWS_PER_DAY = 30;
const REVIEW_MAX_AGE_DAYS = 365;
const REVIEWS_SHOWN = 3;
const DEFAULT_GUIDE = { path: '', done: [] };
const BLOCK_KINDS = ['all', 'reservation', 'pickup'];
const MAX_GUESTS = 18;
const ACTIVE_ORDER_STATUSES = ['TO_PREPARE', 'PREPARING', 'READY'];
// Anti-abus : un compte ne peut pas accaparer les créneaux, une connexion ne peut pas créer des comptes en masse.
const MAX_ACTIVE_ORDERS = 3;
const MAX_ACTIVE_RESERVATIONS = 3;
const REGISTER_LIMIT_PER_HOUR = 5;
const MIN_FORM_MS = 2500;
const REQUEST_ID = /^[\w-]{8,64}$/;
const IMAGE_TYPES = {
  'image/png': { ext: 'png', magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': { ext: 'webp', magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- Réponses ----------

const API_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...API_HEADERS, ...extraHeaders } });
}

// ---------- Dates (heure de Paris) ----------

function parisNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const weekdayOf = (date) => new Date(date + 'T12:00:00Z').getUTCDay();
const clock = (minutes) => String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');

// ---------- Cryptographie ----------

const encoder = new TextEncoder();

function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function fromBase64(value) {
  const s = atob(value);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function randomToken(bytes = 32) {
  return toBase64(crypto.getRandomValues(new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(value) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}
async function verifyPassword(password, stored) {
  const [scheme, iterations, salt, expected] = String(stored || '').split('$');
  if (scheme !== 'pbkdf2' || !salt || !expected) return false;
  const actual = await pbkdf2(password, fromBase64(salt), Number(iterations));
  const wanted = fromBase64(expected);
  if (actual.length !== wanted.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ wanted[i];
  return diff === 0;
}

async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256Hex(String(a)), sha256Hex(String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// Mot de passe provisoire lisible au téléphone (sans caractères ambigus).
function temporaryPassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

// ---------- Lecture et validation des requêtes ----------

async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new HttpError(415, 'Format de requête non pris en charge.');
  const text = await request.text();
  if (text.length > 64 * 1024) throw new HttpError(413, 'Requête trop volumineuse.');
  try {
    const data = JSON.parse(text || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new HttpError(400, 'Requête invalide.');
  }
}

function text(value, { field, min = 0, max }) {
  const v = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (v.length < min) throw new HttpError(400, min > 0 && !v ? `${field} est obligatoire.` : `${field} est trop court.`);
  if (v.length > max) throw new HttpError(400, `${field} est trop long (${max} caractères maximum).`);
  return v;
}

function integer(value, { field, min, max }) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${field} : valeur attendue entre ${min} et ${max}.`);
  return n;
}

function phoneNumber(value) {
  const v = text(value, { field: 'Le numéro de téléphone', min: 8, max: 24 });
  if (!/^[+0-9 ().-]+$/.test(v) || (v.match(/\d/g) || []).length < 8) throw new HttpError(400, 'Le numéro de téléphone est invalide.');
  return v;
}

function emailAddress(value) {
  const v = text(value, { field: "L'adresse e-mail", min: 3, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, "L'adresse e-mail est invalide.");
  return v;
}

// ---------- Sessions ----------

function parseCookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, verified: !!u.verified, loyaltyPoints: u.loyalty_points };
}

async function currentUser(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token || token.length > 100) return null;
  const row = await env.DB.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256Hex(token), Math.floor(Date.now() / 1000)).first();
  return row || null;
}

async function createSession(env, userId, role = 'customer') {
  const token = randomToken();
  const now = Math.floor(Date.now() / 1000);
  const lifetime = role === 'admin' ? ADMIN_SESSION_HOURS * 3600 : SESSION_DAYS * 86400;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), userId, now + lifetime),
  ]);
  return sessionCookie(token, lifetime);
}

function requireUser(user) {
  if (!user) throw new HttpError(401, 'Connectez-vous pour continuer.');
  return user;
}
function requireAdmin(user) {
  requireUser(user);
  if (user.role !== 'admin') throw new HttpError(403, 'Accès réservé au restaurant.');
  return user;
}
function requireVerifiedCustomer(user) {
  requireUser(user);
  if (user.role !== 'customer') throw new HttpError(403, 'Utilisez un compte client pour réserver ou commander.');
  if (!user.verified) throw new HttpError(403, 'Votre compte doit être validé par le restaurant.');
  return user;
}

// ---------- Limitation des tentatives de connexion ----------

async function checkLoginLimit(env, keys) {
  const now = Math.floor(Date.now() / 1000);
  for (const key of keys) {
    const row = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?').bind(key).first();
    const max = key.startsWith('ip:') ? LOGIN_MAX_FAILURES.ip : LOGIN_MAX_FAILURES.email;
    if (row && now - row.window_start < LOGIN_WINDOW_SECONDS && row.count >= max) {
      throw new HttpError(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
    }
  }
}
async function recordLoginFailure(env, keys) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch(keys.map((key) => env.DB.prepare(
    `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`,
  ).bind(key, now, LOGIN_WINDOW_SECONDS)));
}

// Limite générique par clé et par fenêtre de temps (inscriptions par connexion, envois de commandes par compte).
async function rateLimit(env, key, max, windowSeconds, message) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?').bind(key).first();
  if (row && now - row.window_start < windowSeconds && row.count >= max) throw new HttpError(429, message);
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`,
  ).bind(key, now, windowSeconds).run();
}

const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'local';
const hasLink = (value) => /https?:|www\.|<|>/i.test(value);

// ---------- Photos envoyées depuis l'administration ----------

async function storeUploadedImage(env, file) {
  if (!file || typeof file === 'string') throw new HttpError(400, 'Choisissez une photo.');
  const type = IMAGE_TYPES[file.type];
  if (!type) throw new HttpError(400, 'Formats acceptés : PNG, JPEG ou WebP.');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'La photo dépasse 4 Mo.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!type.magic(bytes)) throw new HttpError(400, "Le fichier n'est pas une image valide.");
  const id = crypto.randomUUID();
  const key = `media/${id}.${type.ext}`;
  await env.MEDIA.put(key, bytes, { metadata: { contentType: file.type } });
  return { id, key, image: '/' + key };
}

// Une photo stockée n'est effacée que si plus rien ne l'utilise (carrousel, exposition, carte, planche).
async function releaseImage(env, objectKey) {
  if (!objectKey) return;
  const used = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM slides WHERE object_key = ?1) + (SELECT COUNT(*) FROM exhibits WHERE object_key = ?1)
    + (SELECT COUNT(*) FROM products WHERE object_key = ?1) + (SELECT COUNT(*) FROM burger_cutouts WHERE object_key = ?1)
    + (SELECT COUNT(*) FROM config WHERE key = 'photos' AND instr(value, ?1) > 0) AS n`).bind(objectKey).first();
  if (!used.n) await env.MEDIA.delete(objectKey);
}

// ---------- Planche des burgers ----------

function cutoutView(c) {
  let tags = [];
  try { tags = JSON.parse(c.tags || '[]'); } catch { /* étiquettes illisibles : ignorées */ }
  return {
    id: c.id, name: c.name, label: c.label, description: c.description, tags: Array.isArray(tags) ? tags.slice(0, 3) : [],
    priceCents: c.price_cents ?? null, productId: c.product_id || null, image: c.image,
    width: c.width || null, height: c.height || null, position: c.board_position ?? null, createdAt: c.created_at,
  };
}

// Positions 1, 2, 3… sans trou, dans l'ordre actuel.
async function renumberBoard(env) {
  const { results } = await env.DB.prepare('SELECT id FROM burger_cutouts WHERE board_position IS NOT NULL ORDER BY board_position, created_at').all();
  if (results.length) await env.DB.batch(results.map((r, i) => env.DB.prepare('UPDATE burger_cutouts SET board_position = ? WHERE id = ?').bind(i + 1, r.id)));
}

// Burger de la semaine : le premier burger de la planche portant cette étiquette.
// Quand un autre prend sa place, l'ancien rejoint l'Exposition tout seul (une fois par burger),
// daté de la semaine où il était à l'affiche. Un échange le jour même (erreur, essai) ne compte pas.
const isWeeklyLabel = (label) => /semaine/i.test(label || 'Burger de la semaine');
const mondayOf = (date) => addDays(date, -((weekdayOf(date) + 6) % 7));

async function syncWeeklyExpo(env) {
  const { results } = await env.DB.prepare('SELECT id, label, created_at FROM burger_cutouts WHERE board_position IS NOT NULL ORDER BY board_position').all();
  const current = results.find((c) => isWeeklyLabel(c.label));
  if (!current) return; // plus de burger de la semaine posé : on attend le prochain
  const today = parisNow().date;
  const known = await getConfig(env, 'weekly', { id: '', since: '' });
  if (known.id === current.id) return null;
  let exhibited = null;
  if (known.id && known.since < today) {
    const prev = await env.DB.prepare('SELECT id, name, image, object_key FROM burger_cutouts WHERE id = ?').bind(known.id).first();
    if (prev?.image) {
      const r = await env.DB.prepare('INSERT OR IGNORE INTO exhibits (id, title, week_of, image, object_key, cutout_id) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), prev.name, mondayOf(known.since), prev.image, prev.object_key, prev.id).run();
      if (r.meta?.changes) exhibited = prev.name;
    }
  }
  // Premier passage : le burger déjà en tête l'est depuis sa création.
  const since = known.id ? today : String(current.created_at || today).slice(0, 10);
  await setConfig(env, 'weekly', { id: current.id, since: isValidDate(since) ? since : today });
  return exhibited;
}

async function listCutouts(env, { boardOnly = false } = {}) {
  const { results } = await env.DB.prepare(boardOnly
    ? 'SELECT * FROM burger_cutouts WHERE board_position IS NOT NULL ORDER BY board_position LIMIT ?'
    : 'SELECT * FROM burger_cutouts ORDER BY board_position IS NULL, board_position, created_at DESC LIMIT ?').bind(boardOnly ? MAX_BOARD : MAX_CUTOUTS).all();
  return results.map(cutoutView);
}

// Champs d'un burger détouré (nom, étiquette, description, 3 ingrédients, prix, produit de la carte).
async function cutoutInput(env, body, partial = false) {
  const out = {};
  const has = (k) => !partial || k in body;
  if (has('name')) out.name = text(body.name, { field: 'Le nom du burger', min: 1, max: 60 });
  if (has('label')) out.label = text(body.label, { field: 'L’étiquette', max: 40 }) || 'Burger de la semaine';
  if (has('description')) out.description = text(body.description, { field: 'La description', max: 220 });
  if (has('tags')) {
    let tags = body.tags;
    if (typeof tags === 'string') { try { tags = JSON.parse(tags); } catch { tags = tags.split(','); } }
    if (!Array.isArray(tags)) tags = [];
    out.tags = JSON.stringify(tags.map((t) => text(t, { field: 'Un ingrédient', max: 32 })).filter(Boolean).slice(0, 3));
  }
  if (has('priceCents')) {
    const raw = body.priceCents;
    out.price_cents = raw === null || raw === '' || raw === undefined ? null : integer(raw, { field: 'Le prix (en centimes)', min: 0, max: 100000 });
  }
  if (has('productId')) {
    const id = body.productId ? String(body.productId) : '';
    if (id) {
      const p = await env.DB.prepare('SELECT id FROM products WHERE id = ?').bind(id).first();
      if (!p) throw new HttpError(400, 'Produit de la carte introuvable.');
    }
    out.product_id = id || null;
  }
  for (const [k, v] of Object.entries(out)) if (typeof v === 'string' && k !== 'tags' && hasLink(v)) throw new HttpError(400, 'Les liens ne sont pas acceptés dans les textes.');
  return out;
}

// Détourage automatique par Cloudflare Images (modèle BiRefNet) : renvoie un PNG à fond transparent.
async function removeBackground(env, file) {
  if (env.CUTOUT_MOCK === '1') return new Response(file, { headers: { 'content-type': file.type } }); // tests locaux uniquement
  if (!env.IMAGES) throw new HttpError(503, 'Le détourage automatique n’est pas disponible ici : utilisez la gomme.');
  try {
    const result = await env.IMAGES.input(file.stream()).transform({ segment: 'foreground' }).output({ format: 'image/png' });
    const bytes = await result.response().arrayBuffer();
    if (!bytes.byteLength) throw new Error('image vide');
    return new Response(bytes, { headers: { 'content-type': 'image/png' } });
  } catch (error) {
    console.error('Détourage', error?.message);
    throw new HttpError(502, 'Le détourage automatique n’a pas fonctionné sur cette photo. Réessayez, ou détourez à la gomme.');
  }
}

// Image finale envoyée par l'éditeur (PNG ou WebP transparent) : convertie en WebP si possible, puis rangée dans KV.
async function storeCutoutImage(env, file) {
  if (!file || typeof file === 'string') throw new HttpError(400, 'Image du burger manquante.');
  const type = IMAGE_TYPES[file.type];
  if (!type || file.type === 'image/jpeg') throw new HttpError(400, 'L’image détourée doit être en PNG ou WebP.');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'L’image dépasse 4 Mo.');
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (!type.magic(bytes)) throw new HttpError(400, "Le fichier n'est pas une image valide.");
  let contentType = file.type;
  if (env.IMAGES && file.type === 'image/png' && env.CUTOUT_MOCK !== '1') {
    try {
      const webp = await (await env.IMAGES.input(new Blob([bytes]).stream()).output({ format: 'image/webp', quality: 88 })).response();
      if (webp.ok) { bytes = new Uint8Array(await webp.arrayBuffer()); contentType = 'image/webp'; }
    } catch { /* on garde le PNG */ }
  }
  const id = crypto.randomUUID();
  const key = `media/${id}.${IMAGE_TYPES[contentType].ext}`;
  await env.MEDIA.put(key, bytes, { metadata: { contentType } });
  return { id, key, image: '/' + key };
}

async function listExhibits(env) {
  const { results } = await env.DB.prepare('SELECT id, title, week_of, image, cutout_id FROM exhibits ORDER BY week_of IS NULL, week_of DESC, created_at DESC').all();
  return results.map((e) => ({ id: e.id, title: e.title, weekOf: e.week_of, image: e.image, cutout: Boolean(e.cutout_id) }));
}

function weekOfInput(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = String(value);
  if (!isValidDate(date) || date > addDays(parisNow().date, 14)) throw new HttpError(400, 'Date de la semaine invalide.');
  return date;
}

// ---------- Réglages, contenu, carte ----------

async function getConfig(env, key, fallback) {
  const row = await env.DB.prepare('SELECT value FROM config WHERE key = ?').bind(key).first();
  return row ? { ...fallback, ...JSON.parse(row.value) } : { ...fallback };
}
async function setConfig(env, key, value) {
  await env.DB.prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value)).run();
}

async function listSlides(env) {
  const { results } = await env.DB.prepare('SELECT * FROM slides ORDER BY sort_order, id').all();
  return results.map((s) => ({ id: s.id, title: s.title, image: s.image, objectKey: s.object_key, sortOrder: s.sort_order }));
}

// Produits épuisés : valables pour la journée en cours seulement (remis à zéro le lendemain).
async function soldOutIds(env) {
  const cfg = await getConfig(env, 'soldout', { date: '', ids: [] });
  return new Set(cfg.date === parisNow().date ? cfg.ids : []);
}

async function listProducts(env, includeHidden) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM products ${includeHidden ? '' : 'WHERE available = 1'} ORDER BY category, sort_order, name`,
  ).all();
  const soldOut = await soldOutIds(env);
  return results.map((p) => ({
    id: p.id, slug: p.slug, name: p.name, description: p.description, category: p.category,
    priceCents: p.price_cents, available: !!p.available, sortOrder: p.sort_order, image: p.image || null,
    soldOut: soldOut.has(p.id), allergens: readAllergens(p.allergens),
  }));
}

// Allergènes enregistrés : liste (éventuellement vide) si le restaurant l'a validée, sinon null.
function readAllergens(raw) {
  if (raw == null) return null;
  try { return cleanAllergens(JSON.parse(raw)); } catch { return null; }
}

function slugify(value) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'produit';
}

function productInput(body) {
  const category = String(body.category || '');
  if (!CATEGORIES.includes(category)) throw new HttpError(400, 'Catégorie inconnue.');
  const priceCents = Number(body.priceCents);
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100000) throw new HttpError(400, 'Le prix est invalide.');
  return {
    name: text(body.name, { field: 'Le nom', min: 1, max: 100 }),
    description: text(body.description, { field: 'La description', min: 1, max: 350 }),
    category,
    priceCents,
    available: body.available === true || body.available === 'on' || body.available === 'true',
    // undefined : inchangés ; null : pas encore renseignés ; liste : validés par le restaurant.
    allergens: body.allergens === undefined ? undefined : body.allergens === null ? null : allergenList(body.allergens),
  };
}

function allergenList(value) {
  const list = cleanAllergens(value);
  if (!list || list.length !== new Set(value.map(String)).size) throw new HttpError(400, 'Liste d’allergènes invalide.');
  return list;
}

// ---------- Créneaux ----------

function slotTimes(settings) {
  const times = [];
  for (const [start, end] of [[settings.lunchStartMinutes, settings.lunchEndMinutes], [settings.dinnerStartMinutes, settings.dinnerEndMinutes]]) {
    for (let t = start; t < end; t += settings.slotIntervalMinutes) times.push(t);
  }
  return times;
}

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const isClock = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// État de chaque créneau d'une journée, pour la réservation et pour le retrait.
async function slotView(env, settings, date) {
  const now = parisNow();
  const caisse = await getConfig(env, 'caisse', DEFAULT_CAISSE);
  const [res, ord, blocks, loads] = await env.DB.batch([
    env.DB.prepare("SELECT time, COUNT(*) AS n, COALESCE(SUM(guests), 0) AS covers FROM reservations WHERE date = ? AND status <> 'CANCELLED' GROUP BY time").bind(date),
    env.DB.prepare("SELECT time, COUNT(*) AS n FROM orders WHERE date = ? AND status <> 'CANCELLED' GROUP BY time").bind(date),
    env.DB.prepare('SELECT time, kind, reason FROM slot_blocks WHERE date = ?').bind(date),
    env.DB.prepare('SELECT time, reservations, covers FROM caisse_load WHERE date = ?').bind(date),
  ]);
  const times = settings.openWeekdays.includes(weekdayOf(date)) ? slotTimes(settings) : [];
  const byTime = (rows) => Object.fromEntries(rows.results.map((r) => [r.time, r]));
  const siteRes = byTime(res);
  const siteOrd = byTime(ord);
  // Les réservations de la caisse sont rattachées au créneau du site qui contient leur heure.
  const load = {};
  for (const l of loads.results) {
    const m = toMinutes(l.time);
    const t = times.find((start) => m >= start && m < start + settings.slotIntervalMinutes);
    if (t === undefined) continue;
    load[t] ||= { reservations: 0, covers: 0 };
    load[t].reservations += l.reservations;
    load[t].covers += l.covers;
  }
  return times.map((t) => {
    const time = clock(t);
    const past = date < now.date || (date === now.date && t <= now.minutes);
    const tooSoon = date === now.date && t <= now.minutes + (settings.pickupLeadMinutes ?? 15);
    const caisseLoad = load[t] || { reservations: 0, covers: 0 };
    const caisseFull = caisse.enabled && (
      (caisse.reservationThreshold > 0 && caisseLoad.reservations >= caisse.reservationThreshold)
      || (caisse.coversThreshold > 0 && caisseLoad.covers >= caisse.coversThreshold));
    const block = (kind) => blocks.results.find((b) => (b.time === null || b.time === time) && (b.kind === 'all' || b.kind === kind));
    const state = (kind, count, capacity, enabled, caisseApplies) => {
      if (!enabled) return { available: false, reason: 'fermé' };
      if (past) return { available: false, reason: 'passé' };
      if (kind === 'pickup' && tooSoon) return { available: false, reason: 'trop tôt' };
      const b = block(kind);
      if (b) return { available: false, reason: 'fermé', blockedBy: 'restaurant', note: b.reason };
      if (caisseFull && caisseApplies) return { available: false, reason: 'complet', blockedBy: 'caisse' };
      if (count >= capacity) return { available: false, reason: 'complet', blockedBy: 'capacité' };
      return { available: true };
    };
    return {
      time,
      site: { reservations: siteRes[time]?.n || 0, covers: siteRes[time]?.covers || 0, orders: siteOrd[time]?.n || 0 },
      caisse: caisseLoad,
      reservation: state('reservation', siteRes[time]?.n || 0, settings.reservationCapacity, settings.reservationsEnabled, caisse.blockReservations),
      pickup: state('pickup', siteOrd[time]?.n || 0, settings.pickupCapacity, settings.clickCollectEnabled, caisse.blockPickup),
    };
  });
}

async function computeSlots(env, kind, date) {
  if (!isValidDate(date)) throw new HttpError(400, 'Date invalide.');
  const now = parisNow();
  if (date < now.date) throw new HttpError(400, 'Cette date est déjà passée.');
  if (date > addDays(now.date, BOOKING_HORIZON_DAYS)) throw new HttpError(400, `Les créneaux sont ouverts ${BOOKING_HORIZON_DAYS} jours à l'avance.`);
  const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
  if (kind === 'pickup' && !settings.clickCollectEnabled) throw new HttpError(409, settings.clickCollectMessage || 'Le click & collect est fermé pour le moment.');
  if (kind === 'reservation' && !settings.reservationsEnabled) throw new HttpError(409, settings.reservationsMessage || 'Les réservations en ligne sont fermées pour le moment.');
  const capacity = kind === 'pickup' ? settings.pickupCapacity : settings.reservationCapacity;
  const view = await slotView(env, settings, date);
  const used = (s) => (kind === 'pickup' ? s.site.orders : s.site.reservations);
  const slots = view.map((s) => ({
    time: s.time,
    available: s[kind].available,
    ...(s[kind].available ? { left: Math.max(0, capacity - used(s)) } : { reason: s[kind].reason }),
  }));
  return { settings, slots, capacity };
}

async function assertSlotOpen(env, kind, date, time) {
  const { slots, capacity } = await computeSlots(env, kind, date);
  const slot = slots.find((s) => s.time === time);
  if (!slot) throw new HttpError(400, 'Ce créneau ne fait pas partie des horaires du restaurant.');
  if (!slot.available) throw new HttpError(409, 'Ce créneau est complet. Choisissez-en un autre.');
  return capacity;
}

function requestIdOf(body) {
  if (body.requestId === undefined || body.requestId === null || body.requestId === '') return null;
  const v = String(body.requestId);
  if (!REQUEST_ID.test(v)) throw new HttpError(400, 'Identifiant de requête invalide.');
  return v;
}

async function findOrder(env, userId, requestId) {
  const o = await env.DB.prepare('SELECT id, date, time, note, status, subtotal_cents FROM orders WHERE user_id = ? AND request_id = ?').bind(userId, requestId).first();
  if (!o) return null;
  const items = await orderItems(env, [o.id]);
  return { id: o.id, date: o.date, time: o.time, note: o.note, status: o.status, subtotalCents: o.subtotal_cents, items: items[o.id] || [] };
}

// ---------- Routes ----------

async function handleApi(request, env, url) {
  const method = request.method;
  const path = url.pathname;

  if (method === 'POST' && path === '/api/caisse/chift-webhook') return handleChiftWebhook(request, env);
  if (path.startsWith('/api/caisse/')) return handleCaisse(request, env, url);

  // Les requêtes qui modifient des données doivent venir du site lui-même.
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'Origine de la requête refusée.');
    const fetchSite = request.headers.get('sec-fetch-site');
    if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) throw new HttpError(403, 'Origine de la requête refusée.');
  }

  const user = await currentUser(request, env);
  let m;

  // --- Public ---
  if (method === 'GET' && path === '/api/session') return json({ user: user ? publicUser(user) : null });

  if (method === 'GET' && path === '/api/content') {
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    const today = parisNow().date;
    const { results: closures } = await env.DB.prepare(
      "SELECT date, reason FROM slot_blocks WHERE time IS NULL AND kind = 'all' AND date >= ? AND date <= ? ORDER BY date",
    ).bind(today, addDays(today, 30)).all();
    const photos = await getConfig(env, 'photos', DEFAULT_PHOTOS);
    const google = await getConfig(env, 'google', DEFAULT_GOOGLE);
    return json({
      content: await getConfig(env, 'content', {}),
      photos: Object.fromEntries(SITE_PHOTO_SLOTS.map((k) => [k, sitePhoto(photos[k].image)])),
      slides: await listSlides(env),
      planche: await listCutouts(env, { boardOnly: true }),
      reviews: Boolean(google.enabled && google.placeId),
      reviewUrl: reviewLink(google),
      services: {
        clickCollect: { enabled: settings.clickCollectEnabled, message: settings.clickCollectMessage },
        reservations: { enabled: settings.reservationsEnabled, message: settings.reservationsMessage, maxGuests: MAX_GUESTS },
        hours: {
          openWeekdays: settings.openWeekdays, lunchStartMinutes: settings.lunchStartMinutes, lunchEndMinutes: settings.lunchEndMinutes,
          dinnerStartMinutes: settings.dinnerStartMinutes, dinnerEndMinutes: settings.dinnerEndMinutes,
        },
        closures,
      },
    });
  }

  if (method === 'GET' && path === '/api/catalog') return json({ products: await listProducts(env, false) });

  // Compteur de visites maison : un « +1 » par visite ou par clic utile, ajouté au total du jour.
  // Ni cookie, ni adresse IP, ni identifiant : rien ne permet de reconnaître un visiteur.
  if (method === 'POST' && path === '/api/stats') {
    if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 204 });
    let body = {};
    try { body = JSON.parse((await request.text()).slice(0, 200)); } catch { /* envoi illisible : ignoré */ }
    const metrics = STAT_EVENTS.has(body.e) ? [body.e] : [];
    if (body.e === 'visit' && body.mobile === true) metrics.push('visit_mobile');
    if (metrics.length) {
      const day = parisNow().date;
      await env.DB.batch(metrics.map((m) => env.DB.prepare('INSERT INTO visit_stats (day, metric, count) VALUES (?, ?, 1) ON CONFLICT (day, metric) DO UPDATE SET count = count + 1').bind(day, m)));
    }
    return new Response(null, { status: 204 });
  }

  if (method === 'GET' && path === '/api/exhibits') return json({ exhibits: await listExhibits(env) });

  // Avis Google : demandés à Google à chaque affichage (rien n'est stocké), dans la limite du plafond quotidien.
  if (method === 'GET' && path === '/api/reviews') {
    const cfg = await getConfig(env, 'google', DEFAULT_GOOGLE);
    const key = cfg.enabled && cfg.placeId ? await googleKey(env) : '';
    if (!key) return json({ reviews: null });
    const link = `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(cfg.placeId)}`;
    if (!(await takeGoogleCall(env))) return json({ reviews: null, link, capped: true });
    try {
      const { fetched, name, ...view } = await fetchGoogleReviews(env, cfg, key);
      return json({ ...view, link });
    } catch (error) {
      console.error('Avis Google', error.message);
      return json({ reviews: null, link });
    }
  }

  if (method === 'GET' && path === '/api/reviews/avatar') {
    let target;
    try { target = new URL(url.searchParams.get('u') || ''); } catch { throw new HttpError(400, 'Adresse invalide.'); }
    if (target.protocol !== 'https:' || !/^lh\d\.googleusercontent\.com$/.test(target.hostname)) throw new HttpError(400, 'Adresse non autorisée.');
    const res = await fetch(target.toString(), { headers: { accept: 'image/webp,image/png,image/jpeg' } }).catch(() => null);
    const type = res?.headers.get('content-type') || '';
    if (!res?.ok || !/^image\/(png|jpeg|webp|gif)\b/.test(type)) return new Response(null, { status: 404 });
    return new Response(res.body, { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
  }

  // --- Authentification ---
  if (method === 'POST' && path === '/api/auth/register') {
    const body = await readJson(request);
    // Anti-spam : champ piège invisible, formulaire rempli trop vite, trop d'inscriptions depuis la même connexion.
    if (body.website) throw new HttpError(400, 'Inscription refusée.');
    const elapsed = Number(body.elapsed);
    if (!Number.isFinite(elapsed) || elapsed < MIN_FORM_MS) throw new HttpError(400, 'Formulaire envoyé trop vite : vérifiez vos informations puis réessayez.');
    await rateLimit(env, 'register:' + clientIp(request), Number(env.REGISTER_LIMIT_PER_HOUR) || REGISTER_LIMIT_PER_HOUR, 3600,
      'Trop d’inscriptions depuis cette connexion. Réessayez dans une heure ou appelez le restaurant.');
    const name = text(body.name, { field: 'Le nom', min: 2, max: 80 });
    if (hasLink(name)) throw new HttpError(400, 'Le nom ne doit pas contenir de lien.');
    const phone = phoneNumber(body.phone);
    const email = emailAddress(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 10 || password.length > 128) throw new HttpError(400, 'Le mot de passe doit contenir entre 10 et 128 caractères.');
    const exists = await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first();
    if (exists) throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
    const id = crypto.randomUUID();
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    await env.DB.prepare('INSERT INTO users (id, email, name, phone, role, verified, password_hash) VALUES (?, ?, ?, ?, \'customer\', ?, ?)')
      .bind(id, email, name, phone, settings.requireValidation ? 0 : 1, await hashPassword(password)).run();
    const created = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    return json({ user: publicUser(created) }, 201, { 'set-cookie': await createSession(env, id) });
  }

  if (method === 'POST' && path === '/api/auth/login') {
    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    const password = typeof body.password === 'string' ? body.password.slice(0, 256) : '';
    const keys = ['email:' + email, 'ip:' + clientIp(request)];
    await checkLoginLimit(env, keys);
    const found = email ? await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first() : null;
    if (!found || !(await verifyPassword(password, found.password_hash))) {
      await recordLoginFailure(env, keys);
      throw new HttpError(401, 'Adresse e-mail ou mot de passe incorrect.');
    }
    await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys[0]).run();
    if (!String(found.password_hash).startsWith(`pbkdf2$${PBKDF2_ITERATIONS}$`)) {
      await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), found.id).run();
    }
    return json({ user: publicUser(found), redirect: found.role === 'admin' ? '/admin' : '/' }, 200, { 'set-cookie': await createSession(env, found.id, found.role) });
  }

  if (method === 'POST' && path === '/api/auth/logout') {
    const token = parseCookies(request)[SESSION_COOKIE];
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }

  // --- Client ---
  if (method === 'GET' && path === '/api/slots') {
    requireVerifiedCustomer(user);
    const kind = url.searchParams.get('kind');
    if (kind !== 'pickup' && kind !== 'reservation') throw new HttpError(400, 'Type de créneau inconnu.');
    const { slots, capacity } = await computeSlots(env, kind, url.searchParams.get('date'));
    return json({ slots, capacity });
  }

  if (method === 'POST' && path === '/api/orders') {
    requireVerifiedCustomer(user);
    const services = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    if (!services.clickCollectEnabled) throw new HttpError(409, services.clickCollectMessage || 'Le click & collect est fermé pour le moment.');
    await rateLimit(env, 'orders:' + user.id, 20, 3600, 'Trop d’essais de commande en peu de temps. Réessayez plus tard ou appelez le restaurant.');
    const body = await readJson(request);
    const requestId = requestIdOf(body);
    // Anti-doublon : un même envoi (double clic, réseau qui reprend) renvoie la commande déjà créée.
    if (requestId) {
      const existing = await findOrder(env, user.id, requestId);
      if (existing) return json({ order: existing, duplicate: true });
    }
    const date = String(body.date || '');
    const time = String(body.time || '');
    const note = text(body.note, { field: 'La précision', max: 300 });
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 60) throw new HttpError(400, 'Ajoutez au moins un produit.');
    const quantities = new Map();
    for (const item of body.items) {
      const id = String(item?.productId || '');
      const qty = integer(item?.quantity, { field: 'La quantité', min: 1, max: 99 });
      quantities.set(id, (quantities.get(id) || 0) + qty);
    }
    const ids = [...quantities.keys()];
    const { results: products } = await env.DB.prepare(
      `SELECT id, name, price_cents FROM products WHERE available = 1 AND id IN (${ids.map(() => '?').join(',')})`,
    ).bind(...ids).all();
    if (products.length !== ids.length) throw new HttpError(400, "Un produit du panier n'est plus disponible. Rechargez la page.");
    if (date === parisNow().date) {
      const soldOut = await soldOutIds(env);
      const gone = products.filter((p) => soldOut.has(p.id));
      if (gone.length) throw new HttpError(409, `${gone.map((p) => p.name).join(', ')} : épuisé aujourd'hui. Retirez-le du panier ou choisissez un autre jour.`);
    }
    const active = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND date >= ? AND status IN (${ACTIVE_ORDER_STATUSES.map(() => '?').join(',')})`,
    ).bind(user.id, parisNow().date, ...ACTIVE_ORDER_STATUSES).first();
    if (active.n >= MAX_ACTIVE_ORDERS) throw new HttpError(409, `Vous avez déjà ${MAX_ACTIVE_ORDERS} commandes en cours : appelez le restaurant pour en ajouter une.`);
    products.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id)); // ordre du panier
    const subtotal = products.reduce((sum, p) => sum + p.price_cents * quantities.get(p.id), 0);
    const capacity = await assertSlotOpen(env, 'pickup', date, time);
    const id = crypto.randomUUID();
    const statements = [
      env.DB.prepare(
        `INSERT INTO orders (id, user_id, date, time, note, status, subtotal_cents, request_id, status_at)
         SELECT ?, ?, ?, ?, ?, 'TO_PREPARE', ?, ?, ?
         WHERE (SELECT COUNT(*) FROM orders WHERE date = ? AND time = ? AND status <> 'CANCELLED') < ?`,
      ).bind(id, user.id, date, time, note, subtotal, requestId, new Date().toISOString(), date, time, capacity),
      ...products.map((p) => env.DB.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity)
         SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM orders WHERE id = ?)`,
      ).bind(id, p.id, p.name, p.price_cents, quantities.get(p.id), id)),
    ];
    let results;
    try {
      results = await env.DB.batch(statements);
    } catch (error) {
      // Deux envois identiques arrivés en même temps : l'index unique a refusé le second.
      const existing = requestId && await findOrder(env, user.id, requestId);
      if (existing) return json({ order: existing, duplicate: true });
      throw error;
    }
    if (!results[0].meta.changes) throw new HttpError(409, "Ce créneau vient d'être complété. Choisissez-en un autre.");
    return json({
      order: { id, date, time, note, status: 'TO_PREPARE', subtotalCents: subtotal, items: products.map((p) => ({ productId: p.id, productName: p.name, quantity: quantities.get(p.id) })) },
    }, 201);
  }

  if (method === 'POST' && path === '/api/reservations') {
    requireVerifiedCustomer(user);
    const services = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    if (!services.reservationsEnabled) throw new HttpError(409, services.reservationsMessage || 'Les réservations en ligne sont fermées pour le moment.');
    await rateLimit(env, 'bookings:' + user.id, 20, 3600, 'Trop d’essais de réservation en peu de temps. Réessayez plus tard ou appelez le restaurant.');
    const body = await readJson(request);
    const requestId = requestIdOf(body);
    const findSame = () => env.DB.prepare('SELECT id, date, time, guests, note, status FROM reservations WHERE user_id = ? AND request_id = ?').bind(user.id, requestId).first();
    if (requestId) {
      const existing = await findSame();
      if (existing) return json({ reservation: existing, duplicate: true, notification: { sent: false } });
    }
    const date = String(body.date || '');
    const time = String(body.time || '');
    const phone = phoneNumber(body.phone);
    const guests = integer(body.guests, { field: 'Le nombre de personnes', min: 1, max: MAX_GUESTS });
    const note = text(body.note, { field: 'La demande particulière', max: 500 });
    const upcoming = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM reservations WHERE user_id = ? AND date >= ? AND status IN ('PENDING', 'CONFIRMED')",
    ).bind(user.id, parisNow().date).first();
    if (upcoming.n >= MAX_ACTIVE_RESERVATIONS) throw new HttpError(409, `Vous avez déjà ${MAX_ACTIVE_RESERVATIONS} réservations à venir : appelez le restaurant pour en ajouter une.`);
    const capacity = await assertSlotOpen(env, 'reservation', date, time);
    const id = crypto.randomUUID();
    let result;
    try {
      result = await env.DB.prepare(
        `INSERT INTO reservations (id, user_id, date, time, guests, phone, note, status, request_id)
         SELECT ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?
         WHERE (SELECT COUNT(*) FROM reservations WHERE date = ? AND time = ? AND status <> 'CANCELLED') < ?`,
      ).bind(id, user.id, date, time, guests, phone, note, requestId, date, time, capacity).run();
    } catch (error) {
      const existing = requestId && await findSame();
      if (existing) return json({ reservation: existing, duplicate: true, notification: { sent: false } });
      throw error;
    }
    if (!result.meta.changes) throw new HttpError(409, "Ce créneau vient d'être réservé. Choisissez-en un autre.");
    return json({ reservation: { id, date, time, guests, note, status: 'CONFIRMED' }, notification: { sent: false } }, 201);
  }

  // Suivi en direct : commandes en cours du client (du jour ou à venir, non clôturées).
  if (method === 'GET' && path === '/api/me/active') {
    requireUser(user);
    if (user.role !== 'customer') return json({ orders: [] });
    const { results } = await env.DB.prepare(
      `SELECT id, date, time, note, status, status_at, subtotal_cents FROM orders
       WHERE user_id = ? AND date >= ? AND status IN (${ACTIVE_ORDER_STATUSES.map(() => '?').join(',')})
       ORDER BY date, time LIMIT 5`,
    ).bind(user.id, parisNow().date, ...ACTIVE_ORDER_STATUSES).all();
    const items = await orderItems(env, results.map((o) => o.id));
    return json({
      orders: results.map((o) => ({ id: o.id, date: o.date, time: o.time, note: o.note, status: o.status, statusAt: o.status_at, subtotalCents: o.subtotal_cents, items: items[o.id] || [] })),
    });
  }

  if (method === 'GET' && path === '/api/me/history') {
    requireUser(user);
    const { results: reservations } = await env.DB.prepare(
      'SELECT id, date, time, guests, note, status, cancel_reason AS cancelReason FROM reservations WHERE user_id = ? ORDER BY date DESC, time DESC LIMIT 50',
    ).bind(user.id).all();
    const { results: orders } = await env.DB.prepare(
      'SELECT id, date, time, note, status, status_at, subtotal_cents FROM orders WHERE user_id = ? ORDER BY date DESC, time DESC LIMIT 50',
    ).bind(user.id).all();
    const items = await orderItems(env, orders.map((o) => o.id));
    return json({
      reservations,
      orders: orders.map((o) => ({ id: o.id, date: o.date, time: o.time, note: o.note, status: o.status, statusAt: o.status_at, subtotalCents: o.subtotal_cents, items: items[o.id] || [] })),
    });
  }

  if (method === 'PATCH' && path === '/api/me') {
    requireUser(user);
    const body = await readJson(request);
    const name = text(body.name, { field: 'Le nom', min: 2, max: 80 });
    if (hasLink(name)) throw new HttpError(400, 'Le nom ne doit pas contenir de lien.');
    const phone = user.role === 'customer' || body.phone ? phoneNumber(body.phone) : '';
    await env.DB.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').bind(name, phone, user.id).run();
    return json({ user: publicUser({ ...user, name, phone }) });
  }

  if (method === 'PATCH' && path === '/api/me/password') {
    requireUser(user);
    const body = await readJson(request);
    if (!(await verifyPassword(String(body.currentPassword || ''), user.password_hash))) throw new HttpError(403, 'Mot de passe actuel incorrect.');
    const next = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (next.length < 10 || next.length > 128) throw new HttpError(400, 'Le nouveau mot de passe doit contenir entre 10 et 128 caractères.');
    const token = parseCookies(request)[SESSION_COOKIE] || '';
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(next), user.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(user.id, await sha256Hex(token)),
    ]);
    return json({ ok: true });
  }

  if (method === 'DELETE' && path === '/api/me') {
    requireUser(user);
    if (user.role !== 'customer') throw new HttpError(403, 'Le compte administrateur ne se supprime pas depuis le site.');
    const body = await readJson(request);
    if (!(await verifyPassword(String(body.password || ''), user.password_hash))) throw new HttpError(403, 'Mot de passe incorrect.');
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }

  if (method === 'POST' && (m = path.match(/^\/api\/me\/(orders|reservations)\/([\w-]{1,64})\/cancel$/))) {
    requireUser(user);
    const [, kind, id] = m;
    const record = await env.DB.prepare(`SELECT * FROM ${kind} WHERE id = ? AND user_id = ?`).bind(id, user.id).first();
    if (!record) throw new HttpError(404, 'Demande introuvable.');
    const now = parisNow();
    const upcoming = record.date > now.date || (record.date === now.date && toMinutes(record.time) > now.minutes);
    if (kind === 'orders') {
      if (!upcoming || record.status !== 'TO_PREPARE') throw new HttpError(409, 'Cette commande est déjà en préparation : appelez le restaurant pour la modifier.');
      await env.DB.prepare("UPDATE orders SET status = 'CANCELLED', status_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
    } else {
      if (!upcoming || !['PENDING', 'CONFIRMED'].includes(record.status)) throw new HttpError(409, 'Cette réservation ne peut plus être annulée en ligne : appelez le restaurant.');
      await env.DB.prepare("UPDATE reservations SET status = 'CANCELLED', cancel_reason = 'Annulée par le client' WHERE id = ?").bind(id).run();
    }
    return json({ ok: true });
  }

  // --- Administration ---
  if (path.startsWith('/api/admin/')) requireAdmin(user);

  if (method === 'GET' && path === '/api/admin/overview') {
    const period = ['day', 'week', 'month'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'day';
    const date = url.searchParams.get('date');
    if (!isValidDate(date)) throw new HttpError(400, 'Date invalide.');
    let start = date;
    let end = addDays(date, 1);
    if (period === 'week') { start = addDays(date, -((weekdayOf(date) + 6) % 7)); end = addDays(start, 7); }
    if (period === 'month') {
      start = date.slice(0, 8) + '01';
      const d = new Date(start + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1);
      end = d.toISOString().slice(0, 10);
    }
    const { results: reservations } = await env.DB.prepare(
      `SELECT r.id, r.date, r.time, r.guests, r.phone, r.note, r.status, u.name, u.email
       FROM reservations r JOIN users u ON u.id = r.user_id
       WHERE r.date >= ? AND r.date < ? ORDER BY r.date, r.time`,
    ).bind(start, end).all();
    const { results: orders } = await env.DB.prepare(
      `SELECT o.id, o.date, o.time, o.note, o.status, o.status_at, o.created_at, o.subtotal_cents, u.name, u.email, u.phone
       FROM orders o JOIN users u ON u.id = o.user_id
       WHERE o.date >= ? AND o.date < ? ORDER BY o.date, o.time`,
    ).bind(start, end).all();
    const items = await orderItems(env, orders.map((o) => o.id));
    const { results: customers } = await env.DB.prepare(
      "SELECT id, name, email, phone, verified FROM users WHERE role = 'customer' ORDER BY verified ASC, created_at DESC LIMIT 500",
    ).all();
    return json({
      period, start, end,
      reservations,
      orders: orders.map((o) => ({ id: o.id, date: o.date, time: o.time, note: o.note, status: o.status, statusAt: o.status_at, createdAt: o.created_at, subtotalCents: o.subtotal_cents, name: o.name, email: o.email, phone: o.phone, items: items[o.id] || [] })),
      customers: customers.map((c) => ({ ...c, verified: !!c.verified })),
      settings: await getConfig(env, 'settings', DEFAULT_SETTINGS),
    });
  }

  if (method === 'PATCH' && path === '/api/admin/settings') {
    const body = await readJson(request);
    const minutes = (key, label) => integer(body[key], { field: label, min: 0, max: 1439 });
    const settings = {
      ...(await getConfig(env, 'settings', DEFAULT_SETTINGS)),
      slotIntervalMinutes: Number(body.slotIntervalMinutes),
      reservationCapacity: integer(body.reservationCapacity, { field: 'Le nombre de réservations par créneau', min: 1, max: 30 }),
      pickupCapacity: integer(body.pickupCapacity, { field: 'Le nombre de retraits par créneau', min: 1, max: 80 }),
      pickupLeadMinutes: body.pickupLeadMinutes === undefined ? (await getConfig(env, 'settings', DEFAULT_SETTINGS)).pickupLeadMinutes
        : integer(body.pickupLeadMinutes, { field: 'Le délai de préparation', min: 0, max: 240 }),
      lunchStartMinutes: minutes('lunchStartMinutes', 'Le début du midi'),
      lunchEndMinutes: minutes('lunchEndMinutes', 'La fin du midi'),
      dinnerStartMinutes: minutes('dinnerStartMinutes', 'Le début du soir'),
      dinnerEndMinutes: minutes('dinnerEndMinutes', 'La fin du soir'),
      openWeekdays: Array.isArray(body.openWeekdays) ? [...new Set(body.openWeekdays.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [],
    };
    if (![5, 10, 15, 20, 30].includes(settings.slotIntervalMinutes)) throw new HttpError(400, 'Intervalle de créneau invalide.');
    if (settings.lunchStartMinutes >= settings.lunchEndMinutes || settings.dinnerStartMinutes >= settings.dinnerEndMinutes) {
      throw new HttpError(400, 'Chaque service doit se terminer après son début.');
    }
    if (settings.lunchEndMinutes > settings.dinnerStartMinutes) throw new HttpError(400, 'Le service du midi doit se terminer avant celui du soir.');
    await setConfig(env, 'settings', settings);
    return json({ settings });
  }

  if (method === 'PATCH' && path === '/api/admin/services') {
    const body = await readJson(request);
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    for (const key of ['clickCollectEnabled', 'reservationsEnabled', 'requireValidation']) {
      if (key in body) {
        if (typeof body[key] !== 'boolean') throw new HttpError(400, 'Valeur invalide.');
        settings[key] = body[key];
      }
    }
    for (const key of ['clickCollectMessage', 'reservationsMessage']) {
      if (key in body) settings[key] = text(body[key], { field: 'Le message', max: 200 });
    }
    await setConfig(env, 'settings', settings);
    return json({ settings });
  }

  if (method === 'GET' && path === '/api/admin/blocks') {
    const { results } = await env.DB.prepare('SELECT id, date, time, kind, reason FROM slot_blocks WHERE date >= ? ORDER BY date, time IS NOT NULL, time')
      .bind(parisNow().date).all();
    return json({ blocks: results });
  }

  if (method === 'POST' && path === '/api/admin/blocks') {
    const body = await readJson(request);
    const date = String(body.date || '');
    if (!isValidDate(date) || date < parisNow().date) throw new HttpError(400, 'Choisissez une date à venir.');
    const time = body.time ? String(body.time) : null;
    if (time !== null && !isClock(time)) throw new HttpError(400, 'Créneau invalide.');
    const kind = String(body.kind || 'all');
    if (!BLOCK_KINDS.includes(kind)) throw new HttpError(400, 'Type de fermeture inconnu.');
    const reason = text(body.reason, { field: 'Le motif', max: 120 });
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO slot_blocks (id, date, time, kind, reason) VALUES (?, ?, ?, ?, ?)').bind(id, date, time, kind, reason).run();
    return json({ block: { id, date, time, kind, reason } }, 201);
  }

  if (method === 'DELETE' && (m = path.match(/^\/api\/admin\/blocks\/([\w-]{1,64})$/))) {
    const r = await env.DB.prepare('DELETE FROM slot_blocks WHERE id = ?').bind(m[1]).run();
    if (!r.meta.changes) throw new HttpError(404, 'Fermeture introuvable.');
    return json({ ok: true });
  }

  if (method === 'GET' && path === '/api/admin/caisse') {
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    const today = parisNow().date;
    const { results } = await env.DB.prepare('SELECT DISTINCT date FROM caisse_load WHERE date >= ? AND date <= ? ORDER BY date')
      .bind(today, addDays(today, 13)).all();
    const days = [];
    for (const { date } of results) {
      const view = await slotView(env, settings, date);
      days.push({ date, slots: view.filter((v) => v.caisse.reservations || v.caisse.covers) });
    }
    return json({
      config: await getConfig(env, 'caisse', DEFAULT_CAISSE),
      ...(await caisseTokenState(env).then((t) => ({ tokenConfigured: t.fromEnv || Boolean(t.hash), tokenFromEnv: t.fromEnv, tokenCreatedAt: t.createdAt, tokenHint: t.hint }))),
      endpoint: `${url.origin}/api/caisse/v1/creneaux`,
      lastSync: await getConfig(env, 'caisse_sync', {}).then((v) => (v.at ? v : null)),
      guide: await getConfig(env, 'caisse_guide', DEFAULT_GUIDE),
      days,
    });
  }

  // Code secret à donner à L'Addition (ou à son intégrateur) : affiché une seule fois.
  if (method === 'POST' && path === '/api/admin/caisse/token') {
    const token = `pr29_${randomToken(24)}`;
    const createdAt = new Date().toISOString();
    await setConfig(env, 'caisse_token', { hash: await sha256Hex(token), createdAt, hint: token.slice(-4) });
    return json({ token, createdAt }, 201);
  }
  if (method === 'DELETE' && path === '/api/admin/caisse/token') {
    await setConfig(env, 'caisse_token', {});
    return json({ ok: true });
  }

  // Progression du guide « Relier la caisse » (chemin choisi, étapes faites).
  if (method === 'PATCH' && path === '/api/admin/caisse/guide') {
    const body = await readJson(request);
    if (!['', 'chift', 'direct'].includes(body.path ?? '')) throw new HttpError(400, 'Chemin inconnu.');
    const done = Array.isArray(body.done) ? [...new Set(body.done)] : [];
    if (done.length > 40 || done.some((x) => typeof x !== 'string' || !/^[a-z0-9-]{1,40}$/.test(x))) throw new HttpError(400, 'Étapes invalides.');
    const guide = { path: body.path ?? '', done };
    await setConfig(env, 'caisse_guide', guide);
    return json({ guide });
  }

  if (method === 'PATCH' && path === '/api/admin/caisse') {
    const body = await readJson(request);
    const config = {
      enabled: body.enabled === true,
      reservationThreshold: integer(body.reservationThreshold, { field: 'Le seuil de réservations', min: 0, max: 500 }),
      coversThreshold: integer(body.coversThreshold, { field: 'Le seuil de couverts', min: 0, max: 2000 }),
      blockReservations: body.blockReservations === true,
      blockPickup: body.blockPickup === true,
    };
    if (config.enabled && !config.reservationThreshold && !config.coversThreshold) throw new HttpError(400, 'Indiquez au moins un seuil.');
    await setConfig(env, 'caisse', config);
    return json({ config });
  }

  if (method === 'GET' && path === '/api/admin/chift') {
    const secrets = await chiftSecrets(env);
    return json({
      config: await getConfig(env, 'chift', DEFAULT_CHIFT),
      secretSet: Boolean(secrets.clientSecret),
      webhookSecretSet: Boolean(secrets.webhookSecret),
      status: await getConfig(env, 'chift_status', {}).then((v) => (v.at ? v : null)),
      webhookUrl: `${url.origin}/api/caisse/chift-webhook`,
    });
  }

  if (method === 'PATCH' && path === '/api/admin/chift') {
    const body = await readJson(request);
    const id = (value, label) => {
      const v = text(value, { field: label, max: 100 });
      if (v && !/^[\w-]+$/.test(v)) throw new HttpError(400, `${label} : caractères non valides.`);
      return v;
    };
    const config = {
      enabled: body.enabled === true,
      accountId: id(body.accountId, 'Account ID'),
      clientId: id(body.clientId, 'Client ID'),
      consumerId: id(body.consumerId, 'Consumer ID'),
      locationId: id(body.locationId, 'Location ID'),
    };
    const secrets = body.clearSecrets === true ? {} : await getConfig(env, 'chift_secret', {});
    if (typeof body.clientSecret === 'string' && body.clientSecret.trim()) secrets.clientSecret = text(body.clientSecret, { field: 'Client Secret', max: 500 });
    if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) secrets.webhookSecret = text(body.webhookSecret, { field: 'Secret du webhook', max: 500 });
    if (config.enabled && (!config.accountId || !config.clientId || !config.consumerId || !(env.CHIFT_CLIENT_SECRET || secrets.clientSecret))) {
      throw new HttpError(400, 'Pour activer la synchronisation, renseignez Account ID, Client ID, Client Secret et Consumer ID.');
    }
    const before = await getConfig(env, 'chift', DEFAULT_CHIFT);
    const changed = body.clearSecrets === true || (typeof body.clientSecret === 'string' && body.clientSecret.trim())
      || ['accountId', 'clientId', 'consumerId', 'locationId'].some((k) => before[k] !== config[k]);
    await setConfig(env, 'chift', config);
    await setConfig(env, 'chift_secret', secrets);
    if (changed) await setConfig(env, 'chift_status', {}); // nouveaux codes : l'ancien test ne vaut plus
    chiftTokenCache = null;
    return json({ config });
  }

  if (method === 'POST' && path === '/api/admin/chift/test') {
    const cfg = await getConfig(env, 'chift', DEFAULT_CHIFT);
    let data;
    try {
      data = await chiftFetch(env, cfg, '/pos/locations', { page: 1, size: 100 });
    } catch (error) {
      await setConfig(env, 'chift_status', { ok: false, at: new Date().toISOString(), error: error.message });
      throw error;
    }
    const locations = (data.items || []).map((l) => ({ id: String(l.id), name: String(l.name || l.id) }));
    await setConfig(env, 'chift_status', { ok: true, at: new Date().toISOString(), test: true });
    return json({ ok: true, locations });
  }

  if (method === 'POST' && path === '/api/admin/chift/sync') return json(await syncChift(env, { manual: true }));

  // --- Avis Google ---
  if (method === 'GET' && path === '/api/admin/google') {
    const usage = await getConfig(env, 'google_usage', { date: '', count: 0 });
    const config = await getConfig(env, 'google', DEFAULT_GOOGLE);
    return json({
      config,
      reviewLink: reviewLink(config),
      keySet: Boolean(await googleKey(env)),
      keyFromEnv: Boolean(env.GOOGLE_PLACES_KEY),
      usage: { today: usage.date === parisNow().date ? usage.count : 0, limit: REVIEWS_PER_DAY },
    });
  }

  if (method === 'PATCH' && path === '/api/admin/google') {
    const body = await readJson(request);
    const cfg = await getConfig(env, 'google', DEFAULT_GOOGLE);
    const secret = body.clearKey === true ? {} : await getConfig(env, 'google_secret', {});
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      const k = text(body.apiKey, { field: 'La clé Google', max: 200 });
      if (!/^[\w-]{20,200}$/.test(k)) throw new HttpError(400, 'Cela ne ressemble pas à une clé d’API Google (elle commence en général par « AIza »).');
      if (k !== secret.apiKey) cfg.placeId = ''; // nouvelle clé : la fiche est recherchée à nouveau
      secret.apiKey = k;
    }
    if (typeof body.placeId === 'string') {
      const p = body.placeId.trim();
      if (p && !/^[\w-]{10,300}$/.test(p)) throw new HttpError(400, 'Identifiant de fiche Google non valide.');
      cfg.placeId = p;
    }
    if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
    if (body.clearKey === true) { cfg.enabled = false; cfg.placeId = ''; }
    await setConfig(env, 'google_secret', secret);
    const key = env.GOOGLE_PLACES_KEY || secret.apiKey || '';
    // Clé enregistrée sans fiche : on cherche la fiche du resto (nom et adresse du site) et on prend la première.
    let candidates = [];
    if (key && !cfg.placeId) {
      candidates = await findGooglePlaces(env, key);
      if (candidates.length) cfg.placeId = candidates[0].id;
    }
    if (cfg.enabled && (!key || !cfg.placeId)) {
      await setConfig(env, 'google', { enabled: false, placeId: cfg.placeId, reviewUrl: cfg.reviewUrl || '' });
      throw new HttpError(400, key ? 'Aucune fiche Google trouvée pour le nom et l’adresse du site : vérifiez-les dans « Textes du site ».' : 'Enregistrez d’abord la clé Google.');
    }
    await setConfig(env, 'google', { enabled: cfg.enabled, placeId: cfg.placeId, reviewUrl: cfg.reviewUrl || '' });
    return json({ config: { enabled: cfg.enabled, placeId: cfg.placeId }, keySet: Boolean(key), candidates });
  }

  // Lien « laisser un avis » collé depuis la fiche Google (vide : lien fabriqué à partir de la fiche trouvée).
  if (method === 'PATCH' && path === '/api/admin/google/review-link') {
    const body = await readJson(request);
    const cfg = await getConfig(env, 'google', DEFAULT_GOOGLE);
    cfg.reviewUrl = googleReviewUrl(body.reviewUrl);
    await setConfig(env, 'google', { enabled: Boolean(cfg.enabled), placeId: cfg.placeId || '', reviewUrl: cfg.reviewUrl });
    return json({ reviewLink: reviewLink(cfg), custom: Boolean(cfg.reviewUrl) });
  }

  if (method === 'POST' && path === '/api/admin/google/find') {
    const key = await googleKey(env);
    if (!key) throw new HttpError(400, 'Enregistrez d’abord la clé Google.');
    return json({ candidates: await findGooglePlaces(env, key) });
  }

  if (method === 'POST' && path === '/api/admin/google/test') {
    const cfg = await getConfig(env, 'google', DEFAULT_GOOGLE);
    const key = await googleKey(env);
    if (!key || !cfg.placeId) throw new HttpError(400, 'Enregistrez d’abord la clé Google (la fiche du resto est alors trouvée toute seule).');
    if (!(await takeGoogleCall(env))) throw new HttpError(429, `Plafond du jour atteint (${REVIEWS_PER_DAY} appels) : réessayez demain.`);
    const r = await fetchGoogleReviews(env, cfg, key);
    return json({ name: r.name, rating: r.rating, count: r.count, fetched: r.fetched, shown: r.reviews.length });
  }

  if (method === 'GET' && path === '/api/admin/products') return json({ products: await listProducts(env, true) });

  // Fréquentation : totaux par jour des 60 derniers jours (assez pour comparer deux périodes de 30 jours).
  if (method === 'GET' && path === '/api/admin/stats') {
    const today = parisNow().date;
    const from = addDays(today, -59);
    const { results } = await env.DB.prepare('SELECT day, metric, count FROM visit_stats WHERE day >= ? ORDER BY day').bind(from).all();
    // Au-delà de 400 jours, les totaux ne servent plus : on les efface.
    if (Math.random() < 0.1) await env.DB.prepare('DELETE FROM visit_stats WHERE day < ?').bind(addDays(today, -400)).run();
    const byDay = new Map();
    for (let d = from; d <= today; d = addDays(d, 1)) byDay.set(d, { date: d, ...Object.fromEntries([...STAT_EVENTS, 'visit_mobile'].map((k) => [k, 0])) });
    for (const r of results) if (byDay.has(r.day) && r.metric in byDay.get(r.day)) byDay.get(r.day)[r.metric] = r.count;
    return json({ today, days: [...byDay.values()] });
  }

  if (method === 'POST' && path === '/api/admin/products') {
    const p = productInput(await readJson(request));
    let slug = slugify(p.name);
    for (let i = 2; await env.DB.prepare('SELECT 1 FROM products WHERE slug = ?').bind(slug).first(); i++) slug = `${slugify(p.name)}-${i}`;
    const max = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM products WHERE category = ?').bind(p.category).first();
    const id = crypto.randomUUID();
    const allergens = p.allergens ?? null;
    await env.DB.prepare('INSERT INTO products (id, slug, name, description, category, price_cents, available, sort_order, allergens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, slug, p.name, p.description, p.category, p.priceCents, p.available ? 1 : 0, max.m + 10, allergens && JSON.stringify(allergens)).run();
    return json({ product: { id, slug, ...p, allergens, sortOrder: max.m + 10 } }, 201);
  }

  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/products\/([\w-]{1,64})\/soldout$/))) {
    const body = await readJson(request);
    if (typeof body.soldOut !== 'boolean') throw new HttpError(400, 'Valeur invalide.');
    const product = await env.DB.prepare('SELECT id, name FROM products WHERE id = ?').bind(m[1]).first();
    if (!product) throw new HttpError(404, 'Produit introuvable.');
    const ids = await soldOutIds(env);
    if (body.soldOut) ids.add(product.id); else ids.delete(product.id);
    await setConfig(env, 'soldout', { date: parisNow().date, ids: [...ids] });
    return json({ ok: true, soldOut: body.soldOut, soldOutIds: [...ids] });
  }

  if ((m = path.match(/^\/api\/admin\/products\/([\w-]{1,64})$/))) {
    const id = m[1];
    if (method === 'PATCH') {
      const p = productInput(await readJson(request));
      const keep = p.allergens === undefined;
      const r = await env.DB.prepare(`UPDATE products SET name = ?, description = ?, category = ?, price_cents = ?, available = ?${keep ? '' : ', allergens = ?'} WHERE id = ?`)
        .bind(p.name, p.description, p.category, p.priceCents, p.available ? 1 : 0, ...(keep ? [] : [p.allergens && JSON.stringify(p.allergens)]), id).run();
      if (!r.meta.changes) throw new HttpError(404, 'Produit introuvable.');
      return json({ product: { id, ...p } });
    }
    if (method === 'DELETE') {
      const row = await env.DB.prepare('SELECT object_key FROM products WHERE id = ?').bind(id).first();
      if (!row) throw new HttpError(404, 'Produit introuvable.');
      await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
      await releaseImage(env, row.object_key);
      return json({ ok: true });
    }
  }

  if (method === 'PATCH' && path === '/api/admin/content') {
    const body = await readJson(request);
    const current = await getConfig(env, 'content', {});
    const content = {};
    for (const [key, max] of Object.entries(CONTENT_FIELDS)) {
      // Ancien texte libre des horaires : n'est plus affiché ni demandé (les horaires viennent des réglages).
      if (key === 'openingHours' && body[key] === undefined) { content[key] = current[key] || ''; continue; }
      const optional = OPTIONAL_CONTENT[key];
      if (optional) {
        const v = text(body[key] === undefined ? current[key] : body[key], { field: optional.label, max });
        const ok = !v || optional.check(v);
        if (ok !== true) throw new HttpError(400, ok || `${optional.label} : valeur non valide.`);
        content[key] = v;
        continue;
      }
      content[key] = text(body[key], { field: 'Chaque champ', min: 1, max });
    }
    await setConfig(env, 'content', content);
    return json({ content });
  }

  // --- Planche des burgers ---
  if (method === 'GET' && path === '/api/admin/burgers') return json({ burgers: await listCutouts(env), maxBoard: MAX_BOARD });

  // Détourage automatique d'une photo (rien n'est enregistré : l'éditeur renvoie ensuite l'image finale).
  if (method === 'POST' && path === '/api/admin/burgers/cutout') {
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi de la photo invalide.'); }
    const file = form.get('image');
    if (!file || typeof file === 'string') throw new HttpError(400, 'Choisissez une photo.');
    if (!IMAGE_TYPES[file.type]) throw new HttpError(400, 'Formats acceptés : PNG, JPEG ou WebP.');
    if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'La photo dépasse 4 Mo.');
    if (!IMAGE_TYPES[file.type].magic(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) throw new HttpError(400, "Le fichier n'est pas une image valide.");
    await rateLimit(env, `cutout:${parisNow().date}`, CUTOUTS_PER_DAY, 86400, 'Trop de détourages aujourd’hui : réessayez demain.');
    const res = await removeBackground(env, file);
    return new Response(res.body, { headers: { 'content-type': res.headers.get('content-type') || 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }

  if (method === 'POST' && path === '/api/admin/burgers') {
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi du burger invalide.'); }
    const body = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));
    const fields = await cutoutInput(env, body);
    const width = Number(body.width) > 0 ? Math.min(4000, Math.round(Number(body.width))) : null;
    const height = Number(body.height) > 0 ? Math.min(4000, Math.round(Number(body.height))) : null;
    const count = await env.DB.prepare('SELECT COUNT(*) AS n, COUNT(board_position) AS onBoard, COALESCE(MAX(board_position), 0) AS last FROM burger_cutouts').first();
    if (count.n >= MAX_CUTOUTS) throw new HttpError(400, `La galerie contient déjà ${MAX_CUTOUTS} burgers : supprimez-en d’anciens.`);
    const onBoard = body.onBoard === 'true' || body.onBoard === '1';
    const weekly = isWeeklyLabel(fields.label);
    if (onBoard) await syncWeeklyExpo(env); // retient le burger de la semaine actuel avant le changement
    let makeRoom = null;
    if (onBoard && count.onBoard >= MAX_BOARD) {
      // Planche pleine : un nouveau burger de la semaine fait descendre en galerie le plus ancien de la planche.
      makeRoom = weekly ? (await env.DB.prepare('SELECT id, label FROM burger_cutouts WHERE board_position IS NOT NULL ORDER BY board_position DESC').all()).results.find((c) => isWeeklyLabel(c.label)) : null;
      if (!makeRoom) throw new HttpError(400, `La planche porte déjà ${MAX_BOARD} burgers : retirez-en un d’abord.`);
    }
    const stored = await storeCutoutImage(env, form.get('image'));
    // Le nouveau burger de la semaine prend la place n°1 ; les autres se posent au bout.
    const position = onBoard ? (weekly ? 0 : count.last + 1) : null;
    if (makeRoom) await env.DB.prepare('UPDATE burger_cutouts SET board_position = NULL WHERE id = ?').bind(makeRoom.id).run();
    await env.DB.prepare(`INSERT INTO burger_cutouts (id, name, label, description, tags, price_cents, product_id, image, object_key, width, height, board_position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(stored.id, fields.name, fields.label, fields.description, fields.tags, fields.price_cents, fields.product_id, stored.image, stored.key, width, height, position).run();
    let exhibited = null;
    if (onBoard) {
      await renumberBoard(env);
      exhibited = await syncWeeklyExpo(env);
    }
    const row = await env.DB.prepare('SELECT * FROM burger_cutouts WHERE id = ?').bind(stored.id).first();
    return json({ burger: cutoutView(row), exhibited }, 201);
  }

  // Ordre de la planche : liste complète des burgers posés (6 au plus), dans l'ordre d'affichage.
  if (method === 'PUT' && path === '/api/admin/planche') {
    const body = await readJson(request);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : null;
    if (!ids || ids.some((id) => !/^[\w-]{1,64}$/.test(id))) throw new HttpError(400, 'Liste de burgers invalide.');
    if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Un burger ne peut être posé qu’une fois.');
    if (ids.length > MAX_BOARD) throw new HttpError(400, `La planche porte ${MAX_BOARD} burgers au maximum.`);
    if (ids.length) {
      const { results } = await env.DB.prepare(`SELECT id FROM burger_cutouts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
      if (results.length !== ids.length) throw new HttpError(404, 'Burger introuvable dans la galerie.');
    }
    await syncWeeklyExpo(env); // retient le burger de la semaine actuel avant le changement
    await env.DB.batch([
      env.DB.prepare('UPDATE burger_cutouts SET board_position = NULL WHERE board_position IS NOT NULL'),
      ...ids.map((id, i) => env.DB.prepare('UPDATE burger_cutouts SET board_position = ? WHERE id = ?').bind(i + 1, id)),
    ]);
    const exhibited = await syncWeeklyExpo(env);
    return json({ planche: await listCutouts(env, { boardOnly: true }), exhibited });
  }

  // Nouvelle photo pour un burger existant (même nom, même place) : l'entrée d'Exposition qui en vient suit.
  if (method === 'POST' && (m = path.match(/^\/api\/admin\/burgers\/([\w-]{1,64})\/image$/))) {
    const row = await env.DB.prepare('SELECT id, image, object_key FROM burger_cutouts WHERE id = ?').bind(m[1]).first();
    if (!row) throw new HttpError(404, 'Burger introuvable dans la galerie.');
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi de la photo invalide.'); }
    const size = (v) => (Number(v) > 0 ? Math.min(4000, Math.round(Number(v))) : null);
    const stored = await storeCutoutImage(env, form.get('image'));
    await env.DB.batch([
      env.DB.prepare('UPDATE burger_cutouts SET image = ?, object_key = ?, width = ?, height = ? WHERE id = ?')
        .bind(stored.image, stored.key, size(form.get('width')), size(form.get('height')), row.id),
      env.DB.prepare('UPDATE exhibits SET image = ?, object_key = ? WHERE cutout_id = ? AND object_key IS ?').bind(stored.image, stored.key, row.id, row.object_key),
    ]);
    await releaseImage(env, row.object_key);
    return json({ burger: cutoutView(await env.DB.prepare('SELECT * FROM burger_cutouts WHERE id = ?').bind(row.id).first()) });
  }

  if ((m = path.match(/^\/api\/admin\/burgers\/([\w-]{1,64})$/))) {
    const row = await env.DB.prepare('SELECT * FROM burger_cutouts WHERE id = ?').bind(m[1]).first();
    if (!row) throw new HttpError(404, 'Burger introuvable dans la galerie.');
    if (row.board_position && (method === 'PATCH' || method === 'DELETE')) await syncWeeklyExpo(env);
    if (method === 'PATCH') {
      const fields = await cutoutInput(env, await readJson(request), true);
      const keys = Object.keys(fields);
      if (keys.length) await env.DB.prepare(`UPDATE burger_cutouts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => fields[k]), row.id).run();
      const exhibited = row.board_position && 'label' in fields ? await syncWeeklyExpo(env) : null;
      return json({ exhibited, burger: cutoutView(await env.DB.prepare('SELECT * FROM burger_cutouts WHERE id = ?').bind(row.id).first()) });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM burger_cutouts WHERE id = ?').bind(row.id).run();
      if (row.board_position) {
        await renumberBoard(env);
        await syncWeeklyExpo(env);
      }
      await releaseImage(env, row.object_key);
      return json({ ok: true });
    }
  }

  if (method === 'POST' && path === '/api/admin/carousel') {
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi de la photo invalide.'); }
    const title = text(form.get('title'), { field: 'Le titre', min: 1, max: 100 });
    const count = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) AS m FROM slides').first();
    if (count.n >= MAX_SLIDES) throw new HttpError(400, `Le carrousel contient déjà ${MAX_SLIDES} photos.`);
    const { id, key } = await storeUploadedImage(env, form.get('image'));
    await env.DB.prepare('INSERT INTO slides (id, title, image, object_key, sort_order) VALUES (?, ?, ?, ?, ?)')
      .bind(id, title, '/' + key, key, count.m + 10).run();
    return json({ slide: { id, title, image: '/' + key, objectKey: key, sortOrder: count.m + 10 } }, 201);
  }

  if (method === 'POST' && (m = path.match(/^\/api\/admin\/carousel\/([\w-]{1,64})\/archive$/))) {
    const slide = await env.DB.prepare('SELECT * FROM slides WHERE id = ?').bind(m[1]).first();
    if (!slide) throw new HttpError(404, 'Photo introuvable.');
    const body = await readJson(request);
    const id = crypto.randomUUID();
    const today = parisNow().date;
    const weekOf = weekOfInput(body.weekOf) || addDays(today, -((weekdayOf(today) + 6) % 7));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO exhibits (id, title, week_of, image, object_key) VALUES (?, ?, ?, ?, ?)').bind(id, slide.title, weekOf, slide.image, slide.object_key),
      env.DB.prepare('DELETE FROM slides WHERE id = ?').bind(slide.id),
    ]);
    return json({ exhibit: { id, title: slide.title, weekOf, image: slide.image } }, 201);
  }

  // Dépôt d'une photo à un emplacement du site : slide:<id>, slide:new, exhibit:<id>, exhibit:new, product:<id>, site:<emplacement>.
  if (method === 'POST' && path === '/api/admin/photo') {
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi de la photo invalide.'); }
    const slot = String(form.get('slot') || '');
    const match = slot.match(/^(slide|exhibit|product|site):([\w-]{1,64})$/);
    if (!match) throw new HttpError(400, 'Emplacement inconnu.');
    const [, kind, target] = match;
    if (kind === 'site' && !SITE_PHOTO_SLOTS.includes(target)) throw new HttpError(400, 'Emplacement inconnu.');
    const tables = { slide: 'slides', exhibit: 'exhibits', product: 'products' };
    let previous = null;
    if (kind !== 'site' && target !== 'new') {
      const row = await env.DB.prepare(`SELECT object_key FROM ${tables[kind]} WHERE id = ?`).bind(target).first();
      if (!row) throw new HttpError(404, 'Emplacement introuvable.');
      previous = row.object_key;
    }
    if (target === 'new' && !['slide', 'exhibit'].includes(kind)) throw new HttpError(400, 'Emplacement inconnu.');
    if (kind === 'slide' && target === 'new') {
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM slides').first();
      if (count.n >= MAX_SLIDES) throw new HttpError(400, `Le carrousel contient déjà ${MAX_SLIDES} photos.`);
    }
    const stored = await storeUploadedImage(env, form.get('image'));
    const title = text(form.get('title'), { field: 'Le titre', max: 100 });
    if (kind === 'site') {
      const photos = await getConfig(env, 'photos', DEFAULT_PHOTOS);
      previous = photos[target]?.objectKey || null;
      photos[target] = { image: stored.image, objectKey: stored.key };
      await setConfig(env, 'photos', photos);
    } else if (target === 'new' && kind === 'slide') {
      const max = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM slides').first();
      await env.DB.prepare('INSERT INTO slides (id, title, image, object_key, sort_order) VALUES (?, ?, ?, ?, ?)').bind(stored.id, title || 'Burger de la semaine', stored.image, stored.key, max.m + 10).run();
    } else if (target === 'new' && kind === 'exhibit') {
      await env.DB.prepare('INSERT INTO exhibits (id, title, week_of, image, object_key) VALUES (?, ?, ?, ?, ?)').bind(stored.id, title, weekOfInput(form.get('weekOf')), stored.image, stored.key).run();
    } else {
      await env.DB.prepare(`UPDATE ${tables[kind]} SET image = ?, object_key = ? WHERE id = ?`).bind(stored.image, stored.key, target).run();
    }
    await releaseImage(env, previous);
    return json({ slot, image: stored.image }, 201);
  }

  if (method === 'DELETE' && path === '/api/admin/photo') {
    const slot = String(url.searchParams.get('slot') || '');
    const match = slot.match(/^(product|site):([\w-]{1,64})$/);
    if (!match) throw new HttpError(400, 'Seules les photos des produits et du resto peuvent être retirées ici.');
    const [, kind, target] = match;
    let previous = null;
    if (kind === 'product') {
      const row = await env.DB.prepare('SELECT object_key FROM products WHERE id = ?').bind(target).first();
      if (!row) throw new HttpError(404, 'Produit introuvable.');
      previous = row.object_key;
      await env.DB.prepare('UPDATE products SET image = NULL, object_key = NULL WHERE id = ?').bind(target).run();
    } else {
      if (!SITE_PHOTO_SLOTS.includes(target)) throw new HttpError(400, 'Emplacement inconnu.');
      const photos = await getConfig(env, 'photos', DEFAULT_PHOTOS);
      previous = photos[target]?.objectKey || null;
      photos[target] = DEFAULT_PHOTOS[target];
      await setConfig(env, 'photos', photos);
    }
    await releaseImage(env, previous);
    return json({ ok: true });
  }

  if (method === 'GET' && path === '/api/admin/exhibits') return json({ exhibits: await listExhibits(env) });

  if (method === 'POST' && path === '/api/admin/exhibits') {
    let form;
    try { form = await request.formData(); } catch { throw new HttpError(400, 'Envoi de la photo invalide.'); }
    const title = text(form.get('title'), { field: 'Le titre', max: 100 });
    const weekOf = weekOfInput(form.get('weekOf'));
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM exhibits').first();
    if (count.n >= 500) throw new HttpError(400, 'L’exposition contient déjà 500 photos.');
    const { id, key, image } = await storeUploadedImage(env, form.get('image'));
    await env.DB.prepare('INSERT INTO exhibits (id, title, week_of, image, object_key) VALUES (?, ?, ?, ?, ?)').bind(id, title, weekOf, image, key).run();
    return json({ exhibit: { id, title, weekOf, image } }, 201);
  }

  if ((m = path.match(/^\/api\/admin\/exhibits\/([\w-]{1,64})$/))) {
    const exhibit = await env.DB.prepare('SELECT * FROM exhibits WHERE id = ?').bind(m[1]).first();
    if (!exhibit) throw new HttpError(404, 'Photo introuvable.');
    if (method === 'PATCH') {
      const body = await readJson(request);
      const title = text(body.title, { field: 'Le titre', max: 100 });
      const weekOf = weekOfInput(body.weekOf);
      await env.DB.prepare('UPDATE exhibits SET title = ?, week_of = ? WHERE id = ?').bind(title, weekOf, exhibit.id).run();
      return json({ exhibit: { id: exhibit.id, title, weekOf, image: exhibit.image } });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM exhibits WHERE id = ?').bind(exhibit.id).run();
      await releaseImage(env, exhibit.object_key);
      return json({ ok: true });
    }
  }

  if ((m = path.match(/^\/api\/admin\/carousel\/([\w-]{1,64})$/))) {
    const id = m[1];
    const slide = await env.DB.prepare('SELECT * FROM slides WHERE id = ?').bind(id).first();
    if (!slide) throw new HttpError(404, 'Photo introuvable.');
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM slides WHERE id = ?').bind(id).run();
      await releaseImage(env, slide.object_key);
      return json({ ok: true });
    }
    if (method === 'PATCH') {
      const body = await readJson(request);
      if ('title' in body) {
        const title = text(body.title, { field: 'Le titre', min: 1, max: 100 });
        await env.DB.prepare('UPDATE slides SET title = ? WHERE id = ?').bind(title, id).run();
        return json({ ok: true });
      }
      if (body.move === 'up' || body.move === 'down') body.sortOrder = slide.sort_order + (body.move === 'up' ? -10 : 10);
      const target = integer(body.sortOrder, { field: 'La position', min: -100000, max: 100000 });
      const movingUp = target < slide.sort_order;
      const { results } = await env.DB.prepare('SELECT id, sort_order FROM slides ORDER BY sort_order, id').all();
      // L'interface envoie « position ± 10 » : on place la photo avant ou après sa voisine, puis on renumérote.
      const ordered = results.map((s) => ({ id: s.id, order: s.id === id ? target : s.sort_order }))
        .sort((a, b) => a.order - b.order || (a.id === id ? (movingUp ? -1 : 1) : b.id === id ? (movingUp ? 1 : -1) : 0));
      await env.DB.batch(ordered.map((s, i) => env.DB.prepare('UPDATE slides SET sort_order = ? WHERE id = ?').bind((i + 1) * 10, s.id)));
      return json({ ok: true });
    }
  }

  if (method === 'POST' && (m = path.match(/^\/api\/admin\/customers\/([\w-]{1,64})\/password$/))) {
    const target = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'customer'").bind(m[1]).first();
    if (!target) throw new HttpError(404, 'Client introuvable.');
    const password = temporaryPassword();
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), target.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id),
    ]);
    return json({ password });
  }

  if (method === 'DELETE' && (m = path.match(/^\/api\/admin\/customers\/([\w-]{1,64})$/))) {
    const r = await env.DB.prepare("DELETE FROM users WHERE id = ? AND role = 'customer'").bind(m[1]).run();
    if (!r.meta.changes) throw new HttpError(404, 'Client introuvable.');
    return json({ ok: true });
  }

  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/customers\/([\w-]{1,64})$/))) {
    const body = await readJson(request);
    const r = await env.DB.prepare("UPDATE users SET verified = ? WHERE id = ? AND role = 'customer'").bind(body.verified === true ? 1 : 0, m[1]).run();
    if (!r.meta.changes) throw new HttpError(404, 'Client introuvable.');
    return json({ ok: true });
  }

  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/(orders|reservations)\/([\w-]{1,64})$/))) {
    const [, kind, id] = m;
    const body = await readJson(request);
    const status = String(body.status || '');
    if (!(kind === 'orders' ? ORDER_STATUSES : RESERVATION_STATUSES).includes(status)) throw new HttpError(400, 'Statut inconnu.');
    const record = await env.DB.prepare(`SELECT * FROM ${kind} WHERE id = ?`).bind(id).first();
    if (!record) throw new HttpError(404, 'Demande introuvable.');
    if (FINAL_STATUSES.includes(record.status)) throw new HttpError(409, 'Cette demande est déjà clôturée.');
    if (kind === 'reservations') {
      const reason = status === 'CANCELLED' ? text(body.reason, { field: 'Le motif', min: 3, max: 300 }) : null;
      await env.DB.prepare('UPDATE reservations SET status = ?, cancel_reason = ? WHERE id = ?').bind(status, reason, id).run();
    } else {
      const statements = [env.DB.prepare('UPDATE orders SET status = ?, status_at = ? WHERE id = ?').bind(status, new Date().toISOString(), id)];
      // Fidélité : 1 point par euro sur chaque commande retirée.
      if (status === 'COLLECTED') {
        statements.push(env.DB.prepare('UPDATE users SET loyalty_points = loyalty_points + ? WHERE id = ?').bind(Math.floor(record.subtotal_cents / 100), record.user_id));
      }
      await env.DB.batch(statements);
    }
    return json({ ok: true, notification: { sent: false } });
  }

  throw new HttpError(404, 'Ressource introuvable.');
}

// ---------- Chift (API unifiée de caisses, connecteur L'Addition) ----------
// Chift donne accès aux tickets de la caisse (heure, couverts) mais pas aux réservations futures :
// le remplissage du jour en caisse est rattaché aux créneaux du site, puis les seuils s'appliquent.

const CHIFT_API = 'https://api.chift.eu';
const DEFAULT_CHIFT = { enabled: false, accountId: '', clientId: '', consumerId: '', locationId: '' };
let chiftTokenCache = null;

// ---------- Avis Google ----------

// Lien pour laisser un avis : celui collé depuis la fiche Google, sinon fabriqué à partir de la fiche trouvée.
function reviewLink(cfg) {
  if (cfg.reviewUrl) return cfg.reviewUrl;
  return cfg.placeId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(cfg.placeId)}` : '';
}

function googleReviewUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'Collez le lien complet, qui commence par https://'); }
  const host = u.hostname.toLowerCase();
  const google = host === 'g.page' || host === 'maps.app.goo.gl' || host === 'goo.gl' || /(^|\.)google\.(com|fr)$/.test(host);
  if (u.protocol !== 'https:' || !google || raw.length > 500) throw new HttpError(400, 'Ce lien ne vient pas de Google : copiez celui de « Demander des avis » sur votre fiche Google.');
  return u.toString();
}

async function googleKey(env) {
  if (env.GOOGLE_PLACES_KEY) return env.GOOGLE_PLACES_KEY;
  return (await getConfig(env, 'google_secret', {})).apiKey || '';
}

async function googleFetch(env, key, path, init = {}) {
  let res;
  try {
    res = await fetch(`${env.GOOGLE_PLACES_API_URL || GOOGLE_PLACES_API}${path}`, { ...init, headers: { 'X-Goog-Api-Key': key, ...(init.headers || {}) } });
  } catch { throw new HttpError(502, 'Impossible de joindre Google pour le moment. Réessayez dans quelques minutes.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = String(data?.error?.message || '');
    if (res.status === 403 || /api key|API_KEY/i.test(message)) {
      throw new HttpError(400, 'Google refuse la clé : vérifiez qu’elle est copiée en entier, que « Places API (New) » est activée et que le projet a un compte de facturation.');
    }
    if (res.status === 404 || /not found|invalid.*place/i.test(message)) throw new HttpError(400, 'Google ne trouve pas cette fiche. Relancez la recherche de la fiche.');
    throw new HttpError(502, `Google a répondu une erreur (${res.status}). Réessayez plus tard.`);
  }
  return data;
}

// Fiches Google correspondant au nom et à l'adresse du site (seul l'identifiant de la fiche choisie est gardé).
async function findGooglePlaces(env, key) {
  const c = await getConfig(env, 'content', {});
  const data = await googleFetch(env, key, '/places:searchText', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress' },
    body: JSON.stringify({ textQuery: `${c.restaurantName || ''} ${c.address || ''}`.trim() || 'P’tit Resto 29 Fouesnant', languageCode: 'fr', regionCode: 'FR', pageSize: 5 }),
  });
  return (data.places || []).filter((p) => p.id).map((p) => ({ id: String(p.id), name: String(p.displayName?.text || ''), address: String(p.formattedAddress || '') }));
}

// Compteur d'appels du jour (heure de Paris) : au-delà du plafond, plus d'appel à Google jusqu'au lendemain.
async function takeGoogleCall(env) {
  const today = parisNow().date;
  const usage = await getConfig(env, 'google_usage', { date: '', count: 0 });
  const count = usage.date === today ? usage.count : 0;
  if (count >= REVIEWS_PER_DAY) return false;
  await setConfig(env, 'google_usage', { date: today, count: count + 1 });
  return true;
}

const langTag = (value) => (typeof value === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value) ? value : '');
const httpsOnly = (value) => (typeof value === 'string' && /^https:\/\//.test(value) ? value : '');
// Photo de l'auteur servie par le site (le navigateur du visiteur ne contacte pas Google).
function avatarUrl(uri) {
  if (typeof uri !== 'string' || !uri) return '';
  try {
    const u = new URL(uri.startsWith('//') ? `https:${uri}` : uri);
    return u.protocol === 'https:' && /^lh\d\.googleusercontent\.com$/.test(u.hostname) ? `/api/reviews/avatar?u=${encodeURIComponent(u.toString())}` : '';
  } catch { return ''; }
}

// Note générale et avis récents (moins d'un an, 4 ou 5 étoiles, du plus récent au plus ancien) parmi les 5 que Google renvoie.
async function fetchGoogleReviews(env, cfg, key) {
  const d = await googleFetch(env, key, `/places/${encodeURIComponent(cfg.placeId)}?languageCode=fr&regionCode=FR`, {
    headers: { 'X-Goog-FieldMask': 'displayName,rating,userRatingCount,googleMapsUri,googleMapsLinks,reviews' },
  });
  const cutoff = Date.now() - REVIEW_MAX_AGE_DAYS * 86400000;
  const all = Array.isArray(d.reviews) ? d.reviews : [];
  const reviews = all
    .filter((r) => Number(r.rating) >= 4 && Date.parse(r.publishTime) >= cutoff && r.text?.text)
    .sort((a, b) => Date.parse(b.publishTime) - Date.parse(a.publishTime))
    .slice(0, REVIEWS_SHOWN)
    .map((r) => {
      const translated = Boolean(r.originalText?.text && r.originalText.languageCode && r.text.languageCode && r.originalText.languageCode !== r.text.languageCode);
      const visit = r.visitDate?.year && r.visitDate?.month ? { year: Number(r.visitDate.year), month: Number(r.visitDate.month) } : null;
      return {
        author: String(r.authorAttribution?.displayName || 'Client Google'),
        authorUri: httpsOnly(r.authorAttribution?.uri),
        photo: avatarUrl(r.authorAttribution?.photoUri),
        rating: Math.max(1, Math.min(5, Math.round(Number(r.rating)))),
        when: String(r.relativePublishTimeDescription || ''),
        visit,
        text: String(r.text.text).slice(0, 1500),
        lang: langTag(r.text.languageCode),
        translated,
        original: translated ? String(r.originalText.text).slice(0, 1500) : '',
        originalLang: translated ? langTag(r.originalText.languageCode) : '',
        mapsUri: httpsOnly(r.googleMapsUri),
        flagUri: httpsOnly(r.flagContentUri),
      };
    });
  return {
    name: String(d.displayName?.text || ''),
    rating: Number.isFinite(Number(d.rating)) ? Number(d.rating) : null,
    count: Number.isInteger(d.userRatingCount) ? d.userRatingCount : null,
    reviewsUri: httpsOnly(d.googleMapsLinks?.reviewsUri) || httpsOnly(d.googleMapsUri),
    fetched: all.length,
    reviews,
  };
}

async function chiftSecrets(env) {
  const stored = await getConfig(env, 'chift_secret', {});
  return { clientSecret: env.CHIFT_CLIENT_SECRET || stored.clientSecret || '', webhookSecret: env.CHIFT_WEBHOOK_SECRET || stored.webhookSecret || '' };
}

async function chiftFetch(env, cfg, path, params = {}) {
  const { clientSecret } = await chiftSecrets(env);
  if (!cfg.accountId || !cfg.clientId || !clientSecret || !cfg.consumerId) throw new HttpError(400, 'Renseignez Account ID, Client ID, Client Secret et Consumer ID.');
  const now = Math.floor(Date.now() / 1000);
  const base = env.CHIFT_API_URL || CHIFT_API;
  const cacheKey = `${base}:${cfg.accountId}:${cfg.clientId}`;
  const call = async (target, init) => {
    try { return await fetch(target, init); } catch { throw new HttpError(502, 'Impossible de joindre Chift pour le moment. Réessayez dans quelques minutes.'); }
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!chiftTokenCache || chiftTokenCache.key !== cacheKey || chiftTokenCache.expiresOn - 60 < now || attempt === 1) {
      const res = await call(`${base}/token`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: cfg.clientId, clientSecret, accountId: cfg.accountId }),
      });
      if (!res.ok) throw new HttpError(502, [400, 401, 403, 404, 422].includes(res.status) ? 'Chift refuse les codes : vérifiez Account ID, Client ID et Client Secret (le secret ne s’affiche qu’une fois chez Chift ; au besoin, créez une nouvelle clé).' : `Chift ne répond pas correctement (code ${res.status}). Réessayez plus tard.`);
      const token = await res.json();
      chiftTokenCache = { key: cacheKey, token: token.access_token, expiresOn: token.expires_on || now + (token.expires_in || 1800) };
    }
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const res = await call(`${base}/consumers/${encodeURIComponent(cfg.consumerId)}${path}${query.size ? '?' + query : ''}`, { headers: { authorization: `Bearer ${chiftTokenCache.token}` } });
    if (res.status === 401 && attempt === 0) continue;
    if (res.status === 404) throw new HttpError(502, 'Chift ne trouve pas le restaurant : vérifiez le Consumer ID.');
    if (res.status === 403) throw new HttpError(502, 'Chift refuse l’accès à ce restaurant : la clé API ne le couvre pas.');
    if ([400, 409, 422, 424].includes(res.status)) throw new HttpError(502, 'Le restaurant existe chez Chift, mais la caisse L’Addition n’y est pas encore branchée (étape « Connecter » chez Chift, puis « Vérifier la connexion » chez L’Addition).');
    if (!res.ok) throw new HttpError(502, `Chift ne répond pas correctement (code ${res.status}). Réessayez plus tard.`);
    return res.json();
  }
  throw new HttpError(502, 'Chift : authentification impossible.');
}

// Heure locale (Paris) d'un horodatage Chift.
function parisClock(value) {
  const str = String(value || '');
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(str)) return { date: str.slice(0, 10), time: str.slice(11, 16) };
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

async function syncChift(env, { manual = false } = {}) {
  const cfg = await getConfig(env, 'chift', DEFAULT_CHIFT);
  if (!cfg.enabled && !manual) return { skipped: true };
  const today = parisNow().date;
  try {
    const totals = new Map();
    let orders = 0;
    for (let page = 1; page <= 20; page++) {
      const data = await chiftFetch(env, cfg, '/pos/orders', { date_from: today, date_to: today, state: 'all', location_id: cfg.locationId, page, size: 100 });
      const items = Array.isArray(data.items) ? data.items : [];
      for (const order of items) {
        const { date, time } = parisClock(order.service_date || order.creation_date);
        if (date !== today || !isClock(time)) continue;
        const t = totals.get(time) || { reservations: 0, covers: 0 };
        t.reservations += 1;
        t.covers += Number.isInteger(order.guests) && order.guests > 0 ? order.guests : 0;
        totals.set(time, t);
        orders++;
      }
      if (items.length < 100) break;
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM caisse_load WHERE date = ?').bind(today),
      ...[...totals].map(([time, t]) => env.DB.prepare('INSERT INTO caisse_load (date, time, reservations, covers) VALUES (?, ?, ?, ?)').bind(today, time, t.reservations, t.covers)),
    ]);
    const result = { at: new Date().toISOString(), date: today, slots: totals.size, orders, source: 'chift' };
    await setConfig(env, 'caisse_sync', result);
    await setConfig(env, 'chift_status', { ok: true, at: result.at, orders });
    return result;
  } catch (error) {
    await setConfig(env, 'chift_status', { ok: false, at: new Date().toISOString(), error: error.message });
    throw error;
  }
}

async function handleChiftWebhook(request, env) {
  const { webhookSecret } = await chiftSecrets(env);
  if (!webhookSecret) throw new HttpError(503, 'Webhook Chift non configuré.');
  const body = await request.text();
  if (body.length > 64 * 1024) throw new HttpError(413, 'Requête trop volumineuse.');
  const key = await crypto.subtle.importKey('raw', encoder.encode(webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (!(await sameSecret(request.headers.get('x-chift-signature') || '', expected))) throw new HttpError(401, 'Signature Chift invalide.');
  const cfg = await getConfig(env, 'chift', DEFAULT_CHIFT);
  if (cfg.enabled) await syncChift(env);
  return json({ ok: true });
}

// ---------- Connecteur caisse (L'Addition) ----------
// La caisse ou son intégrateur transmet le remplissage de ses créneaux ; au-delà des seuils réglés
// dans l'administration, le créneau correspondant est fermé sur le site.

// Le code secret de la caisse vient soit de l'hébergeur (CAISSE_API_TOKEN), soit de l'admin
// (« Créer le code secret ») : seule son empreinte est gardée en base.
async function caisseTokenState(env) {
  const stored = await getConfig(env, 'caisse_token', {});
  return { fromEnv: Boolean(env.CAISSE_API_TOKEN), hash: stored.hash || '', createdAt: stored.createdAt || null, hint: stored.hint || '' };
}

async function handleCaisse(request, env, url) {
  const token = await caisseTokenState(env);
  if (!token.fromEnv && !token.hash) throw new HttpError(503, 'Connecteur caisse non configuré.');
  const auth = request.headers.get('authorization') || '';
  const presented = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const valid = Boolean(presented) && (
    (token.fromEnv && (await sameSecret(presented, env.CAISSE_API_TOKEN)))
    || (token.hash && (await sameSecret(await sha256Hex(presented), token.hash))));
  if (!valid) throw new HttpError(401, 'Jeton caisse invalide.');
  const method = request.method;
  const path = url.pathname;
  const today = parisNow().date;
  const dateParam = (value) => {
    const date = String(value || '');
    if (!isValidDate(date) || date < addDays(today, -1) || date > addDays(today, 120)) throw new HttpError(400, 'Date invalide ou hors période (veille à J+120).');
    return date;
  };

  if (method === 'PUT' && path === '/api/caisse/v1/creneaux') {
    const body = await readJson(request);
    const date = dateParam(body.date);
    const totals = new Map();
    const add = (time, reservations, covers) => {
      if (!isClock(time)) throw new HttpError(400, `Heure invalide : ${String(time).slice(0, 10)}`);
      const t = totals.get(time) || { reservations: 0, covers: 0 };
      t.reservations += reservations; t.covers += covers;
      totals.set(time, t);
    };
    if (Array.isArray(body.slots)) {
      if (body.slots.length > 300) throw new HttpError(413, 'Trop de créneaux.');
      for (const s of body.slots) add(s?.time, integer(s?.reservations ?? 0, { field: 'reservations', min: 0, max: 10000 }), integer(s?.couverts ?? 0, { field: 'couverts', min: 0, max: 100000 }));
    } else if (Array.isArray(body.reservations)) {
      if (body.reservations.length > 2000) throw new HttpError(413, 'Trop de réservations.');
      for (const r of body.reservations) add(r?.time, 1, integer(r?.couverts ?? 0, { field: 'couverts', min: 0, max: 1000 }));
    } else {
      throw new HttpError(400, 'Envoyez « slots » (créneaux agrégés) ou « reservations » (liste).');
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM caisse_load WHERE date = ?').bind(date),
      ...[...totals].map(([time, t]) => env.DB.prepare('INSERT INTO caisse_load (date, time, reservations, covers) VALUES (?, ?, ?, ?)').bind(date, time, t.reservations, t.covers)),
    ]);
    await setConfig(env, 'caisse_sync', { at: new Date().toISOString(), date, slots: totals.size, source: 'caisse' });
    return json({ ok: true, date, slots: totals.size });
  }

  if (method === 'GET' && path === '/api/caisse/v1/creneaux') {
    const date = dateParam(url.searchParams.get('date'));
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    const view = await slotView(env, settings, date);
    return json({
      date,
      slots: view.map((v) => ({
        time: v.time, site: v.site, caisse: v.caisse,
        reservationOuverte: v.reservation.available, retraitOuvert: v.pickup.available,
        motif: v.reservation.blockedBy || v.pickup.blockedBy || null,
      })),
    });
  }

  if (method === 'GET' && path === '/api/caisse/v1/reservations') {
    const date = dateParam(url.searchParams.get('date'));
    const { results } = await env.DB.prepare(
      `SELECT r.id, r.time, r.guests AS couverts, r.status, r.note, r.phone, u.name AS nom
       FROM reservations r JOIN users u ON u.id = r.user_id WHERE r.date = ? ORDER BY r.time`,
    ).bind(date).all();
    return json({ date, reservations: results });
  }

  if (method === 'GET' && path === '/api/caisse/v1/commandes') {
    const date = dateParam(url.searchParams.get('date'));
    const { results } = await env.DB.prepare(
      `SELECT o.id, o.time, o.status, o.note, o.subtotal_cents AS totalCentimes, u.name AS nom, u.phone AS telephone
       FROM orders o JOIN users u ON u.id = o.user_id WHERE o.date = ? ORDER BY o.time`,
    ).bind(date).all();
    const items = await orderItems(env, results.map((o) => o.id));
    return json({ date, commandes: results.map((o) => ({ ...o, articles: items[o.id] || [] })) });
  }

  throw new HttpError(404, 'Ressource introuvable.');
}

async function orderItems(env, orderIds) {
  if (!orderIds.length) return {};
  const out = {};
  // D1 limite le nombre de paramètres par requête : on procède par lots.
  for (let i = 0; i < orderIds.length; i += 90) {
    const chunk = orderIds.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `SELECT order_id, product_id, product_name, quantity FROM order_items WHERE order_id IN (${chunk.map(() => '?').join(',')}) ORDER BY id`,
    ).bind(...chunk).all();
    for (const r of results) (out[r.order_id] ||= []).push({ productId: r.product_id, productName: r.product_name, quantity: r.quantity });
  }
  return out;
}

async function handleMedia(env, url) {
  const key = url.pathname.slice(1);
  if (!/^media\/[\w-]{1,64}\.(png|jpg|webp)$/.test(key)) return new Response('Introuvable', { status: 404 });
  const { value, metadata } = await env.MEDIA.getWithMetadata(key, { type: 'arrayBuffer' });
  if (!value) return new Response('Introuvable', { status: 404 });
  return new Response(value, {
    headers: {
      'content-type': metadata?.contentType || 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}

// ---------- Pages du site et référencement ----------
// Les pages passent par ici (version Cloudflare) : adresse canonique, pages privées hors de Google,
// adresses inconnues renvoyées vers l'accueil, et fiche « Restaurant » (schema.org) tirée des réglages :
// horaires, fermetures à venir, carte et prix restent ainsi toujours ceux du site.

const SITE_PAGES = {
  '/': { index: true },
  '/exposition': {
    index: true,
    title: (name) => `L’exposition · ${name}`,
    description: 'Les burgers de la semaine passés du P’tit Resto 29 en galerie : une nouvelle recette maison chaque semaine, à Fouesnant.',
  },
  '/connexion': {}, '/compte': {}, '/admin': {},
};
const SITEMAP_PATHS = ['/', '/exposition', '/mentions-legales'];
const RESTO_GEO = { latitude: 47.891806, longitude: -4.01289 }; // 5 rue de Kernévéleck (OpenStreetMap)
const WEEKDAY_IRI = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => `https://schema.org/${d}`);
let restaurantCache = null; // fiche gardée 60 s par instance du serveur

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const attr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function e164(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return /^0\d{9}$/.test(digits) ? `+33${digits.slice(1)}` : digits;
}

async function restaurantData(env, origin) {
  if (restaurantCache?.origin === origin && Date.now() - restaurantCache.at < 60000) return restaurantCache;
  const today = parisNow().date;
  const [c, s, google, closures, products, board] = await Promise.all([
    getConfig(env, 'content', {}),
    getConfig(env, 'settings', DEFAULT_SETTINGS),
    getConfig(env, 'google', DEFAULT_GOOGLE),
    env.DB.prepare("SELECT DISTINCT date FROM slot_blocks WHERE time IS NULL AND kind = 'all' AND date >= ? AND date <= ? ORDER BY date")
      .bind(today, addDays(today, 60)).all().then((r) => r.results),
    env.DB.prepare('SELECT slug, name, description, category, price_cents FROM products WHERE available = 1 ORDER BY category, sort_order, name').all().then((r) => r.results),
    listCutouts(env, { boardOnly: true }),
  ]);
  const weekly = board.find((b) => /semaine/i.test(b.label || ''));
  const m = String(c.address || '').match(/^(.*?),?\s*(\d{5})\s+(.+)$/);
  const open = [...(s.openWeekdays || [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const hours = open.length
    ? [[s.lunchStartMinutes, s.lunchEndMinutes], [s.dinnerStartMinutes, s.dinnerEndMinutes]].filter(([a, b]) => b > a)
      .map(([a, b]) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: open.map((d) => WEEKDAY_IRI[d]), opens: hhmm(a), closes: hhmm(b) }))
    : [];
  // Jour de fermeture exceptionnelle : ouverture et fermeture à 00:00 (convention de Google).
  const special = closures.filter((r) => open.includes(weekdayOf(r.date)))
    .map((r) => ({ '@type': 'OpeningHoursSpecification', validFrom: r.date, validThrough: r.date, opens: '00:00', closes: '00:00' }));
  const item = (p) => {
    const isWeekly = p.slug === 'burger-semaine' && weekly;
    const description = isWeekly ? weekly.description || p.description : p.description;
    return {
      '@type': 'MenuItem',
      name: isWeekly ? `${p.name} : ${weekly.name}` : p.name,
      ...(description ? { description } : {}),
      offers: { '@type': 'Offer', price: (p.priceCents / 100).toFixed(2), priceCurrency: 'EUR' },
    };
  };
  const groups = groupProducts(products.map((p) => ({ slug: p.slug, name: p.name, description: p.description, category: p.category, priceCents: p.price_cents })));
  const sameAs = [c.instagramUrl, c.facebookUrl].filter(Boolean);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': `${origin}/#restaurant`,
    name: c.restaurantName,
    url: `${origin}/`,
    description: `Burgers et frites maison à ${c.town || 'Fouesnant'} depuis 2015, avec des produits frais et des fournisseurs locaux. Sur place ou à emporter.`,
    image: [`${origin}/photos/og-image.jpg`, `${origin}/photos/resto-terrasse.webp`],
    logo: `${origin}/icons/icon-512.png`,
    telephone: e164(c.phone),
    address: {
      '@type': 'PostalAddress',
      streetAddress: m ? m[1].trim() : c.address,
      ...(m ? { postalCode: m[2] } : {}),
      addressLocality: m ? m[3].trim() : c.town,
      addressRegion: 'Bretagne',
      addressCountry: 'FR',
    },
    geo: { '@type': 'GeoCoordinates', ...RESTO_GEO },
    hasMap: google.placeId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(google.placeId)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.restaurantName} ${c.address}`)}`,
    servesCuisine: ['Burgers', 'Fait maison'],
    priceRange: '€',
    currenciesAccepted: 'EUR',
    acceptsReservations: true,
    foundingDate: '2015',
    openingHoursSpecification: hours,
    ...(special.length ? { specialOpeningHoursSpecification: special } : {}),
    hasMenu: {
      '@type': 'Menu',
      name: 'La carte',
      url: `${origin}/#carte`,
      inLanguage: 'fr',
      hasMenuSection: groups.map((g) => ({ '@type': 'MenuSection', name: g.title, hasMenuItem: g.products.map(item) })),
    },
    ...(sameAs.length ? { sameAs } : {}),
  };
  restaurantCache = { origin, at: Date.now(), name: c.restaurantName, json: JSON.stringify(data).replace(/</g, '\\u003c') };
  return restaurantCache;
}

const textFile = (body, type, head) => new Response(head ? null : body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=3600' } });

async function servePage(request, env, url) {
  const head = request.method === 'HEAD';
  if (request.method !== 'GET' && !head) return env.ASSETS.fetch(request);
  const path = url.pathname;
  if (path === '/robots.txt') return textFile(`User-agent: *\nAllow: /\n\nSitemap: ${url.origin}/sitemap.xml\n`, 'text/plain; charset=utf-8', head);
  if (path === '/sitemap.xml') {
    return textFile(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${SITEMAP_PATHS.map((p) => `  <url><loc>${url.origin}${p}</loc></url>`).join('\n')}\n</urlset>\n`, 'application/xml; charset=utf-8', head);
  }
  if (path === '/index.html') return Response.redirect(`${url.origin}/${url.search}`, 301);
  // Fichiers (images, scripts…) et page légale : servis tels quels.
  if (/\.[a-z0-9]{2,12}$/i.test(path) || path === '/mentions-legales' || path === '/affiche-avis') return env.ASSETS.fetch(request);
  const clean = path.replace(/\/+$/, '') || '/';
  const page = SITE_PAGES[clean] || (clean.startsWith('/admin/') ? SITE_PAGES['/admin'] : null);
  // Adresse inconnue (par exemple une page de l'ancien site) : vers l'accueil, pour Google comme pour les visiteurs.
  if (!page) return Response.redirect(`${url.origin}/`, 301);
  if (clean !== path) return Response.redirect(`${url.origin}${clean}${url.search}`, 301);

  const shell = await env.ASSETS.fetch(new Request(`${url.origin}/`, { headers: { accept: 'text/html' } }));
  if (!shell.ok) return shell;
  let html = await shell.text();
  html = html.replace(/(property="og:(?:image|url)" content=")\//g, `$1${url.origin}/`)
    .replace(/(property="og:url" content=")[^"]*"/, `$1${attr(url.origin + clean)}"`);
  if (page.index) {
    const data = await restaurantData(env, url.origin).catch((e) => { console.error('Fiche du restaurant', e.message); return null; });
    html = html.replace('</head>', `<link rel="canonical" href="${attr(url.origin + clean)}">\n</head>`);
    if (data) html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">${data.json}</script>`);
    else html = html.replace('"image":"/', `"image":"${url.origin}/`);
    if (page.title && data?.name) {
      const t = attr(page.title(data.name));
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`).replace(/(property="og:title" content=")[^"]*"/, `$1${t}"`);
    }
    if (page.description) {
      const d = attr(page.description);
      html = html.replace(/(name="description" content=")[^"]*"/, `$1${d}"`).replace(/(property="og:description" content=")[^"]*"/, `$1${d}"`);
    }
  } else {
    html = html.replace('</head>', '<meta name="robots" content="noindex">\n</head>');
  }
  const bytes = new TextEncoder().encode(html);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  const headers = new Headers(shell.headers);
  headers.delete('content-length');
  headers.set('etag', `"${digest}"`);
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  if (!page.index) headers.set('x-robots-tag', 'noindex');
  if (request.headers.get('if-none-match') === `"${digest}"`) return new Response(null, { status: 304, headers });
  return new Response(head ? null : bytes, { headers });
}

export default {
  async scheduled(event, env, ctx) {
    const cfg = await getConfig(env, 'chift', DEFAULT_CHIFT);
    if (!cfg.enabled) return;
    const settings = await getConfig(env, 'settings', DEFAULT_SETTINGS);
    const now = parisNow();
    if (!settings.openWeekdays.includes(now.weekday === undefined ? weekdayOf(now.date) : now.weekday)) return;
    const inService = [[settings.lunchStartMinutes, settings.lunchEndMinutes], [settings.dinnerStartMinutes, settings.dinnerEndMinutes]]
      .some(([start, end]) => now.minutes >= start - 90 && now.minutes <= end + 30);
    if (inService) ctx.waitUntil(syncChift(env).catch((e) => console.error('Chift', e.message)));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(request, env, url);
      if (url.pathname.startsWith('/media/')) return await handleMedia(env, url);
      return await servePage(request, env, url);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: 'Erreur du serveur. Réessayez dans un instant.' }, 500);
    }
  },
};
