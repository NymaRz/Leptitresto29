// La planche des burgers : le haut de l'accueil.
// Une planche à découper ronde en chêne (photo), vue de biais, tourne sur elle-même. Les burgers détourés y restent
// tous debout (6 au plus), bien droits : celui de devant est mis en avant, en grand ; les autres attendent au fond,
// serrés autour de lui, nets, sans jamais se toucher au repos. Glisser, flèches, segments ou clic sur un burger : la
// planche tourne, le suivant arrive du fond à droite.
// Les burgers sont choisis et détourés dans l'administration (onglet « La planche »).

import { esc, icon, safeImage } from './util.js';
import { BUN_RATIO } from './burger-frame.js';

export const MAX_BOARD = 6;
const DURATION = 760; // un tour d'un burger à l'autre (ms)
const DRAG_THRESHOLD = 45;
const FLICK_VELOCITY = 0.3;
const HINT_KEY = 'planche-tournee';
const AUTOPLAY_DELAY = 7000;
// Main qui glisse (icône « pointer » de Lucide, licence ISC).
const HAND = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 14a8 8 0 0 1-8 8"/><path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1"/><path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10"/><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>';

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

// Le burger mis en avant est DEVANT, en grand, posé sur le bord avant de la planche ; les autres attendent au fond,
// serrés autour de lui sur un arc, assez grands pour qu'on les reconnaisse. Aucun ne dépasse de la planche.
// Tout est mesuré en « W », la largeur du burger mis en avant. Valeurs tirées d'une simulation sur les silhouettes
// réelles des burgers, pour 1 à 6 burgers : au repos, aucun burger n'en touche un autre (marge de 4 % de W).
const VIEW = 0.58; // planche vue de biais (1 = vue du dessus)
const FRAME_H = 0.825; // hauteur du cadre d'un burger (largeur 1)
// plate : rayon de la planche ; front : pied du burger mis en avant (sous le centre de la planche) ; arc : demi-ouverture
// de l'arc du fond (degrés) ; back : taille des burgers du fond ; depth : plus un burger est au fond, plus il est petit ;
// bulge : écart sur le côté du trajet vers l'avant ; off : quand chaque burger quitte sa place pendant un pas (celui qui
// libère une place part avant celui qui la prend) ; box : encombrement (repos et rotation) autour du centre.
const LAYOUT = {
  1: { plate: 0.8, front: 0.39, depth: 0.2, arc: 0, bulge: 0, back: 0.4, off: [0], box: [-0.492, 0.5, -0.325, 0.392] },
  2: { plate: 0.86, front: 0.428, depth: 0.2, arc: 0, bulge: 0.4, back: 0.54, off: [0, 0.15], box: [-0.783, 0.792, -0.742, 0.425] },
  3: { plate: 0.92, front: 0.466, depth: 0.2, arc: 30, bulge: 0.2, back: 0.5, off: [0, 0, 0], box: [-0.725, 0.733, -0.758, 0.467] },
  4: { plate: 0.92, front: 0.466, depth: 0.2, arc: 60, bulge: 0.2, back: 0.5, off: [0.15, 0, 0.15, 0], box: [-0.85, 0.858, -0.733, 0.467] },
  5: { plate: 0.92, front: 0.466, depth: 0.2, arc: 90, bulge: 0, back: 0.5, off: [0.15, 0.15, 0.3, 0.15, 0], box: [-0.9, 0.908, -0.717, 0.467] },
  6: { plate: 0.92, front: 0.466, depth: 0.2, arc: 100, bulge: 0, back: 0.38, off: [0.2, 0.2, 0.2, 0, 0, 0], box: [-0.908, 0.917, -0.65, 0.467] },
};
const rad = (d) => (d * Math.PI) / 180;
// Demi-largeur de la planche (vue de biais) à la hauteur y ; -1 au-delà du bord.
const halfWidth = (R, y) => { const u = 1 - (y / (VIEW * R)) ** 2; return u > 0 ? R * Math.sqrt(u) : -1; };
// Un burger ne dépasse pas : le bas du pain est sur le bois, et à hauteur de la garniture rien ne déborde sur les côtés.
function fits(x, y, s, R) {
  if (Math.abs(x) + 0.34 * s > halfWidth(R, y) - 0.015) return false;
  const yl = y - 0.22 * s;
  return !(yl > -VIEW * R && Math.abs(x) + 0.5 * s > halfWidth(R, yl) + 0.005);
}
// Distance au centre d'un burger du fond (angle th, taille s) : le plus près du bord possible sans qu'il dépasse.
function rhoAt(th, s, R) {
  let rho = R - 0.37 * s - 0.05;
  while (rho > 0 && !fits(rho * Math.cos(rad(th)), VIEW * rho * Math.sin(rad(th)), s, R)) rho -= 0.005;
  return rho;
}
// Places : 0 = devant ; 1 = au fond à droite (le suivant) ; … ; n-1 = au fond à gauche.
function slotsFor(n) {
  const l = LAYOUT[n];
  const slots = [{ x: 0, y: l.front, s: 1, dim: 0 }];
  if (n < 2) return slots;
  const angles = n === 2 ? [-90 + l.arc] : Array.from({ length: n - 1 }, (_, k) => -90 + l.arc - (k * 2 * l.arc) / (n - 2));
  const s1 = Math.sin(rad(angles[0]));
  for (const th of angles) {
    const s = l.back * (1 + l.depth * (Math.sin(rad(th)) - s1));
    const rho = rhoAt(th, s, l.plate);
    slots.push({ x: rho * Math.cos(rad(th)), y: VIEW * rho * Math.sin(rad(th)), s, dim: 1, th, rho });
  }
  return slots;
}
const smooth = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
// Courbe de Bézier cubique (comme en CSS) : démarre tout de suite, freine en douceur.
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = ((ax * t + bx) * t + cx) * t - x;
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    t = Math.min(1, Math.max(0, t));
    return ((ay * t + by) * t + cy) * t;
  };
}
const ease = bezier(0.25, 0.1, 0.25, 1);

