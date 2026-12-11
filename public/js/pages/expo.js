// L'exposition : les burgers de la semaine passés, en galerie, avec agrandissement et partage.

import { $, esc, safeImage, dateLong, icon, toast } from '../util.js';
import { state } from '../store.js';

const label = (e) => e.title || 'Burger de la semaine';
const items = () => state.exhibits.filter((e) => safeImage(e.image));
const isAdmin = () => state.user?.role === 'admin';

function caption(e, n) {
  return `<span class="cartel__num">N° ${String(n).padStart(2, '0')}</span><strong>${esc(label(e))}</strong>${e.weekOf ? `<span>Semaine du ${esc(dateLong(e.weekOf))}</span>` : ''}`;
}

export function render() {
  const list = items();
  const total = list.length;
  return `<div class="expo">
    <section class="wrap expo__head" data-reveal>
      <p class="kicker">L’exposition</p>
      <h1 class="title title--xl">Les burgers de la semaine, <em>en galerie.</em></h1>
      <p class="section__lead">Chaque semaine, une nouvelle recette sort de la cuisine. Voici celles qui sont déjà passées à la carte du P’tit Resto.</p>
      <p class="expo__count">${icon('image', 16)}${total} burger${total > 1 ? 's' : ''} exposé${total > 1 ? 's' : ''}</p>
    </section>
    ${total || isAdmin() ? `<section class="wrap expo__grid" aria-label="Galerie des burgers de la semaine">
      ${isAdmin() ? '<div class="expo__add photo-only" data-photo-slot="exhibit:new" data-photo-label="Ajouter un burger à l’exposition"><p>Nouveau burger à exposer</p></div>' : ''}
      ${list.map((e, i) => `<figure class="expo__item${e.cutout ? ' is-cutout' : ''}" id="burger-${esc(e.id)}" data-reveal data-photo-slot="exhibit:${e.id}" data-photo-label="Remplacer">
        <button type="button" class="expo__open" data-open="${i}" aria-label="Agrandir : ${esc(label(e))}"><img src="${esc(safeImage(e.image))}" alt="${esc(label(e))}" loading="${i < 6 ? 'eager' : 'lazy'}" decoding="async"></button>
        <figcaption class="cartel">${caption(e, total - i)}</figcaption>
      </figure>`).join('')}
    </section>` : '<p class="wrap muted">L’exposition ouvre bientôt.</p>'}
    <section class="wrap">
      <div class="expo__cta" data-reveal>
        <div><p class="kicker">Cette semaine</p><h2 class="title">Le prochain burger <em>vous attend.</em></h2></div>
        <div class="expo__cta-actions">
          ${state.services.clickCollect.enabled ? `<a class="btn btn--gold btn--lg" href="/#commander">${icon('bag')}Commander à emporter</a>` : ''}
          <a class="btn btn--glass btn--lg" href="/#carte">${icon('book')}Voir la carte</a>
        </div>
      </div>
    </section>
    <dialog class="lightbox" aria-label="Photo agrandie">
      <figure class="lightbox__figure"><img alt=""><figcaption class="cartel cartel--dark"></figcaption></figure>
      <div class="lightbox__bar">
        <button type="button" class="round-btn" data-lightbox="prev" aria-label="Photo précédente">${icon('left')}</button>
        <span class="lightbox__pos" aria-live="polite"></span>
        <button type="button" class="round-btn" data-lightbox="next" aria-label="Photo suivante">${icon('right')}</button>
        <button type="button" class="round-btn" data-lightbox="share" aria-label="Partager ce burger">${icon('share')}</button>
        <button type="button" class="round-btn" data-lightbox="close" aria-label="Fermer">${icon('close')}</button>
      </div>
    </dialog>
  </div>`;
}

export function mount(root) {
  const dialog = $('.lightbox', root);
  if (!dialog) return;
  const list = items();
  let index = 0;
  const show = (i) => {
    if (!list.length) return;
    index = (i + list.length) % list.length;
    const e = list[index];
    const img = $('img', dialog);
    img.src = safeImage(e.image);
    img.alt = label(e);
    $('figcaption', dialog).innerHTML = caption(e, list.length - index);
    $('.lightbox__pos', dialog).textContent = `${index + 1} / ${list.length}`;
  };
  async function share() {
    const e = list[index];
    const url = `${location.origin}/exposition#burger-${e.id}`;
    const data = { title: `${label(e)} · ${state.content.restaurantName}`, text: `${label(e)}, un burger de la semaine du ${state.content.restaurantName}`, url };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(url); toast('Lien copié : collez-le où vous voulez.'); }
    } catch (err) {
      if (err?.name !== 'AbortError') toast('Partage impossible sur cet appareil.', 'error');
    }
  }
  root.addEventListener('click', (event) => {
    const open = event.target.closest('[data-open]');
    if (open) { show(Number(open.dataset.open)); dialog.showModal(); return; }
    const action = event.target.closest('[data-lightbox]')?.dataset.lightbox;
    if (action === 'close') dialog.close();
    if (action === 'prev') show(index - 1);
    if (action === 'next') show(index + 1);
    if (action === 'share') share();
    if (event.target === dialog) dialog.close(); // clic sur le fond
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });
  let startX = null;
  dialog.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  dialog.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
    startX = null;
  });
  // Lien partagé : ouvre directement le burger visé.
  const target = location.hash.match(/^#burger-([\w-]+)$/);
  if (target) {
    const i = list.findIndex((e) => e.id === target[1]);
    if (i >= 0) { show(i); requestAnimationFrame(() => dialog.showModal()); }
  }
}
