// Version Netlify : la même API (src/worker.js), branchée sur Turso (base) et Netlify Blobs (photos).
// Variables à définir sur le site Netlify : TURSO_DATABASE_URL, TURSO_AUTH_TOKEN,
// et au besoin CAISSE_API_TOKEN, CHIFT_CLIENT_SECRET, CHIFT_WEBHOOK_SECRET.

import { createClient } from '@libsql/client/web';
import { getStore } from '@netlify/blobs';
import worker from '../worker.js';
import { d1FromLibsql } from './libsql-d1.js';
import { kvFromBlobs } from './blobs-kv.js';

let env = null;

const variable = (name) => (globalThis.Netlify?.env?.get(name) ?? process.env[name]) || undefined;

export function environment() {
  if (env) return env;
  const url = variable('TURSO_DATABASE_URL');
  if (!url) throw new Error('TURSO_DATABASE_URL manquant.');
  env = {
    DB: d1FromLibsql(createClient({ url, authToken: variable('TURSO_AUTH_TOKEN') })),
    MEDIA: kvFromBlobs(getStore({ name: 'media', consistency: 'strong' })),
    // Les fichiers du site sont servis directement par Netlify.
    ASSETS: { fetch: () => new Response('Introuvable', { status: 404 }) },
    CAISSE_API_TOKEN: variable('CAISSE_API_TOKEN'),
    CHIFT_CLIENT_SECRET: variable('CHIFT_CLIENT_SECRET'),
    CHIFT_WEBHOOK_SECRET: variable('CHIFT_WEBHOOK_SECRET'),
  };
  return env;
}

// Requête transmise à l'API, avec l'adresse IP réelle du visiteur (limite des tentatives de connexion).
export async function handle(request, context) {
  const headers = new Headers(request.headers);
  headers.set('cf-connecting-ip', context?.ip || request.headers.get('x-nf-client-connection-ip') || 'inconnue');
  const method = request.method;
  const body = method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();
  return worker.fetch(new Request(request.url, { method, headers, body }), environment());
}

// Tâche planifiée (synchronisation Chift) : on attend la fin du travail avant de rendre la main.
export async function scheduled() {
  const pending = [];
  await worker.scheduled({}, environment(), { waitUntil: (promise) => pending.push(promise) });
  await Promise.allSettled(pending);
}
