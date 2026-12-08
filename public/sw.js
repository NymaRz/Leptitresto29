// Service worker du P'tit Resto 29 : site installable et carte consultable hors connexion.
// Code et styles : réseau d'abord (toujours la dernière version), cache en secours.
// Images et polices : cache d'abord, mis à jour en arrière-plan.
// Données publiques (contenu, carte, exposition) : réseau d'abord, cache en secours.
// Comptes, commandes, réservations et administration ne sont jamais mis en cache.

const VERSION = 'pr29-v14';
const SHELL = ['/', '/app.css', '/js/main.js', '/js/util.js', '/js/api.js', '/js/store.js', '/js/menu-groups.js', '/js/allergens.js', '/js/stats.js', '/js/photo-edit.js', '/js/tracker.js', '/js/planche.js', '/js/burger-frame.js', '/js/planche-editor.js',
  '/js/pages/home.js', '/js/pages/auth.js', '/js/pages/account.js', '/js/pages/admin.js', '/js/pages/expo.js',
  '/brand/logo-rond.webp', '/fonts/anton-latin-400-normal.woff2', '/fonts/fraunces-latin-700-italic.woff2', '/fonts/dm-sans-latin-400-normal.woff2'];
const PUBLIC_API = ['/api/content', '/api/catalog', '/api/exhibits'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(cacheKey, response.clone());
    return response;
  } catch {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    throw new Error('Hors connexion');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((response) => { if (response.ok) cache.put(request, response.clone()); return response; }).catch(() => cached);
  return cached || refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (PUBLIC_API.includes(url.pathname)) event.respondWith(networkFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    if (url.pathname.startsWith('/admin')) return;
    // Toutes les pages du site partagent la même coquille, sauf la page légale (fichier à part).
    event.respondWith(networkFirst(request, url.pathname.startsWith('/mentions-legales') ? request : '/'));
    return;
  }
  if (/^\/(photos|exposition|brand|fonts|icons|media)\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (/\.(js|css)$/.test(url.pathname)) event.respondWith(networkFirst(request));
});
