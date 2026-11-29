// Espace client : statut, fidélité, réservations et commandes.

import { esc, money, slotLabel, statusBadge, icon } from '../util.js';
import { api } from '../api.js';
import { state } from '../store.js';

let history = null;

export async function load() {
  history = state.user?.role === 'customer' ? await api('/api/me/history') : null;
}

export function render() {
  const u = state.user;
  if (!u) {
    return `<main class="wrap empty-state"><h1>Retrouvez vos commandes et réservations.</h1><a class="btn btn--ink" href="/connexion">Se connecter</a></main>`;
  }
  const h = history || { reservations: [], orders: [] };
  return `<main class="wrap account">
    <section class="account__hero">
      <div>
        <p class="eyebrow">Espace client · ${esc(u.name)}</p>
        <h1>Vos commandes, réservations et fidélité.</h1>
        <p>${u.verified ? 'Votre compte est vérifié : vous pouvez réserver une table ou commander à emporter.' : 'Votre compte est en attente de validation par le restaurant.'}</p>
      </div>
      <button type="button" class="btn btn--ghost-light" data-action="logout">${icon('logout')}Déconnexion</button>
    </section>
    <section class="stats">
      <article><span>Statut</span><strong class="${u.verified ? 'is-ok' : 'is-wait'}">${u.verified ? 'Compte vérifié' : 'À valider'}</strong></article>
      <article><span>Fidélité</span><strong>${u.loyaltyPoints} pts</strong><small>1 point par euro sur vos commandes retirées</small></article>
      <article><span>Téléphone</span><strong>${esc(u.phone)}</strong></article>
    </section>
    <div class="account__columns">
      <section class="card">
        <header class="card__head"><p class="eyebrow">Sur place</p><h2>Mes réservations</h2></header>
        ${h.reservations.length ? `<ul class="history">${h.reservations.map((r) => `<li>
          <div><strong>${esc(slotLabel(r.date, r.time))}</strong><span>${r.guests} personne${r.guests > 1 ? 's' : ''}</span>${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>${statusBadge(r.status)}
        </li>`).join('')}</ul>` : '<p class="muted">Aucune réservation pour le moment.</p>'}
        <a class="text-link" href="/#reserver">Réserver une table ${icon('right', 16)}</a>
      </section>
      <section class="card">
        <header class="card__head"><p class="eyebrow">Click & collect</p><h2>Mes commandes</h2></header>
        ${h.orders.length ? `<ul class="history">${h.orders.map((o) => `<li>
          <div><strong>Retrait ${esc(slotLabel(o.date, o.time))}</strong><span>${money(o.subtotalCents)}</span><p>${o.items.map((i) => `${i.quantity} × ${esc(i.productName)}`).join(' · ')}</p></div>${statusBadge(o.status)}
        </li>`).join('')}</ul>` : '<p class="muted">Aucune commande pour le moment.</p>'}
        <a class="text-link" href="/#commander">Préparer une commande ${icon('right', 16)}</a>
      </section>
    </div>
  </main>`;
}
