// Éditeur d'un burger de la planche (administration) : photo → détourage automatique → retouches → infos.
// Le détourage est fait par le serveur ; la gomme et « Restaurer » permettent de corriger à la main.
// Un burger déjà enregistré s'ouvre directement sur ses infos (nom, prix, ingrédients…).

import { esc, icon, money, toast, busy, safeImage } from './util.js';
import { api } from './api.js';

const SEND_MAX = 1600;   // côté le plus long envoyé au détourage
const EDIT_MAX = 1200;   // côté le plus long pendant les retouches
const OUT_MAX = 1000;    // image finale enregistrée
const UNDO_MAX = 15;
const MAX_BOARD = 6;
const LABELS = ['Burger de la semaine', 'Nouveauté', 'Le classique', 'Édition limitée', 'Le préféré des clients'];

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// « 11,50 € », « 11.5 », « 11 » → centimes ; vide → null.
export function parsePrice(value) {
  const raw = String(value || '').replace(/[€\s]/g, '').replace(',', '.');
  if (!raw) return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(raw)) return NaN;
  return Math.round(Number(raw) * 100);
}
const priceInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));

// Photo choisie → image redressée, réduite, sans métadonnées.
async function prepare(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('Cette photo ne peut pas être ouverte. Essayez une photo JPEG ou PNG.'); }
  const scale = Math.min(1, SEND_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = canvasOf(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  // Image déjà détourée (fond transparent) : pas besoin du détourage automatique.
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 200) clear++;
  const transparent = clear / (data.length / (4 * 7)) > 0.08;
  const blob = transparent ? await toBlob(canvas, 'image/png') : await toBlob(canvas, 'image/jpeg', 0.9);
  return { canvas, blob, transparent };
}

async function imageFromBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  return bitmap;
}

// Ne garde que les grandes parties du burger : les petites miettes isolées du détourage disparaissent.
// Le détourage laisse le burger presque opaque (250-254) et un voile très léger autour : on tranche net.
function cleanIslands(mask) {
  const { width: w, height: h } = mask;
  const ctx = mask.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h);
  const a = img.data;
  const labels = new Int32Array(w * h);
  const sizes = [0];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (labels[start] || a[start * 4 + 3] < 96) continue;
    const id = sizes.length;
    let top = 0;
    let size = 0;
    stack[top++] = start;
    labels[start] = id;
    while (top) {
      const p = stack[--top];
      size++;
      const x = p % w;
      const neighbours = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const q of neighbours) {
        if (q < 0 || q >= w * h || labels[q] || a[q * 4 + 3] < 96) continue;
        labels[q] = id;
        stack[top++] = q;
      }
    }
    sizes.push(size);
  }
  const biggest = Math.max(0, ...sizes);
  if (!biggest) return;
  for (let p = 0; p < w * h; p++) {
    const id = labels[p];
    const i = p * 4 + 3;
    if (id && sizes[id] < biggest * 0.12) a[i] = 0;
    else if (a[i] >= 240) a[i] = 255;
    else if (a[i] < 10) a[i] = 0;
  }
  ctx.putImageData(img, 0, 0);
}

function dialogShell(title, body) {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog beditor';
  dialog.innerHTML = `<div class="beditor__top"><h2>${esc(title)}</h2><button type="button" class="beditor__close" data-close aria-label="Fermer">${icon('close', 20)}</button></div>${body}`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  return dialog;
}

