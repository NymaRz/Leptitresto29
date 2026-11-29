// Démarrage, navigation et gabarit commun du site.

import { $, esc, icon, toast } from './util.js';
import { api } from './api.js';
import { state, loadPublic } from './store.js';
import * as home from './pages/home.js';
import * as auth from './pages/auth.js';
import * as account from './pages/account.js';
import * as admin from './pages/admin.js';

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
    <a class="brand" href="/" aria-label="${esc(c.restaurantName)}, accueil"><img src="/brand/logo-rond.webp" alt="" width="44" height="44"><span class="brand__name">${esc(c.restaurantName)}<small>${esc(c.town)}</small></span></a>
    <nav class="topnav" aria-label="Navigation principale">
      <a href="/#carte">La carte</a>
      ${s.clickCollect.enabled ? '<a href="/#commander">Click & collect</a>' : ''}
      ${s.reservations.enabled ? '<a href="/#reserver">Réserver</a>' : ''}
      <a href="/#resto">Le resto</a>
    </nav>
    <a class="btn btn--sm btn--outline topbar__account" href="${href}">${icon('user', 18)}<span>${label}</span></a>
  </div></header>`;
}

function tabbar(path) {
  const s = state.services;
  const [href] = accountLink();
  return `<nav class="tabbar" aria-label="Raccourcis">
    <a href="/#carte">${icon('book')}<span>Carte</span></a>
    ${s.clickCollect.enabled ? `<a href="/#commander">${icon('bag')}<span>Commander</span></a>` : ''}
    ${s.reservations.enabled ? `<a href="/#reserver">${icon('calendar')}<span>Réserver</span></a>` : ''}
    <a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${icon('user')}<span>Compte</span></a>
  </nav>`;
}

function footer() {
  const c = state.content;
  return `<footer class="footer">
    <div class="wrap footer__grid">
      <div class="footer__brand"><img src="/brand/logo-rond.webp" alt="" width="64" height="64" loading="lazy"><p><strong>${esc(c.restaurantName)}</strong><br>Burgers maison depuis 2015</p></div>
      <div><h2>Adresse</h2><p>${esc(c.address)}</p></div>
      <div><h2>Horaires</h2><p>${esc(c.openingHours)}</p></div>
      <div><h2>Réserver ou commander</h2><p><a href="tel:${esc((c.phone || '').replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></p></div>
    </div>
    <div class="wrap footer__legal"><span>© ${new Date().getFullYear()} ${esc(c.restaurantName)}</span><a href="/mentions-legales">Mentions légales et confidentialité</a></div>
  </footer>`;
}

function scrollToHash(smooth) {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target) target.scrollIntoView({ behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  else window.scrollTo(0, 0);
}

export async function render() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  let page = home;
  let layout = 'public';
  if (path === '/connexion') page = auth;
  else if (path === '/compte') page = account;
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
  page.mount?.(view.querySelector('.page') || view, { navigate, path });
  document.title = path.startsWith('/admin') ? `Administration · ${state.content.restaurantName}` : path === '/connexion' ? `Connexion · ${state.content.restaurantName}` : path === '/compte' ? `Mon compte · ${state.content.restaurantName}` : `${state.content.restaurantName} · Burgers maison à ${state.content.town}`;
  requestAnimationFrame(() => scrollToHash(false));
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
