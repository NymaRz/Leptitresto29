// La planche des burgers : le haut de l'accueil.
// Une planche à découper ronde (photo d'une vraie planche en chêne huilé), vue de biais, tourne sur elle-même.
// Les burgers détourés y restent tous debout (6 au plus) : celui de devant est mis en avant, en grand ; les autres
// attendent derrière, plus petits et un peu dans l'ombre, sans jamais se toucher. Glisser, flèches, boutons ou
// clic sur un burger : la planche tourne dans le sens horaire, le suivant arrive de la droite.
// Les burgers sont choisis et détourés dans l'administration (onglet « La planche »).

import { esc, icon, safeImage } from './util.js';
import { BUN_RATIO } from './burger-frame.js';

export const MAX_BOARD = 6;
const DURATION = 760; // un tour d'un burger à l'autre (ms)
const DRAG_DEG_PER_PX = 0.15;
const DRAG_THRESHOLD = 45;
const FLICK_VELOCITY = 0.3;
const HINT_KEY = 'planche-tournee';
const AUTOPLAY_DELAY = 7000;
const TILTS = [-2, 2, -1, 2, -2, 1];
// Main qui glisse (icône « pointer » de Lucide, licence ISC).
const HAND = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 14a8 8 0 0 1-8 8"/><path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1"/><path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10"/><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>';
// Lumières floues de la salle : position (%), taille (vmin), couleur, opacité, profondeur (parallaxe).
const BOKEH = [
  [6, 8, 22, '232,189,74', .16, .8], [18, 64, 14, '255,170,90', .11, .5], [30, 18, 9, '255,214,150', .15, .3],
  [44, 4, 16, '232,189,74', .09, .6], [58, 12, 26, '255,150,70', .08, .9], [82, 6, 12, '255,214,150', .13, .4],
  [70, 30, 8, '255,190,110', .12, .25], [12, 34, 7, '255,214,150', .16, .2],
];

let hintPlayed = false;
let introPlayed = false; // l'entrée animée n'est jouée qu'une fois par visite

