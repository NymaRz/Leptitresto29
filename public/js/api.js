// Appels à l'API du site (même origine, session par cookie).
// Délai maximal par requête, nouvel essai automatique pour les lectures quand le réseau flanche.

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const TIMEOUT_MS = 20000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function send(path, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(path, { ...init, signal: controller.signal, credentials: 'same-origin' });
  } finally {
    clearTimeout(timer);
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  let response;
  // Lecture : jusqu'à 2 nouveaux essais. Écriture : 1 seul envoi (les commandes portent leur propre anti-doublon).
  const attempts = method === 'GET' ? 3 : 1;
  for (let i = 0; i < attempts; i++) {
    try {
      response = await send(path, { method, headers, body: payload });
      break;
    } catch {
      if (i === attempts - 1) {
        throw new ApiError(navigator.onLine === false ? 'Vous êtes hors connexion. Vérifiez votre réseau puis réessayez.' : 'Le site ne répond pas. Vérifiez votre réseau puis réessayez.', 0);
      }
      await wait(600 * (i + 1));
    }
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'Impossible de terminer cette action.', response.status);
  return data;
}
