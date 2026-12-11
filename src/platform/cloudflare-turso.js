// Version Cloudflare branchée sur la base Turso : la même API (src/worker.js), la même base que la version
// Netlify (aucune donnée à recopier), les photos dans Cloudflare KV (MEDIA).
// Variables : TURSO_DATABASE_URL (dans la configuration), TURSO_AUTH_TOKEN (secret),
// et au besoin MEDIA_FALLBACK_ORIGIN, CAISSE_API_TOKEN, CHIFT_CLIENT_SECRET, CHIFT_WEBHOOK_SECRET.

import { createClient } from '@libsql/client/web';
import worker from '../worker.js';
import { d1FromLibsql } from './libsql-d1.js';
import { staticAssets } from './cf-static.js';

// Photo absente de KV (déposée sur l'ancien site pendant la bascule) : reprise une fois depuis
// MEDIA_FALLBACK_ORIGIN, puis gardée dans KV.
function mediaWithFallback(kv, origin) {
  if (!origin) return kv;
  return {
    put: (...args) => kv.put(...args),
    delete: (...args) => kv.delete(...args),
    async getWithMetadata(key, options) {
      const hit = await kv.getWithMetadata(key, options);
      if (hit.value !== null) return hit;
      try {
        const res = await fetch(`${origin}/${key}`);
        if (!res.ok) return hit;
        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        if (!contentType.startsWith('image/')) return hit;
        const bytes = await res.arrayBuffer();
        await kv.put(key, bytes, { metadata: { contentType } });
        return { value: bytes, metadata: { contentType } };
      } catch {
        return hit;
      }
    },
  };
}

// Un client par requête : Cloudflare interdit de partager une connexion entre deux requêtes.
function environment(env) {
  if (!env.TURSO_DATABASE_URL) throw new Error('TURSO_DATABASE_URL manquant.');
  return {
    ...env,
    DB: d1FromLibsql(createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN })),
    MEDIA: mediaWithFallback(env.MEDIA, env.MEDIA_FALLBACK_ORIGIN),
    // Fichiers du site embarqués dans le Worker (pas de liaison « assets » : leur envoi passe par un jeton
    // temporaire que l'environnement de déploiement ne laisse pas passer).
    ASSETS: env.ASSETS || staticAssets,
  };
}

export default {
  fetch: (request, env, ctx) => worker.fetch(request, environment(env), ctx),
  scheduled: (event, env, ctx) => worker.scheduled(event, environment(env), ctx),
};
