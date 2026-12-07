// Plan « Nous trouver » : dessine public/photos/plan-fouesnant.svg aux couleurs du site,
// à partir d'un export OpenStreetMap (Overpass, format JSON avec « out geom »).
// Usage : node scripts/build-plan.mjs osm.json
// Données © les contributeurs OpenStreetMap (ODbL) : l'attribution est affichée sous le plan.
// Le plan est un fichier fixe : aucun service de cartes n'est appelé quand un visiteur ouvre le site.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input] = process.argv;
if (!input) { console.error('Usage : node scripts/build-plan.mjs osm.json'); process.exit(1); }
const osm = JSON.parse(readFileSync(input, 'utf8'));

// Le resto (5 rue de Kernévéleck) et le cadre du plan, en mètres autour de lui (x vers l'est, y vers le sud).
export const RESTO = { lat: 47.8918092, lon: -4.0128869 };
const VIEW = { x0: -440, x1: 520, y0: -410, y1: 130 };
const W = 640;
const H = Math.round(W * (VIEW.y1 - VIEW.y0) / (VIEW.x1 - VIEW.x0));
const K = W / (VIEW.x1 - VIEW.x0); // unités du plan par mètre
const COS = Math.cos(RESTO.lat * Math.PI / 180);
const toM = (p) => [(p.lon - RESTO.lon) * COS * 111320, -(p.lat - RESTO.lat) * 110574];
const toV = ([x, y]) => [(x - VIEW.x0) * K, (y - VIEW.y0) * K];
const r1 = (n) => Math.round(n * 10) / 10;
const pt = (p) => toV(toM(p));
const inView = ([x, y], m = 30) => x > -m && x < W + m && y > -m && y < H + m;