function infoFields(b = {}, products = []) {
  const tags = [...(b.tags || []), '', '', ''].slice(0, 3);
  const burgers = products.filter((p) => p.category === 'BURGER');
  const others = products.filter((p) => p.category !== 'BURGER');
  const option = (p) => `<option value="${esc(p.id)}" ${b.productId === p.id ? 'selected' : ''}>${esc(p.name)} · ${money(p.priceCents)}</option>`;
  return `<div class="form-grid beditor__fields">
    <label class="field"><span>Nom du burger</span><input name="name" required maxlength="60" value="${esc(b.name || '')}" placeholder="Ex. Le Groblochon" autocomplete="off"></label>
    <label class="field"><span>Petit titre au-dessus</span><input name="label" maxlength="40" list="beditor-labels" value="${esc(b.label || 'Burger de la semaine')}"></label>
    <label class="field form-grid__wide"><span>Description <small>(220 caractères)</small></span><textarea name="description" maxlength="220" rows="2" placeholder="Ex. Crème poivrée, reblochon, poitrine… Viande au choix.">${esc(b.description || '')}</textarea></label>
    <fieldset class="field form-grid__wide"><legend>Ingrédients phares <small>(3 au plus, affichés en pastilles)</small></legend>
      <div class="beditor__tags">${tags.map((t, i) => `<input name="tag${i}" maxlength="32" value="${esc(t)}" placeholder="${['Ex. Reblochon', 'Ex. Poitrine', 'Ex. Oignons'][i]}" aria-label="Ingrédient ${i + 1}">`).join('')}</div>
    </fieldset>
    <label class="field"><span>Prix <small>(facultatif)</small></span><input name="price" inputmode="decimal" maxlength="8" value="${esc(priceInput(b.priceCents))}" placeholder="Ex. 11,50"></label>
    <label class="field"><span>Produit de la carte <small>(bouton « Je le commande »)</small></span>
      <select class="select" name="productId"><option value="">Aucun</option>
        ${burgers.length ? `<optgroup label="Burgers & plats">${burgers.map(option).join('')}</optgroup>` : ''}
        ${others.length ? `<optgroup label="Autres">${others.map(option).join('')}</optgroup>` : ''}
      </select></label>
    <datalist id="beditor-labels">${LABELS.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
  </div>`;
}

function readInfo(form) {
  const f = form.elements;
  const price = parsePrice(f.price.value);
  if (Number.isNaN(price)) throw new Error('Prix invalide : écrivez par exemple 11,50.');
  return {
    name: f.name.value.trim(),
    label: f.label.value.trim() || 'Burger de la semaine',
    description: f.description.value.trim(),
    tags: [f.tag0.value, f.tag1.value, f.tag2.value].map((t) => t.trim()).filter(Boolean),
    priceCents: price,
    productId: f.productId.value || null,
  };
}

/**
 * Modifier les infos d'un burger de la galerie.
 */
export function editBurgerInfo(burger, { products = [], onSaved } = {}) {
  const dialog = dialogShell(`Modifier « ${burger.name} »`, `<form class="beditor__info beditor__info--solo" novalidate>
      <div class="beditor__preview"><div class="beditor__plate"><img src="${esc(safeImage(burger.image))}" alt=""></div></div>
      <div>${infoFields(burger, products)}
        <p class="tiny">Pour changer la photo, créez un nouveau burger : l’ancien reste dans la galerie.</p>
        <div class="dialog__actions"><button type="button" class="btn btn--ghost" data-close-form>Annuler</button><button class="btn btn--ink">Enregistrer</button></div>
      </div>
    </form>`);
  const form = dialog.querySelector('form');
  form.querySelector('[data-close-form]').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      const body = readInfo(form);
      await busy(form.querySelector('.btn--ink'), () => api(`/api/admin/burgers/${burger.id}`, { method: 'PATCH', body }));
      toast(`${body.name} : modifications enregistrées.`);
      dialog.close();
      onSaved?.();
    } catch (e) { toast(e.message, 'error'); }
  });
  dialog.showModal();
  form.elements.name.focus();
}

/**
 * Nouveau burger : photo, détourage, retouches, infos, puis « Poser sur la planche » ou « Garder dans la galerie ».
 */
