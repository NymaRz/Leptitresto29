// Cadrage commun des burgers détourés.
// Chaque burger est posé en bas d'un cadre de taille fixe, centré sur son pain, et mis à l'échelle pour que
// le pain du dessus ait toujours la même largeur. Sur la planche comme dans la galerie, tous les burgers ont
// ainsi la même taille et la même assise, quel que soit le cadrage de la photo d'origine.

export const FRAME_W = 1000;
export const FRAME_H = 820;
export const BUN_RATIO = 0.76; // largeur du pain du dessus ÷ largeur du cadre
const MARGIN = 4;              // marge minimale sur les côtés et en haut (le bas touche presque le cadre)
const MEASURE_W = 480;         // largeur de travail pour la mesure

/**
 * Mesure un burger détouré à partir de son canal alpha (données RGBA, largeur, hauteur) :
 * haut et bas, largeur et centre du pain du dessus, débords à gauche et à droite.
 * Le pain se reconnaît à sa forme de dôme : sa largeur croît sans à-coup jusqu'à la garniture,
 * dont les débords (salade, bacon…) font sauter la largeur d'un coup.
 */
export function measureBurger(data, w, h) {
  const left = new Int32Array(h).fill(-1);
  const right = new Int32Array(h).fill(-1);
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) if (data[row + x * 4 + 3] > 128) { left[y] = x; break; }
    if (left[y] < 0) continue;
    for (let x = w - 1; x >= 0; x--) if (data[row + x * 4 + 3] > 128) { right[y] = x; break; }
    if (top < 0) top = y;
    bottom = y;
  }
  if (top < 0) return null;
  const tall = bottom - top;
  const width = (y) => (left[y] < 0 ? 0 : right[y] - left[y]);
  const look = Math.max(2, Math.round(h * 0.01));
  let end = top + Math.round(tall * 0.45);
  for (let y = top + Math.round(tall * 0.12); y < top + Math.round(tall * 0.6); y++) {
    let before = 0;
    for (let k = Math.max(top, y - look); k < y; k++) before = Math.max(before, width(k));
    if (width(y) - before > w * 0.015) { end = y; break; }
  }
  let bunRow = top;
  for (let y = top; y < end; y++) if (width(y) > width(bunRow)) bunRow = y;
  let minLeft = w;
  let maxRight = 0;
  for (let y = top; y <= bottom; y++) {
    if (left[y] < 0) continue;
    minLeft = Math.min(minLeft, left[y]);
    maxRight = Math.max(maxRight, right[y]);
  }
  const center = (left[bunRow] + right[bunRow]) / 2;
  return { top, bottom, bun: Math.max(1, width(bunRow)), center, left: minLeft, right: maxRight };
}

/**
 * Place un burger détouré (canvas, image ou bitmap à fond transparent) dans le cadre commun.
 * Renvoie un canvas FRAME_W × FRAME_H, ou null si l'image est vide.
 */
export function frameBurger(source) {
  const sw = source.width;
  const sh = source.height;
  if (!sw || !sh) return null;
  // Mesure sur une copie réduite (rapide), puis report à la taille réelle.
  const k = Math.min(1, MEASURE_W / sw);
  const mw = Math.max(1, Math.round(sw * k));
  const mh = Math.max(1, Math.round(sh * k));
  const probe = Object.assign(document.createElement('canvas'), { width: mw, height: mh });
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.drawImage(source, 0, 0, mw, mh);
  const m = measureBurger(pctx.getImageData(0, 0, mw, mh).data, mw, mh);
  if (!m) return null;
  const sx = sw / mw;
  const sy = sh / mh;
  const bun = m.bun * sx;
  const center = (m.center + 0.5) * sx;
  const bottom = (m.bottom + 1) * sy;
  const top = m.top * sy;
  const reachLeft = center - m.left * sx;
  const reachRight = (m.right + 1) * sx - center;
  // Même largeur de pain pour tous ; on réduit seulement si un débord ou la hauteur sortirait du cadre.
  const scale = Math.min(
    (FRAME_W * BUN_RATIO) / bun,
    (FRAME_W / 2 - MARGIN) / Math.max(1, reachLeft, reachRight),
    (FRAME_H - 2 * MARGIN) / Math.max(1, bottom - top),
  );
  const out = Object.assign(document.createElement('canvas'), { width: FRAME_W, height: FRAME_H });
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, FRAME_W / 2 - center * scale, FRAME_H - 1 - bottom * scale, sw * scale, sh * scale);
  return out;
}

// Ne garde que les grandes parties du burger : les petites miettes isolées du détourage disparaissent.
// Le détourage laisse le burger presque opaque (250-254) et un voile très léger autour : on tranche net.
export function cleanIslands(mask) {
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
