// Adaptateur : l'interface Cloudflare KV utilisée pour les photos (put/getWithMetadata/delete),
// au-dessus de Netlify Blobs. Utilisé par la version Netlify du site.

const toArrayBuffer = (bytes) => (bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

export function kvFromBlobs(store) {
  return {
    async put(key, value, { metadata } = {}) {
      await store.set(key, typeof value === 'string' ? value : toArrayBuffer(value), metadata ? { metadata } : {});
    },
    async getWithMetadata(key, { type = 'arrayBuffer' } = {}) {
      const entry = await store.getWithMetadata(key, { type });
      return entry ? { value: entry.data, metadata: entry.metadata ?? null } : { value: null, metadata: null };
    },
    async delete(key) {
      await store.delete(key);
    },
  };
}