export function newBurger({ products = [], boardCount = 0, onSaved, file = null } = {}) {
  const full = boardCount >= MAX_BOARD;
  const dialog = dialogShell('Nouveau burger', `
    <ol class="beditor__steps" aria-label="Étapes"><li data-dot="photo" aria-current="step"><b>1</b>Photo</li><li data-dot="cut"><b>2</b>Détourage</li><li data-dot="info"><b>3</b>Infos</li></ol>
    <section class="beditor__step" data-step="photo">
      <label class="beditor__drop" data-drop>
        <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" data-file>
        <span class="beditor__drop-icon">${icon('image', 30)}</span>
        <strong>Choisir la photo du burger</strong>
        <span>ou glissez-la ici</span>
      </label>
      <ul class="beditor__tips"><li>Burger entier, vu de côté, bien éclairé</li><li>Le fond est retiré automatiquement</li><li>Une image déjà détourée (PNG transparent) marche aussi</li></ul>
    </section>
    <section class="beditor__step" data-step="cut" hidden>
      <div class="beditor__stage" data-stage data-bg="wood">
        <canvas class="beditor__canvas" data-view></canvas>
        <span class="beditor__brush" data-brush hidden></span>
        <div class="beditor__wait" data-wait hidden><span class="spinner" aria-hidden="true"></span><strong data-wait-text>Détourage en cours…</strong><small>Quelques secondes</small></div>
      </div>
      <div class="beditor__tools">
        <div class="segmented" role="group" aria-label="Outil">
          <button type="button" data-tool="erase" aria-pressed="true">${icon('close', 16)}Gomme</button>
          <button type="button" data-tool="restore" aria-pressed="false">${icon('repeat', 16)}Restaurer</button>
        </div>
        <label class="beditor__size"><span>Taille</span><input type="range" min="6" max="120" value="36" data-size aria-label="Taille du pinceau"></label>
        <button type="button" class="btn btn--sm btn--ghost" data-undo disabled>${icon('left', 16)}Annuler</button>
        <button type="button" class="btn btn--sm btn--ghost" data-reset disabled>${icon('repeat', 16)}Recommencer</button>
        <div class="segmented beditor__bg" role="group" aria-label="Fond de l’aperçu">
          <button type="button" data-bg-choice="wood" aria-pressed="true">Planche</button>
          <button type="button" data-bg-choice="checker" aria-pressed="false">Damier</button>
        </div>
      </div>
      <p class="tiny" data-cut-help>Passez la gomme sur ce qui dépasse (assiette, main, morceau de fond). « Restaurer » fait revenir la photo d’origine.</p>
      <div class="dialog__actions beditor__bar"><button type="button" class="btn btn--ghost" data-back-photo>Autre photo</button><button type="button" class="btn btn--ink" data-to-info disabled>Continuer${icon('arrow', 18)}</button></div>
    </section>
    <form class="beditor__step beditor__info" data-step="info" hidden novalidate>
      <div class="beditor__preview"><div class="beditor__plate"><img alt="" data-final></div></div>
      <div>${infoFields({}, products)}
        ${full ? `<p class="beditor__full">${icon('lock', 16)}La planche est pleine (${MAX_BOARD} burgers). Un « Burger de la semaine » s’y pose quand même en n°1 : le plus ancien burger de la semaine de la planche retourne dans la galerie.</p>` : ''}
        <div class="dialog__actions beditor__bar">
          <button type="button" class="btn btn--ghost" data-back-cut>Retoucher</button>
          <button type="submit" class="btn ${full ? 'btn--ink' : 'btn--ghost'}" data-save="gallery">Garder dans la galerie</button>
          <button type="submit" class="btn btn--gold" data-save="board">Poser sur la planche</button>
        </div>
      </div>
    </form>`);

  const q = (sel) => dialog.querySelector(sel);
  const view = q('[data-view]');
  const stage = q('[data-stage]');
  const brushEl = q('[data-brush]');
  const st = { base: null, mask: null, tmp: null, initial: null, undo: [], tool: 'erase', size: 36, drawing: null, raf: 0, ready: false, final: null };

  function show(step) {
    for (const s of dialog.querySelectorAll('[data-step]')) s.hidden = s.dataset.step !== step;
    for (const d of dialog.querySelectorAll('[data-dot]')) {
      const order = ['photo', 'cut', 'info'];
      d.toggleAttribute('aria-current', d.dataset.dot === step);
      d.classList.toggle('is-done', order.indexOf(d.dataset.dot) < order.indexOf(step));
    }
  }
  function wait(text) {
    q('[data-wait]').hidden = !text;
    if (text) q('[data-wait-text]').textContent = text;
  }

  // --- Dessin ---
  function compose() {
    st.raf = 0;
    if (!st.base) return;
    const { width: w, height: h } = st.base;
    const ctx = view.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (st.tool === 'restore') { ctx.globalAlpha = 0.28; ctx.drawImage(st.base, 0, 0); ctx.globalAlpha = 1; }
    const t = st.tmp.getContext('2d');
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, w, h);
    t.drawImage(st.base, 0, 0);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(st.mask, 0, 0);
    t.globalCompositeOperation = 'source-over';
    ctx.drawImage(st.tmp, 0, 0);
  }
  const redraw = () => { if (!st.raf) st.raf = requestAnimationFrame(compose); };
  function updateButtons() {
    q('[data-undo]').disabled = !st.undo.length;
    q('[data-reset]').disabled = !st.undo.length;
    q('[data-to-info]').disabled = !st.ready;
  }
  function pushUndo() {
    st.undo.push(st.mask.getContext('2d').getImageData(0, 0, st.mask.width, st.mask.height));
    if (st.undo.length > UNDO_MAX) st.undo.shift();
    updateButtons();
  }
  const toWork = (e) => {
    const r = view.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * view.width) / r.width, y: ((e.clientY - r.top) * view.height) / r.height, scale: view.width / r.width };
  };
  function strokeTo(p) {
    const ctx = st.mask.getContext('2d');
    ctx.globalCompositeOperation = st.tool === 'erase' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = st.size * p.scale;
    const from = st.drawing.last;
    if (from.x === p.x && from.y === p.y) { ctx.beginPath(); ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
    st.drawing.last = p;
    redraw();
  }
  function moveBrush(e) {
    const r = stage.getBoundingClientRect();
    brushEl.hidden = !st.ready;
    brushEl.style.width = brushEl.style.height = `${st.size}px`;
    brushEl.style.transform = `translate(${e.clientX - r.left - st.size / 2}px, ${e.clientY - r.top - st.size / 2}px)`;
  }
  view.addEventListener('pointerdown', (e) => {
    if (!st.ready || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    view.setPointerCapture(e.pointerId);
    pushUndo();
    const p = toWork(e);
    st.drawing = { id: e.pointerId, last: p };
    strokeTo(p);
  });
  view.addEventListener('pointermove', (e) => {
    moveBrush(e);
    if (st.drawing?.id === e.pointerId) strokeTo(toWork(e));
  });
  const endStroke = (e) => { if (st.drawing?.id === e.pointerId) st.drawing = null; };
  view.addEventListener('pointerup', endStroke);
  view.addEventListener('pointercancel', endStroke);
  view.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') brushEl.hidden = true; });

  dialog.addEventListener('click', (e) => {
    const t = e.target;
    const tool = t.closest('[data-tool]');
    if (tool) {
      st.tool = tool.dataset.tool;
      for (const b of dialog.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b === tool));
      stage.dataset.tool = st.tool;
      redraw();
      return;
    }
    const bg = t.closest('[data-bg-choice]');
    if (bg) {
      stage.dataset.bg = bg.dataset.bgChoice;
      for (const b of dialog.querySelectorAll('[data-bg-choice]')) b.setAttribute('aria-pressed', String(b === bg));
      return;
    }
    if (t.closest('[data-undo]') && st.undo.length) {
      st.mask.getContext('2d').putImageData(st.undo.pop(), 0, 0);
      updateButtons();
      redraw();
      return;
    }
    if (t.closest('[data-reset]') && st.initial) {
      st.mask.getContext('2d').putImageData(st.initial, 0, 0);
      st.undo = [];
      updateButtons();
      redraw();
      return;
    }
    if (t.closest('[data-back-photo]')) { show('photo'); return; }
    if (t.closest('[data-back-cut]')) { show('cut'); return; }
    if (t.closest('[data-to-info]')) { toInfo(); }
  });
  q('[data-size]').addEventListener('input', (e) => { st.size = Number(e.target.value); });

  // --- Photo choisie : préparation, détourage par le serveur, nettoyage ---
  async function start(fileChosen) {
    if (!fileChosen) return;
    if (!/^image\/(png|jpeg|webp)$/.test(fileChosen.type)) { toast('Formats acceptés : JPEG, PNG ou WebP.', 'error'); return; }
    show('cut');
    st.ready = false;
    st.undo = [];
    updateButtons();
    wait('Préparation de la photo…');
    q('[data-cut-help]').textContent = 'Passez la gomme sur ce qui dépasse (assiette, main, morceau de fond). « Restaurer » fait revenir la photo d’origine.';
    try {
      const prepared = await prepare(fileChosen);
      const scale = Math.min(1, EDIT_MAX / Math.max(prepared.canvas.width, prepared.canvas.height));
      const w = Math.round(prepared.canvas.width * scale);
      const h = Math.round(prepared.canvas.height * scale);
      st.base = canvasOf(w, h);
      st.base.getContext('2d').drawImage(prepared.canvas, 0, 0, w, h);
      st.mask = canvasOf(w, h);
      st.tmp = canvasOf(w, h);
      view.width = w;
      view.height = h;
      let cutout = null;
      if (prepared.transparent) {
        cutout = prepared.canvas;
      } else {
        wait('Détourage en cours…');
        try {
          const form = new FormData();
          form.set('image', new File([prepared.blob], 'photo.jpg', { type: 'image/jpeg' }));
          const res = await fetch('/api/admin/burgers/cutout', { method: 'POST', body: form, credentials: 'same-origin' });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Le détourage automatique n’a pas fonctionné.');
          cutout = await imageFromBlob(await res.blob());
        } catch (err) {
          toast(err.message, 'error');
          q('[data-cut-help]').textContent = 'Détourage automatique indisponible : effacez le fond à la gomme (grande taille pour aller vite, petite pour les bords).';
        }
      }
      const m = st.mask.getContext('2d');
      if (cutout) {
        m.drawImage(cutout, 0, 0, w, h);
        cleanIslands(st.mask);
      } else {
        m.fillStyle = '#000';
        m.fillRect(0, 0, w, h);
      }
      cutout?.close?.();
      st.initial = m.getImageData(0, 0, w, h);
      st.ready = true;
      updateButtons();
      compose();
    } catch (err) {
      toast(err.message, 'error');
      show('photo');
    } finally {
      wait('');
    }
  }

  // --- Image finale : recadrée au plus près, 1000 px au plus ---
  async function exportImage() {
    const { width: w, height: h } = st.mask;
    const a = st.mask.getContext('2d').getImageData(0, 0, w, h).data;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (a[(y * w + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) throw new Error('Le burger est entièrement effacé : utilisez « Recommencer ».');
    const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.02);
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    compose();
    const t = st.tmp; // burger détouré, en taille de travail
    let scale = Math.min(1, OUT_MAX / Math.max(cw, ch));
    for (let attempt = 0; attempt < 3; attempt++) {
      const out = canvasOf(Math.round(cw * scale), Math.round(ch * scale));
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(t, minX, minY, cw, ch, 0, 0, out.width, out.height);
      let blob = await toBlob(out, 'image/webp', 0.9);
      if (!blob || blob.type !== 'image/webp') blob = await toBlob(out, 'image/png');
      if (blob && blob.size <= 3.8 * 1024 * 1024) return { blob, width: out.width, height: out.height };
      scale *= 0.75;
    }
    throw new Error('Image trop lourde : recadrez davantage.');
  }

  async function toInfo() {
    try {
      st.final = await exportImage();
      q('[data-final]').src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Aperçu impossible.'));
        reader.readAsDataURL(st.final.blob);
      });
      show('info');
      q('[data-step="info"]').elements.name.focus();
    } catch (err) { toast(err.message, 'error'); }
  }

  const infoForm = q('[data-step="info"]');
  infoForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!infoForm.reportValidity()) return;
    const toBoard = event.submitter?.dataset.save === 'board';
    try {
      const info = readInfo(infoForm);
      const form = new FormData();
      const ext = st.final.blob.type === 'image/webp' ? 'webp' : 'png';
      form.set('image', new File([st.final.blob], `burger.${ext}`, { type: st.final.blob.type }));
      for (const [k, v] of Object.entries({ ...info, tags: JSON.stringify(info.tags), priceCents: info.priceCents ?? '', productId: info.productId || '' })) form.set(k, String(v));
      form.set('width', String(st.final.width));
      form.set('height', String(st.final.height));
      form.set('onBoard', toBoard ? 'true' : 'false');
      const res = await busy(event.submitter, () => api('/api/admin/burgers', { method: 'POST', body: form }));
      const weekly = /semaine/i.test(info.label || 'Burger de la semaine');
      toast(!toBoard ? `${info.name} est rangé dans la galerie.`
        : weekly ? `${info.name} est le nouveau burger de la semaine (n°1 de la planche).${res?.exhibited ? ` ${res.exhibited} rejoint l’Exposition.` : ''}`
          : `${info.name} est posé sur la planche.`);
      dialog.close();
      onSaved?.();
    } catch (err) { toast(err.message, 'error'); }
  });

  // --- Choix de la photo (bouton ou glisser-déposer) ---
  const drop = q('[data-drop]');
  q('[data-file]').addEventListener('change', (e) => { start(e.target.files[0]); e.target.value = ''; });
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); start(e.dataTransfer.files[0]); });

  dialog.showModal();
  if (file) start(file);
  return dialog;
}
