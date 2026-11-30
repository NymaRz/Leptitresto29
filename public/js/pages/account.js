// Espace client : statut, fidélité, réservations et commandes (avec annulation), informations du compte.

import { $, esc, money, slotLabel, statusBadge, icon, toast, ask, busy, parisNow, toMinutes, orderSteps } from '../util.js';
import { api } from '../api.js';
import { state, menuGroups, gourmandProduct } from '../store.js';
import { reloadBasket } from './home.js';

let history = null;

export async function load() {
  history = state.user?.role === 'customer' ? await api('/api/me/history') : null;
}

const upcoming = (x) => {
  const now = parisNow();
  return x.date > now.date || (x.date === now.date && toMinutes(x.time) > now.minutes);
};
const canCancel = (kind, x) => upcoming(x) && (kind === 'orders' ? x.status === 'TO_PREPARE' : ['PENDING', 'CONFIRMED'].includes(x.status));

function reservationItem(r) {
  return `<li class="${upcoming(r) && r.status !== 'CANCELLED' ? 'is-next' : ''}">
    <div><strong>${esc(slotLabel(r.date, r.time))}</strong><span>${r.guests} personne${r.guests > 1 ? 's' : ''}</span>
      ${r.note ? `<p>${esc(r.note)}</p>` : ''}${r.status === 'CANCELLED' && r.cancelReason ? `<p class="history__reason">${esc(r.cancelReason)}</p>` : ''}</div>
    <div class="history__side">${statusBadge(r.status)}${canCancel('reservations', r) ? `<button type="button" class="btn btn--sm btn--ghost" data-cancel="reservations" data-id="${r.id}">Annuler</button>` : ''}</div>
  </li>`;
}

const ACTIVE = ['TO_PREPARE', 'PREPARING', 'READY'];
const isToday = (o) => o.date === parisNow().date;

function orderItem(o) {
  const live = ACTIVE.includes(o.status) && o.date >= parisNow().date;
  return `<li class="${live ? 'is-next' : ''}">
    <div><strong>Retrait ${esc(slotLabel(o.date, o.time))}</strong><span>${money(o.subtotalCents)} · à régler sur place</span>
      ${live && isToday(o) ? orderSteps(o.status) : ''}
      <p>${o.items.map((i) => `${i.quantity} × ${esc(i.productName)}`).join(' · ')}</p>${o.note ? `<p><em>« ${esc(o.note)} »</em></p>` : ''}</div>
    <div class="history__side">${statusBadge(o.status)}
      ${canCancel('orders', o) ? `<button type="button" class="btn btn--sm btn--ghost" data-cancel="orders" data-id="${o.id}">Annuler</button>` : ''}
      ${o.items.some((i) => i.productId) && state.services?.clickCollect?.enabled ? `<button type="button" class="btn btn--sm btn--ink" data-reorder="${o.id}">${icon('repeat', 16)}Recommander</button>` : ''}</div>
  </li>`;
}

// « Recommander » : le panier est rempli avec les produits encore à la carte, puis on choisit un créneau.
function reorder(o) {
  const gourmand = gourmandProduct();
  const items = {};
  const missing = [];
  let gourmandLeft = 0;
  for (const i of o.items) {
    if (gourmand && i.productId === gourmand.id) { gourmandLeft += i.quantity; continue; }
    if (state.products.some((p) => p.id === i.productId)) items[i.productId] = Math.min(12, (items[i.productId] || 0) + i.quantity);
    else missing.push(i.productName);
  }
  // Option Gourmand : reportée sur les burgers de la commande, dans la limite des suppléments pris.
  const eligible = new Set(menuGroups().filter((g) => g.gourmand).flatMap((g) => g.products.map((p) => p.id)));
  const withGourmand = [];
  for (const [id, qty] of Object.entries(items)) {
    if (eligible.has(id) && qty <= gourmandLeft) { withGourmand.push(id); gourmandLeft -= qty; }
  }
  const count = Object.values(items).reduce((a, b) => a + b, 0);
  if (!count) return toast('Ces produits ne sont plus à la carte.', 'error');
  try { localStorage.setItem('pr29_panier', JSON.stringify({ items, gourmand: withGourmand })); } catch { return toast('Impossible de préparer le panier sur cet appareil.', 'error'); }
  reloadBasket();
  toast(`Panier prêt : ${count} article${count > 1 ? 's' : ''}. Choisissez votre créneau.${missing.length ? ` (${missing.join(', ')} : plus à la carte)` : ''}`);
  return true;
}

