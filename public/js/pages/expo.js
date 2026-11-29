// L'exposition : les burgers de la semaine passés, en galerie, avec agrandissement.

import { $, esc, safeImage, dateLong, icon } from '../util.js';
import { state } from '../store.js';

const label = (e) => e.title || 'Burger de la semaine';
const items = () => state.exhibits.filter((e) => safeImage(e.image));

function cartel(e, n) {
  return `<span class="cartel__num">N° ${String(n).padStart(2, '0')}</span><strong>${esc(label(e))}</strong>${e.weekOf ? `<span>Semaine du ${esc(dateLong(e.weekOf))}</span>` : ''}`;
}

export function render() {
  const list = items();
  const total = list.length;
  return `<main class="expo expo--museum">
    <div class="expo__spot" aria-hidden="true"></div>
    <section class="wrap expo__head" data-reveal>
      <p class="kicker">L’exposition</p>
      <h1 class="display">Les burgers de la semaine, <em>en galerie.</em></h1>
      <div class="ornament ornament--left" aria-hidden="true"><span></span><i>✦</i><span></span></div>
      <p class="lead">Chaque semaine, une nouvelle recette sort de la cuisine. Voici celles qui sont déjà passées à la carte du P’tit Resto.</p>
      <p class="expo__count">${total} burger${total > 1 ? 's' : ''} exposé${total > 1 ? 's' : ''}</p>
    </section>
    ${total || state.user?.role === 'admin' ? `<section class="wrap expo__grid" aria-label="Galerie des burgers de la semaine">
      ${state.user?.role === 'admin' ? '<div class="expo__add photo-only" data-photo-slot="exhibit:new" data-photo-label="Ajouter un burger à l’exposition"><p>Nouveau burger à exposer</p></div>' : ''}
      ${list.map((e, i) => `<figure class="expo__item" data-reveal data-photo-slot="exhibit:${e.id}" data-photo-label="Remplacer">
        <button type="button" class="expo__open" data-open="${i}" aria-label="Agrandir : ${esc(label(e))}"><img src="${esc(safeImage(e.image))}" alt="${esc(label(e))}" loading="${i < 6 ? 'eager' : 'lazy'}"></button>
        <figcaption class="cartel">${cartel(e, total - i)}</figcaption>
      </figure>`).join('')}
    </section>` : '<p class="wrap muted">L’exposition ouvre bientôt.</p>'}
    <section class="wrap expo__cta">
      <div><p class="kicker">Cette semaine</p><h2 class="display-2">Le prochain burger <em>vous attend.</em></h2></div>
      <div class="hero__cta">
        ${state.services.clickCollect.enabled ? `<a class="btn btn--gold btn--lg" href="/#commander">${icon('bag')}Commander à emporter</a>` : ''}
        <a class="btn btn--line btn--lg" href="/#carte">${icon('book')}Voir la carte</a>
      </div>
    </section>
    <dialog class="lightbox" aria-label="Photo agrandie">
      <button type="button" class="lightbox__close round-btn" data-lightbox="close" aria-label="Fermer">${icon('close')}</button>
      <button type="button" class="lightbox__nav lightbox__nav--prev round-btn" data-lightbox="prev" aria-label="Photo précédente">${icon('left')}</button>
      <figure><img alt=""><figcaption class="cartel cartel--dark"></figcaption></figure>
      <button type="button" class="lightbox__nav lightbox__nav--next round-btn" data-lightbox="next" aria-label="Photo suivante">${icon('right')}</button>
    </dialog>
  </main>`;
}

export function mount(root) {
  const dialog = $('.lightbox', root);
  if (!dialog) return;
  const list = items();
  let index = 0;
  const show = (i) => {
    index = (i + list.length) % list.length;
    const e = list[index];
    const img = $('img', dialog);
    img.src = safeImage(e.image);
    img.alt = label(e);
    $('figcaption', dialog).innerHTML = cartel(e, list.length - index);
  };
  root.addEventListener('click', (event) => {
    const open = event.target.closest('[data-open]');
    if (open) { show(Number(open.dataset.open)); dialog.showModal(); return; }
    const action = event.target.closest('[data-lightbox]')?.dataset.lightbox;
    if (action === 'close') dialog.close();
    if (action === 'prev') show(index - 1);
    if (action === 'next') show(index + 1);
    if (event.target === dialog) dialog.close(); // clic sur le fond
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });
  // Balayage gauche / droite sur mobile.
  let startX = null;
  dialog.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  dialog.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
    startX = null;
  });
}