const COLORS = {
  ground: '#efe6d6', block: '#e4d7bf', green: '#e3dfc3', casing: '#cdbb9b', street: '#fffaf3',
  major: '#e8bd4a', majorCasing: '#2d2925', path: '#c9b893', resto: '#e8bd4a', ink: '#161412', label: '#6c6255',
};
// Largeur (unités) par type de voie, du plus petit au plus grand (ordre de dessin).
const ROADS = [
  ['path', ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track'], 1.3],
  ['service', ['service', 'unclassified', 'living_street'], 3.4],
  ['residential', ['residential'], 5],
  ['tertiary', ['tertiary', 'tertiary_link'], 7],
  ['major', ['secondary', 'secondary_link', 'primary', 'primary_link', 'trunk'], 8.5],
];

const ways = osm.elements.filter((e) => e.type === 'way' && Array.isArray(e.geometry));
const line = (geom) => {
  const pts = geom.map(pt);
  if (!pts.some((p) => inView(p))) return '';
  return 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L');
};
const ring = (geom) => { const d = line(geom); return d ? d + 'Z' : ''; };

// Le bâtiment du resto : celui qui contient le point de l'adresse.
const restoV = toV([0, 0]);
function contains(geom, [px, py]) {
  const pts = geom.map(pt);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]; const [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const buildings = ways.filter((w) => w.tags?.building);
const centerM = (w) => { const pts = w.geometry.map(toM); return Math.hypot(pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length); };
// Le point de l'adresse tombe parfois juste au bord du contour cadastral : à défaut, le bâtiment le plus proche (moins de 15 m).
const restoBuilding = buildings.find((w) => contains(w.geometry, restoV))
  || buildings.map((w) => ({ w, d: centerM(w) })).filter((x) => x.d < 15).sort((a, b) => a.d - b.d)[0]?.w;
const blocks = buildings.filter((w) => w !== restoBuilding).map((w) => ring(w.geometry)).filter(Boolean).join('');
const greens = ways.filter((w) => w.tags?.leisure === 'pitch' || w.tags?.leisure === 'park').map((w) => ring(w.geometry)).filter(Boolean).join('');

const roadPaths = ROADS.map(([name, kinds, width]) => ({
  name, width,
  d: ways.filter((w) => kinds.includes(w.tags?.highway) && w.tags?.area !== 'yes').map((w) => line(w.geometry)).filter(Boolean).join(''),
}));

// Noms de rues : le plus long tronçon visible, écrit de gauche à droite. La rue du resto n'est pas écrite :
// l'adresse est juste au-dessus du plan, et l'épingle la couvrirait.
const LABELS = ['Route de Quimper', 'Rue de Kerourgué'];
const labelDefs = [];
const labelUses = [];
LABELS.forEach((name, i) => {
  let best = null;
  for (const w of ways.filter((x) => x.tags?.name === name)) {
    const pts = w.geometry.map(pt).filter((p) => inView(p, -14));
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (pts.length > 1 && (!best || len > best.len)) best = { pts, len };
  }
  if (!best || best.len < name.length * 6.2) { console.warn(`Nom non placé (tronçon trop court) : ${name}`); return; }
  let { pts } = best;
  if (pts[0][0] > pts[pts.length - 1][0]) pts = pts.slice().reverse();
  labelDefs.push(`<path id="n${i}" d="M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}"/>`);
  labelUses.push(`<text dy="3.6"><textPath href="#n${i}" startOffset="50%">${name}</textPath></text>`);
});

// Repères : l'église et la mairie (centre de leur contour).
const centroid = (w) => {
  const pts = w.geometry.map(pt);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
};
const marks = [];
const church = ways.find((w) => w.tags?.amenity === 'place_of_worship' && /Pierre/.test(w.tags?.name || ''));
const townhall = ways.find((w) => w.tags?.amenity === 'townhall');
if (church) {
  const [x, y] = centroid(church);
  marks.push(`<g transform="translate(${r1(x)} ${r1(y)})"><circle r="8" fill="${COLORS.ink}"/><path d="M0-4.6v9.2M-3.2-1.4h6.4" stroke="${COLORS.major}" stroke-width="1.8" stroke-linecap="round"/><text x="12" y="4" class="m">Église</text></g>`);
}
if (townhall) {
  const [x, y] = centroid(townhall);
  marks.push(`<g transform="translate(${r1(x)} ${r1(y)})"><circle r="8" fill="${COLORS.ink}"/><path d="M-4 3.4h8M-3.2 3.4v-4.4M0 3.4v-4.4M3.2 3.4v-4.4M-4.4-1.6L0-4.4l4.4 2.8" stroke="${COLORS.major}" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="4" class="m">Mairie</text></g>`);
}

const casing = roadPaths.filter((r) => r.d && r.name !== 'path').map((r) => `<path d="${r.d}" stroke="${r.name === 'major' ? COLORS.majorCasing : COLORS.casing}" stroke-width="${r.width + (r.name === 'major' ? 2.6 : 2)}"/>`).join('');
const fills = roadPaths.filter((r) => r.d).map((r) => {
  if (r.name === 'path') return `<path d="${r.d}" stroke="${COLORS.path}" stroke-width="${r.width}" stroke-dasharray="3 3"/>`;
  return `<path d="${r.d}" stroke="${r.name === 'major' ? COLORS.major : COLORS.street}" stroke-width="${r.width}"/>`;
}).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Plan du quartier autour du P’tit Resto 29, 5 rue de Kernévéleck à Fouesnant">
<defs>${labelDefs.join('')}</defs>
<style>text{font:600 10.5px system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;fill:${COLORS.label};paint-order:stroke;stroke:${COLORS.street};stroke-width:3px;stroke-linejoin:round;letter-spacing:.02em}text.m{font-weight:700;font-size:11.5px;fill:${COLORS.ink}}textPath{text-anchor:middle}</style>
<rect width="${W}" height="${H}" fill="${COLORS.ground}"/>
<path d="${greens}" fill="${COLORS.green}"/>
<path d="${blocks}" fill="${COLORS.block}"/>
<g fill="none" stroke-linecap="round" stroke-linejoin="round">${casing}${fills}</g>
${restoBuilding ? `<path d="${ring(restoBuilding.geometry)}" fill="${COLORS.resto}" stroke="${COLORS.ink}" stroke-width="1.6" stroke-linejoin="round"/>` : ''}
${labelUses.join('')}
${marks.join('')}
</svg>
`;
const out = new URL('../public/photos/plan-fouesnant.svg', import.meta.url);
writeFileSync(out, svg);
// Position du resto sur le plan, en pourcentage (pour l'épingle posée par-dessus en HTML).
console.log(`plan-fouesnant.svg : ${W}×${H}, ${(svg.length / 1024).toFixed(1)} Ko, resto à left ${(restoV[0] / W * 100).toFixed(1)} % top ${(restoV[1] / H * 100).toFixed(1)} %${restoBuilding ? '' : ' (bâtiment du resto introuvable)'}`);