function titleHtml(b) {
  const { pre, main } = splitName(b.name);
  const fit = Math.min(1, 9 / Math.max(1, [...main].length));
  return `<span class="sr-only">${esc(b.name)}</span><span aria-hidden="true">${pre ? `<span class="planche__pre">${esc(pre)}</span>` : ''}<span class="planche__main" data-fit="${fit.toFixed(3)}" style="--fit:${fit.toFixed(3)}">${[...main].map((c) => `<span class="char">${esc(c)}</span>`).join('')}</span></span>`;
}

// La Futura est large : un nom long est réduit, d'après sa largeur réelle, pour tenir dans la colonne du texte
// (la Futura de l'iPhone ou du Mac et Jost n'ont pas tout à fait la même chasse).
function fitTitle(title) {
  const main = title?.querySelector('.planche__main');
  if (!main) return;
  const base = Number(main.dataset.fit) || 1;
  main.style.setProperty('--fit', base);
  const room = title.clientWidth;
  if (!room) return;
  const range = document.createRange();
  range.selectNodeContents(main);
  const width = range.getBoundingClientRect().width;
  if (width > room) main.style.setProperty('--fit', (base * room / width * 0.98).toFixed(3));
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
  const b0 = list[0];
  const intro = !introPlayed && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  return `<section class="planche${intro ? ' is-intro' : ''}${n > 1 ? ' is-multi' : ''}" id="top" data-planche aria-roledescription="carrousel" aria-label="Nos burgers du moment">
    ${heading ? `<h1 class="sr-only">${esc(heading)}</h1>` : ''}
    <div class="planche__copy" data-copy aria-live="polite">
      <p class="planche__label" data-part="label">${esc(labelOf(b0, list))}</p>
      <h2 class="planche__title" data-part="title">${titleHtml(b0)}</h2>
      <p class="planche__desc" data-part="desc"${b0.description ? '' : ' hidden'}>${esc(b0.description || '')}</p>
      <ul class="planche__tags" data-part="tags" aria-label="Ingrédients phares"${b0.tags?.length ? '' : ' hidden'}>${tagsHtml(b0)}</ul>
      <div class="planche__actions" data-part="actions">${actions(b0)}</div>
    </div>
    <div class="planche__stage" data-stage>
      <div class="planche__wheel" aria-hidden="true"><div class="planche__disc">
        <div class="planche__base"></div>
        <div class="planche__wood" data-wood><img src="/photos/planche.webp" srcset="/photos/planche-800.webp 800w, /photos/planche.webp 1400w" sizes="(max-aspect-ratio: 4/5) 130vw, min(50vw, 1100px)" width="1400" height="1400" alt="" draggable="false" fetchpriority="high" decoding="async"></div>
        <div class="planche__light"></div>
      </div></div>
      <div class="planche__burgers" aria-hidden="true">
        ${list.map((b, i) => `<div class="pburger${i === 0 ? ' is-active' : ''}" data-burger="${i}">
          <div class="pburger__inner"><img class="pburger__photo" src="${esc(safeImage(b.image))}" alt="" draggable="false" decoding="async"${i === 0 ? ' fetchpriority="high"' : ''}></div>
          <span class="pburger__hit"></span>
        </div>`).join('')}
      </div>
      ${n > 1 ? `<div class="planche__controls" data-controls>
        <button type="button" class="planche__nav planche__nav--prev" data-planche-nav="-1" aria-label="Burger précédent">${icon('left', 18)}</button>
        <div class="planche__steps">${list.map((b, i) => `<button type="button" class="planche__step${i === 0 ? ' is-on' : ''}" data-planche-go="${i}" aria-label="${esc(`Burger ${i + 1} sur ${n} : ${b.name}`)}"${i === 0 ? ' aria-current="true"' : ''}><i><b></b></i></button>`).join('')}</div>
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
 * « Cuisson » d'un burger : ombre de contact sur le bois (version nette) ou version du fond, à peine plus sombre
 * (un peu moins de lumière), tout aussi nette. Pendant la rotation, seules la position et l'opacité changent :
 * l'animation reste fluide.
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
  blob(bw * 0.74, bw * 0.19, [[0, 'rgba(12,6,2,.62)'], [0.45, 'rgba(12,6,2,.32)'], [1, 'rgba(12,6,2,0)']], bw * 0.072, bw * 0.042);
  blob(bw * 0.66, bw * 0.088, [[0, 'rgba(8,4,1,.7)'], [0.6, 'rgba(8,4,1,.34)'], [1, 'rgba(8,4,1,0)']]);
  blob(bw * 0.54, bw * 0.041, [[0, 'rgba(0,0,0,.9)'], [0.7, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']], 0, -bw * 0.0036);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);
  if (kind === 'dim') {
    // Un peu plus loin de la lumière : à peine plus sombre, un peu plus chaud (la salle).
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(14,7,2,.14)';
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
  if (!N) return () => {};
  const L = LAYOUT[Math.min(MAX_BOARD, N)];
  const SLOTS = slotsFor(Math.min(MAX_BOARD, N));
  // La planche tourne au même pas que les burgers du fond : ils semblent posés dessus.
  const WOOD_STEP = N >= 3 ? (2 * L.arc) / (N - 2) : 60;
  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceQuery.matches;
  // at : position continue de la planche (en burgers) ; pos : position visée (entière, cumulée, jamais remise à zéro).
  const st = { index: 0, at: 0, pos: 0, busy: false, drag: null, timer: 0, swap: 0, stopped: false, visible: true, hover: false, alive: true };
  const ac = new AbortController();
  const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { ...opts, signal: ac.signal });
  const $ = (sel) => section.querySelector(sel);
  const stage = $('[data-stage]');
  const woods = [...section.querySelectorAll('[data-wood]')];
  const els = [...section.querySelectorAll('[data-burger]')];
  const part = (name) => $(`[data-part="${name}"]`);
  const copyParts = ['label', 'title', 'desc', 'tags', 'actions'].map(part);
  const controls = $('[data-controls]');
  const steps = [...section.querySelectorAll('[data-planche-go]')];
  const wheel = $('.planche__wheel');
  let anims = [];
  const images = [];

  // --- Placement ---
  const geo = { W: 0, cx: 0, cy: 0 };
  // Position d'un burger à la place continue rel (0 = devant ; 1 = au fond à droite ; N-1 = au fond à gauche).
  // Vers « suivant », chaque burger va de sa place à la précédente, à son heure dans le pas (L.off) : le burger du fond
  // à gauche s'écarte avant que celui de devant arrive, celui de droite avance avant que le suivant prenne sa place.
  const LEN = 1 - Math.max(...L.off);
  function placeAt(rel) {
    const k = Math.floor(rel);
    const t = rel - k;
    const to = k % N;
    if (t < 1e-6) return SLOTS[to];
    const from = (k + 1) % N;
    const p = smooth((1 - t - L.off[from]) / LEN);
    const a = SLOTS[from];
    const b = SLOTS[to];
    if (from === 0 || to === 0) {
      // Entre le devant et le fond : trajet direct, un peu écarté sur le côté (à droite pour le suivant).
      const side = L.bulge * Math.sin(Math.PI * p) * (from === 0 ? -1 : 1);
      return { x: a.x + (b.x - a.x) * p + side, y: a.y + (b.y - a.y) * p, s: a.s + (b.s - a.s) * p, dim: a.dim + (b.dim - a.dim) * p };
    }
    // Au fond : le long de l'arc, comme posé sur la planche qui tourne, sans jamais dépasser du bord.
    let thb = b.th;
    if (thb < a.th) thb += 360;
    const deg = a.th + (thb - a.th) * p;
    const sc = a.s + (b.s - a.s) * p;
    const rho = rhoAt(deg, sc, L.plate);
    return { x: rho * Math.cos(rad(deg)), y: VIEW * rho * Math.sin(rad(deg)), s: sc, dim: 1 };
  }
  function render(at) {
    st.at = at;
    if (!geo.W) return;
    const turn = `rotate(${(at * WOOD_STEP).toFixed(3)}deg)`;
    woods.forEach((w) => { w.style.transform = turn; });
    const H = geo.W * FRAME_H;
    els.forEach((el, i) => {
      const p = placeAt(mod(i - at, N));
      const x = geo.cx + p.x * geo.W - geo.W / 2;
      const y = geo.cy + p.y * geo.W - H;
      el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${p.s.toFixed(4)})`;
      el.style.zIndex = String(500 + Math.round(p.y * 200));
      el.style.setProperty('--dim', p.dim.toFixed(3));
    });
  }
  // Taille et place de l'ensemble selon l'écran : le plus grand burger possible, rien de coupé.
  const copy = $('[data-copy]');
  function layout() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cs = getComputedStyle(section);
    const portrait = cs.getPropertyValue('--shape').trim() === 'portrait';
    const padT = parseFloat(cs.getPropertyValue('--stage-top')) || 0;
    const padB = parseFloat(cs.getPropertyValue('--stage-bottom')) || 0;
    const [x0, x1, y0, y1] = L.box;
    const PLATE = L.plate;
    const foot = Math.max(y1, L.front) + 0.06; // ombre du burger de devant comprise
    let left = 0;
    let right = r.width;
    if (!portrait) {
      const c = copy.getBoundingClientRect();
      left = c.right - r.left + 24;
      right = r.width - Math.max(16, c.left - r.left);
    }
    const aw = right - left;
    const ah = r.height - padT - padB;
    let W, top, bottom;
    if (portrait) {
      // Téléphone, tablette en hauteur : la planche entière tient dans l'écran, son chant compris.
      top = -y0; bottom = Math.max(foot, VIEW * PLATE + 0.1);
      W = Math.min((aw - 16) / (x1 - x0), ah / (top + bottom), (aw - 16) / (2 * PLATE), 460);
      geo.cx = left + aw / 2 - ((x0 + x1) / 2) * W;
    } else {
      // Ordinateur : la planche entière, à droite du texte. Elle peut mordre sur la marge de droite (jamais sur le
      // texte ni hors de l'écran) ; les burgers, eux, restent dans la colonne du contenu.
      top = Math.max(-y0, VIEW * PLATE + 0.02); bottom = Math.max(foot, VIEW * PLATE + 0.09);
      W = Math.min(aw / (PLATE + x1), (r.width - 16 - left) / (2 * PLATE), ah / (top + bottom), 560);
      geo.cx = clamp(left + aw / 2, left + PLATE * W, Math.min(right - x1 * W, r.width - 16 - PLATE * W));
    }
    W = Math.max(60, W);
    geo.W = W;
    geo.cy = padT + (ah - (top + bottom) * W) / 2 + top * W;
    stage.style.setProperty('--W', `${W.toFixed(2)}px`);
    const d = 2 * PLATE * W;
    Object.assign(wheel.style, { left: `${(geo.cx - d / 2).toFixed(1)}px`, top: `${(geo.cy - d / 2).toFixed(1)}px`, width: `${d.toFixed(1)}px`, height: `${d.toFixed(1)}px` });
    render(st.at);
    section.classList.add('is-laid');
  }
  function applyStates() {
    els.forEach((el, i) => el.classList.toggle('is-active', i === st.index));
  }
  // Animation de la planche (images successives) : toujours repartie de la position affichée.
  let tween = 0;
  function stopTween() { cancelAnimationFrame(tween); tween = 0; }
  function animateTo(target, ms, done) {
    stopTween();
    const from = st.at;
    if (reduced || ms <= 1 || Math.abs(target - from) < 1e-4) { render(target); done?.(); return; }
    const t0 = performance.now();
    const frame = (now) => {
      const u = Math.min(1, (now - t0) / ms);
      render(from + (target - from) * ease(u));
      if (u < 1) tween = requestAnimationFrame(frame);
      else { tween = 0; done?.(); }
    };
    tween = requestAnimationFrame(frame);
  }

  // --- Texte ---
  function fillCopy(get, b) {
    get('label').textContent = labelOf(b, list);
    get('title').innerHTML = titleHtml(b);
    fitTitle(get('title'));
    get('desc').textContent = b.description || '';
    get('desc').hidden = !b.description;
    get('tags').innerHTML = tagsHtml(b);
    get('tags').hidden = !b.tags?.length;
    get('actions').innerHTML = actions(b);
  }
  const renderText = () => fillCopy(part, list[st.index]);
  // Écran en hauteur : le texte garde la hauteur du plus long des burgers, pour que la planche, posée dessous,
  // ne change pas de taille d'un burger à l'autre. Sur ordinateur, le texte est à côté : rien à réserver.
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
  // Segments sous la planche : celui du burger affiché est allumé ; pendant le défilement automatique, il se
  // remplit jusqu'au passage au suivant.
  let fill = null;
  function updateSteps() {
    steps.forEach((el, i) => {
      el.classList.toggle('is-on', i === st.index);
      if (i === st.index) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
    });
  }
  function startFill() {
    fill?.cancel();
    fill = null;
    const bar = steps[st.index]?.querySelector('b');
    if (bar && !reduced) fill = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: AUTOPLAY_DELAY, easing: 'linear' });
  }

  // --- Rotation : cumulée, jamais remise à zéro ---
  function goTo(index, direction, options = {}) {
    const target = mod(index, N);
    if (N < 2 || st.busy || st.drag || target === st.index) return false;
    const dir = direction || (mod(target - st.index, N) <= N / 2 ? 1 : -1);
    const steps = dir > 0 ? mod(target - st.index, N) : mod(st.index - target, N);
    endHint(false);
    st.busy = true;
    st.pos += dir * steps; // le suivant arrive du fond à droite
    st.index = target;
    const ms = reduced ? 1 : options.duration || DURATION * (steps > 1 ? 1 + 0.35 * (steps - 1) : 1);
    applyStates();
    // Le texte change à l'image suivante : la rotation démarre d'abord, sans attendre ce travail.
    updateSteps();
    requestAnimationFrame(() => { if (st.alive) updateText(); });
    animateTo(st.pos, ms, () => {
      st.busy = false;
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
  function stopAutoplay() { clearTimeout(st.timer); st.timer = 0; fill?.cancel(); fill = null; }
  function schedule() {
    stopAutoplay();
    if (N < 2 || st.stopped || reduced || document.hidden || !st.visible || st.hover || section.matches(':focus-within')) return;
    st.timer = setTimeout(() => { if (!goTo(st.index + 1, 1)) schedule(); }, AUTOPLAY_DELAY);
    startFill();
  }

  // --- Coup de pouce discret : une main montre qu'on peut faire tourner la planche ---
  // Une fois par visite, et plus jamais une fois que le visiteur l'a tournée lui-même.
  const hint = { el: null, timers: [], start: 0 };
  function rememberTurn() { try { localStorage.setItem(HINT_KEY, '1'); } catch { /* stockage indisponible */ } }
  function endHint(settle = true) {
    clearTimeout(hint.start);
    hint.timers.forEach(clearTimeout);
    hint.timers = [];
    const el = hint.el;
    hint.el = null;
    if (!el) return;
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).onfinish = () => el.remove();
    if (settle && !st.busy && !st.drag) animateTo(st.pos, 500);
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
      later(t0, () => { if (!st.busy && !st.drag) animateTo(st.pos + 0.12, 560); });
      later(t0 + 640, () => { if (!st.busy && !st.drag) animateTo(st.pos, 700); });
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
      // Au fond, les burgers font au plus 60 % de celui de devant : une image plus petite suffit, aussi nette.
      const dim = bake(img, Math.round(W * 0.6), 'dim');
      if (sharp && dim) el.querySelector('.pburger__inner').replaceChildren(dim, sharp);
    });
  }

  // --- Interactions ---
  // Glisser d'environ la largeur du burger de devant fait passer au suivant (vers la gauche) ou au précédent.
  const dragAt = (dx) => st.pos - clamp(dx / clamp(geo.W * 1.1, 180, 420), -1.25, 1.25);
  on(section, 'pointerdown', (e) => {
    endHint();
    if (N < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (st.busy || st.drag || e.target.closest('button, a, input')) return;
    st.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, moved: false, target: e.target, samples: [{ x: e.clientX, t: performance.now() }] };
  });
  on(section, 'pointermove', (e) => {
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
    stopTween();
    render(dragAt(d.dx));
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
    const live = dragAt(d.dx);
    section.classList.remove('is-dragging');
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const v = (last.x - first.x) / Math.max(1, last.t - first.t);
    const flick = Math.abs(v) > FLICK_VELOCITY && Math.sign(v) === Math.sign(d.dx);
    if (e.type === 'pointerup' && (Math.abs(d.dx) > DRAG_THRESHOLD || flick)) {
      const dir = -Math.sign(d.dx); // glisser vers la gauche = burger suivant
      const remaining = Math.abs(st.pos + dir - live);
      goTo(st.index + dir, dir, { duration: DURATION * clamp(remaining, 0.45, 1.15) });
    } else {
      st.busy = true;
      animateTo(st.pos, DURATION * clamp(Math.abs(live - st.pos), 0.35, 1), () => { st.busy = false; });
    }
  };
  on(section, 'pointerup', release);
  on(section, 'pointercancel', release);
  // Au doigt, le navigateur « tient » d'abord le pointeur sur l'image touchée : quand la planche le reprend,
  // l'image signale une perte qui remonte jusqu'ici. Seule une perte de la planche elle-même compte.
  on(section, 'lostpointercapture', (e) => { if (e.target === section && st.drag?.moved && e.pointerId === st.drag.id) release(e); });
  on(section, 'click', (e) => {
    const nav = e.target.closest('[data-planche-nav]');
    if (nav) { const dir = Number(nav.dataset.plancheNav); userGo(st.index + dir, dir); return; }
    const step = e.target.closest('[data-planche-go]');
    if (step) userGo(Number(step.dataset.plancheGo));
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
  on(section, 'pointerleave', (e) => { if (e.pointerType === 'mouse') { st.hover = false; schedule(); } });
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
    if (section.offsetWidth !== copyWidth) { copyWidth = section.offsetWidth; fitTitle(part('title')); reserveCopy(); }
    layout();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => bakeAll(), 250);
  });
  ro.observe(section);
  ro.observe(stage);
  on(window, 'resize', layout);

  // --- Entrée : la planche arrive en tournant, le premier burger se pose, le texte suit ---
  async function start() {
    const loading = list.map(async (b, i) => { images[i] = await loadImage(safeImage(b.image)); });
    const intro = section.classList.contains('is-intro');
    await Promise.race([Promise.all([loading[0], loadImage(wheel.querySelector('img').currentSrc || '/photos/planche.webp')]), wait(1600)]);
    if (!st.alive) return;
    bakeAll(true);
    Promise.all(loading).then(() => st.alive && bakeAll(true));
    if (!intro) {
      render(0);
      applyStates();
      schedule();
      queueHint(1800);
      return;
    }
    introPlayed = true;
    st.busy = true;
    render(-0.3);
    section.classList.remove('is-intro');
    copyParts.forEach((el) => { el.style.opacity = '0'; });
    if (controls) controls.style.opacity = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      animateTo(0, 1400);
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
    st.busy = false;
    schedule();
    queueHint(900);
  }
  applyStates();
  fitTitle(part('title'));
  reserveCopy();
  layout();
  // Police arrivée après coup (Jost, hors appareils Apple) : le titre et la place réservée sont recalculés.
  const onFonts = () => { if (st.alive) { fitTitle(part('title')); reserveCopy(); layout(); } };
  document.fonts?.ready.then(onFonts);
  document.fonts?.addEventListener?.('loadingdone', onFonts);
  start();

  return () => {
    st.alive = false;
    ac.abort();
    io.disconnect();
    ro.disconnect();
    document.fonts?.removeEventListener?.('loadingdone', onFonts);
    stopAutoplay();
    clearTimeout(st.swap);
    clearTimeout(resizeTimer);
    endHint(false);
    stopTween();
    anims.forEach((a) => a.cancel());
  };
}
