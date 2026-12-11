// Compteur de visites maison (expliqué dans les mentions légales) : à l'ouverture du site, puis quand
// on appelle, demande l'itinéraire, laisse un avis ou ouvre un réseau social, le site envoie un « +1 »
// ajouté au total du jour. Aucun cookie, aucun identifiant, rien n'est gardé sur l'appareil.
// Les robots et les administrateurs connectés ne comptent pas.
import { state } from './store.js';

const EVENTS = new Set(['call', 'directions', 'review', 'social']);
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|telegram|discord|embedly|validator/i;
const isPublicPage = () => !/^\/(admin|connexion|compte)(\/|$)/.test(location.pathname);
const allowed = () => !navigator.webdriver && !BOTS.test(navigator.userAgent || '') && state.user?.role !== 'admin';

function send(e, extra = {}) {
  if (!allowed()) return;
  const body = JSON.stringify({ e, ...extra });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/stats', body)) return;
  } catch { /* envoi de secours ci-dessous */ }
  fetch('/api/stats', { method: 'POST', body, keepalive: true }).catch(() => {});
}

// Une visite par ouverture du site (pas à chaque changement de page à l'intérieur).
let counted = false;
export function countVisit() {
  if (counted || !isPublicPage()) return;
  counted = true;
  const mobile = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  send('visit', { mobile });
}

function eventOf(link) {
  if (link.dataset.stat) return link.dataset.stat;
  const href = link.getAttribute('href') || '';
  if (href.startsWith('tel:')) return 'call';
  if (/^https:\/\/(www\.)?(instagram|facebook)\.com\//.test(href)) return 'social';
  return '';
}

document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[href]');
  if (!link || !isPublicPage()) return;
  const e = eventOf(link);
  if (EVENTS.has(e)) send(e);
}, { capture: true });
