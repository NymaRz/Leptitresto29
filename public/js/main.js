// Démarrage, navigation et gabarit commun du site.

import { $, $$, esc, icon, toast } from './util.js';
import { api } from './api.js';
import { state, loadPublic } from './store.js';
import * as home from './pages/home.js';
import * as auth from './pages/auth.js';
import * as account from './pages/account.js';
import * as admin from './pages/admin.js';
import * as expo from './pages/expo.js';
import { enablePhotoEditing } from './photo-edit.js';
import { syncTracker } from './tracker.js';
import { countVisit } from './stats.js';

const app = document.getElementById('app');
let current = null;
let lastLayout = null;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function accountLink() {
  const u = state.user;
  if (!u) return ['/connexion', 'Se connecter'];
  return u.role === 'admin' ? ['/admin', 'Administration'] : ['/compte', 'Mon compte'];
}

// Site d'information : sans commande ni réservation en ligne, rien n'invite à créer un compte
// (l'administration reste sur /connexion). Tout revient si un service est rallumé.
const infoOnly = () => !state.services.clickCollect.enabled && !state.services.reservations.enabled;
const showAccount = () => !infoOnly() || Boolean(state.user);

// Nombre d'articles du panier mémorisé (utile hors de l'accueil).
function storedBasketCount() {
  try {
    const saved = JSON.parse(localStorage.getItem('pr29_panier') || 'null');
    return Object.values(saved?.items || {}).reduce((s, q) => s + (Number(q) || 0), 0);
  } catch { return 0; }
}