const mod = (n, m) => ((n % m) + m) % m;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// « Le Burger d’Ambert » → petit début en italique « le burger d’ » + grand mot « Ambert ».
export function splitName(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { pre: '', main: '' };
  let main = words.pop();
  let pre = words.join(' ');
  const elided = main.match(/^([dlDL]['’])(.+)$/);
  if (elided) { pre = `${pre ? pre + ' ' : ''}${elided[1].replace("'", '’')}`; main = elided[2]; }
  return { pre: pre.toLocaleLowerCase('fr'), main };
}

// Burger de la semaine : seul le premier de la planche portant cette étiquette est servi cette semaine.
// Les autres burgers « de la semaine » sont ceux des semaines passées : ils restent sur la planche, sans prix.
export const isWeeklyLabel = (label) => /semaine/i.test(label || 'Burger de la semaine');
export function isPastWeekly(b, list) {
  if (!isWeeklyLabel(b?.label)) return false;
  const current = list.find((x) => safeImage(x.image) && isWeeklyLabel(x.label));
  return Boolean(current) && current.id !== b.id;
}
const labelOf = (b, list) => (isPastWeekly(b, list) ? 'Ancien burger de la semaine' : b.label || 'Burger de la semaine');

// Disposition selon le nombre de burgers, en largeurs du burger mis en avant (W) : rayon de l'anneau où ils sont
// posés, rayon de la planche, largeur de l'ensemble, hauteur au-dessus et au-dessous du centre (planche comprise),
// et jusqu'au pied du burger de devant (sur téléphone, le bord de la planche passe sous les flèches). La hauteur
// au-dessus tient compte du burger qui passe au fond pendant la rotation : il ne touche jamais le texte. Valeurs tirées d'une
// simulation sur les silhouettes réelles (vue de biais 0,62 ; voisins 0,62, plus loin 0,5, au fond 0,44) : au
// repos, deux burgers restent toujours écartés d'au moins 5 % de W ; en tournant, ils ne se croisent pas.
const LAYOUT = {
  1: { r: 0, rb: 0.66, span: 1.32, top: 0.78, bottom: 0.47, front: 0.05 },
  2: { r: 0.7, rb: 0.96, span: 1.92, top: 0.93, bottom: 0.65, front: 0.49 },
  3: { r: 0.74, rb: 1, span: 2, top: 0.95, bottom: 0.68, front: 0.51 },
  4: { r: 0.8, rb: 1.06, span: 2.2, top: 0.9, bottom: 0.72, front: 0.55 },
  5: { r: 0.86, rb: 1.12, span: 2.24, top: 0.93, bottom: 0.75, front: 0.58 },
  6: { r: 0.92, rb: 1.18, span: 2.36, top: 0.93, bottom: 0.79, front: 0.62 },
};
// Place d'un burger par rapport à celui mis en avant : devant, voisin, plus loin, au fond (sans classe).
const depthClass = (rel, n) => [' is-active', ' is-near', ' is-far'][Math.min(rel, n - rel)] || '';
const layoutStyle = (n) => {
  const l = LAYOUT[Math.min(MAX_BOARD, Math.max(1, n))];
  return `--r:${l.r};--rb:${l.rb};--span:${l.span};--top:${l.top};--bottom:${l.bottom};--front:${l.front}`;
};

function titleHtml(b) {
  const { pre, main } = splitName(b.name);
  const fit = Math.min(1, 9 / Math.max(1, [...main].length));
  return `<span class="sr-only">${esc(b.name)}</span><span aria-hidden="true">${pre ? `<span class="planche__pre">${esc(pre)}</span>` : ''}<span class="planche__main" style="--fit:${fit.toFixed(3)}">${[...main].map((c) => `<span class="char">${esc(c)}</span>`).join('')}</span></span>`;
}

function tagsHtml(b) {
  return (b.tags || []).slice(0, 3).map((t) => `<li>${esc(t)}</li>`).join('');
}

/**
 * Code HTML de la planche. `actions(burger)` renvoie les boutons sous le texte (commande, réservation).
 */
export function plancheHtml(burgers, { actions, admin = false, heading = '' }) {
  const list = burgers.filter((b) => safeImage(b.image)).slice(0, MAX_BOARD);
  const n = list.length;
  const step = 360 / Math.max(1, n);
  const b0 = list[0];
  const intro = !introPlayed && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  return `<section class="planche${intro ? ' is-intro' : ''}${n > 1 ? ' is-multi' : ''}" id="top" data-planche aria-roledescription="carrousel" aria-label="Nos burgers du moment" style="${layoutStyle(n)}">
    ${heading ? `<h1 class="sr-only">${esc(heading)}</h1>` : ''}
    <div class="planche__bokeh" aria-hidden="true">${BOKEH.map(([x, y, s, c, o, d]) => `<span data-depth="${d}" style="--x:${x}%;--y:${y}%;--s:${s}vmin;--c:${c};--o:${o}"></span>`).join('')}</div>
    <div class="planche__copy" data-copy aria-live="polite">
      <p class="planche__label" data-part="label">${esc(labelOf(b0, list))}</p>
      <h2 class="planche__title" data-part="title">${titleHtml(b0)}</h2>
      <p class="planche__desc" data-part="desc"${b0.description ? '' : ' hidden'}>${esc(b0.description || '')}</p>
      <ul class="planche__tags" data-part="tags" aria-label="Ingrédients phares"${b0.tags?.length ? '' : ' hidden'}>${tagsHtml(b0)}</ul>
      <div class="planche__actions" data-part="actions">${actions(b0)}</div>
    </div>
    <div class="planche__stage">
      <div class="planche__wheel" aria-hidden="true"><div class="planche__disc">
        <div class="planche__base"></div>
        <div class="planche__wood" data-rotor><img src="/photos/planche.webp" srcset="/photos/planche-800.webp 800w, /photos/planche.webp 1400w" sizes="(max-aspect-ratio: 4/5) 110vw, min(60vw, 1200px)" width="1400" height="1400" alt="" draggable="false" fetchpriority="high" decoding="async"></div>
        <div class="planche__light"></div>
        <div class="planche__slots" data-rotor>
          ${list.map((b, i) => `<div class="planche__slot" style="--i:${i};--step:${step}deg">
            <div class="pburger${depthClass(i, n)}" data-burger="${i}" style="--tilt:${TILTS[i % TILTS.length]}deg">
              <div class="pburger__inner"><img class="pburger__photo" src="${esc(safeImage(b.image))}" alt="" draggable="false" decoding="async"${i === 0 ? ' fetchpriority="high"' : ''}></div>
            </div>
          </div>`).join('')}
        </div>
      </div></div>
      ${n > 1 ? `<div class="planche__controls" data-controls>
        <button type="button" class="planche__nav planche__nav--prev" data-planche-nav="-1" aria-label="Burger précédent">${icon('left', 18)}</button>
        <p class="planche__counter" aria-hidden="true"><span class="planche__now" data-planche-count><span class="roll">01</span></span><span class="planche__total">&nbsp;/&nbsp;${String(n).padStart(2, '0')}</span></p>
        <button type="button" class="planche__nav planche__nav--next" data-planche-nav="1" aria-label="Burger suivant">${icon('right', 18)}</button>
        <p class="planche__hint"><span class="mouse">Glissez ou cliquez un burger</span><span class="touch">Glissez pour tourner la planche</span></p>
      </div>` : ''}
    </div>
    ${admin ? `<a class="planche__edit" href="/admin/planche">${icon('edit', 16)}Modifier la planche</a>` : ''}
  </section>`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img.naturalWidth > 0 ? img : null));
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * « Cuisson » d'un burger : ombre de contact sur le bois (version nette) ou version en retrait, floue et
 * assombrie. Pendant la rotation, seules la position et l'opacité changent : l'animation reste fluide.
 */
function bake(img, W, kind) {
  const H = Math.round(W * 0.825);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * 1.3);
  canvas.height = Math.round(H * 1.36);
  canvas.className = `pburger__img pburger__img--${kind}`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const fit = Math.min(W / img.naturalWidth, H / img.naturalHeight);
  const dw = img.naturalWidth * fit;
  const dh = img.naturalHeight * fit;
  const dx = W * 0.15 + (W - dw) / 2;
  const dy = H * 0.06 + (H - dh); // posé : le bas du burger touche la planche
  const cx = dx + dw / 2;
  const base = dy + dh * 0.985;
  const blob = (rx, ry, stops, ox = 0, oy = 0) => {
    ctx.save();
    ctx.translate(cx + ox, base + oy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  // Lumière venant d'en haut à gauche : ombre portée douce décalée, occlusion large, contact serré sous le pain.
  // Les ombres suivent la largeur du pain (cadrage commun : BUN_RATIO de la largeur de l'image).
  const bw = dw * BUN_RATIO;
  blob(bw * 0.72, bw * 0.18, [[0, 'rgba(12,6,2,.55)'], [0.45, 'rgba(12,6,2,.28)'], [1, 'rgba(12,6,2,0)']], bw * 0.072, bw * 0.042);
  blob(bw * 0.65, bw * 0.084, [[0, 'rgba(8,4,1,.62)'], [0.6, 'rgba(8,4,1,.3)'], [1, 'rgba(8,4,1,0)']]);
  blob(bw * 0.54, bw * 0.041, [[0, 'rgba(0,0,0,.9)'], [0.7, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']], 0, -bw * 0.0036);
  let source = img;
  if (kind === 'dim') {
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(dw / 2.4));
    small.height = Math.max(1, Math.round(dh / 2.4));
    small.getContext('2d').drawImage(img, 0, 0, small.width, small.height);
    source = small;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, dx, dy, dw, dh);
  if (kind === 'dim') {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(10,6,3,.36)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/**
 * Anime la planche rendue par plancheHtml. Renvoie la fonction qui la démonte.
 */
export function mountPlanche(section, { burgers, actions }) {
  if (!section) return () => {};
  const list = burgers.filter((b) => safeImage(b.image)).slice(0, MAX_BOARD);
  const N = list.length;
  const STEP = 360 / Math.max(1, N);
  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceQuery.matches;
  const st = { index: 0, rotation: 0, busy: false, drag: null, timer: 0, swap: 0, stopped: false, visible: true, hover: false, alive: true };
  const ac = new AbortController();
  const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { ...opts, signal: ac.signal });
  const $ = (sel) => section.querySelector(sel);
  const rotors = [...section.querySelectorAll('[data-rotor]')];
  const els = [...section.querySelectorAll('[data-burger]')];
  const part = (name) => $(`[data-part="${name}"]`);
  const copyParts = ['label', 'title', 'desc', 'tags', 'actions'].map(part);
  const controls = $('[data-controls]');
  const countEl = $('[data-planche-count]');
  const wheel = $('.planche__wheel');
  const bokeh = [...section.querySelectorAll('.planche__bokeh span')];
  let anims = [];
  const images = [];

  // --- États ---
  const setDuration = (ms) => section.style.setProperty('--dur', `${Math.max(1, Math.round(ms))}ms`);
  function applyRotation(deg) {
    for (const r of rotors) r.style.transform = `rotate(${deg}deg)`;
    for (const el of els) el.style.setProperty('--counter', `${-deg}deg`);
  }
  function applyStates() {
    els.forEach((el, i) => {
      const depth = depthClass(mod(i - st.index, N), N).trim();
      for (const c of ['is-active', 'is-near', 'is-far']) el.classList.toggle(c, c === depth);
    });
  }
  function afterTransition(el, ms) {
    return new Promise((resolve) => {
      let done = false;
      const end = (e) => {
        if (done || (e && (e.target !== el || e.propertyName !== 'transform'))) return;
        done = true;
        el.removeEventListener('transitionend', end);
        clearTimeout(timer);
        resolve();
      };
      el.addEventListener('transitionend', end);
      const timer = setTimeout(() => end(), ms + 120);
    });
  }

  // --- Texte ---
  function fillCopy(get, b) {
    get('label').textContent = labelOf(b, list);
    get('title').innerHTML = titleHtml(b);
    get('desc').textContent = b.description || '';
    get('desc').hidden = !b.description;
    get('tags').innerHTML = tagsHtml(b);
    get('tags').hidden = !b.tags?.length;
    get('actions').innerHTML = actions(b);
  }
  const renderText = () => fillCopy(part, list[st.index]);
  // Écran en hauteur : le texte garde la hauteur du plus long des burgers, pour que la planche, posée dessous,
  // ne change pas de taille d'un burger à l'autre. Sur ordinateur, le texte est à côté : rien à réserver.
  const copy = $('[data-copy]');
  function reserveCopy() {
    copy.style.minHeight = '';
    if (N < 2 || getComputedStyle(copy).position === 'absolute') return;
    const probe = copy.cloneNode(true);
    probe.removeAttribute('data-copy');
    probe.removeAttribute('aria-live');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = `position:absolute;left:0;top:0;width:${copy.offsetWidth}px;min-height:0;visibility:hidden;pointer-events:none`;
    section.append(probe);
    let tallest = 0;
    for (const b of list) {
      fillCopy((name) => probe.querySelector(`[data-part="${name}"]`), b);
      tallest = Math.max(tallest, probe.offsetHeight);
    }
    probe.remove();
    copy.style.minHeight = `${Math.ceil(tallest)}px`;
  }
  const easeOut = 'cubic-bezier(.2,.8,.2,1)';
  function animateIn() {
    if (reduced) return;
    const title = part('title');
    const pre = title.querySelector('.planche__pre');
    const chars = [...title.querySelectorAll('.char')];
    if (pre) anims.push(pre.animate([{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 500, easing: easeOut, fill: 'backwards' }));
    chars.forEach((c, k) => anims.push(c.animate([{ transform: 'translateY(30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 480, delay: 40 + k * 24, easing: easeOut, fill: 'backwards' })));
    const after = Math.min(chars.length * 24, 240);
    copyParts.filter((el) => el !== title).forEach((el, k) => anims.push(el.animate([{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 440, delay: (k === 0 ? 0 : after) + k * 60, easing: easeOut, fill: 'backwards' })));
  }
  function updateText({ intro = false } = {}) {
    clearTimeout(st.swap);
    anims.forEach((a) => a.cancel());
    anims = [];
    if (intro || reduced) { renderText(); animateIn(); return; }
    const outs = [];
    const title = part('title');
    const pre = title.querySelector('.planche__pre');
    if (pre) outs.push(pre.animate([{ opacity: 1 }, { transform: 'translateY(-14px)', opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' }));
    [...title.querySelectorAll('.char')].forEach((c, k) => outs.push(c.animate([{ opacity: 1 }, { transform: 'translateY(-20px)', opacity: 0 }],
      { duration: 240, delay: k * 14, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' })));
    copyParts.filter((el) => el !== title).forEach((el, k) => outs.push(el.animate([{ opacity: 1 }, { transform: 'translateY(-12px)', opacity: 0 }],
      { duration: 200, delay: k * 40, easing: 'ease-in', fill: 'forwards' })));
    anims.push(...outs);
    st.swap = setTimeout(() => {
      outs.forEach((a) => a.cancel());
      anims = [];
      renderText();
      animateIn();
    }, 290);
  }
  function updateCounter(dir = 1) {
    if (!countEl) return;
    const old = countEl.querySelector('.roll:not(.is-out)');
    const el = document.createElement('span');
    el.className = 'roll';
    el.textContent = String(st.index + 1).padStart(2, '0');
    countEl.append(el);
    if (!old) return;
    if (reduced) { old.remove(); return; }
    old.classList.add('is-out');
    const up = dir >= 0 ? -1 : 1;
    const opts = { duration: 450, easing: 'cubic-bezier(.65,0,.35,1)' };
    old.animate([{ transform: 'none' }, { transform: `translateY(${up * 100}%)` }], { ...opts, fill: 'forwards' }).onfinish = () => old.remove();
    el.animate([{ transform: `translateY(${-up * 100}%)` }, { transform: 'none' }], opts);
  }

  // --- Rotation : cumulée, jamais remise à zéro ---
  function goTo(index, direction, options = {}) {
    const target = mod(index, N);
    if (N < 2 || st.busy || st.drag || target === st.index) return false;
    const dir = direction || (mod(target - st.index, N) <= N / 2 ? 1 : -1);
    const steps = dir > 0 ? mod(target - st.index, N) : mod(st.index - target, N);
    endHint();
    st.busy = true;
    st.rotation += dir * steps * STEP; // sens horaire : le suivant arrive de la droite
    st.index = target;
    const ms = reduced ? 1 : options.duration || DURATION * (steps > 1 ? 1.25 : 1);
    setDuration(ms);
    applyRotation(st.rotation);
    applyStates();
    // Le texte change à l'image suivante : la rotation démarre d'abord, sans attendre ce travail.
    requestAnimationFrame(() => { if (st.alive) { updateText(); updateCounter(dir); } });
    afterTransition(rotors[1], ms).then(() => {
      st.busy = false;
      setDuration(DURATION);
      schedule();
    });
    return true;
  }
  const userGo = (index, dir) => { st.stopped = true; stopAutoplay(); rememberTurn(); return goTo(index, dir); };

  // Demandé depuis la carte (« Voir sur la planche ») : la planche s'arrête sur ce burger, le temps que la page remonte.
  on(section, 'planche:show', (e) => {
    const target = list.findIndex((b) => b.id === e.detail?.id);
    if (target < 0) return;
    st.stopped = true;
    stopAutoplay();
    let tries = 0;
    const attempt = () => {
      if (!st.alive || target === st.index) return;
      if (goTo(target) || ++tries > 20) return;
      setTimeout(attempt, 150); // planche en mouvement : on réessaie juste après
    };
    setTimeout(attempt, reduced ? 0 : 350);
  });

  // --- Défilement automatique doux : s'arrête dès que le visiteur touche à la planche ---
  function stopAutoplay() { clearTimeout(st.timer); st.timer = 0; }
  function schedule() {
    stopAutoplay();
    if (N < 2 || st.stopped || reduced || document.hidden || !st.visible || st.hover || section.matches(':focus-within')) return;
    st.timer = setTimeout(() => { if (!goTo(st.index + 1, 1)) schedule(); }, AUTOPLAY_DELAY);
  }

  // --- Coup de pouce discret : une main montre qu'on peut faire tourner la planche ---
  // Une fois par visite, et plus jamais une fois que le visiteur l'a tournée lui-même.
  const hint = { el: null, timers: [], start: 0 };
  function rememberTurn() { try { localStorage.setItem(HINT_KEY, '1'); } catch { /* stockage indisponible */ } }
  function endHint() {
    clearTimeout(hint.start);
    hint.timers.forEach(clearTimeout);
    hint.timers = [];
    const el = hint.el;
    hint.el = null;
    if (!el) return;
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).onfinish = () => el.remove();
    if (!st.busy && !st.drag) { setDuration(DURATION); applyRotation(st.rotation); }
  }
  function showHint() {
    if (hintPlayed || N < 2 || reduced || st.stopped || st.busy || st.drag || !st.visible || !st.alive) return;
    try { if (localStorage.getItem(HINT_KEY)) return; } catch { /* stockage indisponible : on montre quand même */ }
    hintPlayed = true;
    const el = document.createElement('div');
    el.className = 'planche__swipe';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `${HAND}<span class="mouse">Glissez ou cliquez un burger</span><span class="touch">Glissez pour faire tourner</span>`;
    els[st.index].append(el);
    hint.el = el;
    el.animate([{ opacity: 0, transform: 'translate(-50%, 8px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 450, easing: easeOut, fill: 'backwards' });
    el.querySelector('svg').animate([
      { transform: 'translateX(16px) rotate(10deg)', opacity: 0 },
      { transform: 'translateX(16px) rotate(10deg)', opacity: 1, offset: 0.15 },
      { transform: 'translateX(-16px) rotate(-4deg)', opacity: 1, offset: 0.7 },
      { transform: 'translateX(-16px) rotate(-4deg)', opacity: 0 },
    ], { duration: 1500, iterations: 2, delay: 150, easing: 'ease-in-out' });
    const later = (ms, fn) => hint.timers.push(setTimeout(fn, ms));
    // La planche suit la main : elle s'amorce de quelques degrés, puis revient en place.
    for (const t0 of [420, 1920]) {
      later(t0, () => { if (!st.busy && !st.drag) { setDuration(560); applyRotation(st.rotation + 7); } });
      later(t0 + 640, () => { if (!st.busy && !st.drag) { setDuration(700); applyRotation(st.rotation); } });
    }
    later(3500, endHint);
  }
  const queueHint = (ms) => { clearTimeout(hint.start); hint.start = setTimeout(showHint, ms); };

  // --- Cuisson des burgers ---
  let bakedWidth = 0;
  function bakeAll(force = false) {
    const css = els[0]?.offsetWidth || 400;
    const W = Math.round(clamp(css * Math.min(devicePixelRatio || 1, 2), 360, 1000));
    if (!force && bakedWidth && Math.abs(W - bakedWidth) / bakedWidth < 0.25) return;
    bakedWidth = W;
    els.forEach((el, i) => {
      const img = images[i];
      if (!img) return;
      const sharp = bake(img, W, 'sharp');
      const dim = bake(img, Math.round(W * 0.5), 'dim');
      if (sharp && dim) el.querySelector('.pburger__inner').replaceChildren(sharp, dim);
    });
  }

  // --- Ambiance : lumières floues en légère parallaxe (souris seulement) ---
  const px = { tx: 0, ty: 0, x: 0, y: 0, raf: 0 };
  function tick() {
    px.raf = 0;
    px.x += (px.tx - px.x) * 0.08;
    px.y += (px.ty - px.y) * 0.08;
    for (const s of bokeh) {
      const amp = 6 + parseFloat(s.dataset.depth) * 30;
      s.style.transform = `translate3d(${(-px.x * amp).toFixed(2)}px, ${(-px.y * amp).toFixed(2)}px, 0)`;
    }
    if (Math.abs(px.tx - px.x) > 0.001 || Math.abs(px.ty - px.y) > 0.001) startParallax();
  }
  function startParallax() { if (!px.raf && !document.hidden && !reduced && st.alive) px.raf = requestAnimationFrame(tick); }

  // --- Interactions ---
  on(section, 'pointerdown', (e) => {
    endHint();
    if (N < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (st.busy || st.drag || e.target.closest('button, a, input')) return;
    st.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, moved: false, target: e.target, samples: [{ x: e.clientX, t: performance.now() }] };
  });
  on(section, 'pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      const r = section.getBoundingClientRect();
      px.tx = clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1);
      px.ty = clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1);
      startParallax();
    }
    const d = st.drag;
    if (!d || e.pointerId !== d.id) return;
    d.dx = e.clientX - d.x0;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.y0) > Math.abs(d.dx) && Math.abs(e.clientY - d.y0) > 8) { st.drag = null; return; } // défilement vertical
      if (Math.abs(d.dx) < 6) return;
      d.moved = true;
      st.stopped = true;
      rememberTurn();
      stopAutoplay();
      section.classList.add('is-dragging');
      try { section.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    }
    const now = performance.now();
    d.samples.push({ x: e.clientX, t: now });
    while (d.samples.length > 2 && now - d.samples[0].t > 100) d.samples.shift();
    applyRotation(st.rotation - d.dx * DRAG_DEG_PER_PX);
  });
  const release = (e) => {
    const d = st.drag;
    if (!d || e.pointerId !== d.id) return;
    st.drag = null;
    if (!d.moved) {
      const hit = e.type === 'pointerup' && d.target.closest('[data-burger]');
      if (hit) userGo(Number(hit.dataset.burger));
      return;
    }
    const live = st.rotation - d.dx * DRAG_DEG_PER_PX;
    section.classList.remove('is-dragging');
    void section.offsetWidth;
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const v = (last.x - first.x) / Math.max(1, last.t - first.t);
    const flick = Math.abs(v) > FLICK_VELOCITY && Math.sign(v) === Math.sign(d.dx);
    if (e.type === 'pointerup' && (Math.abs(d.dx) > DRAG_THRESHOLD || flick)) {
      const dir = -Math.sign(d.dx); // glisser vers la gauche = burger suivant
      const remaining = Math.abs(st.rotation + dir * STEP - live) / STEP;
      goTo(st.index + dir, dir, { duration: DURATION * clamp(remaining, 0.45, 1.15) });
    } else {
      st.busy = true;
      const ms = reduced ? 1 : DURATION * clamp(Math.abs(live - st.rotation) / STEP, 0.35, 1);
      setDuration(ms);
      applyRotation(st.rotation);
      afterTransition(rotors[1], ms).then(() => { st.busy = false; setDuration(DURATION); });
    }
  };
  on(section, 'pointerup', release);
  on(section, 'pointercancel', release);
  // Au doigt, le navigateur « tient » d'abord le pointeur sur l'image touchée : quand la planche le reprend,
  // l'image signale une perte qui remonte jusqu'ici. Seule une perte de la planche elle-même compte.
  on(section, 'lostpointercapture', (e) => { if (e.target === section && st.drag?.moved && e.pointerId === st.drag.id) release(e); });
  on(section, 'click', (e) => {
    const nav = e.target.closest('[data-planche-nav]');
    if (nav) { const dir = Number(nav.dataset.plancheNav); userGo(st.index + dir, dir); }
  });
  // Balayage horizontal du pavé tactile (le défilement vertical de la page n'est jamais bloqué).
  let lastWheel = 0;
  on(section, 'wheel', (e) => {
    if (N < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 4) return;
    e.preventDefault();
    const now = performance.now();
    const quiet = now - lastWheel > 700;
    lastWheel = now;
    if (quiet) userGo(st.index + Math.sign(e.deltaX), Math.sign(e.deltaX));
  }, { passive: false });
  // Flèches gauche/droite : seulement quand la planche est à l'écran et que rien d'autre n'a le focus.
  on(document, 'keydown', (e) => {
    if (N < 2 || !st.visible || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('dialog[open]')) return;
    if (e.target !== document.body && !section.contains(e.target)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); userGo(st.index + 1, 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); userGo(st.index - 1, -1); }
  });
  on(section, 'pointerenter', (e) => { if (e.pointerType === 'mouse') { st.hover = true; stopAutoplay(); } });
  on(section, 'pointerleave', (e) => { if (e.pointerType === 'mouse') { st.hover = false; px.tx = 0; px.ty = 0; startParallax(); schedule(); } });
  on(section, 'focusin', stopAutoplay);
  on(section, 'focusout', () => setTimeout(schedule, 0));
  on(document, 'visibilitychange', () => (document.hidden ? stopAutoplay() : schedule()));
  on(reduceQuery, 'change', (e) => { reduced = e.matches; if (reduced) stopAutoplay(); });

  const io = new IntersectionObserver(([entry]) => {
    st.visible = entry.isIntersecting && entry.intersectionRatio > 0.35;
    if (st.visible) schedule(); else stopAutoplay();
  }, { threshold: [0, 0.35, 0.6] });
  io.observe(section);
  let resizeTimer = 0;
  let copyWidth = 0;
  const ro = new ResizeObserver(() => {
    if (section.offsetWidth !== copyWidth) { copyWidth = section.offsetWidth; reserveCopy(); }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => bakeAll(), 250);
  });
  ro.observe(section);

  // --- Entrée : la planche arrive en tournant, le premier burger se pose, le texte suit ---
  async function start() {
    const loading = list.map(async (b, i) => { images[i] = await loadImage(safeImage(b.image)); });
    const intro = section.classList.contains('is-intro');
    await Promise.race([Promise.all([loading[0], loadImage(wheel.querySelector('img').currentSrc || '/photos/planche.webp')]), wait(1600)]);
    if (!st.alive) return;
    bakeAll(true);
    Promise.all(loading).then(() => st.alive && bakeAll(true));
    updateCounter(1);
    if (!intro) {
      setDuration(DURATION);
      applyRotation(0);
      applyStates();
      schedule();
      queueHint(1800);
      return;
    }
    introPlayed = true;
    st.busy = true;
    setDuration(1);
    applyRotation(-25);
    void section.offsetWidth;
    section.classList.remove('is-intro');
    copyParts.forEach((el) => { el.style.opacity = '0'; });
    if (controls) controls.style.opacity = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      setDuration(1400);
      applyRotation(0);
      applyStates();
      els[0].querySelector('.pburger__inner').animate(
        [{ transform: 'translateY(-38vh) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 1000, delay: 420, easing: 'cubic-bezier(.34,1.4,.64,1)', fill: 'backwards' });
    }));
    await wait(850);
    copyParts.forEach((el) => { el.style.opacity = ''; });
    updateText({ intro: true });
    await wait(250);
    if (controls) {
      controls.style.opacity = '';
      controls.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: easeOut });
    }
    await wait(700);
    setDuration(DURATION);
    st.busy = false;
    schedule();
    queueHint(900);
  }
  applyStates();
  reserveCopy();
  document.fonts?.ready.then(() => st.alive && reserveCopy());
  start();

  return () => {
    st.alive = false;
    ac.abort();
    io.disconnect();
    ro.disconnect();
    stopAutoplay();
    clearTimeout(st.swap);
    clearTimeout(resizeTimer);
    endHint();
    cancelAnimationFrame(px.raf);
    anims.forEach((a) => a.cancel());
  };
}
