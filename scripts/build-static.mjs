// Embarque les fichiers de public/ dans le Worker (version Cloudflare + Turso) : pages, scripts, styles,
// polices et images sont servis par le Worker lui-même, avec les en-têtes de public/_headers.
// Généré à chaque déploiement (voir « build » dans wrangler.turso.jsonc) ; le fichier produit n'est pas versionné.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = new URL('..', import.meta.url).pathname;
const PUBLIC = join(ROOT, 'public');
const OUT = join(ROOT, 'src/platform/static-manifest.js');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.xml': 'application/xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
};
const TEXT = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.txt', '.svg', '.xml']);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// public/_headers : blocs « chemin » puis lignes « Nom: valeur » indentées.
function parseHeaders(text) {
  const rules = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { current = { pattern: line.trim(), headers: {} }; rules.push(current); continue; }
    const i = line.indexOf(':');
    if (current && i > 0) current.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return rules;
}

const files = {};
let total = 0;
for (const full of walk(PUBLIC)) {
  const path = '/' + relative(PUBLIC, full).split('\\').join('/');
  if (path === '/_headers' || path === '/_redirects') continue;
  const ext = extname(full).toLowerCase();
  const bytes = readFileSync(full);
  total += bytes.length;
  files[path] = {
    type: TYPES[ext] || 'application/octet-stream',
    etag: '"' + createHash('sha1').update(bytes).digest('hex').slice(0, 16) + '"',
    ...(TEXT.has(ext) ? { text: bytes.toString('utf8') } : { b64: bytes.toString('base64') }),
  };
}
const headerRules = parseHeaders(readFileSync(join(PUBLIC, '_headers'), 'utf8'));
writeFileSync(OUT, `// Fichier généré par scripts/build-static.mjs : ne pas modifier.\nexport const FILES = ${JSON.stringify(files)};\nexport const HEADER_RULES = ${JSON.stringify(headerRules)};\n`);
console.log(`${Object.keys(files).length} fichiers embarqués (${(total / 1024).toFixed(0)} Ko), ${headerRules.length} règles d'en-têtes.`);
