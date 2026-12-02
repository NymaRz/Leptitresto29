// API du site (comptes, créneaux, commandes, réservations, administration) et photos ajoutées.
import { handle } from '../../src/platform/netlify.js';

export default handle;

export const config = { path: ['/api/*', '/media/*'] };
