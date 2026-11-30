// Back-office du restaurant.

import { $, $$, esc, money, parisNow, addDays, weekdayOf, DAY_SHORT, dateLong, dateShort, dateFull, clock, toMinutes, statusBadge, STATUS, icon, toast, ask, busy, safeImage } from '../util.js';
import { api } from '../api.js';
import { state, loadPublic } from '../store.js';
import { shrinkImage } from '../photo-edit.js';

const SECTIONS = [
  { id: '', label: 'Tableau de bord', icon: 'home' },
  { id: 'cuisine', label: 'Cuisine en direct', icon: 'flame' },
  { id: 'clients', label: 'Clients', icon: 'users' },
  { id: 'creneaux', label: 'Services & créneaux', icon: 'sliders' },
  { id: 'caisse', label: 'Caisse L’Addition', icon: 'plug' },
  { id: 'carte', label: 'Carte', icon: 'burger' },
  { id: 'contenu', label: 'Contenu du site', icon: 'text' },
  { id: 'carrousel', label: 'Carrousel', icon: 'image' },
  { id: 'exposition', label: 'Exposition', icon: 'star' },
  { id: 'compte', label: 'Mon compte', icon: 'lock' },
];
const CATEGORY_LABELS = { BURGER: 'Burgers, plats & formules', ACCOMPAGNEMENT: 'Accompagnements & p’tits plus', BOISSON: 'Boissons', DESSERT: 'Desserts' };
const BLOCK_LABELS = { all: 'Réservations et click & collect', reservation: 'Réservations seulement', pickup: 'Click & collect seulement' };

const data = { section: '', period: 'day', date: parisNow().date, overview: null, kitchen: null, products: [], blocks: [], caisse: null, editing: null, exhibits: [], chift: null, chiftLocations: [] };

// ---------- Alertes de la cuisine (son et notification) ----------

const SOUND_KEY = 'pr29_cuisine_son';
let audio = null;
const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; } };
function beep() {
  if (!soundOn()) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    for (const [freq, start] of [[880, 0], [1320, 0.18], [880, 0.5], [1320, 0.68]]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t + start);
      gain.gain.exponentialRampToValueAtTime(0.35, t + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + start + 0.16);
      osc.connect(gain).connect(audio.destination);
      osc.start(t + start);
      osc.stop(t + start + 0.18);
    }
  } catch { /* son indisponible */ }
}
function notifyNew(text) {
  beep();
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try { new Notification('Le P’tit Resto 29', { body: text, icon: '/icons/icon-192.png', tag: 'pr29-admin' }); } catch { /* notification non affichée */ }
  }
}

const isAdmin = () => state.user?.role === 'admin';

export async function load(path) {
  data.section = path.split('/')[2] || '';
  if (!SECTIONS.some((s) => s.id === data.section)) data.section = '';
  if (!isAdmin()) return;
  const tasks = [api(`/api/admin/overview?period=${data.period}&date=${data.date}`).then((r) => { data.overview = r; })];
  if (data.section === 'carte' || data.section === 'cuisine') tasks.push(api('/api/admin/products').then((r) => { data.products = r.products; }));
  if (data.section === 'cuisine') tasks.push(api(`/api/admin/overview?period=day&date=${parisNow().date}`).then((r) => { data.kitchen = r; }));
  if (data.section === 'creneaux') tasks.push(api('/api/admin/blocks').then((r) => { data.blocks = r.blocks; }));
  if (data.section === 'caisse') tasks.push(api('/api/admin/caisse').then((r) => { data.caisse = r; }), api('/api/admin/chift').then((r) => { data.chift = r; }));
  if (data.section === 'contenu' || data.section === 'carrousel') tasks.push(loadPublic());
  if (data.section === 'exposition') tasks.push(api('/api/admin/exhibits').then((r) => { data.exhibits = r.exhibits; }));
  await Promise.all(tasks);
}

// ---------- Éléments communs ----------

function head(eyebrow, title, text) {
  return `<header class="admin-head"><p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</header>`;
}

function serviceSwitch(key, title, on, detailOn, detailOff) {
  return `<label class="switch-card${on ? ' is-on' : ''}">
    <input type="checkbox" role="switch" data-service="${key}" ${on ? 'checked' : ''}>
    <span class="switch" aria-hidden="true"></span>
    <span><strong>${esc(title)}</strong><small>${esc(on ? detailOn : detailOff)}</small></span>
  </label>`;
}

function statusSelect(kind, record) {
  if (['COLLECTED', 'CANCELLED', 'COMPLETED'].includes(record.status)) return '';
  const options = kind === 'orders' ? ['TO_PREPARE', 'PREPARING', 'READY', 'COLLECTED', 'CANCELLED'] : ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
  return `<select class="select select--sm" data-status-kind="${kind}" data-status-id="${record.id}" aria-label="Changer le statut">
    ${options.map((v) => `<option value="${v}" ${record.status === v ? 'selected' : ''}>${esc(STATUS[v][0])}</option>`).join('')}
  </select>`;
}

const pendingCount = () => (data.overview?.customers || []).filter((c) => !c.verified).length;

// ---------- Tableau de bord ----------

function dashboard() {
  const o = data.overview;
  const settings = o.settings;
  const titles = { day: 'La journée', week: 'La semaine', month: 'Le mois' };
  const lastDay = addDays(o.end, -1);
  const range = data.period === 'day' ? dateFull(o.start) : `Du ${dateShort(o.start)} au ${dateShort(lastDay)}`;
  const live = (list) => list.filter((x) => x.status !== 'CANCELLED');
  const covers = live(o.reservations).reduce((s, r) => s + r.guests, 0);
  const revenue = live(o.orders).reduce((s, x) => s + x.subtotalCents, 0);
  const when = (x) => `<div class="row__time">${esc(x.time.replace(':', 'h'))}${data.period === 'day' ? '' : `<small>${esc(DAY_SHORT[weekdayOf(x.date)])} ${Number(x.date.slice(8))}</small>`}</div>`;
  return `${head('Gestion du restaurant', `${titles[data.period]} en un coup d’œil.`, 'Réservations sur place, retraits et services en ligne, au même endroit.')}
    <section class="services-bar" aria-label="Services en ligne">
      ${serviceSwitch('clickCollectEnabled', 'Click & collect', settings.clickCollectEnabled, 'Ouvert aux commandes sur le site', 'Fermé sur le site')}
      ${serviceSwitch('reservationsEnabled', 'Réservations en ligne', settings.reservationsEnabled, 'Ouvertes sur le site', 'Fermées sur le site')}
    </section>
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Période">${[['day', 'Journée'], ['week', 'Semaine'], ['month', 'Mois']].map(([v, l]) => `<button type="button" data-period="${v}" aria-pressed="${data.period === v}">${l}</button>`).join('')}</div>
      <strong class="toolbar__range">${esc(range)}</strong>
      <label class="field field--inline"><span>Date</span><input type="date" id="admin-date" value="${esc(data.date)}"></label>
    </div>
    <section class="kpis">
      <article><span>Réservations</span><strong>${live(o.reservations).length}</strong><small>${covers} couvert${covers > 1 ? 's' : ''}</small></article>
      <article><span>Retraits</span><strong>${live(o.orders).length}</strong><small>${money(revenue)} à encaisser</small></article>
      <article><span>Clients à valider</span><strong>${pendingCount()}</strong><small>${pendingCount() ? '<a href="/admin/clients">Valider maintenant</a>' : 'Tout est à jour'}</small></article>
    </section>
    <div class="admin-cols">
      <section class="card">
        <header class="card__head"><p class="eyebrow">Sur place</p><h2>Réservations</h2></header>
        ${o.reservations.length ? `<ul class="rows">${o.reservations.map((r) => `<li class="row${r.status === 'CANCELLED' ? ' is-off' : ''}">
          ${when(r)}
          <div class="row__body"><strong>${esc(r.name)} · ${r.guests} pers.</strong><span><a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a> · ${esc(r.email)}</span>${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>
          <div class="row__side">${statusBadge(r.status)}${statusSelect('reservations', r)}</div>
        </li>`).join('')}</ul>` : '<p class="muted">Aucune réservation sur cette période.</p>'}
      </section>
      <section class="card">
        <header class="card__head"><p class="eyebrow">Click & collect</p><h2>Commandes à retirer</h2></header>
        ${o.orders.length ? `<ul class="rows">${o.orders.map((x) => `<li class="row${x.status === 'CANCELLED' ? ' is-off' : ''}">
          ${when(x)}
          <div class="row__body"><strong>${esc(x.name)} · ${money(x.subtotalCents)}</strong><span><a href="tel:${esc(x.phone.replace(/[^\d+]/g, ''))}">${esc(x.phone)}</a> · ${esc(x.email)}</span>
            <p class="row__items">${x.items.map((i) => `${i.quantity} × ${esc(i.productName)}`).join('<br>')}</p>${x.note ? `<p><em>« ${esc(x.note)} »</em></p>` : ''}</div>
          <div class="row__side">${statusBadge(x.status)}${statusSelect('orders', x)}</div>
        </li>`).join('')}</ul>` : '<p class="muted">Aucune commande sur cette période.</p>'}
      </section>
    </div>`;
}

