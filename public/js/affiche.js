// Affiche « Donnez votre avis » à imprimer : un QR code vers la page d'avis Google du restaurant.
// Le lien vient des réglages (admin > Textes du site > Récolter des avis). Rien n'est envoyé à un service extérieur :
// le QR code est dessiné dans la page.
import { qrSvg } from './qr.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3.5Z"/></svg>';

function poster(name, town, qr, small) {
  return `<div class="affiche-box${small ? ' affiche-box--card' : ''}"><article class="affiche">
    <header class="affiche__head">
      <img src="/brand/logo-rond.webp" alt="" width="120" height="120">
      <p class="affiche__name">${esc(name)}${town ? `<small>${esc(town)}</small>` : ''}</p>
    </header>
    <h1 class="affiche__title">Vous vous êtes <em>régalés ?</em></h1>
    <p class="affiche__lead">Laissez-nous un avis sur Google&nbsp;: ça nous aide énormément.</p>
    <div class="affiche__qr">${qr}</div>
    <p class="affiche__stars" aria-hidden="true">${STAR.repeat(5)}</p>
    <ol class="affiche__steps">
      <li>Ouvrez l’appareil photo</li>
      <li>Visez le code</li>
      <li>Touchez le lien</li>
    </ol>
    <p class="affiche__thanks">Merci&nbsp;!</p>
  </article></div>`;
}

async function main() {
  const tip = $('[data-tip]');
  let data;
  try {
    const res = await fetch('/api/content', { headers: { accept: 'application/json' } });
    data = await res.json();
  } catch {
    tip.textContent = 'Impossible de charger les réglages : vérifiez la connexion puis rechargez la page.';
    return;
  }
  const link = typeof data.reviewUrl === 'string' && data.reviewUrl.startsWith('https://') ? data.reviewUrl : '';
  if (!link) {
    tip.innerHTML = 'Aucun lien d’avis pour l’instant : collez celui de votre fiche Google dans <a href="/admin/contenu">l’admin, rubrique « Récolter des avis »</a>, puis revenez ici.';
    return;
  }
  const c = data.content || {};
  const name = c.restaurantName || 'Le P’tit Resto 29';
  const qr = qrSvg(link, { label: 'QR code : laisser un avis Google' });
  const render = () => {
    const cards = document.querySelector('[name=format]:checked')?.value === 'cards';
    document.body.classList.toggle('is-cards', cards);
    $('[data-sheet]').innerHTML = cards
      ? `<div class="affiche-cards">${Array.from({ length: 4 }, () => poster(name, c.town, qr, true)).join('')}</div>`
      : poster(name, c.town, qr, false);
  };
  render();
  document.addEventListener('change', (e) => { if (e.target.name === 'format') render(); });
  const print = $('[data-print]');
  print.disabled = false;
  print.addEventListener('click', () => window.print());
  tip.innerHTML = `Le code mène à : <a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a>. Testez-le avec votre téléphone avant d’imprimer.`;
}

main();
