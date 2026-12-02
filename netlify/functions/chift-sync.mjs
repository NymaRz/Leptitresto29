// Synchronisation de la caisse L'Addition via Chift, toutes les 5 minutes
// (sans effet tant que le connecteur n'est pas activé dans l'administration).
import { scheduled } from '../../src/platform/netlify.js';

export default scheduled;

export const config = { schedule: '*/5 * * * *' };
