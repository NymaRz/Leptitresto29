// Tests du générateur de QR code (public/js/qr.js) : valeurs connues de la norme ISO/IEC 18004,
// puis relecture complète de QR codes générés (format, masque, Reed-Solomon, données).
// Usage : node scripts/qr-test.mjs
import { qrMatrix, _test as q } from '../public/js/qr.js';

let failures = 0;
let checks = 0;
const check = (ok, label) => {
  checks++;
  if (!ok) { failures++; console.error('ÉCHEC :', label); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. Reed-Solomon : exemple classique « HELLO WORLD », version 1, niveau M.
const hello = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
check(same(q.rsRemainder(hello, q.rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]), 'correction Reed-Solomon de HELLO WORLD 1-M');

// 2. Information de format du niveau M, masques 0 à 7.
const FORMAT_M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011',
  '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
FORMAT_M.forEach((bits, mask) => check(q.formatBits(mask).toString(2).padStart(15, '0') === bits, `format M masque ${mask}`));

// 3. Information de version.
check(q.versionBits(7).toString(2).padStart(18, '0') === '000111110010010100', 'version 7');
for (let v = 7; v <= 40; v++) {
  let r = q.versionBits(v);
  for (let i = 17; i >= 12; i--) if ((r >>> i) & 1) r ^= 0x1f25 << (i - 12);
  check(r === 0 && q.versionBits(v) >>> 12 === v, `code BCH de la version ${v}`);
}

// 4. Positions des motifs d'alignement.
const ALIGN = { 1: [], 2: [6, 18], 7: [6, 22, 38], 14: [6, 26, 46, 66], 15: [6, 26, 48, 70], 32: [6, 34, 60, 86, 112, 138], 36: [6, 24, 50, 76, 102, 128, 154], 40: [6, 30, 58, 86, 114, 142, 170] };
for (const [v, pos] of Object.entries(ALIGN)) check(same(q.alignmentPositions(Number(v)), pos), `alignement version ${v}`);

// 5. Capacité en octets de données (niveau M) et choix de la version.
const DATA_M = { 1: 16, 2: 28, 3: 44, 4: 64, 5: 86, 6: 108, 7: 124, 8: 154, 9: 182, 10: 216, 40: 2334 };
for (const [v, n] of Object.entries(DATA_M)) check(q.dataCodewords(Number(v)) === n, `octets de données version ${v}`);
const BYTES_M = { 1: 14, 2: 26, 3: 42, 4: 62, 5: 84, 6: 106, 7: 122, 10: 213, 20: 666, 40: 2331 };
for (const [v, n] of Object.entries(BYTES_M)) {
  check(q.encodeData(new Array(n).fill(65)).ver === Number(v), `${n} octets tiennent en version ${v}`);
  if (Number(v) < 40) check(q.encodeData(new Array(n + 1).fill(65)).ver > Number(v), `${n + 1} octets dépassent la version ${v}`);
}

// 6. Relecture complète : on lit le QR code comme un lecteur le ferait.
const FORMAT_VALID = new Map(FORMAT_M.map((b, mask) => [parseInt(b, 2), mask]));
function decode(text, forced) {
  const { modules: m, fixed, ver } = q.build(text, { mask: forced });
  const size = m.length;
  if (size !== ver * 4 + 17) return 'taille';
  // motifs de repérage et de synchronisation
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (m[cy + dy][cx + dx] !== (d !== 2)) return 'motif de repérage';
    }
  }
  for (let i = 8; i < size - 8; i++) if (m[6][i] !== (i % 2 === 0) || m[i][6] !== (i % 2 === 0)) return 'synchronisation';
  if (!m[size - 8][8]) return 'module noir';
  // information de format, deux copies
  let f1 = 0;
  let f2 = 0;
  const first = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  first.forEach(([x, y], i) => { if (m[y][x]) f1 |= 1 << i; });
  for (let i = 0; i < 8; i++) if (m[8][size - 1 - i]) f2 |= 1 << i;
  for (let i = 8; i < 15; i++) if (m[size - 15 + i][8]) f2 |= 1 << i;
  if (f1 !== f2 || !FORMAT_VALID.has(f1)) return 'format';
  const mask = FORMAT_VALID.get(f1);
  if (Number.isInteger(forced) && mask !== forced) return 'masque';
  // nombre de modules de données attendu par la norme
  let raw = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const a = Math.floor(ver / 7) + 2; raw -= (25 * a - 10) * a - 55; if (ver >= 7) raw -= 36; }
  if (fixed.flat().filter((x) => !x).length !== raw) return 'modules de données';
  // lecture en zigzag, masque retiré
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fixed[y][x]) bits.push(m[y][x] !== q.MASKS[mask](x, y) ? 1 : 0);
    }
  }
  const total = Math.floor(raw / 8);
  const cw = [];
  for (let i = 0; i < total; i++) cw.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  // désentrelacement et contrôle Reed-Solomon de chaque bloc
  const nb = q.BLOCKS[ver];
  const ecc = q.ECC_PER_BLOCK[ver];
  const shortBlocks = nb - (total % nb);
  const shortLen = Math.floor(total / nb);
  const blocks = Array.from({ length: nb }, (_, i) => ({ data: [], ecc: [], dlen: shortLen - ecc + (i < shortBlocks ? 0 : 1) }));
  let k = 0;
  for (let i = 0; i < shortLen - ecc + 1; i++) blocks.forEach((b) => { if (i < b.dlen) b.data.push(cw[k++]); });
  for (let i = 0; i < ecc; i++) blocks.forEach((b) => b.ecc.push(cw[k++]));
  if (k !== total) return 'désentrelacement';
  const div = q.rsDivisor(ecc);
  if (!blocks.every((b) => same(q.rsRemainder(b.data, div), b.ecc))) return 'Reed-Solomon';
  const data = blocks.flatMap((b) => b.data);
  // segment en mode octets
  const dbits = data.flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >>> (7 - i)) & 1));
  const read = (pos, len) => dbits.slice(pos, pos + len).reduce((a, b) => (a << 1) | b, 0);
  if (read(0, 4) !== 0b0100) return 'mode';
  const cb = ver <= 9 ? 8 : 16;
  const len = read(4, cb);
  const out = [];
  for (let i = 0; i < len; i++) out.push(read(4 + cb + i * 8, 8));
  return new TextDecoder().decode(new Uint8Array(out));
}

const texts = ['A', 'https://g.page/r/CbX1abcdEFGH12345/review',
  'https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4',
  'Le P’tit Resto 29 · Fouesnant · éàü 🍔', 'https://example.com/' + 'x'.repeat(130),
  'https://example.com/' + 'y'.repeat(320), 'https://example.com/' + 'z'.repeat(1300), 'w'.repeat(2331)];
for (const t of texts) {
  for (let mask = 0; mask < 8; mask++) {
    const r = decode(t, mask);
    check(r === t, `relecture (${t.length} car., masque ${mask}) : ${r === t ? 'ok' : r}`);
  }
  check(decode(t) === t, `relecture avec masque choisi (${t.length} car.)`);
}
check(qrMatrix('https://g.page/r/test/review').length === 29, 'lien de 28 octets : version 3 (29 modules)');

console.log(failures ? `${failures} échec(s) sur ${checks} contrôles.` : `QR code : ${checks} contrôles réussis.`);
process.exit(failures ? 1 : 0);
