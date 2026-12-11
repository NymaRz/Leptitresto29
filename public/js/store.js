// État partagé du site et regroupement de la carte.

import { api } from './api.js';
import { groupProducts } from './menu-groups.js';

export { MENU_GROUPS } from './menu-groups.js';

export const state = {
  user: null,
  content: null,
  slides: [],
  services: null,
  products: [],
  exhibits: [],
  photos: {},
  planche: [],
};

export async function loadPublic() {
  // La session n'est jamais mise en cache : hors connexion, le site s'ouvre en visiteur.
  const [content, catalog, session, expo] = await Promise.all([
    api('/api/content'), api('/api/catalog'),
    api('/api/session').catch(() => ({ user: null })),
    api('/api/exhibits').catch(() => ({ exhibits: [] })),
  ]);
  state.content = content.content;
  state.slides = content.slides;
  state.services = content.services;
  state.products = catalog.products;
  state.user = session.user;
  state.exhibits = expo.exhibits;
  state.photos = content.photos || {};
  state.planche = content.planche || [];
  state.reviewsEnabled = Boolean(content.reviews);
  state.reviewUrl = typeof content.reviewUrl === 'string' && content.reviewUrl.startsWith('https://') ? content.reviewUrl : '';
}

export async function refreshSession() {
  state.user = (await api('/api/session')).user;
}

export const menuGroups = (products = state.products) => groupProducts(products);

export const gourmandProduct = () => state.products.find((p) => p.slug === 'le-gourmand');