// ---------- Cuisine en direct ----------

const KITCHEN_COLS = [['TO_PREPARE', 'À préparer'], ['PREPARING', 'En préparation'], ['READY', 'Prêtes']];
const NEXT_STEP = { TO_PREPARE: ['PREPARING', 'Lancer en cuisine', 'btn--ink'], PREPARING: ['READY', 'Commande prête', 'btn--gold'], READY: ['COLLECTED', 'Retirée et payée', 'btn--ink'] };
let freshIds = new Set();

function sinceLabel(iso) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return minutes < 1 ? 'à l’instant' : minutes < 60 ? `depuis ${minutes} min` : `depuis ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

function kitchenCard(o) {
  const now = parisNow();
  const late = o.status !== 'READY' && o.date === now.date && toMinutes(o.time) < now.minutes;
  const [next, label, tone] = NEXT_STEP[o.status];
  return `<article class="kcard${late ? ' is-late' : ''}${freshIds.has(o.id) ? ' is-new' : ''}" data-kcard="${o.id}">
    <div class="kcard__top"><span class="kcard__time">${esc(o.time.replace(':', 'h'))}</span><span class="kcard__since">${late ? 'En retard · ' : ''}${esc(sinceLabel(o.statusAt || o.createdAt))}</span></div>
    <p class="kcard__who">${esc(o.name)} · <a href="tel:${esc(o.phone.replace(/[^\d+]/g, ''))}">${esc(o.phone)}</a></p>
    <ul class="kcard__items">${o.items.map((i) => `<li><b>${i.quantity}</b> ${esc(i.productName)}</li>`).join('')}</ul>
    ${o.note ? `<p class="kcard__note">« ${esc(o.note)} »</p>` : ''}
    <p class="tiny">${money(o.subtotalCents)} à encaisser</p>
    <div class="kcard__actions">
      <button type="button" class="btn ${tone} btn--block" data-kitchen-next="${o.id}" data-status="${next}">${esc(label)}</button>
      <button type="button" class="btn btn--ghost btn--sm" data-print="${o.id}">${icon('printer', 16)}Ticket</button>
      ${o.status !== 'READY' ? `<button type="button" class="btn btn--ghost btn--sm" data-kitchen-next="${o.id}" data-status="CANCELLED">Annuler</button>` : ''}
    </div>
  </article>`;
}

function cuisine() {
  const k = data.kitchen || { orders: [] };
  const done = k.orders.filter((o) => o.status === 'COLLECTED');
  const soldOutable = data.products.filter((p) => p.available && p.slug !== 'le-gourmand');
  const notify = 'Notification' in window && Notification.permission === 'default';
  return `${head('Cuisine en direct', 'Les commandes du jour.', 'Mise à jour toutes les 15 secondes. Un geste fait avancer la commande : le client suit son avancement en direct sur le site.')}
    <div class="kitchen-bar">
      <strong class="kitchen-bar__clock" data-clock>${esc(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date()))}</strong>
      <button type="button" class="btn btn--sm btn--ghost" data-sound aria-pressed="${soundOn()}">${icon('bell', 16)}${soundOn() ? 'Son activé' : 'Activer le son'}</button>
      ${notify ? `<button type="button" class="btn btn--sm btn--ghost" data-admin-notify>${icon('bell', 16)}Notifications</button>` : ''}
    </div>
    <div class="kitchen">${KITCHEN_COLS.map(([status, title]) => {
      const list = k.orders.filter((o) => o.status === status);
      return `<section class="kitchen__col" data-col="${status}"><header><h2>${esc(title)}</h2><b class="count">${list.length}</b></header>
        ${list.length ? list.map(kitchenCard).join('') : '<p class="kitchen__empty">Rien pour le moment.</p>'}</section>`;
    }).join('')}</div>
    <p class="kitchen-done">${done.length} commande${done.length > 1 ? 's' : ''} retirée${done.length > 1 ? 's' : ''} aujourd’hui · ${money(done.reduce((sum, o) => sum + o.subtotalCents, 0))} encaissés.</p>
    <section class="card">
      <header class="card__head"><p class="eyebrow">Rupture</p><h2>Épuisés aujourd’hui</h2><p>Un produit épuisé ne peut plus être commandé pour aujourd’hui ; il revient tout seul demain.</p></header>
      <div class="soldout-row">${soldOutable.map((p) => `<label class="check-pill check-pill--danger"><input type="checkbox" data-soldout="${p.id}" ${p.soldOut ? 'checked' : ''}><span>${p.soldOut ? icon('close', 14) : ''}${esc(p.name)}</span></label>`).join('')}</div>
    </section>`;
}

function printTicket(o) {
  document.querySelector('.print-ticket')?.remove();
  const box = document.createElement('div');
  box.className = 'print-ticket';
  box.innerHTML = `<h1>${esc(state.content?.restaurantName || 'Le P’tit Resto 29')}</h1>
    <p><strong>Retrait ${esc(o.time.replace(':', 'h'))}</strong> · ${esc(dateFull(o.date))}</p>
    <p>${esc(o.name)} · ${esc(o.phone)}</p>
    <ul>${o.items.map((i) => `<li><strong>${i.quantity} ×</strong> ${esc(i.productName)}</li>`).join('')}</ul>
    ${o.note ? `<p><strong>Note :</strong> ${esc(o.note)}</p>` : ''}
    <p>Total à encaisser : <strong>${money(o.subtotalCents)}</strong></p>`;
  document.body.append(box);
  window.print();
}

// ---------- Clients ----------

function clients() {
  const list = data.overview.customers;
  const manual = data.overview.settings.requireValidation;
  return `${head('Comptes clients', 'Vos clients.', manual ? 'Un clic débloque ou rebloque les réservations et commandes d’un client. Mot de passe oublié : générez un mot de passe provisoire et donnez-le par téléphone.' : 'Les nouveaux comptes sont validés automatiquement (réglage dans « Services & créneaux »).')}
    <div class="toolbar"><label class="field field--inline field--grow"><span>${icon('users', 18)}</span><input type="search" id="client-filter" placeholder="Rechercher un nom, un e-mail, un téléphone" aria-label="Rechercher un client"></label>
      <strong class="toolbar__range">${list.length} compte${list.length > 1 ? 's' : ''} · ${pendingCount()} à valider</strong></div>
    <section class="card">
      ${list.length ? `<ul class="rows" id="client-rows">${list.map((c) => `<li class="row" data-search="${esc(`${c.name} ${c.email} ${c.phone}`.toLowerCase())}">
        <div class="row__avatar" aria-hidden="true">${esc(c.name.trim().charAt(0).toUpperCase())}</div>
        <div class="row__body"><strong>${esc(c.name)}</strong><span>${esc(c.email)} · <a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></span></div>
        <div class="row__side">${c.verified ? '<span class="badge badge--ok">Validé</span>' : '<span class="badge badge--wait">À valider</span>'}
          <button type="button" class="btn btn--sm ${c.verified ? 'btn--ghost' : 'btn--ink'}" data-customer="${c.id}" data-verified="${!c.verified}">${c.verified ? 'Retirer la validation' : 'Valider'}</button>
          <button type="button" class="icon-btn" data-reset-password="${c.id}" data-name="${esc(c.name)}" aria-label="Mot de passe provisoire pour ${esc(c.name)}" title="Mot de passe provisoire">${icon('lock', 18)}</button>
          <button type="button" class="icon-btn icon-btn--danger" data-delete-customer="${c.id}" data-name="${esc(c.name)}" aria-label="Supprimer le compte de ${esc(c.name)}" title="Supprimer le compte">${icon('trash', 18)}</button></div>
      </li>`).join('')}</ul>` : '<p class="muted">Aucun compte client pour le moment.</p>'}
    </section>`;
}

// ---------- Services & créneaux ----------

function slotTimes(s) {
  const out = [];
  for (const [a, b] of [[s.lunchStartMinutes, s.lunchEndMinutes], [s.dinnerStartMinutes, s.dinnerEndMinutes]]) for (let t = a; t < b; t += s.slotIntervalMinutes) out.push(clock(t));
  return out;
}

function creneaux() {
  const s = data.overview.settings;
  const today = parisNow().date;
  const serviceForm = (id, key, msgKey, title, text) => `<form class="card stack" id="${id}">
    <header class="card__head"><h2>${esc(title)}</h2><p>${esc(text)}</p></header>
    ${serviceSwitch(key, s[key] ? 'Ouvert sur le site' : 'Fermé sur le site', s[key], 'Les clients peuvent passer par le site.', 'Le site affiche le message ci-dessous.')}
    <label class="field"><span>Message affiché quand le service est fermé</span><textarea name="${msgKey}" maxlength="200" rows="2" placeholder="Ex. Pause hivernale, retour le 3 mars.">${esc(s[msgKey] || '')}</textarea></label>
    <button class="btn btn--ink btn--sm">Enregistrer le message</button>
  </form>`;
  return `${head('Services & créneaux', 'Vos services en ligne.', 'Ouvrez ou fermez le click & collect et la réservation, réglez les créneaux et les fermetures exceptionnelles.')}
    <div class="admin-cols">
      ${serviceForm('cc-form', 'clickCollectEnabled', 'clickCollectMessage', 'Click & collect', 'Commandes à emporter, payées au retrait.')}
      ${serviceForm('res-form', 'reservationsEnabled', 'reservationsMessage', 'Réservations en ligne', 'Tables réservées depuis le site.')}
    </div>
    <section class="card">
      <header class="card__head"><h2>Nouveaux comptes clients</h2><p>Avec la validation manuelle, un client ne peut ni réserver ni commander tant que vous n’avez pas validé son compte.</p></header>
      ${serviceSwitch('requireValidation', 'Validation manuelle des comptes', s.requireValidation, 'Vous validez chaque nouveau client.', 'Les nouveaux clients peuvent commander tout de suite.')}
    </section>
    <form class="card" id="settings-form">
      <header class="card__head"><h2>Horaires et capacités</h2><p>Les limites s’appliquent immédiatement aux futurs créneaux.</p></header>
      <div class="form-grid">
        <label class="field"><span>Intervalle entre créneaux</span><select class="select" name="slotIntervalMinutes">${[5, 10, 15, 20, 30].map((v) => `<option value="${v}" ${s.slotIntervalMinutes === v ? 'selected' : ''}>${v} minutes</option>`).join('')}</select></label>
        <label class="field"><span>Réservations par créneau</span><input name="reservationCapacity" type="number" min="1" max="30" required value="${s.reservationCapacity}"></label>
        <label class="field"><span>Retraits par créneau</span><input name="pickupCapacity" type="number" min="1" max="80" required value="${s.pickupCapacity}"></label>
        <label class="field"><span>Délai de préparation <small>(minutes avant un retrait)</small></span><input name="pickupLeadMinutes" type="number" min="0" max="240" required value="${s.pickupLeadMinutes ?? 15}"></label>
        <label class="field"><span>Midi : début</span><input name="lunchStartMinutes" type="time" required value="${clock(s.lunchStartMinutes)}"></label>
        <label class="field"><span>Midi : fin</span><input name="lunchEndMinutes" type="time" required value="${clock(s.lunchEndMinutes)}"></label>
        <label class="field"><span>Soir : début</span><input name="dinnerStartMinutes" type="time" required value="${clock(s.dinnerStartMinutes)}"></label>
        <label class="field"><span>Soir : fin</span><input name="dinnerEndMinutes" type="time" required value="${clock(s.dinnerEndMinutes)}"></label>
      </div>
      <fieldset class="field"><legend>Jours d’ouverture</legend><div class="check-row">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="check-pill"><input type="checkbox" name="weekdays" value="${d}" ${s.openWeekdays.includes(d) ? 'checked' : ''}><span>${DAY_SHORT[d]}</span></label>`).join('')}</div></fieldset>
      <button class="btn btn--ink">Enregistrer les créneaux</button>
    </form>
    <section class="card">
      <header class="card__head"><h2>Fermetures exceptionnelles</h2><p>Fermez une journée entière ou un seul créneau, pour la réservation, le click & collect ou les deux.</p></header>
      <form id="block-form" class="form-grid">
        <label class="field"><span>Date</span><input name="date" type="date" required min="${today}" max="${addDays(today, 365)}"></label>
        <label class="field"><span>Créneau</span><select class="select" name="time"><option value="">Toute la journée</option>${slotTimes(s).map((t) => `<option value="${t}">${t.replace(':', 'h')}</option>`).join('')}</select></label>
        <label class="field"><span>Concerne</span><select class="select" name="kind">${Object.entries(BLOCK_LABELS).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
        <label class="field"><span>Motif <small>(affiché aux clients pour une journée entière)</small></span><input name="reason" maxlength="120" placeholder="Ex. Congés, privatisation"></label>
        <button class="btn btn--ink form-grid__submit">Ajouter la fermeture</button>
      </form>
      ${data.blocks.length ? `<ul class="rows">${data.blocks.map((b) => `<li class="row">
        <div class="row__time">${b.time ? esc(b.time.replace(':', 'h')) : icon('calendar')}</div>
        <div class="row__body"><strong>${esc(dateFull(b.date))}${b.time ? '' : ' · toute la journée'}</strong><span>${esc(BLOCK_LABELS[b.kind])}${b.reason ? ` · ${esc(b.reason)}` : ''}</span></div>
        <div class="row__side"><button type="button" class="btn btn--sm btn--ghost" data-delete-block="${b.id}">${icon('trash', 16)}Rouvrir</button></div>
      </li>`).join('')}</ul>` : '<p class="muted">Aucune fermeture programmée.</p>'}
    </section>`;
}

