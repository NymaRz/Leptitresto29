// Démarrage, navigation et gabarit commun du site.

import { $, esc, icon, toast } from './util.js';
import { api } from './api.js';
import { state, loadPublic } from './store.js';
import * as home from './pages/home.js';
import * as auth from './pages/auth.js';
import * as account from './pages/account.js';
import * as admin from './pages/admin.js';
import * as expo from './pages/expo.js';
import { enablePhotoEditing } from './photo-edit.js';

const app = document.getElementById('app');
let current = null;
let lastLayout = null;

function accountLink() {
  const u = state.user;
  if (!u) return ['/connexion', 'Se connecter'];
  return u.role === 'admin' ? ['/admin', 'Administration'] : ['/compte', 'Mon compte'];
}

function header() {
  const c = state.content;
  const s = state.services;
  const [href, label] = accountLink();
  return `<a class="skip" href="#contenu">Aller au contenu</a>
  <header class="topbar"><div class="wrap topbar__in">
    <a class="brand" href="/" aria-label="${esc(c.restaurantName)}, accueil"><img src="/brand/logo-rond.webp" alt="" width="46" height="46"><span class="brand__name">${esc(c.restaurantName)}<small>${esc(c.town)}</small></span></a>
    <nav class="topnav" aria-label="Navigation principale">
      <a href="/#carte">La carte</a>
      ${s.clickCollect.enabled ? '<a href="/#commander">Click & collect</a>' : ''}
      ${s.reservations.enabled ? '<a href="/#reserver">Réserver</a>' : ''}
      <a href="/exposition">Exposition</a>
      <a href="/#resto">Le resto</a>
    </nav>
    <div class="topbar__actions">
      <a class="topbar__account" href="${href}" aria-label="${label}" title="${label}">${icon('user', 20)}</a>
      ${s.clickCollect.enabled ? `<a class="btn btn--gold btn--sm topbar__cta" href="/#commander">${icon('bag', 18)}<span>Commander</span></a>` : ''}
    </div>
  </div></header>`;
}

function tabbar(path) {
  const s = state.services;
  const [href] = accountLink();
  return `<nav class="tabbar" aria-label="Raccourcis">
    <a href="/#carte">${icon('book')}<span>Carte</span></a>
    ${s.clickCollect.enabled ? `<a href="/#commander">${icon('bag')}<span>Commander</span></a>` : ''}
    ${s.reservations.enabled ? `<a href="/#reserver">${icon('calendar')}<span>Réserver</span></a>` : ''}
    <a href="/exposition" ${path === '/exposition' ? 'aria-current="page"' : ''}>${icon('image')}<span>Expo</span></a>
    <a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${icon('user')}<span>Compte</span></a>
  </nav>`;
}

function footer() {
  const c = state.content;
  return `<footer class="footer footer2">
    <div class="wrap">
      <p class="footer2__sign" aria-hidden="true">${esc(c.restaurantName)}</p>
      <div class="ornament" aria-hidden="true"><span></span><i>✦</i><span></span></div>
      <div class="footer__grid">
        <div class="footer__brand"><img src="/brand/logo-rond.webp" alt="" width="64" height="64" loading="lazy"><p><strong>${esc(c.restaurantName)}</strong><br>Burgers maison depuis 2015</p></div>
        <div><h2>Adresse</h2><p>${esc(c.address)}</p></div>
        <div><h2>Horaires</h2><p>${esc(c.openingHours)}</p></div>
        <div><h2>Réserver ou commander</h2><p><a class="footer2__phone" href="tel:${esc((c.phone || '').replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></p></div>
      </div>
      <div class="footer__legal"><span>© ${new Date().getFullYear()} ${esc(c.restaurantName)} · Fait maison à ${esc(c.town)}</span><span><a href="/exposition">L’exposition</a> · <a href="/mentions-legales">Mentions légales et confidentialité</a></span></div>
    </div>
  </footer>`;
}

// Apparition douce des blocs au défilement (désactivée si l'utilisateur limite les animations).
function setupReveal(root) {
  const items = root.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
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

function scrollToHash(smooth) {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target) target.scrollIntoView({ behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  else window.scrollTo(0, 0);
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
  current?.unmount?.();
  current = page;
  lastLayout = layout;

  const view = document.createElement('div');
  view.className = layout === 'admin' ? 'view view--admin' : 'view';
  view.innerHTML = layout === 'admin' ? page.render(path) : `${header()}<div id="contenu" class="page">${page.render(path)}</div>${footer()}${tabbar(path)}`;
  app.replaceChildren(view);
  page.mount?.(view.querySelector('.page') || view, { navigate, path, refreshView });
  setupReveal(view);
  // Administrateur : dépôt de photos aux emplacements du site (mode « Photos » à activer sur les pages publiques).
  if (state.user?.role === 'admin') {
    if (layout === 'admin') document.body.classList.add('photo-edit');
    else {
      document.body.classList.toggle('photo-edit', photoMode());
      view.insertAdjacentHTML('beforeend', `<button type="button" class="edit-pill" data-photo-mode aria-pressed="${photoMode()}">${icon('image', 18)}<span>${photoMode() ? 'Terminer les photos' : 'Modifier les photos'}</span></button>`);
    }
    enablePhotoEditing(view, { onChange: () => refreshView() });
  } else {
    document.body.classList.remove('photo-edit');
  }
  document.title = path.startsWith('/admin') ? `Administration · ${state.content.restaurantName}` : path === '/connexion' ? `Connexion · ${state.content.restaurantName}` : path === '/compte' ? `Mon compte · ${state.content.restaurantName}` : path === '/exposition' ? `Exposition · ${state.content.restaurantName}` : `${state.content.restaurantName} · Burgers maison à ${state.content.town}`;
  if (!opts.keepScroll) requestAnimationFrame(() => scrollToHash(false));
}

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

document.addEventListener('click', (event) => {
  const out = event.target.closest('[data-action="logout"]');
  if (out) { event.preventDefault(); logout(); return; }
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

(async function boot() {
  try {
    await loadPublic();
    await render();
  } catch {
    app.innerHTML = `<main class="wrap empty-state"><img src="/brand/logo-rond.webp" alt="" width="72" height="72"><h1>Le site démarre.</h1><p>Vérifiez votre connexion puis rechargez la page.</p><button type="button" class="btn btn--ink" id="retry">Réessayer</button></main>`;
    $('#retry')?.addEventListener('click', () => location.reload());
  }
})();
