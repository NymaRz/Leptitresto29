// Suivi en direct des commandes à emporter d'un client connecté.
// Une barre sous l'en-tête indique l'avancement (reçue, en cuisine, prête) ; elle se met à jour
// toute seule pendant la journée du retrait et prévient le client quand sa commande est prête.

import { esc, money, slotLabel, icon, toast, orderSteps, parisNow } from './util.js';
import { api } from './api.js';
import { state } from './store.js';

const POLL_MS = 20000;
const LABELS = {
  TO_PREPARE: 'Reçue · bientôt en cuisine',
  PREPARING: 'En cuisine',
  READY: 'Prête : venez la chercher !',
};

let orders = [];
let known = new Map();
let timer = null;
let expanded = false;
let userId = null;

const isCustomer = () => state.user?.role === 'customer';
const canNotify = () => 'Notification' in window && Notification.permission === 'default';

function announce(o) {
  const when = o.time.replace(':', 'h');
  if (o.status === 'READY') {
    toast(`Votre commande de ${when} est prête !`);
    navigator.vibrate?.([180, 90, 180]);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification('Votre commande est prête', { body: `${state.content.restaurantName} · retrait de ${when}`, icon: '/icons/icon-192.png', tag: o.id }); } catch { /* notification non affichée */ }
    }
  } else if (o.status === 'PREPARING') {
    toast(`Votre commande de ${when} est en cuisine.`);
  }
}

function schedule() {
  clearTimeout(timer);
  const today = parisNow().date;
  // On n'interroge le serveur que le jour du retrait.
  if (!orders.some((o) => o.date === today)) return;
  timer = setTimeout(() => (document.hidden ? schedule() : refreshTracker()), POLL_MS);
}

export async function refreshTracker() {
  clearTimeout(timer);
  if (!isCustomer()) { orders = []; known = new Map(); paint(); return; }
  try {
    const { orders: next } = await api('/api/me/active');
    for (const o of next) {
      const before = known.get(o.id);
      if (before && before !== o.status) announce(o);
    }
    known = new Map(next.map((o) => [o.id, o.status]));
    orders = next;
  } catch { /* on garde le dernier état connu */ }
  paint();
  schedule();
}

function panel() {
  return orders.map((o) => `<article class="tracker__order">
    <header><strong>Retrait ${esc(slotLabel(o.date, o.time))}</strong><span>${money(o.subtotalCents)} · à régler sur place</span></header>
    ${orderSteps(o.status)}
    <p>${o.items.map((i) => `${i.quantity} × ${esc(i.productName)}`).join(' · ')}</p>
  </article>`).join('') + `<div class="tracker__actions">
    ${canNotify() ? `<button type="button" class="btn btn--gold btn--sm" data-tracker-notify>${icon('bell', 16)}Me prévenir quand c’est prêt</button>` : ''}
    <a class="btn btn--ghost-light btn--sm" href="/compte">Mes commandes</a>
  </div>`;
}

export function paint() {
  const slot = document.getElementById('tracker-slot');
  if (!slot) return;
  if (!orders.length) { slot.innerHTML = ''; return; }
  const first = orders[0];
  const today = parisNow().date;
  const status = first.date === today ? LABELS[first.status] : `Prévue ${slotLabel(first.date, first.time)}`;
  slot.innerHTML = `<div class="tracker" data-status="${esc(first.status)}">
    <div class="wrap">
      <button type="button" class="tracker__bar" aria-expanded="${expanded}" aria-controls="tracker-panel" data-tracker-toggle>
        <span class="tracker__pulse" aria-hidden="true"></span>
        <span class="tracker__text"><strong>Commande de ${esc(first.time.replace(':', 'h'))}</strong><span>${esc(status)}</span>${orders.length > 1 ? `<em>+${orders.length - 1}</em>` : ''}</span>
        <span class="tracker__more">${expanded ? 'Fermer' : 'Suivre'} ${icon(expanded ? 'up' : 'down', 16)}</span>
      </button>
      <div class="tracker__panel" id="tracker-panel" ${expanded ? '' : 'hidden'}>${panel()}</div>
    </div>
  </div>`;
}

// Appelé après chaque affichage de page : démarre le suivi à la connexion d'un client.
export function syncTracker() {
  const id = isCustomer() ? state.user.id : null;
  if (id !== userId) {
    userId = id;
    orders = [];
    known = new Map();
    expanded = false;
    if (id) refreshTracker(); else { clearTimeout(timer); paint(); }
    return;
  }
  paint();
}

document.addEventListener('click', async (event) => {
  if (event.target.closest('[data-tracker-toggle]')) {
    expanded = !expanded;
    paint();
    return;
  }
  if (event.target.closest('[data-tracker-notify]')) {
    try {
      const answer = await Notification.requestPermission();
      toast(answer === 'granted' ? 'C’est noté : vous serez prévenu quand votre commande sera prête.' : 'Notifications refusées : gardez cette page ouverte pour suivre la commande.', answer === 'granted' ? 'ok' : 'error');
    } catch { /* navigateur sans notifications */ }
    paint();
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && orders.length) refreshTracker();
});