export function render() {
  const u = state.user;
  if (!u) {
    return `<main class="wrap empty-state"><img src="/brand/logo-rond.webp" alt="" width="72" height="72"><h1>Retrouvez vos commandes et réservations.</h1><a class="btn btn--ink" href="/connexion">Se connecter</a></main>`;
  }
  const h = history || { reservations: [], orders: [] };
  return `<main class="wrap account">
    <section class="account__hero">
      <div>
        <p class="eyebrow">Espace client · ${esc(u.name)}</p>
        <h1>Vos commandes, réservations et fidélité.</h1>
        <p>${u.verified ? 'Votre compte est vérifié : vous pouvez réserver une table ou commander à emporter.' : 'Votre compte est en attente de validation par le restaurant. Vous pourrez réserver et commander dès qu’il sera validé.'}</p>
      </div>
      <div class="account__actions">
        ${u.verified ? `<a class="btn btn--mustard" href="/#commander">${icon('bag')}Commander</a><a class="btn btn--ghost-light" href="/#reserver">${icon('calendar')}Réserver</a>` : ''}
      </div>
    </section>
    <section class="stats">
      <article><span>Statut</span><strong class="${u.verified ? 'is-ok' : 'is-wait'}">${u.verified ? 'Compte vérifié' : 'À valider'}</strong></article>
      <article><span>Fidélité</span><strong>${u.loyaltyPoints} pts</strong><small>1 point par euro sur vos commandes retirées</small></article>
      <article><span>Téléphone</span><strong>${esc(u.phone)}</strong></article>
    </section>
    <div class="account__columns">
      <section class="card">
        <header class="card__head"><p class="eyebrow">Sur place</p><h2>Mes réservations</h2></header>
        ${h.reservations.length ? `<ul class="history">${h.reservations.map(reservationItem).join('')}</ul>` : '<p class="muted">Aucune réservation pour le moment.</p>'}
        <a class="text-link" href="/#reserver">Réserver une table ${icon('right', 16)}</a>
      </section>
      <section class="card">
        <header class="card__head"><p class="eyebrow">Click & collect</p><h2>Mes commandes</h2></header>
        ${h.orders.length ? `<ul class="history">${h.orders.map(orderItem).join('')}</ul>` : '<p class="muted">Aucune commande pour le moment.</p>'}
        <a class="text-link" href="/#commander">Préparer une commande ${icon('right', 16)}</a>
      </section>
    </div>
    <section class="card">
      <header class="card__head"><p class="eyebrow">Mon compte</p><h2>Mes informations</h2><p>${esc(u.email)}</p></header>
      <div class="account__settings">
        <form id="profile-form" class="stack">
          <label class="field"><span>Prénom et nom</span><input name="name" required minlength="2" maxlength="80" autocomplete="name" value="${esc(u.name)}"></label>
          <label class="field"><span>Téléphone</span><input name="phone" type="tel" required minlength="8" maxlength="24" autocomplete="tel" inputmode="tel" value="${esc(u.phone)}"></label>
          <button class="btn btn--ink btn--sm">Enregistrer</button>
        </form>
        <form id="password-form" class="stack">
          <label class="field"><span>Mot de passe actuel</span><input name="currentPassword" type="password" required autocomplete="current-password"></label>
          <label class="field"><span>Nouveau mot de passe <small>(10 caractères minimum)</small></span><input name="newPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
          <button class="btn btn--ink btn--sm">Changer le mot de passe</button>
        </form>
      </div>
      <div class="account__footer">
        <button type="button" class="btn btn--ghost btn--sm" data-action="logout">${icon('logout', 18)}Déconnexion</button>
        <button type="button" class="link-danger" data-delete-account>Supprimer mon compte</button>
      </div>
    </section>
  </main>`;
}

export function mount(root, { navigate }) {
  if (!state.user) return;
  const reload = () => navigate('/compte', true);

  root.addEventListener('click', async (event) => {
    const again = event.target.closest('[data-reorder]');
    if (again) {
      const o = history?.orders.find((x) => x.id === again.dataset.reorder);
      if (o && reorder(o)) navigate('/#commander');
      return;
    }
    const cancel = event.target.closest('[data-cancel]');
    if (cancel) {
      const isOrder = cancel.dataset.cancel === 'orders';
      const ok = await ask({ title: isOrder ? 'Annuler cette commande ?' : 'Annuler cette réservation ?', message: 'Le créneau sera libéré pour un autre client.', confirmLabel: 'Oui, annuler', danger: true });
      if (!ok) return;
      await busy(cancel, async () => {
        try {
          await api(`/api/me/${cancel.dataset.cancel}/${cancel.dataset.id}/cancel`, { method: 'POST' });
          toast(isOrder ? 'Commande annulée.' : 'Réservation annulée.');
          await reload();
        } catch (e) { toast(e.message, 'error'); }
      });
      return;
    }
    if (event.target.closest('[data-delete-account]')) {
      const password = await ask({ title: 'Supprimer votre compte ?', message: 'Vos informations, réservations et commandes seront effacées. Cette action est définitive.', input: { label: 'Confirmez avec votre mot de passe', type: 'password', minLength: 1, maxLength: 128 }, confirmLabel: 'Supprimer définitivement', danger: true });
      if (!password) return;
      try {
        await api('/api/me', { method: 'DELETE', body: { password } });
        state.user = null;
        toast('Votre compte a été supprimé.');
        navigate('/');
      } catch (e) { toast(e.message, 'error'); }
    }
  });

  root.addEventListener('submit', async (event) => {
    const form = event.target;
    event.preventDefault();
    const button = form.querySelector('button');
    const body = Object.fromEntries(new FormData(form));
    await busy(button, async () => {
      try {
        if (form.id === 'profile-form') {
          state.user = (await api('/api/me', { method: 'PATCH', body })).user;
          toast('Informations enregistrées.');
          await reload();
        }
        if (form.id === 'password-form') {
          await api('/api/me/password', { method: 'PATCH', body });
          form.reset();
          toast('Mot de passe modifié. Vos autres appareils sont déconnectés.');
        }
      } catch (e) { toast(e.message, 'error'); }
    });
  });
}