// ---------- Caisse L'Addition ----------

function caisse() {
  const c = data.caisse;
  const cfg = c.config;
  const endpoint = `${location.origin}/api/caisse/v1/creneaux`;
  const example = JSON.stringify({ date: addDays(parisNow().date, 1), slots: [{ time: '19:30', reservations: 5, couverts: 18 }, { time: '20:00', reservations: 2, couverts: 6 }] }, null, 2);
  return `${head('Connecteur caisse', 'Caisse L’Addition.', 'Quand la caisse signale beaucoup de réservations sur un créneau, ce créneau se ferme automatiquement sur le site.')}
    <section class="kpis">
      <article><span>Envoi direct · jeton</span><strong class="${c.tokenConfigured ? 'is-ok' : 'is-wait'}">${c.tokenConfigured ? 'Configuré' : 'À configurer'}</strong><small>${c.tokenConfigured ? 'La caisse peut envoyer ses créneaux.' : 'Voir « Brancher L’Addition » ci-dessous.'}</small></article>
      <article><span>Dernier envoi de la caisse</span><strong class="kpi-text">${c.lastSync ? esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(c.lastSync.at))) : '—'}</strong><small>${c.lastSync ? `${c.lastSync.slots} créneau${c.lastSync.slots > 1 ? 'x' : ''} pour le ${esc(dateShort(c.lastSync.date))}` : 'Aucun envoi reçu pour l’instant.'}</small></article>
      <article><span>Fermeture automatique</span><strong class="${cfg.enabled ? 'is-ok' : ''}">${cfg.enabled ? 'Active' : 'Inactive'}</strong><small>${cfg.enabled ? `Dès ${cfg.reservationThreshold || '—'} résas${cfg.coversThreshold ? ` ou ${cfg.coversThreshold} couverts` : ''}` : 'Les données de la caisse sont ignorées.'}</small></article>
    </section>
    ${chiftCard()}
    <div class="admin-cols">
      <form class="card stack" id="caisse-form">
        <header class="card__head"><h2>Règles de fermeture</h2><p>Un créneau du site se ferme dès qu’un des seuils est atteint dans la caisse.</p></header>
        <label class="switch-card${cfg.enabled ? ' is-on' : ''}"><input type="checkbox" role="switch" name="enabled" ${cfg.enabled ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span><strong>Fermeture automatique</strong><small>Utiliser le remplissage envoyé par la caisse</small></span></label>
        <div class="form-grid">
          <label class="field"><span>À partir de … réservations en caisse</span><input name="reservationThreshold" type="number" min="0" max="500" value="${cfg.reservationThreshold}"></label>
          <label class="field"><span>ou de … couverts <small>(0 = ignorer)</small></span><input name="coversThreshold" type="number" min="0" max="2000" value="${cfg.coversThreshold}"></label>
        </div>
        <div class="check-row">
          <label class="check-pill"><input type="checkbox" name="blockReservations" ${cfg.blockReservations ? 'checked' : ''}><span>Fermer la réservation en ligne</span></label>
          <label class="check-pill"><input type="checkbox" name="blockPickup" ${cfg.blockPickup ? 'checked' : ''}><span>Fermer aussi le click & collect</span></label>
        </div>
        <button class="btn btn--ink btn--sm">Enregistrer les règles</button>
      </form>
      <section class="card">
        <header class="card__head"><h2>Remplissage reçu</h2><p>Les 14 prochains jours, tels que la caisse les a transmis.</p></header>
        ${c.days.length ? c.days.map((d) => `<h3 class="subhead">${esc(dateLong(d.date))}</h3>
          <table class="table"><thead><tr><th>Créneau</th><th>Résas caisse</th><th>Couverts</th><th>Site</th></tr></thead><tbody>
          ${d.slots.map((v) => `<tr><td>${esc(v.time.replace(':', 'h'))}</td><td>${v.caisse.reservations}</td><td>${v.caisse.covers}</td><td>${v.reservation.blockedBy === 'caisse' ? '<span class="badge badge--off">Fermé par la caisse</span>' : v.reservation.available ? '<span class="badge badge--ok">Ouvert</span>' : `<span class="badge badge--wait">${esc(v.reservation.reason || 'Fermé')}</span>`}</td></tr>`).join('')}
          </tbody></table>`).join('') : '<p class="muted">Aucune donnée reçue de la caisse sur les 14 prochains jours.</p>'}
      </section>
    </div>
    <details class="card doc">
      <summary class="card__head"><h2>Autre solution : envoi direct par la caisse</h2><p>Sans Chift, L’Addition (ou un intégrateur relié à L’Addition) peut envoyer le remplissage de ses créneaux, y compris les réservations à venir, à l’adresse ci-dessous.</p></summary>
      <ol class="steps">
        <li><strong>Offre Premium L’Addition.</strong> Les intégrations partenaires en dépendent.</li>
        <li><strong>Demande d’accès.</strong> Dans l’espace reporting L’Addition, rubrique « Activation partenaires », ou auprès de votre conseiller L’Addition, demandez l’envoi des réservations vers votre site (ou passez par un intégrateur déjà connecté à L’Addition).</li>
        <li><strong>Jeton du site.</strong> Générez un jeton secret et enregistrez-le côté site : <code>npx wrangler secret put CAISSE_API_TOKEN</code>. Transmettez-le uniquement à L’Addition ou à l’intégrateur.</li>
        <li><strong>Envoi des créneaux.</strong> À chaque changement (ou toutes les 5 minutes), la caisse envoie la journée concernée.</li>
      </ol>
      <div class="code"><p><b>PUT</b> ${esc(endpoint)}<br><b>Authorization:</b> Bearer &lt;jeton&gt;<br><b>Content-Type:</b> application/json</p><pre>${esc(example)}</pre></div>
      <p class="tiny">Format accepté aussi : <code>{"date": "…", "reservations": [{"time": "19:30", "couverts": 4}, …]}</code>. Chaque envoi remplace la journée. Lecture côté caisse : <code>GET /api/caisse/v1/creneaux?date=…</code>, <code>/reservations?date=…</code> et <code>/commandes?date=…</code> (réservations et commandes passées sur le site).</p>
    </details>`;
}

