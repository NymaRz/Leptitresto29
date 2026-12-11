// Fichiers du site servis par le Worker (version Cloudflare + Turso), avec les en-têtes de public/_headers,
// une validation par ETag (réponse 304 sans contenu) et le renvoi des adresses de l'application vers index.html.
import { FILES, HEADER_RULES } from './static-manifest.js';

const decoded = new Map();
function bytesOf(path, file) {
  if (file.text !== undefined) return file.text;
  if (!decoded.has(path)) {
    const bin = atob(file.b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    decoded.set(path, out);
  }
  return decoded.get(path);
}

function rulesFor(path) {
  const headers = {};
  for (const rule of HEADER_RULES) {
    const p = rule.pattern;
    const match = p === '/*' || p === path || (p.endsWith('/*') && path.startsWith(p.slice(0, -1)));
    if (match) Object.assign(headers, rule.headers);
  }
  return headers;
}

export const staticAssets = {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Méthode non autorisée', { status: 405, headers: { allow: 'GET, HEAD' } });
    const url = new URL(request.url);
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { path = url.pathname; }
    if (path.endsWith('/')) path += 'index.html';
    // Pages à part (mentions légales, affiche) : adresse sans « .html ».
    if (!FILES[path] && FILES[path + '.html'] && path !== '/index') path += '.html';
    let file = FILES[path];
    if (!file) {
      // Une adresse de fichier inconnue est une vraie 404 ; toute autre adresse est une page de l'application.
      if (/\.[a-z0-9]{2,12}$/i.test(path)) return new Response('Introuvable', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      path = '/index.html';
      file = FILES[path];
    }
    const headers = {
      'content-type': file.type,
      etag: file.etag,
      'cache-control': 'public, max-age=0, must-revalidate',
      ...rulesFor(path),
    };
    if (request.headers.get('if-none-match') === file.etag) return new Response(null, { status: 304, headers });
    let body = bytesOf(path, file);
    // Aperçu de partage (WhatsApp, Facebook…) : l'image et l'adresse doivent être complètes, avec le domaine du site.
    if (path === '/index.html' && typeof body === 'string') {
      body = body.replace(/(property="og:(?:image|url)" content=")\//g, `$1${url.origin}/`).replace('"image":"/', `"image":"${url.origin}/`);
    }
    return new Response(request.method === 'HEAD' ? null : body, { headers });
  },
};