function header(path) {
  const c = state.content;
  const s = state.services;
  const [href, label] = accountLink();
  const count = storedBasketCount();
  const tel = (c.phone || '').replace(/[^\d+]/g, '');
  const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${c.restaurantName} ${c.address}`);
  // Les infos pratiques ne sont qu'ici en haut (toutes les pages) et dans « Nous trouver » en bas de l'accueil.
  return `<a class="skip" href="#contenu">Aller au contenu</a>
  <div class="infobar${callTab() ? ' infobar--calltab' : ''}"><div class="wrap infobar__in">
    ${home.liveChip('live--bar')}
    <a class="infobar__addr" href="${esc(maps)}" target="_blank" rel="noopener" data-stat="directions" title="Itinéraire" aria-label="Itinéraire : ${esc(c.address)}">${icon('pin', 14)}<span class="infobar__long">${esc(c.address)}</span><span class="infobar__short">Itinéraire</span></a>
    <a class="infobar__tel" href="tel:${esc(tel)}">${icon('phone', 14)}${esc(c.phone)}</a>
  </div></div>
  <header class="topbar"><div class="wrap topbar__in">
    <a class="brand" href="/" aria-label="${esc(c.restaurantName)}, accueil"><img src="/brand/logo-rond.webp" alt="" width="44" height="44"><span class="brand__name">${esc(c.restaurantName)}<small>${esc(c.town)}</small></span></a>
    <nav class="topnav" aria-label="Navigation principale">
      <a href="/#carte" data-spy="carte">La carte</a>
      ${s.reservations.enabled ? '<a href="/#reserver" data-spy="reserver">Réserver</a>' : ''}
      <a href="/#resto" data-spy="resto">Le resto</a>
      <a href="/exposition" ${path === '/exposition' ? 'aria-current="page"' : ''}>Exposition</a>
    </nav>
    <div class="topbar__actions">
      ${showAccount() ? `<a class="icon-link" href="${href}" aria-label="${label}" title="${label}">${icon('user', 20)}</a>` : ''}
      ${s.clickCollect.enabled ? `<a class="btn btn--ink btn--sm topbar__cta" href="/#commander" data-basket-button>${icon('bag', 18)}<span>Commander</span><b class="count" data-basket-count ${count ? '' : 'hidden'}>${count}</b></a>` : ''}
    </div>
  </div>
  <div class="netbar" role="status">${icon('wifi', 16)}<span>${infoOnly() ? 'Hors connexion : la carte et les horaires restent consultables.' : 'Hors connexion : la carte reste consultable, les commandes reprendront avec le réseau.'}</span></div>
  <div id="tracker-slot"></div>
  </header>`;
}

// Sur téléphone, « Appeler » prend la place de « Commander » quand le click & collect est coupé :
// le numéro quitte alors le bandeau du haut (pas de doublon à l'écran).
const callTab = () => !state.services.clickCollect.enabled && Boolean(state.content.phone);

function tabbar(path) {
  const s = state.services;
  const [href] = accountLink();
  const tel = (state.content.phone || '').replace(/[^\d+]/g, '');
  return `<nav class="tabbar" aria-label="Raccourcis">
    <a href="/#carte" data-spy="carte">${icon('book', 22)}<span>Carte</span></a>
    ${s.clickCollect.enabled ? `<a href="/#commander" data-spy="commander">${icon('bag', 22)}<span>Commander</span></a>` : ''}
    ${callTab() ? `<a class="tabbar__call" href="tel:${esc(tel)}" aria-label="Appeler le ${esc(state.content.phone)}">${icon('phone', 22)}<span>Appeler</span></a>` : ''}
    ${s.reservations.enabled ? `<a href="/#reserver" data-spy="reserver">${icon('calendar', 22)}<span>Réserver</span></a>` : ''}
    <a href="/exposition" ${path === '/exposition' ? 'aria-current="page"' : ''}>${icon('image', 22)}<span>Expo</span></a>
    ${showAccount() ? `<a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${icon('user', 22)}<span>Compte</span></a>` : `<a href="/#horaires" data-spy="horaires">${icon('clock', 22)}<span>Horaires</span></a>`}
  </nav>`;
}

// Flèche « revenir en haut » : elle apparaît une fois le premier écran passé.
function toTop() {
  return `<button type="button" class="totop" data-totop aria-label="Revenir en haut de la page" title="Revenir en haut">${icon('up', 22)}</button>`;
}

function footer() {
  const c = state.content;
  const s = state.services;
  // Court : une phrase, les actions, le nom en grand, puis les liens. Adresse, téléphone et horaires
  // sont déjà dans le bandeau du haut et dans « Nous trouver » : pas répétés ici.
  const social = [['instagramUrl', 'instagram', 'Instagram'], ['facebookUrl', 'facebook', 'Facebook']]
    .filter(([key]) => /^https:\/\//.test(c[key] || ''))
    .map(([key, name, label]) => `<a class="footer__social" href="${esc(c[key])}" target="_blank" rel="noopener" aria-label="${label} du ${esc(c.restaurantName)}" title="${label}">${icon(name, 22)}</a>`).join('');
  return `<footer class="footer">
    <div class="footer__band">
      <div class="wrap footer__call">
        <p class="footer__claim">Une faim de burger&nbsp;? <em>On s’en occupe.</em></p>
        <div class="footer__ctas">${s.clickCollect.enabled ? `<a class="btn btn--ink btn--lg" href="/#commander">${icon('bag')}Commander</a>`
          : s.reservations.enabled ? `<a class="btn btn--ink btn--lg" href="/#reserver">${icon('calendar')}Réserver une table</a>`
          : `<a class="btn btn--ink btn--lg" href="/#carte">${icon('book')}Voir la carte</a>`}${social ? `<span class="footer__socials">${social}</span>` : ''}</div>
      </div>
      <p class="footer__sign" aria-hidden="true">${esc(c.restaurantName)}</p>
    </div>
    <div class="wrap footer__legal"><span>© ${new Date().getFullYear()} ${esc(c.restaurantName)}</span><nav aria-label="Liens utiles"><a href="/exposition">L’exposition</a><a href="/mentions-legales">Mentions légales et confidentialité</a></nav></div>
  </footer>`;
}

// Apparition douce des blocs au défilement (désactivée si l'utilisateur limite les animations).
function setupReveal(root) {
  const items = root.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || reducedMotion()) {
    items.forEach((el) => el.classList.add('is-in'));
    return;
  }
  document.documentElement.classList.add('js-reveal');
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) { entry.target.classList.add('is-in'); io.unobserve(entry.target); }
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  items.forEach((el) => io.observe(el));
}

// Chiffres qui défilent jusqu'à leur valeur quand ils apparaissent.
function setupCounters(root) {
  const items = root.querySelectorAll('[data-count]');
  if (!items.length || !('IntersectionObserver' in window) || reducedMotion()) return;
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      const el = entry.target;
      const end = Number(el.dataset.count);
      if (!Number.isFinite(end)) continue;
      const start = end >= 1000 ? end - 40 : 0;
      const t0 = performance.now();
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / 1100);
        el.textContent = String(Math.round(start + (end - start) * (1 - (1 - k) ** 3)));
        if (k < 1) requestAnimationFrame(tick);
      };
      el.textContent = String(start);
      requestAnimationFrame(tick);
    }
  }, { threshold: 0.6 });
  items.forEach((el) => io.observe(el));
}

// Images : apparition en fondu une fois chargées.
function setupImages(root) {
  for (const img of root.querySelectorAll('img[loading="lazy"], img[decoding="async"]')) {
    if (img.complete) continue;
    img.classList.add('is-loading');
    img.addEventListener('load', () => img.classList.remove('is-loading'), { once: true });
    img.addEventListener('error', () => img.classList.remove('is-loading'), { once: true });
  }
}

// Position d'un bloc dans la page, sans son décalage d'apparition (translateY des blocs [data-reveal]) :
// scrollIntoView en tiendrait compte et s'arrêterait trop bas, le haut du bloc caché sous l'en-tête.
function pageTop(el) {
  let y = 0;
  for (let n = el; n; n = n.offsetParent) y += n.offsetTop;
  return y;
}

function scrollToHash(smooth) {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!target) { window.scrollTo(0, 0); return; }
  const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  window.scrollTo({ top: Math.max(0, pageTop(target) - pad), behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
}

function paint(view) {
  app.replaceChildren(view);
}

export async function render(opts = {}) {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  let page = home;
  let layout = 'public';
  if (path === '/connexion') page = auth;
  else if (path === '/compte') page = account;
  else if (path === '/exposition') page = expo;
  else if (path === '/admin' || path.startsWith('/admin/')) { page = admin; layout = 'admin'; }

  if (page === auth && state.user) return navigate(accountLink()[0], true);
  if (page === account && state.user?.role === 'admin') return navigate('/admin', true);

  try {
    if (layout === 'public' && lastLayout === 'admin') await loadPublic();
    if (page.load) await page.load(path);
  } catch (e) {
    toast(e.message, 'error');
  }
  const samePage = current === page;
  current?.unmount?.();
  current = page;
  lastLayout = layout;

  const view = document.createElement('div');
  view.className = layout === 'admin' ? 'view view--admin' : 'view';
  view.innerHTML = layout === 'admin' ? page.render(path) : `${header(path)}<div id="contenu" class="page">${page.render(path)}</div>${footer()}${tabbar(path)}${toTop()}`;

  // Transition fluide entre deux pages (si le navigateur la propose).
  if (document.startViewTransition && !reducedMotion() && !samePage && !opts.keepScroll && app.firstElementChild) {
    await document.startViewTransition(() => paint(view)).updateCallbackDone;
  } else {
    paint(view);
  }

  page.mount?.(view.querySelector('.page') || view, { navigate, path, refreshView });
  setupReveal(view);
  setupCounters(view);
  setupImages(view);
  setupSpy(view, path);
  if (layout === 'public') syncTracker();
  // Administrateur : dépôt de photos aux emplacements du site (mode « Photos » à activer sur les pages publiques).
  if (state.user?.role === 'admin') {
    if (layout === 'admin') document.body.classList.add('photo-edit');
    else {
      document.body.classList.toggle('photo-edit', photoMode());
      view.insertAdjacentHTML('beforeend', `<button type="button" class="edit-pill" data-photo-mode aria-pressed="${photoMode()}">${icon('image', 18)}<span>${photoMode() ? 'Terminer les photos' : 'Modifier les photos'}</span></button>`);
      watchPill(view);
    }
    enablePhotoEditing(view, { onChange: () => refreshView() });
  } else {
    document.body.classList.remove('photo-edit');
  }
  const name = state.content.restaurantName;
  document.title = { '/connexion': `Connexion · ${name}`, '/compte': `Mon compte · ${name}`, '/exposition': `L’exposition · ${name}` }[path]
    || (layout === 'admin' ? `Administration · ${name}` : `${name} · Burgers maison à ${state.content.town}`);
  if (!opts.keepScroll) requestAnimationFrame(() => scrollToHash(false));
  requestAnimationFrame(syncTopButton);
  fitSign();
}

// Le grand nom du pied de page tient toute la largeur, quelle que soit la Futura servie
// (celle de l'iPhone ou du Mac, ou Jost ailleurs) : sa taille suit sa largeur réelle.
function fitSign() {
  const el = document.querySelector('.footer__sign');
  if (!el) return;
  el.style.fontSize = '';
  const cs = getComputedStyle(el);
  const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const range = document.createRange();
  range.selectNodeContents(el);
  const width = range.getBoundingClientRect().width;
  if (room > 0 && width > 0) el.style.fontSize = `${(parseFloat(cs.fontSize) * Math.min(1.15, room / width) * 0.995).toFixed(2)}px`;
}
let signTick = false;
window.addEventListener('resize', () => {
  if (signTick) return;
  signTick = true;
  requestAnimationFrame(() => { signTick = false; fitSign(); });
});
document.fonts?.addEventListener?.('loadingdone', fitSign);
document.fonts?.ready.then(fitSign);

// Le bouton « Modifier les photos » s'efface tant que les flèches de la planche sont à l'écran :
// il les couvrirait, et la planche a son propre bouton « Modifier la planche ».
let pillWatch = null;
function watchPill(view) {
  pillWatch?.disconnect();
  pillWatch = null;
  const pill = view.querySelector('.edit-pill');
  const controls = view.querySelector('.planche__controls');
  if (!pill || !controls || !('IntersectionObserver' in window)) return;
  pillWatch = new IntersectionObserver(([entry]) => pill.classList.toggle('is-away', entry.isIntersecting));
  pillWatch.observe(controls);
}

// La rubrique à l'écran est signalée dans la barre du haut et dans celle du bas (accueil seulement).
// Une rubrique est « à l'écran » quand elle croise la ligne de lecture, vers le milieu de l'écran ;
// si deux se croisent (les horaires sont dans « Le resto »), la plus précise l'emporte.
let spy = null;
function setupSpy(view, path) {
  spy?.disconnect();
  spy = null;
  const links = [...view.querySelectorAll('[data-spy]')];
  if (path !== '/' || !links.length || !('IntersectionObserver' in window)) return;
  const targets = [...new Set(links.map((a) => a.dataset.spy))]
    .map((id) => document.getElementById(id)).filter(Boolean)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const crossing = new Set();
  spy = new IntersectionObserver((entries) => {
    for (const e of entries) crossing[e.isIntersecting ? 'add' : 'delete'](e.target);
    const here = targets.filter((t) => crossing.has(t)).pop()?.id;
    for (const a of links) a.classList.toggle('is-here', a.dataset.spy === here);
  }, { rootMargin: '-45% 0px -50% 0px' });
  targets.forEach((t) => spy.observe(t));
}

// Flèche « revenir en haut » : visible une fois le premier écran passé.
function syncTopButton() {
  document.querySelector('[data-totop]')?.classList.toggle('is-shown', window.scrollY > window.innerHeight * 0.9);
}
let topTick = false;
window.addEventListener('scroll', () => {
  if (topTick) return;
  topTick = true;
  requestAnimationFrame(() => { topTick = false; syncTopButton(); });
}, { passive: true });

// Mode « Photos » des administrateurs, mémorisé sur cet appareil.
function photoMode() {
  try { return localStorage.getItem('pr29_photo_mode') === '1'; } catch { return false; }
}

// Recharge les données publiques et réaffiche la page sans changer la position de lecture.
export async function refreshView() {
  const y = window.scrollY;
  await loadPublic();
  await render({ keepScroll: true });
  window.scrollTo(0, y);
}

export function navigate(url, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  return render();
}

async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    toast('Vous êtes déconnecté.');
    navigate('/connexion');
  } catch (e) { toast(e.message, 'error'); }
}

// Compteur du panier dans l'en-tête.
document.addEventListener('basket:change', (event) => {
  for (const el of $$('[data-basket-count]')) {
    el.textContent = event.detail;
    el.hidden = !event.detail;
  }
});

document.addEventListener('click', (event) => {
  const out = event.target.closest('[data-action="logout"]');
  if (out) { event.preventDefault(); logout(); return; }
  if (event.target.closest('[data-totop]')) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    document.querySelector('.brand')?.focus({ preventScroll: true });
    return;
  }
  const mode = event.target.closest('[data-photo-mode]');
  if (mode) {
    const on = !photoMode();
    try { localStorage.setItem('pr29_photo_mode', on ? '1' : '0'); } catch { /* mode non mémorisé */ }
    document.body.classList.toggle('photo-edit', on);
    mode.setAttribute('aria-pressed', String(on));
    mode.querySelector('span').textContent = on ? 'Terminer les photos' : 'Modifier les photos';
    if (on) toast('Mode photos : glissez une image sur un burger, une photo du resto ou de l’exposition.');
    return;
  }
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || /^\/(mentions-legales|api|media)/.test(url.pathname) || link.getAttribute('href').startsWith('tel:')) return;
  event.preventDefault();
  if (url.pathname === location.pathname && url.hash) {
    history.replaceState(null, '', url.hash);
    scrollToHash(true);
    return;
  }
  navigate(url.pathname + url.search + url.hash);
});

window.addEventListener('popstate', () => render());

// Réseau : bandeau « hors connexion » et reprise automatique.
function networkState() {
  document.documentElement.classList.toggle('is-offline', navigator.onLine === false);
}
window.addEventListener('offline', networkState);
window.addEventListener('online', () => { networkState(); toast('Connexion rétablie.'); });
networkState();

// Statut d'ouverture du bandeau du haut, mis à jour chaque minute sur toutes les pages.
setInterval(() => {
  if (!state.services) return;
  const s = home.openStatus();
  for (const el of $$('[data-live]')) {
    el.classList.toggle('is-open', s.open);
    el.classList.toggle('is-soon', Boolean(s.soon));
    el.lastElementChild.textContent = s.text;
  }
}, 60000);

// Site installable et carte consultable hors connexion.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

(async function boot() {
  try {
    await loadPublic();
    await render();
    countVisit();
  } catch {
    app.innerHTML = `<main class="wrap empty-state"><img src="/brand/logo-rond.webp" alt="" width="72" height="72"><h1>Le site démarre.</h1><p>Vérifiez votre connexion puis rechargez la page.</p><button type="button" class="btn btn--ink" id="retry">Réessayer</button></main>`;
    $('#retry')?.addEventListener('click', () => location.reload());
  }
})();