function chiftCard() {
  const ch = data.chift;
  if (!ch) return '';
  const c = ch.config;
  const fmt = (iso) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso));
  const status = ch.status
    ? (ch.status.ok ? `<span class="badge badge--ok">Connexion OK · ${esc(fmt(ch.status.at))}${ch.status.orders !== undefined ? ` · ${ch.status.orders} ticket(s) lus` : ''}</span>` : `<span class="badge badge--off">Erreur · ${esc(fmt(ch.status.at))}</span> <span class="tiny">${esc(ch.status.error || '')}</span>`)
    : '<span class="badge badge--wait">Jamais testée</span>';
  const field = (name, label, value, attrs = '') => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(value || '')}" maxlength="100" autocomplete="off" spellcheck="false" ${attrs}></label>`;
  const locations = data.chiftLocations;
  return `<section class="card" id="chift">
    <header class="card__head"><p class="eyebrow">Recommandé</p><h2>Connexion L’Addition via Chift</h2>
      <p>Chift relie la caisse L’Addition au site. Pendant les services, toutes les 5 minutes (ou dès qu’un ticket est encaissé si le webhook est configuré), les tickets du jour sont lus et rattachés aux créneaux : les règles de fermeture ci-dessous s’appliquent.</p></header>
    <p class="chift-status">${status}</p>
    <form id="chift-form" class="stack" autocomplete="off">
      <label class="switch-card${c.enabled ? ' is-on' : ''}"><input type="checkbox" role="switch" name="enabled" ${c.enabled ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span><strong>Synchronisation automatique</strong><small>Lire les tickets de la caisse pendant les services</small></span></label>
      <div class="form-grid">
        ${field('accountId', 'Account ID', c.accountId)}
        ${field('clientId', 'Client ID', c.clientId)}
        <label class="field"><span>Client Secret</span><input name="clientSecret" type="password" maxlength="500" autocomplete="new-password" placeholder="${ch.secretSet ? '•••••• enregistré (laisser vide pour le garder)' : 'Affiché une seule fois par Chift'}"></label>
        ${field('consumerId', 'Consumer ID (le restaurant dans Chift)', c.consumerId)}
        ${locations.length
          ? `<label class="field"><span>Point de vente</span><select class="select" name="locationId"><option value="">Tous les points de vente</option>${locations.map((l) => `<option value="${esc(l.id)}" ${l.id === c.locationId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>`
          : field('locationId', 'Location ID <small>(facultatif)</small>', c.locationId)}
        <label class="field"><span>Secret du webhook <small>(facultatif)</small></span><input name="webhookSecret" type="password" maxlength="500" autocomplete="new-password" placeholder="${ch.webhookSecretSet ? '•••••• enregistré' : 'Secret de signature défini dans Chift'}"></label>
      </div>
      <p class="tiny">Adresse du webhook à déclarer dans Chift (événement <code>pos.order.completed</code>) : <code>${esc(ch.webhookUrl)}</code></p>
      <div class="form-actions">
        <button class="btn btn--ink">Enregistrer</button>
        <button type="button" class="btn btn--ghost" data-chift="test">${icon('plug', 18)}Tester la connexion</button>
        <button type="button" class="btn btn--ghost" data-chift="sync">Synchroniser maintenant</button>
        ${ch.secretSet || ch.webhookSecretSet ? '<button type="button" class="link-danger" data-chift="clear">Effacer les secrets</button>' : ''}
      </div>
    </form>
    <details class="howto">
      <summary>Comment obtenir ces informations ?</summary>
      <ol class="steps">
        <li><strong>L’Addition Premium</strong> : les intégrations partenaires en dépendent.</li>
        <li><strong>Compte Chift</strong> (sur devis) : créez une clé API sur <code>chift.app/api-keys</code>. Vous y trouvez l’Account ID, le Client ID et le Client Secret (affiché une seule fois, à copier tout de suite).</li>
        <li><strong>Le restaurant dans Chift</strong> : créez le « consumer » du P’tit Resto 29 et lancez la connexion L’Addition. Son identifiant est le Consumer ID.</li>
        <li><strong>Côté L’Addition</strong> : reporting.laddition.com → « Activation partenaires » → tuile Chift → « Configurer » : générez la clé, collez-la dans Chift, puis « Vérifier la connexion ».</li>
        <li><strong>Ici</strong> : renseignez les identifiants, « Tester la connexion », choisissez le point de vente, activez la synchronisation.</li>
        <li><strong>Facultatif</strong> : dans Chift, créez un webhook <code>pos.order.completed</code> vers l’adresse ci-dessus avec un secret de signature, recopié ici : la mise à jour devient immédiate.</li>
      </ol>
      <p class="tiny">Chift lit les tickets de caisse (heure, couverts, sur place ou à emporter) mais pas les réservations à venir : la fermeture automatique s’applique donc à la journée en cours. Le secret n’est jamais réaffiché ni renvoyé par le site.</p>
    </details>
  </section>`;
}

// ---------- Carte ----------

function carte() {
  const p = data.editing ? data.products.find((x) => x.id === data.editing) : null;
  return `${head('La carte', 'Produits et prix.', 'Ajoutez, modifiez ou masquez un produit. Pour la photo d’un produit, glissez une image sur sa vignette (ou touchez-la sur téléphone).')}
    <form class="card" id="product-form">
      <header class="card__head"><h2>${p ? `Modifier « ${esc(p.name)} »` : 'Ajouter un produit'}</h2></header>
      <div class="form-grid">
        <label class="field"><span>Nom</span><input name="name" required maxlength="100" value="${esc(p?.name || '')}"></label>
        <label class="field"><span>Catégorie</span><select class="select" name="category">${Object.entries(CATEGORY_LABELS).map(([v, l]) => `<option value="${v}" ${p?.category === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="field"><span>Prix (€)</span><input name="priceEuros" required type="number" step="0.01" min="0" max="1000" value="${p ? (p.priceCents / 100).toFixed(2) : ''}"></label>
        <label class="field form-grid__wide"><span>Description</span><textarea name="description" required maxlength="350" rows="2">${esc(p?.description || '')}</textarea></label>
      </div>
      <div class="form-actions">
        <label class="check-pill"><input type="checkbox" name="available" ${!p || p.available ? 'checked' : ''}><span>Disponible à la commande</span></label>
        ${p ? '<button type="button" class="btn btn--ghost btn--sm" data-cancel-edit>Annuler</button>' : ''}
        <button class="btn btn--ink">${p ? 'Enregistrer' : 'Ajouter le produit'}</button>
      </div>
    </form>
    ${Object.entries(CATEGORY_LABELS).map(([category, label]) => {
      const list = data.products.filter((x) => x.category === category);
      if (!list.length) return '';
      return `<section class="card"><header class="card__head"><h2>${esc(label)}</h2><p>${list.length} produit${list.length > 1 ? 's' : ''}</p></header>
        <ul class="rows">${list.map((x) => `<li class="row${x.available ? '' : ' is-off'}">
          <div class="row__thumb" data-photo-slot="product:${x.id}" data-photo-label="${x.image ? 'Changer' : 'Photo'}" ${x.image ? 'data-photo-removable="1"' : ''}>${x.image ? `<img src="${esc(safeImage(x.image))}" alt="" loading="lazy">` : icon('image', 20)}</div>
          <div class="row__body"><strong>${esc(x.name)} · ${money(x.priceCents)}</strong><span>${esc(x.description)}</span></div>
          <div class="row__side">
            ${x.available ? `<label class="check-pill check-pill--danger" title="Épuisé pour aujourd’hui seulement"><input type="checkbox" data-soldout="${x.id}" ${x.soldOut ? 'checked' : ''}><span>Épuisé aujourd’hui</span></label>` : ''}
            <label class="mini-switch" title="Disponible"><input type="checkbox" role="switch" data-toggle-product="${x.id}" ${x.available ? 'checked' : ''} aria-label="${esc(x.name)} disponible"><span class="switch" aria-hidden="true"></span></label>
            <button type="button" class="icon-btn" data-edit-product="${x.id}" aria-label="Modifier ${esc(x.name)}">${icon('edit', 18)}</button>
            <button type="button" class="icon-btn icon-btn--danger" data-delete-product="${x.id}" aria-label="Supprimer ${esc(x.name)}">${icon('trash', 18)}</button>
          </div>
        </li>`).join('')}</ul></section>`;
    }).join('')}`;
}

// ---------- Contenu ----------

function contenu() {
  const c = state.content;
  const f = (name, label, max, help = '') => `<label class="field"><span>${esc(label)}${help ? ` <small>${esc(help)}</small>` : ''}</span><input name="${name}" required maxlength="${max}" value="${esc(c[name] || '')}"></label>`;
  return `${head('Contenu public', 'Les textes du site.', 'Ils s’affichent immédiatement sur la page d’accueil.')}
    <form class="card" id="content-form">
      <header class="card__head"><h2>À la une</h2></header>
      <div class="form-grid">
        ${f('heroEyebrow', 'Surtitre', 80)}
        ${f('heroTitle', 'Titre', 160, 'le dernier mot est mis en valeur')}
        <label class="field form-grid__wide"><span>Texte</span><textarea name="heroText" required maxlength="500" rows="3">${esc(c.heroText || '')}</textarea></label>
      </div>
      <header class="card__head"><h2>Coordonnées</h2></header>
      <div class="form-grid">
        ${f('restaurantName', 'Nom du restaurant', 80)}
        ${f('town', 'Ville', 80)}
        ${f('address', 'Adresse', 160)}
        ${f('phone', 'Téléphone', 30)}
        <label class="field form-grid__wide"><span>Horaires (texte libre)</span><input name="openingHours" required maxlength="160" value="${esc(c.openingHours || '')}"></label>
      </div>
      <button class="btn btn--ink">Mettre à jour le site</button>
    </form>`;
}

// ---------- Carrousel ----------

function carrousel() {
  const slides = state.slides;
  return `${head('Carrousel', 'Les burgers de la semaine.', 'Ajoutez la photo du burger de la semaine. La semaine suivante, « Exposer » la retire du carrousel et la range dans l’exposition.')}
    <form class="card" id="slide-form">
      <div class="form-grid">
        <label class="field"><span>Titre</span><input name="title" required maxlength="100" placeholder="Ex. Le double bacon"></label>
        <label class="field dropzone"><span>${icon('image')} Choisir une photo (PNG, JPEG ou WebP)</span><input name="image" required type="file" accept="image/png,image/jpeg,image/webp"></label>
      </div>
      <button class="btn btn--ink">Ajouter au carrousel</button>
    </form>
    <div class="drop-card" data-photo-slot="slide:new" data-photo-label="Choisir la photo"><p><strong>Nouveau burger de la semaine ?</strong> Glissez sa photo ici, puis renommez-le ci-dessous.</p></div>
    <section class="card">
      ${slides.length ? `<ul class="slides-admin">${slides.map((s, i) => `<li>
        <div class="slides-admin__photo" data-photo-slot="slide:${s.id}" data-photo-label="Remplacer"><img src="${esc(safeImage(s.image))}" alt="" loading="lazy"></div>
        <form class="slides-admin__title" data-slide-title="${s.id}"><label class="field"><span>Nom · position ${i + 1}</span><input name="title" required maxlength="100" value="${esc(s.title)}"></label><button class="btn btn--sm btn--ghost">OK</button></form>
        <div class="row__side">
          <button type="button" class="icon-btn" data-move-slide="${s.id}" data-move="up" aria-label="Monter ${esc(s.title)}" ${i === 0 ? 'disabled' : ''}>${icon('up', 18)}</button>
          <button type="button" class="icon-btn" data-move-slide="${s.id}" data-move="down" aria-label="Descendre ${esc(s.title)}" ${i === slides.length - 1 ? 'disabled' : ''}>${icon('down', 18)}</button>
          <button type="button" class="btn btn--sm btn--ghost" data-archive-slide="${s.id}" data-title="${esc(s.title)}" title="Retirer du carrousel et ajouter à l’exposition">${icon('star', 16)}Exposer</button>
          <button type="button" class="icon-btn icon-btn--danger" data-delete-slide="${s.id}" aria-label="Supprimer ${esc(s.title)}">${icon('trash', 18)}</button>
        </div>
      </li>`).join('')}</ul>` : '<p class="muted">Le carrousel est vide : la page d’accueil n’affiche pas de photo.</p>'}
    </section>`;
}

// ---------- Exposition ----------

function exposition() {
  const list = data.exhibits;
  return `${head('Exposition', 'Les burgers de la semaine passés.', 'Ajoutez plusieurs photos d’un coup (depuis Instagram, Facebook ou votre téléphone), puis donnez à chacune un nom et la semaine où le burger était à la carte.')}
    <form class="card" id="expo-form">
      <div class="form-grid">
        <label class="field dropzone form-grid__wide"><span>${icon('image')} Choisir une ou plusieurs photos (PNG, JPEG ou WebP)</span><input name="images" type="file" accept="image/png,image/jpeg,image/webp" multiple required></label>
        <label class="field"><span>Nom du burger <small>(facultatif)</small></span><input name="title" maxlength="100" placeholder="Ex. Le Blue Burger"></label>
        <label class="field"><span>Semaine du <small>(facultatif)</small></span><input name="weekOf" type="date" max="${addDays(parisNow().date, 14)}"></label>
      </div>
      <div class="form-actions"><p class="tiny" id="expo-progress" aria-live="polite">Les photos trop lourdes sont réduites automatiquement avant l’envoi.</p><button class="btn btn--ink">Ajouter à l’exposition</button></div>
    </form>
    <section class="card">
      <header class="card__head"><h2>${list.length} photo${list.length > 1 ? 's' : ''} exposée${list.length > 1 ? 's' : ''}</h2><p>Les plus récentes s’affichent en premier (selon la semaine indiquée).</p></header>
      ${list.length ? `<ul class="expo-admin">${list.map((e) => `<li>
        <div class="expo-admin__photo" data-photo-slot="exhibit:${e.id}" data-photo-label="Remplacer"><img src="${esc(safeImage(e.image))}" alt="" loading="lazy"></div>
        <form class="expo-admin__form" data-exhibit-form="${e.id}">
          <label class="field"><span>Nom</span><input name="title" maxlength="100" value="${esc(e.title)}" placeholder="Burger de la semaine"></label>
          <label class="field"><span>Semaine du</span><input name="weekOf" type="date" value="${esc(e.weekOf || '')}"></label>
          <div class="expo-admin__actions"><button class="btn btn--ink btn--sm">Enregistrer</button><button type="button" class="icon-btn icon-btn--danger" data-delete-exhibit="${e.id}" aria-label="Retirer de l’exposition">${icon('trash', 18)}</button></div>
        </form>
      </li>`).join('')}</ul>` : '<p class="muted">L’exposition est vide.</p>'}
    </section>`;
}

// ---------- Mon compte ----------

function compte() {
  const u = state.user;
  return `${head('Mon compte', 'Accès administrateur.', 'Changez ici le mot de passe provisoire. Une session d’administration dure 12 heures au plus.')}
    <div class="admin-cols">
      <form class="card stack" id="admin-password-form">
        <header class="card__head"><h2>Mot de passe</h2><p>12 caractères au moins conseillés, sans réutiliser un mot de passe existant.</p></header>
        <label class="field"><span>Mot de passe actuel</span><input name="currentPassword" type="password" required autocomplete="current-password"></label>
        <label class="field"><span>Nouveau mot de passe</span><input name="newPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="field"><span>Confirmer le nouveau mot de passe</span><input name="confirmPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <button class="btn btn--ink">Changer le mot de passe</button>
      </form>
      <form class="card stack" id="admin-profile-form">
        <header class="card__head"><h2>Identité</h2><p>Identifiant de connexion : <strong>${esc(u.email)}</strong></p></header>
        <label class="field"><span>Nom affiché</span><input name="name" required minlength="2" maxlength="80" value="${esc(u.name)}"></label>
        <button class="btn btn--ink">Enregistrer</button>
        <p class="tiny">Changer l’adresse de connexion se fait avec <code>npm run admin:remote</code> (voir le README).</p>
      </form>
    </div>`;
}

// ---------- Rendu ----------

function sectionHtml() {
  return { '': dashboard, cuisine, clients, creneaux, caisse, carte, contenu, carrousel, exposition, compte }[data.section]();
}

function layout() {
  const pending = pendingCount();
  return `<div class="admin">
    <aside class="admin__side">
      <a class="brand brand--light" href="/admin"><img src="/brand/logo-rond.webp" alt="" width="40" height="40"><span class="brand__name">${esc(state.content?.restaurantName || 'Le P’tit Resto 29')}<small>Administration</small></span></a>
      <nav class="admin__nav" aria-label="Administration">${SECTIONS.map((s) => `<a href="/admin${s.id ? '/' + s.id : ''}" ${s.id === data.section ? 'aria-current="page"' : ''}>${icon(s.icon)}<span>${esc(s.label)}</span>${s.id === 'clients' && pending ? `<b class="count">${pending}</b>` : ''}</a>`).join('')}</nav>
      <div class="admin__foot"><a href="/">${icon('external')}<span>Voir le site</span></a><button type="button" data-action="logout">${icon('logout')}<span>Déconnexion</span></button></div>
    </aside>
    <main class="admin__main" id="admin-main">${sectionHtml()}</main>
  </div>`;
}

export function render() {
  if (!isAdmin()) return `<main class="wrap empty-state"><img src="/brand/logo-rond.webp" alt="" width="72" height="72"><h1>Administration réservée.</h1><a class="btn btn--ink" href="/connexion">Se connecter</a></main>`;
  return layout();
}

let pollTimer = null;
let kitchenTimer = null;
let clockTimer = null;
let knownIds = null;
window.addEventListener('focus', () => { document.title = document.title.replace(/^\(\d+\) /, ''); });

export function unmount() {
  clearInterval(pollTimer);
  clearInterval(kitchenTimer);
  clearInterval(clockTimer);
  pollTimer = null;
  document.title = document.title.replace(/^\(\d+\) /, '');
}

export function mount(root) {
  if (!isAdmin()) return;
  clearInterval(pollTimer);
  clearInterval(kitchenTimer);
  clearInterval(clockTimer);
  if (data.section === 'cuisine') {
    let known = new Set((data.kitchen?.orders || []).map((o) => o.id));
    const paintKitchen = () => {
      const active = document.activeElement;
      if (document.querySelector('dialog[open]') || (active && root.contains(active) && active.matches('input'))) return;
      const y = window.scrollY;
      root.innerHTML = layout();
      window.scrollTo(0, y);
    };
    kitchenTimer = setInterval(async () => {
      if (document.querySelector('dialog[open]')) return;
      try {
        const fresh = await api(`/api/admin/overview?period=day&date=${parisNow().date}`);
        const added = fresh.orders.filter((o) => !known.has(o.id));
        known = new Set(fresh.orders.map((o) => o.id));
        freshIds = new Set(added.map((o) => o.id));
        const changed = JSON.stringify(fresh.orders) !== JSON.stringify(data.kitchen?.orders);
        data.kitchen = fresh;
        if (added.length) {
          const text = `${added.length} nouvelle${added.length > 1 ? 's' : ''} commande${added.length > 1 ? 's' : ''} : retrait ${added.map((o) => o.time.replace(':', 'h')).join(', ')}.`;
          toast(text);
          notifyNew(text);
        }
        if (changed) paintKitchen();
      } catch { /* nouvel essai au prochain passage */ }
    }, 15000);
    // Horloge et durées « depuis » rafraîchies chaque minute.
    clockTimer = setInterval(() => {
      const clockEl = root.querySelector('[data-clock]');
      if (clockEl) clockEl.textContent = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date());
      for (const card of root.querySelectorAll('[data-kcard]')) {
        const o = data.kitchen?.orders.find((x) => x.id === card.dataset.kcard);
        const since = card.querySelector('.kcard__since');
        if (o && since) since.textContent = (card.classList.contains('is-late') ? 'En retard · ' : '') + sinceLabel(o.statusAt || o.createdAt);
      }
    }, 30000);
  }
  const idsOf = (o) => new Set([...o.reservations.map((r) => r.id), ...o.orders.map((x) => x.id), ...o.customers.map((c) => c.id)]);
  knownIds = data.overview ? idsOf(data.overview) : null;

  // Le tableau de bord se met à jour tout seul : nouvelles commandes, réservations et inscriptions.
  pollTimer = setInterval(async () => {
    if (document.hidden || !data.overview || document.querySelector('dialog[open]')) return;
    const active = document.activeElement;
    if (active && root.contains(active) && active.matches('input, select, textarea')) return;
    try {
      const fresh = await api(`/api/admin/overview?period=${data.period}&date=${data.date}`);
      const ids = idsOf(fresh);
      const added = knownIds ? [...ids].filter((id) => !knownIds.has(id)) : [];
      knownIds = ids;
      if (JSON.stringify(fresh) === JSON.stringify(data.overview)) return;
      data.overview = fresh;
      if (data.section === '' || data.section === 'clients') {
        const y = window.scrollY;
        root.innerHTML = layout();
        window.scrollTo(0, y);
      }
      if (added.length) {
        const orders = fresh.orders.filter((x) => added.includes(x.id)).length;
        const resas = fresh.reservations.filter((x) => added.includes(x.id)).length;
        const clients = fresh.customers.filter((x) => added.includes(x.id)).length;
        const parts = [orders && `${orders} commande${orders > 1 ? 's' : ''}`, resas && `${resas} réservation${resas > 1 ? 's' : ''}`, clients && `${clients} inscription${clients > 1 ? 's' : ''}`].filter(Boolean);
        toast(`Nouveau : ${parts.join(', ')}.`);
        if (orders) notifyNew(`Nouveau : ${parts.join(', ')}.`);
        const n = Number((document.title.match(/^\((\d+)\)/) || [0, 0])[1]) + added.length;
        document.title = `(${n}) ` + document.title.replace(/^\(\d+\) /, '');
      }
    } catch { /* nouvel essai au prochain passage */ }
  }, 30000);

  async function refresh() {
    await load(location.pathname);
    if (data.overview) knownIds = idsOf(data.overview);
    const y = window.scrollY;
    root.innerHTML = layout();
    window.scrollTo(0, y);
  }
  const run = async (button, task, message) => busy(button, async () => {
    try { await task(); if (message) toast(message); await refresh(); } catch (e) { toast(e.message, 'error'); }
  });

  root.addEventListener('click', async (event) => {
    const t = event.target;
    const sound = t.closest('[data-sound]');
    if (sound) {
      const on = !soundOn();
      try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* réglage non mémorisé */ }
      if (on) beep();
      toast(on ? 'Son activé : un signal retentit à chaque nouvelle commande.' : 'Son coupé.');
      return refresh();
    }
    if (t.closest('[data-admin-notify]')) {
      try { await Notification.requestPermission(); } catch { /* navigateur sans notifications */ }
      return refresh();
    }
    const printBtn = t.closest('[data-print]');
    if (printBtn) {
      const o = data.kitchen?.orders.find((x) => x.id === printBtn.dataset.print);
      if (o) printTicket(o);
      return;
    }
    const step = t.closest('[data-kitchen-next]');
    if (step) {
      const status = step.dataset.status;
      if (status === 'CANCELLED' && !(await ask({ title: 'Annuler cette commande ?', message: 'Le créneau sera libéré et le client verra la commande annulée.', confirmLabel: 'Annuler la commande', danger: true }))) return;
      return run(step, () => api(`/api/admin/orders/${step.dataset.kitchenNext}`, { method: 'PATCH', body: { status } }),
        { PREPARING: 'Commande lancée en cuisine.', READY: 'Commande prête : le client est prévenu sur le site.', COLLECTED: 'Commande retirée. Points de fidélité crédités.', CANCELLED: 'Commande annulée.' }[status]);
    }
    const period = t.closest('[data-period]');
    if (period) { data.period = period.dataset.period; return run(null, async () => {}); }
    const customer = t.closest('[data-customer]');
    if (customer) return run(customer, () => api(`/api/admin/customers/${customer.dataset.customer}`, { method: 'PATCH', body: { verified: customer.dataset.verified === 'true' } }), 'Compte client mis à jour.');
    const chiftAction = t.closest('[data-chift]');
    if (chiftAction) {
      return busy(chiftAction, async () => {
        try {
          if (chiftAction.dataset.chift === 'clear') {
            if (!(await ask({ title: 'Effacer les secrets Chift ?', message: 'Le Client Secret et le secret du webhook seront supprimés du site. La synchronisation s’arrête.', confirmLabel: 'Effacer', danger: true }))) return;
            const c = data.chift.config;
            await api('/api/admin/chift', { method: 'PATCH', body: { ...c, enabled: false, clearSecrets: true } });
            toast('Secrets Chift effacés.');
          } else if (chiftAction.dataset.chift === 'test') {
            const r = await api('/api/admin/chift/test', { method: 'POST' });
            data.chiftLocations = r.locations;
            toast(`Connexion Chift réussie : ${r.locations.length} point(s) de vente trouvé(s).`);
          } else {
            const r = await api('/api/admin/chift/sync', { method: 'POST' });
            toast(`Synchronisation faite : ${r.orders} ticket(s) du jour sur ${r.slots} créneau(x).`);
          }
        } catch (e) { toast(e.message, 'error'); }
        await refresh();
      });
    }
    const reset = t.closest('[data-reset-password]');
    if (reset) {
      if (!(await ask({ title: `Mot de passe provisoire pour ${reset.dataset.name} ?`, message: 'L’ancien mot de passe ne fonctionnera plus et le client sera déconnecté de ses appareils.', confirmLabel: 'Générer' }))) return;
      return busy(reset, async () => {
        try {
          const { password } = await api(`/api/admin/customers/${reset.dataset.resetPassword}/password`, { method: 'POST' });
          await ask({ title: 'Mot de passe provisoire', message: `Communiquez-le à ${reset.dataset.name} par téléphone. Il pourra le changer depuis son compte.`, highlight: password, confirmLabel: 'C’est noté', hideCancel: true });
        } catch (e) { toast(e.message, 'error'); }
      });
    }
    const delCustomer = t.closest('[data-delete-customer]');
    if (delCustomer) {
      if (!(await ask({ title: `Supprimer le compte de ${delCustomer.dataset.name} ?`, message: 'Ses informations, réservations et commandes seront effacées définitivement.', confirmLabel: 'Supprimer', danger: true }))) return;
      return run(delCustomer, () => api(`/api/admin/customers/${delCustomer.dataset.deleteCustomer}`, { method: 'DELETE' }), 'Compte client supprimé.');
    }
    const delBlock = t.closest('[data-delete-block]');
    if (delBlock) return run(delBlock, () => api(`/api/admin/blocks/${delBlock.dataset.deleteBlock}`, { method: 'DELETE' }), 'Créneau rouvert.');
    const edit = t.closest('[data-edit-product]');
    if (edit) { data.editing = edit.dataset.editProduct; root.innerHTML = layout(); $('#product-form', root).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (t.closest('[data-cancel-edit]')) { data.editing = null; root.innerHTML = layout(); return; }
    const delProduct = t.closest('[data-delete-product]');
    if (delProduct) {
      const product = data.products.find((x) => x.id === delProduct.dataset.deleteProduct);
      if (!(await ask({ title: 'Supprimer ce produit ?', message: `« ${product?.name} » disparaîtra de la carte. Pour le retirer temporairement, masquez-le plutôt.`, confirmLabel: 'Supprimer', danger: true }))) return;
      return run(delProduct, () => api(`/api/admin/products/${delProduct.dataset.deleteProduct}`, { method: 'DELETE' }), 'Produit supprimé.');
    }
    const move = t.closest('[data-move-slide]');
    if (move) return run(move, () => api(`/api/admin/carousel/${move.dataset.moveSlide}`, { method: 'PATCH', body: { move: move.dataset.move } }));
    const archive = t.closest('[data-archive-slide]');
    if (archive) {
      if (!(await ask({ title: `Exposer « ${archive.dataset.title} » ?`, message: 'La photo quitte le carrousel de l’accueil et rejoint l’exposition, datée de cette semaine (modifiable ensuite).', confirmLabel: 'Exposer' }))) return;
      return run(archive, () => api(`/api/admin/carousel/${archive.dataset.archiveSlide}/archive`, { method: 'POST', body: {} }), 'Burger ajouté à l’exposition.');
    }
    const delExhibit = t.closest('[data-delete-exhibit]');
    if (delExhibit) {
      if (!(await ask({ title: 'Retirer cette photo de l’exposition ?', confirmLabel: 'Retirer', danger: true }))) return;
      return run(delExhibit, () => api(`/api/admin/exhibits/${delExhibit.dataset.deleteExhibit}`, { method: 'DELETE' }), 'Photo retirée de l’exposition.');
    }
    const delSlide = t.closest('[data-delete-slide]');
    if (delSlide) {
      if (!(await ask({ title: 'Supprimer cette photo du carrousel ?', confirmLabel: 'Supprimer', danger: true }))) return;
      return run(delSlide, () => api(`/api/admin/carousel/${delSlide.dataset.deleteSlide}`, { method: 'DELETE' }), 'Photo supprimée.');
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id === 'client-filter') {
      const q = event.target.value.trim().toLowerCase();
      $$('#client-rows > li', root).forEach((li) => { li.hidden = q && !li.dataset.search.includes(q); });
    }
  });

  root.addEventListener('change', async (event) => {
    const t = event.target;
    if (t.id === 'admin-date' && t.value) { data.date = t.value; return run(null, async () => {}); }
    if (t.matches('[data-service]') && !t.closest('form') && t.dataset.service !== 'requireValidation') {
      const on = t.checked;
      return run(null, () => api('/api/admin/services', { method: 'PATCH', body: { [t.dataset.service]: on } }),
        `${t.dataset.service === 'clickCollectEnabled' ? 'Click & collect' : 'Réservations en ligne'} ${on ? 'ouvert' : 'fermé'} sur le site.`);
    }
    if (t.matches('form [data-service], [data-service="requireValidation"]')) {
      const on = t.checked;
      const labels = { requireValidation: on ? 'Validation manuelle activée.' : 'Les nouveaux comptes seront validés automatiquement.' };
      return run(null, () => api('/api/admin/services', { method: 'PATCH', body: { [t.dataset.service]: on } }), labels[t.dataset.service] || (on ? 'Service ouvert sur le site.' : 'Service fermé sur le site.'));
    }
    if (t.matches('[data-soldout]')) {
      const on = t.checked;
      const name = data.products.find((x) => x.id === t.dataset.soldout)?.name || 'Produit';
      return run(null, () => api(`/api/admin/products/${t.dataset.soldout}/soldout`, { method: 'PATCH', body: { soldOut: on } }), on ? `${name} : épuisé pour aujourd’hui.` : `${name} : de nouveau disponible.`);
    }
    if (t.matches('[data-toggle-product]')) {
      const p = data.products.find((x) => x.id === t.dataset.toggleProduct);
      return run(null, () => api(`/api/admin/products/${p.id}`, { method: 'PATCH', body: { ...p, available: t.checked } }), t.checked ? 'Produit disponible.' : 'Produit masqué.');
    }
    if (t.matches('[data-status-id]')) {
      const kind = t.dataset.statusKind;
      const status = t.value;
      let reason;
      if (status === 'CANCELLED' && kind === 'reservations') {
        reason = await ask({ title: 'Refuser cette réservation ?', message: 'Le créneau sera libéré.', input: { label: 'Motif communiqué au client', minLength: 3, maxLength: 300, placeholder: 'Ex. Fermeture exceptionnelle' }, confirmLabel: 'Refuser', danger: true });
      } else if (status === 'CANCELLED' || status === 'COLLECTED') {
        reason = await ask({ title: status === 'CANCELLED' ? 'Annuler cette commande ?' : 'Commande retirée et payée ?', message: status === 'CANCELLED' ? 'Le créneau sera libéré.' : 'Les points de fidélité seront crédités au client.', confirmLabel: 'Confirmer', danger: status === 'CANCELLED' });
      }
      if (reason === false) { await refresh(); return; }
      return run(null, () => api(`/api/admin/${kind}/${t.dataset.statusId}`, { method: 'PATCH', body: { status, ...(typeof reason === 'string' ? { reason } : {}) } }), 'Statut mis à jour.');
    }
  });

  root.addEventListener('submit', async (event) => {
    const form = event.target;
    event.preventDefault();
    const button = form.querySelector('button:not([type=button])');
    const fd = new FormData(form);
    const minutes = (v) => toMinutes(String(v));
    if (form.id === 'cc-form' || form.id === 'res-form') {
      const key = form.id === 'cc-form' ? 'clickCollectMessage' : 'reservationsMessage';
      return run(button, () => api('/api/admin/services', { method: 'PATCH', body: { [key]: fd.get(key) } }), 'Message enregistré.');
    }
    if (form.id === 'settings-form') {
      return run(button, () => api('/api/admin/settings', { method: 'PATCH', body: {
        slotIntervalMinutes: Number(fd.get('slotIntervalMinutes')), reservationCapacity: Number(fd.get('reservationCapacity')), pickupCapacity: Number(fd.get('pickupCapacity')),
        pickupLeadMinutes: Number(fd.get('pickupLeadMinutes')),
        lunchStartMinutes: minutes(fd.get('lunchStartMinutes')), lunchEndMinutes: minutes(fd.get('lunchEndMinutes')),
        dinnerStartMinutes: minutes(fd.get('dinnerStartMinutes')), dinnerEndMinutes: minutes(fd.get('dinnerEndMinutes')),
        openWeekdays: fd.getAll('weekdays').map(Number),
      } }), 'Créneaux mis à jour.');
    }
    if (form.id === 'block-form') {
      return run(button, () => api('/api/admin/blocks', { method: 'POST', body: { date: fd.get('date'), time: fd.get('time') || null, kind: fd.get('kind'), reason: fd.get('reason') } }), 'Fermeture enregistrée.');
    }
    if (form.id === 'chift-form') {
      return run(button, () => api('/api/admin/chift', { method: 'PATCH', body: {
        enabled: fd.has('enabled'), accountId: fd.get('accountId'), clientId: fd.get('clientId'), clientSecret: fd.get('clientSecret'),
        consumerId: fd.get('consumerId'), locationId: fd.get('locationId') || '', webhookSecret: fd.get('webhookSecret'),
      } }), 'Réglages Chift enregistrés.');
    }
    if (form.dataset.slideTitle) {
      return run(button, () => api(`/api/admin/carousel/${form.dataset.slideTitle}`, { method: 'PATCH', body: { title: fd.get('title') } }), 'Nom du burger enregistré.');
    }
    if (form.id === 'admin-password-form') {
      if (fd.get('newPassword') !== fd.get('confirmPassword')) return toast('Les deux nouveaux mots de passe ne sont pas identiques.', 'error');
      return busy(button, async () => {
        try {
          await api('/api/me/password', { method: 'PATCH', body: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') } });
          form.reset();
          toast('Mot de passe changé. Les autres appareils sont déconnectés.');
        } catch (e) { toast(e.message, 'error'); }
      });
    }
    if (form.id === 'admin-profile-form') {
      return run(button, async () => { state.user = (await api('/api/me', { method: 'PATCH', body: { name: fd.get('name') } })).user; }, 'Nom enregistré.');
    }
    if (form.id === 'caisse-form') {
      return run(button, () => api('/api/admin/caisse', { method: 'PATCH', body: {
        enabled: fd.has('enabled'), reservationThreshold: Number(fd.get('reservationThreshold')), coversThreshold: Number(fd.get('coversThreshold')),
        blockReservations: fd.has('blockReservations'), blockPickup: fd.has('blockPickup'),
      } }), 'Règles de la caisse enregistrées.');
    }
    if (form.id === 'product-form') {
      const editing = data.editing;
      const body = { name: fd.get('name'), category: fd.get('category'), description: fd.get('description'), priceCents: Math.round(Number(fd.get('priceEuros')) * 100), available: fd.has('available') };
      return run(button, async () => {
        await api(`/api/admin/products${editing ? '/' + editing : ''}`, { method: editing ? 'PATCH' : 'POST', body });
        data.editing = null;
      }, editing ? 'Produit enregistré.' : 'Produit ajouté à la carte.');
    }
    if (form.id === 'content-form') {
      return run(button, () => api('/api/admin/content', { method: 'PATCH', body: Object.fromEntries(fd) }), 'Contenu du site mis à jour.');
    }
    if (form.id === 'slide-form') {
      return run(button, async () => {
        fd.set('image', await shrinkImage(fd.get('image')));
        await api('/api/admin/carousel', { method: 'POST', body: fd });
      }, 'Photo ajoutée au carrousel.');
    }
    if (form.id === 'expo-form') {
      const files = fd.getAll('images').filter((f) => f && f.size);
      if (!files.length) return toast('Choisissez au moins une photo.', 'error');
      const progress = $('#expo-progress', root);
      let done = 0;
      const failed = [];
      return run(button, async () => {
        for (const file of files) {
          progress.textContent = `Envoi ${done + failed.length + 1} / ${files.length}…`;
          const one = new FormData();
          one.set('image', await shrinkImage(file));
          one.set('title', fd.get('title') || '');
          one.set('weekOf', fd.get('weekOf') || '');
          try { await api('/api/admin/exhibits', { method: 'POST', body: one }); done++; } catch (e) { failed.push(`${file.name} : ${e.message}`); }
        }
        if (failed.length) toast(`${failed.length} photo(s) refusée(s) : ${failed.join(' · ')}`, 'error');
      }, `${files.length > 1 ? 'Photos ajoutées' : 'Photo ajoutée'} à l’exposition.`);
    }
    if (form.dataset.exhibitForm) {
      return run(button, () => api(`/api/admin/exhibits/${form.dataset.exhibitForm}`, { method: 'PATCH', body: { title: fd.get('title'), weekOf: fd.get('weekOf') || null } }), 'Photo mise à jour.');
    }
  });
}
