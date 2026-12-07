// État partagé du site et regroupement de la carte.

import { api } from './api.js';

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
}

export async function refreshSession() {
  state.user = (await api('/api/session')).user;
}

// Familles de la carte (textes d'origine). Les produits ajoutés depuis l'administration sans
// emplacement prévu rejoignent les burgers ou les boissons soft selon leur catégorie.
export const MENU_GROUPS = [
  { id: 'burgers', eyebrow: 'Les incontournables', title: 'Burgers maison', slugs: ['le-p-tit-cheese', 'le-breton', 'le-chevre-miel', 'le-poulet-crudites', 'le-veg', 'burger-semaine'], newCategory: 'BURGER', gourmand: true },
  { id: 'plats', eyebrow: 'À l’assiette', title: 'Les plats', slugs: ['steak-hache-frites', 'filet-poulet-fermier', 'galette-legumes'] },
  { id: 'formules', eyebrow: 'Pour les petites et grandes faims', title: 'Formules', slugs: ['formule-burger-accompagnement'] },
  { id: 'enfants', eyebrow: 'Pour les p’tits gourmands', title: 'Menu enfant', slugs: ['kids-cheese-frites', 'kids-nuggets-frites'] },
  { id: 'accompagnements', eyebrow: 'À partager ou en plus', title: 'Accompagnements & p’tits plus', category: 'ACCOMPAGNEMENT', exclude: ['le-gourmand'] },
  { id: 'desserts', eyebrow: 'La note sucrée', title: 'Desserts', category: 'DESSERT' },
  { id: 'chaudes', eyebrow: 'Équitable & bio', title: 'Boissons chaudes', slugs: ['cafe', 'double-cafe', 'the', 'infusion'] },
  { id: 'softs', eyebrow: 'Fraîcheur locale', title: 'Boissons soft', slugs: ['eau-plate', 'eau-gazeuse', 'cola-artisanal', 'breizh-cola-zero', 'sirop-eau', 'jus-pommes', 'limonade-bretonne', 'the-glace-maison'], newCategory: 'BOISSON' },
  { id: 'alcools', eyebrow: 'À consommer avec modération', title: 'Bières, cidre & vins', slugs: ['digestif', 'biere-locale', 'cidre-local', 'vin-verre', 'vin-bouteille'] },
];
const KNOWN = new Set(MENU_GROUPS.flatMap((g) => g.slugs || []).concat('le-gourmand'));

export function menuGroups(products = state.products) {
  return MENU_GROUPS.map((group) => {
    let items;
    if (group.category) items = products.filter((p) => p.category === group.category && !(group.exclude || []).includes(p.slug));
    else items = products.filter((p) => group.slugs.includes(p.slug));
    if (group.newCategory) items = items.concat(products.filter((p) => p.category === group.newCategory && !KNOWN.has(p.slug)));
    return { ...group, products: items };
  }).filter((g) => g.products.length);
}

export const gourmandProduct = () => state.products.find((p) => p.slug === 'le-gourmand');
