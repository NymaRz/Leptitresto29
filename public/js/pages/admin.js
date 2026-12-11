// Back-office du restaurant.

import { $, $$, esc, money, parisNow, addDays, weekdayOf, DAY_SHORT, dateLong, dateShort, dateFull, clock, toMinutes, statusBadge, STATUS, icon, toast, ask, busy, safeImage } from '../util.js';
import { api } from '../api.js';
import { state, loadPublic } from '../store.js';
import { shrinkImage } from '../photo-edit.js';
import { newBurger, editBurgerInfo } from '../planche-editor.js';
import { ALLERGENS, allergenText, suggestAllergens } from '../allergens.js';

const SECTIONS = [
  { group: 'Au quotidien', items: [
    { id: '', label: 'Aujourd’hui', icon: 'home' },
    { id: 'frequentation', label: 'Fréquentation', icon: 'chart' },
    { id: 'cuisine', label: 'Cuisine en direct', icon: 'flame' },
    { id: 'clients', label: 'Clients', icon: 'users' },
  ] },
  { group: 'Le site', items: [
    { id: 'carte', label: 'La carte', icon: 'burger' },
    { id: 'planche', label: 'La planche des burgers', icon: 'image' },
    { id: 'carrousel', label: 'Ancien carrousel', icon: 'image', hidden: true },
    { id: 'exposition', label: 'Exposition', icon: 'star' },
    { id: 'contenu', label: 'Textes du site', icon: 'text' },
  ] },
  { group: 'Réglages', items: [
    { id: 'creneaux', label: 'Horaires & services', icon: 'sliders' },
    { id: 'liaison', label: 'Relier la caisse', icon: 'bolt' },
    { id: 'caisse', label: 'Caisse L’Addition', icon: 'plug' },
    { id: 'compte', label: 'Mon compte', icon: 'lock' },
  ] },
];
const ALL_SECTIONS = SECTIONS.flatMap((g) => g.items);
const CATEGORY_LABELS = { BURGER: 'Burgers, plats & formules', ACCOMPAGNEMENT: 'Accompagnements & p’tits plus', BOISSON: 'Boissons', DESSERT: 'Desserts' };
const BLOCK_LABELS = { all: 'Tables et à emporter', reservation: 'Tables seulement', pickup: 'À emporter seulement' };

const MAX_BOARD = 6;
const data = { burgers: [], section: '', addingProduct: false, allergenWalk: false, period: 'day', date: parisNow().date, overview: null, kitchen: null, products: [], blocks: [], caisse: null, editing: null, exhibits: [], chift: null, chiftLocations: [], google: null, googleCandidates: [] };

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
  if (!ALL_SECTIONS.some((s) => s.id === data.section)) data.section = '';
  if (!isAdmin()) return;
  const tasks = [api(`/api/admin/overview?period=${data.period}&date=${data.date}`).then((r) => { data.overview = r; })];
  if (data.section === 'planche') tasks.push(api('/api/admin/burgers').then((r) => { data.burgers = r.burgers; }));
  if (data.section === 'carte' || data.section === 'cuisine' || data.section === 'planche') tasks.push(api('/api/admin/products').then((r) => { data.products = r.products; }));
  if (data.section === 'cuisine') tasks.push(api(`/api/admin/overview?period=day&date=${parisNow().date}`).then((r) => { data.kitchen = r; }));
  if (data.section === 'creneaux') tasks.push(api('/api/admin/blocks').then((r) => { data.blocks = r.blocks; }));
  if (data.section === 'caisse' || data.section === 'liaison') tasks.push(api('/api/admin/caisse').then((r) => { data.caisse = r; }), api('/api/admin/chift').then((r) => { data.chift = r; }));
  if (data.section === 'contenu' || data.section === 'carrousel') tasks.push(loadPublic());
  if (data.section === 'contenu') tasks.push(api('/api/admin/google').then((r) => { data.google = r; }));
  if (data.section === 'exposition') tasks.push(api('/api/admin/exhibits').then((r) => { data.exhibits = r.exhibits; }));
  if (data.section === 'frequentation') tasks.push(api('/api/admin/stats').then((r) => { data.stats = r; }));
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

const FINAL = ['COLLECTED', 'CANCELLED', 'COMPLETED'];
function statusControl(kind, record) {
  if (FINAL.includes(record.status)) return statusBadge(record.status);
  const options = kind === 'orders' ? ['TO_PREPARE', 'PREPARING', 'READY', 'COLLECTED', 'CANCELLED'] : ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
  const tone = STATUS[record.status]?.[1] || 'wait';
  return `<select class="select select--sm select--status tone-${tone}" data-status-kind="${kind}" data-status-id="${record.id}" aria-label="Statut">
    ${options.map((v) => `<option value="${v}" ${record.status === v ? 'selected' : ''}>${esc(STATUS[v][0])}</option>`).join('')}
  </select>`;
}

const pendingCount = () => (data.overview?.customers || []).filter((c) => !c.verified).length;
const telOf = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

// ---------- Aujourd'hui (tableau de bord) ----------

function todoCard({ tone, iconName, title, text, href, cta }) {
  return `<article class="todo__card todo__card--${tone}">${icon(iconName, 22)}
    <strong>${esc(title)}</strong><p>${esc(text)}</p>
    ${href ? `<a class="btn btn--sm ${tone === 'hot' ? 'btn--gold' : 'btn--ink'}" href="${href}">${esc(cta)}</a>` : ''}
  </article>`;
}

function dashboard() {
  const o = data.overview;
  const settings = o.settings;
  const now = parisNow();
  const isToday = data.period === 'day' && data.date === now.date;
  const lastDay = addDays(o.end, -1);
  const range = data.period === 'day' ? dateFull(o.start) : `Du ${dateShort(o.start)} au ${dateShort(lastDay)}`;
  const live = (list) => list.filter((x) => x.status !== 'CANCELLED');
  const covers = live(o.reservations).reduce((s, r) => s + r.guests, 0);
  const revenue = live(o.orders).reduce((s, x) => s + x.subtotalCents, 0);
  const when = (x) => `<div class="row__time">${esc(x.time.replace(':', 'h'))}${data.period === 'day' ? '' : `<small>${esc(DAY_SHORT[weekdayOf(x.date)])} ${Number(x.date.slice(8))}</small>`}</div>`;

  // Ce qu'il y a à faire, en clair.
  const todo = [];
  const pending = pendingCount();
  if (pending) todo.push({ tone: 'warn', iconName: 'users', title: `${pending} client${pending > 1 ? 's' : ''} à valider`, text: 'Vérifiez le nom et le téléphone, puis validez : sans cela, ils ne peuvent ni commander ni réserver.', href: '/admin/clients', cta: 'Valider les comptes' });
  if (isToday) {
    const toCook = o.orders.filter((x) => ['TO_PREPARE', 'PREPARING'].includes(x.status)).length;
    const ready = o.orders.filter((x) => x.status === 'READY').length;
    if (toCook) todo.push({ tone: 'hot', iconName: 'flame', title: `${toCook} commande${toCook > 1 ? 's' : ''} à préparer`, text: 'Lancez-les puis marquez-les prêtes : le client est prévenu sur son téléphone.', href: '/admin/cuisine', cta: 'Ouvrir la cuisine' });
    if (ready) todo.push({ tone: 'ok', iconName: 'bag', title: `${ready} commande${ready > 1 ? 's' : ''} prête${ready > 1 ? 's' : ''}`, text: 'En attente du client. Marquez-la retirée quand il est passé.', href: '/admin/cuisine', cta: 'Voir la cuisine' });
    const next = o.reservations.filter((r) => ['PENDING', 'CONFIRMED'].includes(r.status) && toMinutes(r.time) >= now.minutes).sort((a, b) => a.time.localeCompare(b.time))[0];
    if (next) todo.push({ tone: 'info', iconName: 'calendar', title: `Prochaine table : ${next.time.replace(':', 'h')}`, text: `${next.name} · ${next.guests} personne${next.guests > 1 ? 's' : ''}${next.note ? ` · ${next.note}` : ''}`, href: telOf(next.phone), cta: 'Appeler' });
  }
  const todoHtml = `<section class="todo" aria-label="À faire">${todo.length ? todo.map(todoCard).join('') : todoCard({ tone: 'ok', iconName: 'check', title: 'Tout est à jour', text: isToday ? 'Rien à faire pour le moment.' : 'Choisissez « Journée » et la date d’aujourd’hui pour voir ce qu’il reste à faire.' })}</section>`;

  const row = (x, kind) => `<li class="row${x.status === 'CANCELLED' ? ' is-off' : ''}" title="${esc(x.email)}">
    ${when(x)}
    <div class="row__body"><strong>${esc(x.name)}</strong>
      <span>${kind === 'orders' ? `Total ${money(x.subtotalCents)}` : `${x.guests} personne${x.guests > 1 ? 's' : ''}`} · <a href="${telOf(x.phone)}">${esc(x.phone)}</a></span>
      ${kind === 'orders' ? `<p class="row__items">${x.items.map((i) => `${i.quantity} × ${esc(i.productName)}`).join('<br>')}</p>` : ''}
      ${x.note ? `<p class="row__note">« ${esc(x.note)} »</p>` : ''}</div>
    <div class="row__side">${statusControl(kind, x)}</div>
  </li>`;

  return `${head(isToday ? dateFull(now.date) : 'Suivi', isToday ? 'Aujourd’hui.' : `${{ day: 'La journée', week: 'La semaine', month: 'Le mois' }[data.period]}.`, '')}
    ${todoHtml}
    <section class="services-bar" aria-label="Services sur le site">
      ${serviceSwitch('clickCollectEnabled', 'Click & collect', settings.clickCollectEnabled, 'Ouvert : les clients peuvent commander', 'Fermé sur le site')}
      ${serviceSwitch('reservationsEnabled', 'Réservations en ligne', settings.reservationsEnabled, 'Ouvertes : les clients peuvent réserver', 'Fermées sur le site')}
    </section>
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Période">${[['day', 'Journée'], ['week', 'Semaine'], ['month', 'Mois']].map(([v, l]) => `<button type="button" data-period="${v}" aria-pressed="${data.period === v}">${l}</button>`).join('')}</div>
      <strong class="toolbar__range">${esc(range)}</strong>
      <label class="field field--inline"><span>Date</span><input type="date" id="admin-date" value="${esc(data.date)}"></label>
    </div>
    <section class="kpis">
      <article><span>Tables</span><strong>${live(o.reservations).length}</strong><small>${covers} couvert${covers > 1 ? 's' : ''}</small></article>
      <article><span>Commandes</span><strong>${live(o.orders).length}</strong><small>${money(revenue)} au total</small></article>
      <article><span>Clients à valider</span><strong>${pending}</strong><small>${pending ? '<a href="/admin/clients">Valider maintenant</a>' : 'Tout est à jour'}</small></article>
    </section>
    <div class="admin-cols">
      <section class="card">
        <header class="card__head"><p class="eyebrow">Sur place</p><h2>Réservations</h2><p>Changez le statut avec la liste : « Terminée » quand la table est partie.</p></header>
        ${o.reservations.length ? `<ul class="rows">${o.reservations.map((r) => row(r, 'reservations')).join('')}</ul>` : '<p class="muted">Aucune réservation sur cette période.</p>'}
      </section>
      <section class="card">
        <header class="card__head"><p class="eyebrow">À emporter</p><h2>Commandes</h2><p>Plus simple au quotidien : la <a href="/admin/cuisine">cuisine en direct</a>.</p></header>
        ${o.orders.length ? `<ul class="rows">${o.orders.map((x) => row(x, 'orders')).join('')}</ul>` : '<p class="muted">Aucune commande sur cette période.</p>'}
      </section>
    </div>`;
}

// ---------- Cuisine en direct ----------

const KITCHEN_COLS = [['TO_PREPARE', 'À préparer'], ['PREPARING', 'En préparation'], ['READY', 'Prêtes']];
const NEXT_STEP = { TO_PREPARE: ['PREPARING', 'Lancer en cuisine', 'btn--ink'], PREPARING: ['READY', 'Commande prête', 'btn--gold'], READY: ['COLLECTED', 'Commande retirée', 'btn--ink'] };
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
    <p class="tiny">Total ${money(o.subtotalCents)}</p>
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
    <p class="kitchen-done">${done.length} commande${done.length > 1 ? 's' : ''} retirée${done.length > 1 ? 's' : ''} aujourd’hui · ${money(done.reduce((sum, o) => sum + o.subtotalCents, 0))} au total.</p>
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
    <p>Total : <strong>${money(o.subtotalCents)}</strong></p>`;
  document.body.append(box);
  window.print();
}

// ---------- Clients ----------

function clientRow(c) {
  return `<li class="row" data-search="${esc(`${c.name} ${c.email} ${c.phone}`.toLowerCase())}">
    <div class="row__avatar" aria-hidden="true">${esc(c.name.trim().charAt(0).toUpperCase())}</div>
    <div class="row__body"><strong>${esc(c.name)}</strong><span><a href="${telOf(c.phone)}">${esc(c.phone)}</a> · ${esc(c.email)}</span></div>
    <div class="row__side">${c.verified
      ? `<span class="badge badge--ok">Validé</span>
        <button type="button" class="btn btn--sm btn--ghost" data-customer="${c.id}" data-verified="false" title="Le client ne pourra plus commander ni réserver">Bloquer</button>
        <button type="button" class="btn btn--sm btn--ghost" data-reset-password="${c.id}" data-name="${esc(c.name)}">${icon('lock', 16)}Mot de passe provisoire</button>
        <button type="button" class="btn btn--sm btn--ghost btn--danger-ghost" data-delete-customer="${c.id}" data-name="${esc(c.name)}">${icon('trash', 16)}Supprimer</button>`
      : `<span class="badge badge--wait">À valider</span>
        <button type="button" class="btn btn--sm btn--ink" data-customer="${c.id}" data-verified="true">${icon('check', 16)}Valider</button>
        <button type="button" class="btn btn--sm btn--ghost btn--danger-ghost" data-delete-customer="${c.id}" data-name="${esc(c.name)}">Refuser</button>`}
    </div>
  </li>`;
}

function clients() {
  const list = data.overview.customers;
  const waiting = list.filter((c) => !c.verified);
  const ok = list.filter((c) => c.verified);
  const manual = data.overview.settings.requireValidation;
  return `${head('Clients', 'Vos clients.', manual ? 'Un nouveau compte doit être validé avant de pouvoir commander ou réserver. Un client abusif se bloque en un clic.' : 'Attention : la validation des comptes est désactivée (Réglages › Horaires & services).')}
    <div class="toolbar">
      <label class="search-field">${icon('search', 18)}<input type="search" id="client-filter" placeholder="Nom, e-mail ou téléphone" aria-label="Rechercher un client"></label>
      <strong class="toolbar__range">${list.length} compte${list.length > 1 ? 's' : ''}</strong>
    </div>
    <div id="client-rows" class="stack">
      <section class="card${waiting.length ? ' card--attention' : ''}">
        <header class="card__head"><h2>À valider (${waiting.length})</h2><p>${waiting.length ? 'Vérifiez que le nom et le téléphone sont crédibles. En cas de doute, appelez avant de valider. « Refuser » supprime le compte.' : 'Aucun compte en attente.'}</p></header>
        ${waiting.length ? `<ul class="rows">${waiting.map(clientRow).join('')}</ul>` : ''}
      </section>
      <section class="card">
        <header class="card__head"><h2>Clients validés (${ok.length})</h2><p>Mot de passe oublié : générez un mot de passe provisoire et donnez-le au client par téléphone.</p></header>
        ${ok.length ? `<ul class="rows">${ok.map(clientRow).join('')}</ul>` : '<p class="muted">Aucun client validé pour le moment.</p>'}
      </section>
    </div>`;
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
  const hint = (t) => `<small class="field__hint">${esc(t)}</small>`;
  const serviceForm = (id, key, msgKey, title, text) => `<form class="card stack" id="${id}">
    <header class="card__head"><h2>${esc(title)}</h2><p>${esc(text)}</p></header>
    ${serviceSwitch(key, s[key] ? 'Ouvert sur le site' : 'Fermé sur le site', s[key], 'Les clients peuvent passer par le site.', 'Le site affiche le message ci-dessous.')}
    <label class="field"><span>Message affiché si c’est fermé</span><textarea name="${msgKey}" maxlength="200" rows="2" placeholder="Ex. Pause hivernale, retour le 3 mars.">${esc(s[msgKey] || '')}</textarea></label>
    <div class="form-actions form-actions--end"><button class="btn btn--ink btn--sm">Enregistrer le message</button></div>
  </form>`;
  return `${head('Réglages', 'Horaires & services.', 'Ce que les clients peuvent faire sur le site, et quand.')}
    <div class="admin-cols">
      ${serviceForm('cc-form', 'clickCollectEnabled', 'clickCollectMessage', 'Click & collect', 'Commandes à emporter, avec retrait sur créneau.')}
      ${serviceForm('res-form', 'reservationsEnabled', 'reservationsMessage', 'Réservations en ligne', 'Tables réservées depuis le site.')}
    </div>
    <form class="card" id="settings-form">
      <header class="card__head"><h2>Jours et heures d’ouverture</h2><p>Les créneaux proposés aux clients en découlent.</p></header>
      <fieldset class="field"><legend>Jours d’ouverture</legend><div class="check-row">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="check-pill"><input type="checkbox" name="weekdays" value="${d}" ${s.openWeekdays.includes(d) ? 'checked' : ''}><span>${DAY_SHORT[d]}</span></label>`).join('')}</div></fieldset>
      <div class="form-grid form-grid--4 form-section">
        <label class="field"><span>Midi : ouverture</span><input name="lunchStartMinutes" type="time" required value="${clock(s.lunchStartMinutes)}"></label>
        <label class="field"><span>Midi : fermeture</span><input name="lunchEndMinutes" type="time" required value="${clock(s.lunchEndMinutes)}"></label>
        <label class="field"><span>Soir : ouverture</span><input name="dinnerStartMinutes" type="time" required value="${clock(s.dinnerStartMinutes)}"></label>
        <label class="field"><span>Soir : fermeture</span><input name="dinnerEndMinutes" type="time" required value="${clock(s.dinnerEndMinutes)}"></label>
      </div>
      <h3 class="form-title">Capacités</h3>
      <div class="form-grid form-grid--4">
        <label class="field"><span>Écart entre créneaux</span><select class="select" name="slotIntervalMinutes">${[5, 10, 15, 20, 30].map((v) => `<option value="${v}" ${s.slotIntervalMinutes === v ? 'selected' : ''}>${v} minutes</option>`).join('')}</select>${hint('12h00, 12h15, 12h30…')}</label>
        <label class="field"><span>Tables par créneau</span><input name="reservationCapacity" type="number" min="1" max="30" required value="${s.reservationCapacity}">${hint('Réservations acceptées à la même heure.')}</label>
        <label class="field"><span>Retraits par créneau</span><input name="pickupCapacity" type="number" min="1" max="80" required value="${s.pickupCapacity}">${hint('Commandes à emporter à la même heure.')}</label>
        <label class="field"><span>Délai de préparation</span><input name="pickupLeadMinutes" type="number" min="0" max="240" required value="${s.pickupLeadMinutes ?? 15}">${hint('En minutes, avant un retrait.')}</label>
      </div>
      <div class="form-actions form-actions--end"><button class="btn btn--ink">Enregistrer les horaires</button></div>
    </form>
    <section class="card">
      <header class="card__head"><h2>Validation des comptes clients</h2><p>Recommandé : activée. Un client ne peut commander ou réserver qu’après votre validation, ce qui évite les abus.</p></header>
      ${serviceSwitch('requireValidation', 'Validation des comptes', s.requireValidation, 'Activée : vous validez chaque nouveau client.', 'Désactivée : les nouveaux comptes peuvent commander tout de suite.')}
    </section>
    <section class="card">
      <header class="card__head"><h2>Fermetures exceptionnelles</h2><p>Congés, privatisation… Fermez une journée entière ou un seul créneau.</p></header>
      <form id="block-form" class="form-grid form-grid--4">
        <label class="field"><span>Date</span><input name="date" type="date" required min="${today}" max="${addDays(today, 365)}"></label>
        <label class="field"><span>Créneau</span><select class="select" name="time"><option value="">Toute la journée</option>${slotTimes(s).map((t) => `<option value="${t}">${t.replace(':', 'h')}</option>`).join('')}</select></label>
        <label class="field"><span>Ce qui ferme</span><select class="select" name="kind">${Object.entries(BLOCK_LABELS).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
        <label class="field"><span>Motif</span><input name="reason" maxlength="120" placeholder="Ex. Congés, privatisation">${hint('Affiché aux clients pour une journée entière.')}</label>
        <div class="form-grid__actions"><button class="btn btn--ink">Ajouter la fermeture</button></div>
      </form>
      ${data.blocks.length ? `<ul class="rows">${data.blocks.map((b) => `<li class="row">
        <div class="row__time">${b.time ? esc(b.time.replace(':', 'h')) : icon('calendar')}</div>
        <div class="row__body"><strong>${esc(dateFull(b.date))}${b.time ? '' : ' · toute la journée'}</strong><span>${esc(BLOCK_LABELS[b.kind])}${b.reason ? ` · ${esc(b.reason)}` : ''}</span></div>
        <div class="row__side"><button type="button" class="btn btn--sm btn--ghost" data-delete-block="${b.id}">${icon('trash', 16)}Rouvrir</button></div>
      </li>`).join('')}</ul>` : '<p class="muted">Aucune fermeture programmée.</p>'}
    </section>`;
}

// ---------- Relier la caisse : guide pas à pas ----------
// Écrit pour être suivi sans connaissances techniques : une action par ligne, « c'est bon quand… »,
// « bloqué ? ». Le site coche lui-même les étapes qu'il peut vérifier.

const WHERE = {
  laddition: 'Chez L’Addition',
  chift: 'Chez Chift',
  both: 'L’Addition + Chift',
  site: 'Ici, sur le site',
  contact: 'Téléphone ou e-mail',
};
const outLink = (href, label) => `<a class="btn btn--sm btn--ghost" href="${href}" target="_blank" rel="noopener noreferrer">${icon('external', 16)}${esc(label)}</a>`;
const copyBox = (id, value) => `<div class="copybox"><textarea id="${id}" readonly rows="9" aria-label="Message à copier">${esc(value)}</textarea><button type="button" class="btn btn--sm btn--ink" data-copy="${id}">Copier le message</button></div>`;
const stamp = (iso) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso));

function guideSteps(path) {
  const c = data.caisse;
  const ch = data.chift || { config: {} };
  const cfg = ch.config;
  const name = state.content?.restaurantName || 'Le P’tit Resto 29';
  const hint = (t) => `<small class="field__hint">${esc(t)}</small>`;

  const premium = {
    id: 'premium', where: 'laddition', time: '5 min', title: 'Vérifie que tu as L’Addition Premium',
    html: `<p>Toutes les liaisons avec L’Addition demandent l’abonnement <b>Premium</b>. On vérifie d’abord ça.</p>
      <ol class="gdo">
        <li>Ouvre le site <b>reporting.laddition.com</b> et connecte-toi avec tes codes L’Addition habituels.</li>
        <li>Clique sur la case <b>« Activation partenaires »</b> (parfois écrite en anglais : <i>Partner Activation</i>).</li>
        ${path === 'chift' ? '<li>Dans la liste, cherche la tuile <b>« Chift »</b>.</li>' : '<li>Tu vois la liste des partenaires de L’Addition : ton abonnement permet les liaisons.</li>'}
      </ol>
      <div class="gstep__links">${outLink('https://reporting.laddition.com', 'Ouvrir le reporting L’Addition')}</div>`,
    ok: path === 'chift' ? 'tu vois la tuile Chift. Un petit cadenas fermé en bas à droite ? C’est normal, on l’ouvre à l’étape 3.' : 'tu vois la case « Activation partenaires » et la liste des partenaires.',
    stuck: 'pas de case « Activation partenaires » ? Il te manque l’abonnement Premium : appelle ton conseiller L’Addition et demande « L’Addition Premium ».',
  };

  const activate = {
    id: 'activer', where: 'site', time: '1 min', title: 'Allume la fermeture automatique',
    auto: () => (path === 'chift' ? cfg.enabled : true) && c.config.enabled,
    html: `<p>Dis au site à partir de quand une heure est « pleine » dans la caisse.</p>
      ${(path === 'chift' ? cfg.enabled : true) && c.config.enabled
        ? `<p class="gstate gstate--ok">${icon('check', 18)}Allumée : une heure ferme sur le site dès ${c.config.reservationThreshold || '—'} réservation(s)${c.config.coversThreshold ? ` ou ${c.config.coversThreshold} couverts` : ''} dans la caisse.</p>
          <div class="gstep__links"><button type="button" class="btn btn--sm btn--ghost" data-guide-off>Éteindre</button><a class="btn btn--sm btn--ghost" href="/admin/caisse">Réglages fins</a></div>`
        : `<form class="gform" data-guide-activate>
          <div class="form-grid">
            <label class="field"><span>Plein à partir de… réservations</span><input name="reservationThreshold" type="number" min="1" max="500" required value="${c.config.reservationThreshold || 4}">${hint('Ex. 4 : dès 4 tables réservées à la même heure dans la caisse, le site ferme cette heure-là.')}</label>
            <label class="field"><span>Ou à partir de… couverts</span><input name="coversThreshold" type="number" min="0" max="2000" value="${c.config.coversThreshold || 0}">${hint('0 = ne pas compter les couverts.')}</label>
          </div>
          <div class="form-actions"><button class="btn btn--ink">${icon('bolt', 18)}Allumer</button></div>
        </form>`}`,
    ok: 'le message vert « Allumée » s’affiche.',
    stuck: 'un message rouge ? Mets au moins 1 dans « réservations ».',
  };

  const sync = c.lastSync;
  const fromChift = sync?.source === 'chift';
  // Seules comptent les données arrivées par le chemin choisi, avec les codes actuels.
  const received = path === 'chift'
    ? Boolean(sync && fromChift && ch.status?.ok && sync.at >= ch.status.at)
    : Boolean(sync && !fromChift && c.tokenCreatedAt && sync.at >= c.tokenCreatedAt);
  const verify = {
    id: 'verifier', where: 'site', time: path === 'chift' ? '1 min, pendant un service' : '1 min, une fois l’envoi branché', title: 'Vérifie que les chiffres arrivent',
    auto: () => received,
    html: `${path === 'chift'
        ? '<p>Attends un service où la caisse a des tickets, puis clique le bouton. Le site va lire la caisse tout de suite (sinon il le fait tout seul toutes les 5 minutes).</p>'
        : '<p>Quand L’Addition t’a dit « c’est branché », clique le bouton pour regarder si leurs chiffres sont arrivés.</p>'}
      ${received
        ? `<p class="gstate gstate--ok">${icon('check', 18)}Dernières données reçues ${esc(stamp(sync.at))}${sync.orders !== undefined ? ` · ${sync.orders} ticket(s) lu(s)` : ''}${sync.slots !== undefined ? ` · ${sync.slots} heure(s) remplie(s)` : ''}.</p>`
        : '<p class="gstate">Rien reçu pour l’instant.</p>'}
      <div class="gstep__links">${path === 'chift' ? '<button type="button" class="btn btn--sm btn--ink" data-chift="sync">Synchroniser maintenant</button>' : '<button type="button" class="btn btn--sm btn--ink" data-guide-refresh>Regarder à nouveau</button>'}</div>`,
    ok: 'tu vois « Dernières données reçues » avec la date d’aujourd’hui.',
    stuck: path === 'chift'
      ? 'rien ne vient ? Vérifie que l’iPad de la caisse est allumé et connecté à internet, puis refais l’étape « Teste depuis le site ».'
      : 'rien ne vient après leur feu vert ? Rappelle L’Addition et vérifie avec eux l’adresse et le code secret.',
  };

  if (path === 'direct') {
    const message = `Bonjour,

Je suis le restaurant ${name}, abonné L’Addition Premium. Je voudrais que ma caisse envoie à mon site internet le nombre de réservations et de couverts par heure, à chaque changement (ou toutes les 5 minutes).

Adresse : PUT ${c.endpoint}
En-tête : Authorization: Bearer <le code secret, que je vous donne à part>
Contenu (JSON) : {"date": "2026-12-24", "slots": [{"time": "19:30", "reservations": 5, "couverts": 18}]}
Chaque envoi remplace la journée indiquée (de la veille jusqu’à 120 jours à l’avance).

Pouvez-vous le mettre en place, ou m’indiquer un partenaire qui sait le faire ?

Merci !`;
    return [
      premium,
      {
        id: 'code', where: 'site', time: '1 min', title: 'Crée le code secret du site',
        auto: () => Boolean(c.tokenCreatedAt), // un code installé chez l'hébergeur ne compte pas : tu ne le connais pas
        html: `<p>Ce code, c’est comme la clé de la maison : la caisse en a besoin pour déposer ses chiffres sur ton site. Ne le donne qu’à L’Addition.</p>
          ${c.tokenCreatedAt
            ? `<p class="gstate gstate--ok">${icon('check', 18)}Code créé ${esc(stamp(c.tokenCreatedAt))}${c.tokenHint ? ` (il finit par « …${esc(c.tokenHint)} »)` : ''}.</p>
              <div class="gstep__links"><button type="button" class="btn btn--sm btn--ghost" data-caisse-token>Créer un nouveau code</button></div>`
            : '<div class="gstep__links"><button type="button" class="btn btn--ink" data-caisse-token>Créer le code secret</button></div>'}`,
        ok: 'le site t’a montré le code et tu l’as noté dans un endroit sûr (il ne s’affiche qu’une fois).',
        stuck: 'code perdu ? Crée-en un nouveau : l’ancien arrête de marcher, donne le nouveau à L’Addition.',
      },
      {
        id: 'demande', where: 'contact', time: '10 min, puis leur réponse', title: 'Demande à L’Addition de brancher l’envoi',
        html: `<ol class="gdo">
            <li>Appelle ton conseiller L’Addition (ou le support) et dis : « Je voudrais que ma caisse envoie à mon site le nombre de réservations par heure. »</li>
            <li>Envoie-leur ensuite ce message par e-mail (bouton « Copier », puis colle-le dans ton e-mail).</li>
            <li>Donne-leur le code secret <b>à part</b> : au téléphone, ou dans un deuxième e-mail. Jamais dans le même message.</li>
          </ol>
          ${copyBox('msg-laddition', message)}`,
        ok: 'L’Addition (ou un de ses partenaires) te confirme que l’envoi est programmé.',
        stuck: 'ils disent que ce n’est pas possible ? Pas grave : prends le chemin A (Chift), que tu peux finir tout seul.',
        extra: '<button type="button" class="btn btn--sm btn--ghost" data-guide-path="chift">Passer au chemin A (Chift)</button>',
      },
      activate,
      verify,
    ];
  }

  const chiftMessage = `Bonjour,

Je suis le restaurant ${name}. Mon site internet doit lire les tickets de ma caisse L’Addition grâce à votre connecteur L’Addition (API caisse : commandes du jour, heure et nombre de couverts).

Pouvez-vous m’envoyer un devis et m’ouvrir un accès à votre plateforme ? Un seul restaurant, un seul point de vente.

Merci !`;
  const locations = data.chiftLocations || [];
  return [
    premium,
    {
      id: 'chift-compte', where: 'contact', time: '5 min, puis leur réponse', title: 'Demande un compte chez Chift',
      html: `<p>Chift, c’est un « traducteur » entre ta caisse et ton site. C’est payant, sur devis.</p>
        <ol class="gdo">
          <li>Ouvre le site <b>chift.eu</b> et va sur leur page de contact.</li>
          <li>Clique « Copier le message », puis colle-le dans leur formulaire et envoie.</li>
          <li>Attends leur réponse (souvent quelques jours) et signe le devis s’il te va.</li>
        </ol>
        ${copyBox('msg-chift', chiftMessage)}
        <div class="gstep__links">${outLink('https://www.chift.eu', 'Ouvrir chift.eu')}</div>`,
      ok: 'Chift t’envoie un e-mail avec ton accès à leur site (chift.app).',
      stuck: 'pas de réponse après 3 jours ? Renvoie le même message.',
    },
    {
      id: 'deverrouiller', where: 'laddition', time: '5 min, puis leur réponse', title: 'Ouvre le cadenas de la tuile Chift',
      html: `<ol class="gdo">
          <li>Retourne sur <b>reporting.laddition.com</b> → <b>« Activation partenaires »</b> → tuile <b>Chift</b>.</li>
          <li>Le cadenas est fermé ? Clique <b>« Déverrouiller »</b> (<i>Unlock</i>). L’Addition t’envoie un devis.</li>
          <li>Signe le devis. Le cadenas s’ouvre (ça peut prendre quelques jours).</li>
        </ol>
        <div class="gstep__links">${outLink('https://reporting.laddition.com', 'Ouvrir le reporting L’Addition')}</div>`,
      ok: 'le cadenas de la tuile Chift est ouvert.',
      stuck: 'toujours fermé après la signature ? Appelle L’Addition : « J’ai signé le devis Chift, pouvez-vous débloquer la tuile ? »',
    },
    {
      id: 'cle', where: 'chift', time: '5 min', title: 'Crée ta clé chez Chift et recopie-la ici',
      auto: () => Boolean(cfg.accountId && cfg.clientId && ch.secretSet),
      html: `<ol class="gdo">
          <li>Connecte-toi sur <b>chift.app</b> avec l’accès reçu par e-mail.</li>
          <li>Ouvre le menu <b>« API Keys »</b> et clique <b>« Add API Key »</b>. Choisis une clé de <b>production</b> (pas « sandbox » : ça, c’est pour les essais).</li>
          <li>Chift affiche 3 codes. Recopie-les tout de suite ci-dessous, puis clique « Enregistrer ». <b>Attention : le Client Secret ne s’affiche qu’une seule fois.</b></li>
        </ol>
        <div class="gstep__links">${outLink('https://chift.app', 'Ouvrir chift.app')}</div>
        <form class="gform" data-guide-chift autocomplete="off">
          <div class="form-grid">
            <label class="field"><span>Account ID</span><input name="accountId" maxlength="100" spellcheck="false" value="${esc(cfg.accountId || '')}">${hint('En haut à gauche de la page « API Keys ».')}</label>
            <label class="field"><span>Client ID</span><input name="clientId" maxlength="100" spellcheck="false" value="${esc(cfg.clientId || '')}"></label>
            <label class="field"><span>Client Secret</span><input name="clientSecret" type="password" maxlength="500" autocomplete="new-password" placeholder="${ch.secretSet ? '•••••• déjà enregistré' : 'Affiché une seule fois'}"></label>
          </div>
          <div class="form-actions"><button class="btn btn--ink">Enregistrer les codes</button></div>
        </form>`,
      ok: 'le badge « Vérifié par le site » apparaît en bas de cette étape.',
      stuck: 'Client Secret perdu ? Crée une nouvelle clé chez Chift et recopie les 3 nouveaux codes.',
    },
    {
      id: 'consumer', where: 'chift', time: '3 min', title: 'Crée ton restaurant chez Chift',
      auto: () => Boolean(cfg.consumerId),
      html: `<ol class="gdo">
          <li>Sur chift.app, ouvre le menu <b>« Consumers »</b> et clique <b>« Add consumer »</b>.</li>
          <li>Nom : <b>${esc(name)}</b>. Valide.</li>
          <li>Copie son identifiant (<b>Consumer ID</b>) et colle-le ci-dessous.</li>
        </ol>
        <form class="gform" data-guide-chift autocomplete="off">
          <div class="form-grid"><label class="field"><span>Consumer ID</span><input name="consumerId" maxlength="100" spellcheck="false" value="${esc(cfg.consumerId || '')}"></label></div>
          <div class="form-actions"><button class="btn btn--ink">Enregistrer</button></div>
        </form>`,
      ok: 'le badge « Vérifié par le site » apparaît en bas de cette étape.',
      stuck: `tu ne trouves pas ? Écris à Chift : « Pouvez-vous créer le consumer du ${name} et m’envoyer son Consumer ID et son lien de connexion L’Addition ? »`,
    },
    {
      id: 'brancher', where: 'both', time: '10 min', title: 'Branche ta caisse sur Chift',
      html: `<ol class="gdo">
          <li><b>Chez L’Addition</b>, sur la tuile Chift (cadenas ouvert) : clique <b>« Configurer »</b>, puis <b>« Démarrer la configuration »</b>.</li>
          <li>Une clé s’affiche (un long code). Copie-la.</li>
          <li><b>Chez Chift</b>, ouvre ton restaurant (menu « Consumers ») et lance la connexion <b>L’Addition</b>.</li>
          <li>Sur l’écran « Connexion » : écris un nom (ex. « Caisse »), colle la clé, puis clique <b>« Connecter »</b>.</li>
          <li><b>Retourne chez L’Addition</b> et clique <b>« Vérifier la connexion »</b> (<i>Verify Connection</i>).</li>
        </ol>`,
      ok: 'la tuile Chift apparaît dans tes « partenaires actifs » chez L’Addition.',
      stuck: 'clé perdue ? Chez L’Addition, le petit (i) en haut à gauche de la tuile Chift la réaffiche. Et l’iPad de la caisse doit rester connecté à internet.',
    },
    {
      id: 'tester', where: 'site', time: '1 min', title: 'Teste depuis le site',
      auto: () => Boolean(ch.status?.ok),
      html: `<p>Clique le bouton : le site demande à Chift s’il voit bien ta caisse.</p>
        ${ch.status ? (ch.status.ok
          ? `<p class="gstate gstate--ok">${icon('check', 18)}Connexion réussie ${esc(stamp(ch.status.at))}.</p>`
          : `<p class="gstate gstate--ko"><b>Ça n’a pas marché :</b> ${esc(ch.status.error || 'erreur inconnue')}</p>`) : ''}
        <div class="gstep__links"><button type="button" class="btn btn--sm btn--ink" data-chift="test">${icon('plug', 16)}Tester la connexion</button></div>
        ${locations.length > 1 ? `<form class="gform" data-guide-chift>
          <label class="field"><span>Ta caisse a plusieurs points de vente : lequel est le restaurant ?</span><select class="select" name="locationId"><option value="">Tous</option>${locations.map((l) => `<option value="${esc(l.id)}" ${l.id === cfg.locationId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
          <div class="form-actions"><button class="btn btn--ink btn--sm">Enregistrer</button></div>
        </form>` : ''}`,
      ok: 'le message vert « Connexion réussie » s’affiche.',
      stuck: 'lis le message rouge : il dit quelle étape refaire.',
    },
    activate,
    verify,
  ];
}

function liaison() {
  const g = data.caisse.guide || { path: '', done: [] };
  if (!g.path) {
    return `${head('Réglages', 'Relier la caisse.', 'Le guide pas à pas pour brancher ta caisse L’Addition sur le site. Une seule chose à faire à la fois, et le site vérifie pour toi dès qu’il le peut.')}
      <section class="card">
        <header class="card__head"><h2>À quoi ça sert ?</h2></header>
        <ol class="why">
          <li>${icon('calendar', 24)}<span><b>La caisse sait</b> quand la salle est pleine.</span></li>
          <li>${icon('wifi', 24)}<span><b>Elle le dit au site</b>, toute seule.</span></li>
          <li>${icon('check', 24)}<span><b>Le site ferme cette heure-là</b> : personne ne peut réserver une table qui n’existe plus.</span></li>
        </ol>
        <p class="tiny">C’est facultatif : le site marche très bien sans. Tu peux t’arrêter à n’importe quelle étape : le site se souvient où tu en es.</p>
      </section>
      <section class="card">
        <header class="card__head"><h2>Avant de commencer, il te faut</h2></header>
        <ul class="need">
          <li>${icon('lock', 20)}<span>Tes codes du site <b>reporting.laddition.com</b> (les mêmes que d’habitude).</span></li>
          <li>${icon('star', 20)}<span>L’abonnement <b>L’Addition Premium</b> (obligatoire pour toute liaison : l’étape 1 le vérifie).</span></li>
          <li>${icon('bell', 20)}<span>Ta boîte e-mail, pour recevoir les devis.</span></li>
          <li>${icon('external', 20)}<span>Un ordinateur : plus simple qu’un téléphone pour copier-coller.</span></li>
        </ul>
      </section>
      <h2 class="guide-choose">Choisis ton chemin</h2>
      <section class="paths">
        <article class="path-card path-card--best">
          <span class="path-card__tag">Conseillé</span>
          <p class="eyebrow">Chemin A</p><h2>Avec Chift</h2>
          <p>Chift est un service qui sert de traducteur entre ta caisse et ton site.</p>
          <ul class="path-card__facts">
            <li class="is-plus">${icon('check', 18)}Tu peux tout faire toi-même avec ce guide, et le site teste la liaison.</li>
            <li class="is-plus">${icon('check', 18)}Le site voit les tables du jour dans la caisse, mises à jour toutes les 5 minutes.</li>
            <li class="is-minus">${icon('clock', 18)}Deux devis à signer (L’Addition et Chift) : compte 1 à 2 semaines.</li>
          </ul>
          <button type="button" class="btn btn--gold" data-guide-path="chift">Choisir le chemin A</button>
        </article>
        <article class="path-card">
          <p class="eyebrow">Chemin B</p><h2>Directement avec L’Addition</h2>
          <p>L’Addition (ou un de ses partenaires) programme l’envoi des chiffres vers ton site.</p>
          <ul class="path-card__facts">
            <li class="is-plus">${icon('check', 18)}Un seul interlocuteur : L’Addition.</li>
            <li class="is-plus">${icon('check', 18)}Peut aussi envoyer les réservations des jours suivants.</li>
            <li class="is-minus">${icon('close', 18)}Ils doivent accepter de le faire : ce n’est pas garanti.</li>
          </ul>
          <button type="button" class="btn btn--ink" data-guide-path="direct">Choisir le chemin B</button>
        </article>
      </section>
      <p class="guide-hint">${icon('bolt', 18)}<span>Tu hésites ? Prends le <b>chemin A</b> : c’est celui que tu peux finir tout seul.</span></p>`;
  }
  const steps = guideSteps(g.path);
  const states = steps.map((st) => (st.auto ? Boolean(st.auto()) : g.done.includes(st.id)));
  const current = states.indexOf(false);
  const doneCount = states.filter(Boolean).length;
  const label = g.path === 'chift' ? 'Chemin A · avec Chift' : 'Chemin B · directement avec L’Addition';
  return `${head('Réglages', 'Relier la caisse.', 'Fais les étapes dans l’ordre. Chaque étape dit où aller, quoi faire, et comment savoir que c’est bon.')}
    <section class="card guide-progress">
      <div class="guide-progress__top">
        <div><p class="eyebrow">${esc(label)}</p><h2>${current === -1 ? 'C’est fini, bravo !' : `Étape ${current + 1} sur ${steps.length}`}</h2></div>
        <button type="button" class="btn btn--sm btn--ghost" data-guide-path="">Changer de chemin</button>
      </div>
      <progress max="${steps.length}" value="${doneCount}" aria-label="Progression">${doneCount} / ${steps.length}</progress>
      <p class="tiny">${doneCount} étape${doneCount > 1 ? 's' : ''} faite${doneCount > 1 ? 's' : ''} sur ${steps.length}. Le site se souvient où tu en es.</p>
    </section>
    ${current === -1 ? `<section class="card guide-done">${icon('check', 28)}<div><h2>La caisse est reliée.</h2><p>Le site ferme maintenant tout seul une heure pleine dans la caisse. Pour changer les seuils plus tard : <a href="/admin/caisse">Caisse L’Addition</a>.</p></div></section>` : ''}
    <ol class="gsteps">${steps.map((st, i) => `<li class="gstep${states[i] ? ' is-done' : ''}${i === current ? ' is-current' : ''}" id="etape-${st.id}">
      <details ${i === current ? 'open' : ''}>
        <summary>
          <span class="gstep__num" aria-hidden="true">${states[i] ? icon('check', 18) : i + 1}</span>
          <span class="gstep__title"><strong>${esc(st.title)}</strong><small><span class="where where--${st.where}">${esc(WHERE[st.where])}</span><span>${esc(st.time)}</span>${states[i] ? '<span class="where where--done">Fait</span>' : ''}</small></span>
        </summary>
        <div class="gstep__body">
          ${st.html}
          <p class="gstep__ok">${icon('check', 18)}<span><b>C’est bon quand</b> ${esc(st.ok)}</span></p>
          <p class="gstep__stuck"><b>Bloqué ?</b> ${esc(st.stuck.charAt(0).toUpperCase() + st.stuck.slice(1))}</p>
          ${st.extra || ''}
          <div class="gstep__foot">${st.auto
            ? (states[i] ? '<span class="badge badge--ok">Vérifié par le site</span>' : '<span class="badge badge--wait">Le site cochera cette étape tout seul</span>')
            : `<label class="check-pill check-pill--big"><input type="checkbox" data-guide-done="${st.id}" ${states[i] ? 'checked' : ''}><span>${icon('check', 18)}C’est fait</span></label>`}</div>
        </div>
      </details>
    </li>`).join('')}</ol>`;
}

// ---------- Caisse L'Addition ----------

function caisse() {
  const c = data.caisse;
  const cfg = c.config;
  const ch = data.chift;
  const chiftOn = Boolean(ch?.config?.enabled && ch?.status?.ok);
  const directOn = Boolean(c.tokenConfigured && c.lastSync && c.lastSync.source !== 'chift');
  const linked = chiftOn || directOn;
  const fmt = (iso) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso));
  const endpoint = `${location.origin}/api/caisse/v1/creneaux`;
  const example = JSON.stringify({ date: addDays(parisNow().date, 1), slots: [{ time: '19:30', reservations: 5, couverts: 18 }, { time: '20:00', reservations: 2, couverts: 6 }] }, null, 2);
  const sw = (name, on, title, detail) => `<label class="switch-card${on ? ' is-on' : ''}"><input type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span></label>`;
  return `${head('Réglages', 'Caisse L’Addition.', 'Facultatif : le site fonctionne très bien sans. Une fois la caisse reliée, un créneau déjà très chargé en caisse se ferme tout seul sur le site.')}
    <section class="card status-card">
      <div class="status-card__main">${icon('plug', 26)}<div>
        <p class="eyebrow">État</p><h2>${linked ? (cfg.enabled ? 'Caisse reliée' : 'Caisse reliée, fermeture éteinte') : 'Pas encore reliée'}</h2>
        <p>${linked ? (c.lastSync ? `Dernières données reçues le ${esc(fmt(c.lastSync.at))}.` : 'Synchronisation Chift activée.') : 'Rien à faire pour le moment. Le jour où vous voulez relier L’Addition, l’onglet « Relier la caisse » vous guide.'}</p>
      </div></div>
      <div class="status-card__cta">${linked
        ? `<a class="btn btn--sm btn--ghost" href="/admin/liaison">${icon('bolt', 16)}Revoir le guide</a>${cfg.enabled ? '' : '<span class="tiny">Allumez « Fermeture automatique » ci-dessous pour que le site ferme les heures pleines.</span>'}`
        : `<a class="btn btn--gold" href="/admin/liaison">${icon('bolt', 18)}Suivre le guide pas à pas</a><span class="tiny">Expliqué simplement, étape par étape. Le site vérifie lui-même chaque branchement.</span>`}</div>
    </section>
    <form class="card stack" id="caisse-form">
      <header class="card__head"><h2>Fermeture automatique</h2><p>Un créneau du site se ferme dès que la caisse atteint un de ces seuils.</p></header>
      ${sw('enabled', cfg.enabled, 'Fermeture automatique', cfg.enabled ? 'Active.' : 'Inactive : les données de la caisse sont ignorées.')}
      <div class="form-grid">
        <label class="field"><span>Seuil de réservations</span><input name="reservationThreshold" type="number" min="0" max="500" value="${cfg.reservationThreshold}"><small class="field__hint">Fermer dès ce nombre de réservations en caisse.</small></label>
        <label class="field"><span>Seuil de couverts</span><input name="coversThreshold" type="number" min="0" max="2000" value="${cfg.coversThreshold}"><small class="field__hint">0 = ne pas utiliser.</small></label>
      </div>
      ${sw('blockReservations', cfg.blockReservations, 'Fermer la réservation en ligne', 'Sur le créneau saturé.')}
      ${sw('blockPickup', cfg.blockPickup, 'Fermer aussi le click & collect', 'Sur le même créneau.')}
      <div class="form-actions form-actions--end"><button class="btn btn--ink btn--sm">Enregistrer</button></div>
    </form>
    ${c.days.length ? `<section class="card">
      <header class="card__head"><h2>Remplissage reçu de la caisse</h2><p>Les 14 prochains jours.</p></header>
      ${c.days.map((d) => `<h3 class="subhead">${esc(dateLong(d.date))}</h3>
        <table class="table"><thead><tr><th>Créneau</th><th>Résas caisse</th><th>Couverts</th><th>Site</th></tr></thead><tbody>
        ${d.slots.map((v) => `<tr><td>${esc(v.time.replace(':', 'h'))}</td><td>${v.caisse.reservations}</td><td>${v.caisse.covers}</td><td>${v.reservation.blockedBy === 'caisse' ? '<span class="badge badge--off">Fermé par la caisse</span>' : v.reservation.available ? '<span class="badge badge--ok">Ouvert</span>' : `<span class="badge badge--wait">${esc(v.reservation.reason || 'Fermé')}</span>`}</td></tr>`).join('')}
        </tbody></table>`).join('')}
    </section>` : ''}
    <details class="card doc" id="chift">
      <summary class="card__head"><h2>Réglages techniques (Chift)</h2><p>Pour la personne qui installe la connexion avec L’Addition.</p></summary>
      ${chiftInner()}
    </details>
    <details class="card doc">
      <summary class="card__head"><h2>Autre solution : envoi direct par la caisse</h2><p>Pour un intégrateur relié à L’Addition, sans Chift.</p></summary>
      <ol class="steps">
        <li><strong>Offre Premium L’Addition.</strong> Les intégrations partenaires en dépendent.</li>
        <li><strong>Demande d’accès.</strong> Dans l’espace reporting L’Addition, rubrique « Activation partenaires », ou auprès de votre conseiller, demandez l’envoi des réservations vers votre site (ou passez par un intégrateur déjà connecté).</li>
        <li><strong>Code secret du site.</strong> Il se crée en un clic dans « Relier la caisse » (chemin B) et n’est transmis qu’à L’Addition ou à l’intégrateur. ${c.tokenConfigured ? '<span class="badge badge--ok">Code créé</span>' : '<span class="badge badge--wait">Pas encore de code</span>'}</li>
        <li><strong>Envoi des créneaux.</strong> À chaque changement (ou toutes les 5 minutes), la caisse envoie la journée concernée.</li>
      </ol>
      <div class="code"><p><b>PUT</b> ${esc(endpoint)}<br><b>Authorization:</b> Bearer &lt;jeton&gt;<br><b>Content-Type:</b> application/json</p><pre>${esc(example)}</pre></div>
      <p class="tiny">Format accepté aussi : <code>{"date": "…", "reservations": [{"time": "19:30", "couverts": 4}, …]}</code>. Chaque envoi remplace la journée. Lecture côté caisse : <code>GET /api/caisse/v1/creneaux?date=…</code>, <code>/reservations?date=…</code> et <code>/commandes?date=…</code>.</p>
    </details>`;
}

function chiftInner() {
  const ch = data.chift;
  if (!ch) return '';
  const c = ch.config;
  const fmt = (iso) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso));
  const status = ch.status
    ? (ch.status.ok ? `<span class="badge badge--ok">Connexion OK · ${esc(fmt(ch.status.at))}${ch.status.orders !== undefined ? ` · ${ch.status.orders} ticket(s) lus` : ''}</span>` : `<span class="badge badge--off">Échec du dernier test · ${esc(fmt(ch.status.at))}</span> <span class="tiny">${esc(ch.status.error || '')}</span>`)
    : '<span class="badge badge--wait">Jamais testée</span>';
  const field = (name, label, value) => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(value || '')}" maxlength="100" autocomplete="off" spellcheck="false"></label>`;
  const locations = data.chiftLocations;
  return `<p class="chift-status">${status}</p>
    <form id="chift-form" class="stack" autocomplete="off">
      <label class="switch-card${c.enabled ? ' is-on' : ''}"><input type="checkbox" role="switch" name="enabled" ${c.enabled ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span><strong>Synchronisation automatique</strong><small>Lire les tickets de la caisse pendant les services (toutes les 5 minutes).</small></span></label>
      <div class="form-grid">
        ${field('accountId', 'Account ID', c.accountId)}
        ${field('clientId', 'Client ID', c.clientId)}
        <label class="field"><span>Client Secret</span><input name="clientSecret" type="password" maxlength="500" autocomplete="new-password" placeholder="${ch.secretSet ? '•••••• enregistré' : 'Affiché une seule fois par Chift'}"></label>
        ${field('consumerId', 'Consumer ID', c.consumerId)}
        ${locations.length
          ? `<label class="field"><span>Point de vente</span><select class="select" name="locationId"><option value="">Tous les points de vente</option>${locations.map((l) => `<option value="${esc(l.id)}" ${l.id === c.locationId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>`
          : field('locationId', 'Location ID <small>(facultatif)</small>', c.locationId)}
        <label class="field"><span>Secret du webhook <small>(facultatif)</small></span><input name="webhookSecret" type="password" maxlength="500" autocomplete="new-password" placeholder="${ch.webhookSecretSet ? '•••••• enregistré' : 'Défini dans Chift'}"></label>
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
      <summary>Où trouver ces informations ?</summary>
      <ol class="steps">
        <li><strong>Compte Chift</strong> (sur devis) : créez une clé API sur <code>chift.app/api-keys</code>. Vous y trouvez l’Account ID, le Client ID et le Client Secret (affiché une seule fois).</li>
        <li><strong>Le restaurant dans Chift</strong> : créez le « consumer » du P’tit Resto 29 et lancez la connexion L’Addition. Son identifiant est le Consumer ID.</li>
        <li><strong>Côté L’Addition</strong> : reporting.laddition.com → « Activation partenaires » → tuile Chift → « Configurer ».</li>
        <li><strong>Ici</strong> : renseignez les identifiants, « Tester la connexion », choisissez le point de vente, activez la synchronisation.</li>
      </ol>
      <p class="tiny">Chift lit les tickets de caisse mais pas les réservations à venir : la fermeture automatique s’applique à la journée en cours. Le secret n’est jamais réaffiché.</p>
    </details>`;
}

// ---------- Fréquentation ----------

const nf = (n) => n.toLocaleString('fr-FR');
const sum = (days, key) => days.reduce((s, d) => s + (d[key] || 0), 0);
const dayLabel = (date, opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts }).format(new Date(date + 'T12:00:00Z'));

// Évolution par rapport à la période d'avant : signe, flèche et mot, jamais la couleur seule.
function delta(now, before, period) {
  if (!before) return now ? `<span class="stat__delta">nouveau sur ${period}</span>` : '';
  const pct = Math.round(((now - before) / before) * 100);
  if (!pct) return `<span class="stat__delta">stable vs ${period} d’avant</span>`;
  return `<span class="stat__delta ${pct > 0 ? 'is-up' : 'is-down'}">${pct > 0 ? '▲ +' : '▼ −'}${Math.abs(pct)} % vs ${period} d’avant</span>`;
}

function statTile(label, value, extra = '', hero = false) {
  return `<div class="stat${hero ? ' stat--hero' : ''}"><p class="stat__label">${esc(label)}</p><p class="stat__value">${value}</p>${extra}</div>`;
}

// Visites par jour : une colonne par jour, valeur au survol ou au clavier.
function visitsChart(days) {
  const max = Math.max(...days.map((d) => d.visit));
  if (!max) return '<p class="hint">Pas encore de visite comptée : les chiffres arrivent dès les premières ouvertures du site.</p>';
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((n) => n * pow >= raw) * pow);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return `<div class="vchart" role="group" aria-label="Visites par jour sur 30 jours">
    <div class="vchart__grid" aria-hidden="true">${ticks.map((v) => `<span style="bottom:${(v / top) * 100}%"><b>${nf(v)}</b></span>`).join('')}</div>
    <div class="vchart__bars">${days.map((d, i) => {
      const tip = `${dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${nf(d.visit)} visite${d.visit > 1 ? 's' : ''}`;
      const edge = i < 4 ? ' is-start' : i > days.length - 5 ? ' is-end' : '';
      const monday = new Date(d.date + 'T12:00:00Z').getUTCDay() === 1;
      return `<button type="button" class="vchart__col${edge}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"><span class="vchart__bar" style="height:${(d.visit / top) * 100}%"></span>${monday ? `<small>${esc(dayLabel(d.date, { day: 'numeric', month: 'short' }))}</small>` : ''}</button>`;
    }).join('')}</div>
  </div>`;
}

function frequentation() {
  const s = data.stats;
  if (!s) return head('Le site', 'La fréquentation.', '') + '<p class="hint">Chargement…</p>';
  const days = s.days;
  const last30 = days.slice(-30);
  const prev30 = days.slice(-60, -30);
  const last7 = days.slice(-7);
  const prev7 = days.slice(-14, -7);
  const today = days[days.length - 1];
  const v30 = sum(last30, 'visit');
  const phone = v30 ? Math.round((sum(last30, 'visit_mobile') / v30) * 100) : 0;
  const actions = [
    ['call', 'Appels', 'Touché un numéro de téléphone'],
    ['directions', 'Itinéraires', 'Ouvert le plan pour venir'],
    ['review', 'Avis Google', 'Cliqué « Donnez votre avis »'],
    ['social', 'Réseaux sociaux', 'Ouvert Instagram ou Facebook'],
  ];
  return `${head('Le site', 'La fréquentation.', 'Combien de personnes ouvrent le site et ce qu’elles y font. Compté sans cookie ni donnée personnelle : vos propres visites (connecté à l’admin) et les robots ne comptent pas.')}
    <section class="stat-row" aria-label="Visites du site">
      ${statTile('Visites sur 30 jours', nf(v30), delta(v30, sum(prev30, 'visit'), '30 jours'), true)}
      ${statTile('Sur 7 jours', nf(sum(last7, 'visit')), delta(sum(last7, 'visit'), sum(prev7, 'visit'), '7 jours'))}
      ${statTile('Aujourd’hui', nf(today.visit))}
      ${statTile('Depuis un téléphone', v30 ? `${phone} %` : '–', '<span class="stat__delta">des visites sur 30 jours</span>')}
    </section>
    <section class="card">
      <header class="card__head"><h2>Visites par jour</h2><p>30 derniers jours · survolez ou touchez une colonne pour le détail</p></header>
      ${visitsChart(last30)}
    </section>
    <section class="card">
      <header class="card__head"><h2>Ce que font les visiteurs</h2><p>30 derniers jours</p></header>
      <ul class="stat-actions">${actions.map(([k, label, hint]) => `<li><strong>${nf(sum(last30, k))}</strong><span>${esc(label)}</span><small>${esc(hint)} · ${nf(sum(last7, k))} sur 7 jours</small></li>`).join('')}</ul>
    </section>
    <details class="card doc">
      <summary class="card__head"><h2>Le détail jour par jour</h2></summary>
      <div class="table-scroll"><table class="stat-table">
        <thead><tr><th scope="col">Jour</th><th scope="col">Visites</th><th scope="col">Téléphone</th><th scope="col">Appels</th><th scope="col">Itinéraires</th><th scope="col">Avis</th><th scope="col">Réseaux</th></tr></thead>
        <tbody>${[...last30].reverse().map((d) => `<tr><th scope="row">${esc(dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</th>${['visit', 'visit_mobile', 'call', 'directions', 'review', 'social'].map((k) => `<td>${nf(d[k])}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
    </details>`;
}

// ---------- Carte ----------

// Produits visibles sur le site dont les allergènes restent à renseigner, dans l'ordre de la page.
function allergenTodo() {
  return Object.keys(CATEGORY_LABELS).flatMap((c) => data.products.filter((x) => x.category === c))
    .filter((x) => x.available && x.slug !== 'le-gourmand' && !Array.isArray(x.allergens));
}

function allergenStatus(x) {
  if (!Array.isArray(x.allergens)) return x.slug === 'le-gourmand' ? '' : '<span class="prow__allergens is-todo">Allergènes à renseigner</span>';
  return `<span class="prow__allergens">${x.allergens.length ? `Allergènes : ${esc(allergenText(x.allergens))}` : 'Aucun des 14 allergènes majeurs'}</span>`;
}

function allergenFields(p) {
  const walk = data.allergenWalk && p && !Array.isArray(p.allergens);
  const checked = new Set(Array.isArray(p?.allergens) ? p.allergens : walk ? suggestAllergens(p) : []);
  return `<fieldset class="allergen-field form-grid__wide">
    <legend>Allergènes <small>les 14 du règlement européen</small></legend>
    ${walk ? `<p class="allergen-field__hint">${icon('flag', 16)}<span>Pré-coché d’après la description : vérifiez avec vos recettes (pain, sauces, panure, fromage…), corrigez, puis validez.</span></p>` : ''}
    <div class="allergen-grid">${ALLERGENS.map((a) => `<label class="check-pill"><input type="checkbox" name="allergen" value="${a.id}" ${checked.has(a.id) ? 'checked' : ''}><span>${esc(a.label)}</span></label>`).join('')}</div>
    <div class="allergen-field__foot">
      <label class="check-pill check-pill--ok"><input type="checkbox" name="allergensVerified" ${Array.isArray(p?.allergens) || walk ? 'checked' : ''}><span>${icon('check', 16)}Liste vérifiée : l’afficher sur le site</span></label>
      <button type="button" class="btn btn--sm btn--ghost" data-suggest-allergens>${icon('bolt', 16)}Pré-cocher d’après la description</button>
    </div>
  </fieldset>`;
}

function productRow(x) {
  return `<li class="row prow${x.available ? '' : ' is-off'}" data-search="${esc(`${x.name} ${x.description}`.toLowerCase())}">
    <div class="row__thumb" data-photo-slot="product:${x.id}" data-photo-label="${x.image ? 'Changer' : 'Photo'}" ${x.image ? 'data-photo-removable="1"' : ''}>${x.image ? `<img src="${esc(safeImage(x.image))}" alt="" loading="lazy">` : icon('image', 20)}</div>
    <div class="row__body"><strong>${esc(x.name)} <span class="prow__price">${money(x.priceCents)}</span></strong><span class="prow__desc">${esc(x.description)}</span>${allergenStatus(x)}</div>
    <div class="row__side">
      <label class="mini-switch mini-switch--text" title="Montrer ou cacher sur le site"><input type="checkbox" role="switch" data-toggle-product="${x.id}" ${x.available ? 'checked' : ''} aria-label="${esc(x.name)} en vente"><span class="switch" aria-hidden="true"></span><span>${x.available ? 'En vente' : 'Masqué'}</span></label>
      ${x.available ? `<label class="check-pill check-pill--danger" title="Bloqué jusqu’à demain"><input type="checkbox" data-soldout="${x.id}" ${x.soldOut ? 'checked' : ''}><span>Épuisé aujourd’hui</span></label>` : ''}
      <button type="button" class="btn btn--sm btn--ghost" data-edit-product="${x.id}">${icon('edit', 16)}Modifier</button>
      <button type="button" class="icon-btn icon-btn--danger" data-delete-product="${x.id}" aria-label="Supprimer ${esc(x.name)}" title="Supprimer">${icon('trash', 18)}</button>
    </div>
  </li>`;
}

function carte() {
  const p = data.editing ? data.products.find((x) => x.id === data.editing) : null;
  const open = Boolean(p) || data.addingProduct;
  const todo = allergenTodo();
  const walk = data.allergenWalk && p && !Array.isArray(p.allergens);
  return `${head('Le site', 'La carte.', '« En vente » montre ou cache un produit sur le site. « Épuisé aujourd’hui » le bloque jusqu’à demain. Pour la photo, glissez une image sur la vignette.')}
    ${todo.length && !walk ? `<div class="allergen-todo">${icon('flag', 18)}<p><strong>${todo.length} produit${todo.length > 1 ? 's' : ''} sans allergènes renseignés.</strong> Sur le site, une note invite les clients à vous demander la composition. Comptez environ 10 minutes pour tout faire.</p>
      <button type="button" class="btn btn--sm btn--ink" data-allergen-walk>Renseigner les allergènes</button></div>` : ''}
    <div class="toolbar">
      <label class="search-field">${icon('search', 18)}<input type="search" id="product-filter" placeholder="Rechercher un produit" aria-label="Rechercher un produit"></label>
      ${open ? '' : `<button type="button" class="btn btn--ink" data-add-product>${icon('plus', 18)}Ajouter un produit</button>`}
    </div>
    <form class="card" id="product-form" ${open ? '' : 'hidden'}>
      <header class="card__head"><h2>${p ? `Modifier « ${esc(p.name)} »` : 'Nouveau produit'}</h2>${walk ? `<p>Allergènes : encore ${todo.length} produit${todo.length > 1 ? 's' : ''}</p>` : ''}</header>
      <div class="form-grid">
        <label class="field"><span>Nom</span><input name="name" required maxlength="100" value="${esc(p?.name || '')}"></label>
        <label class="field"><span>Catégorie</span><select class="select" name="category">${Object.entries(CATEGORY_LABELS).map(([v, l]) => `<option value="${v}" ${p?.category === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="field"><span>Prix (€)</span><input name="priceEuros" required type="number" step="0.01" min="0" max="1000" value="${p ? (p.priceCents / 100).toFixed(2) : ''}"></label>
        <label class="field form-grid__wide"><span>Description</span><textarea name="description" required maxlength="350" rows="2">${esc(p?.description || '')}</textarea></label>
        ${allergenFields(p)}
      </div>
      <div class="form-actions">
        <label class="check-pill"><input type="checkbox" name="available" ${!p || p.available ? 'checked' : ''}><span>En vente sur le site</span></label>
        <button type="button" class="btn btn--ghost btn--sm" data-cancel-edit>${walk ? 'Arrêter' : 'Annuler'}</button>
        <button class="btn btn--ink">${walk ? `Valider${todo.length > 1 ? ' et suivant' : ''}` : p ? 'Enregistrer' : 'Ajouter le produit'}</button>
      </div>
    </form>
    ${Object.entries(CATEGORY_LABELS).map(([category, label]) => {
      const list = data.products.filter((x) => x.category === category);
      if (!list.length) return '';
      return `<section class="card prow-group"><header class="card__head"><h2>${esc(label)}</h2><p>${list.length} produit${list.length > 1 ? 's' : ''}</p></header>
        <ul class="rows">${list.map(productRow).join('')}</ul></section>`;
    }).join('')}`;
}

// ---------- Contenu ----------

function contenu() {
  const c = state.content;
  const f = (name, label, max, help = '') => `<label class="field"><span>${esc(label)}${help ? ` <small>${esc(help)}</small>` : ''}</span><input name="${name}" required maxlength="${max}" value="${esc(c[name] || '')}"></label>`;
  return `${head('Le site', 'Textes du site.', 'Ils s’affichent immédiatement sur le site.')}
    <form class="card" id="content-form">
      <header class="card__head"><h2>À la une</h2></header>
      <div class="form-grid">
        ${f('heroEyebrow', 'Surtitre', 80)}
        ${f('heroTitle', 'Titre', 160, 'début en capitales, la suite dès « qui » en italique')}
        <label class="field form-grid__wide"><span>Texte</span><textarea name="heroText" required maxlength="500" rows="3">${esc(c.heroText || '')}</textarea></label>
      </div>
      <header class="card__head"><h2>Coordonnées</h2></header>
      <div class="form-grid">
        ${f('restaurantName', 'Nom du restaurant', 80)}
        ${f('town', 'Ville', 80)}
        ${f('address', 'Adresse', 160)}
        ${f('phone', 'Téléphone', 30)}
      </div>
      <p class="tiny">Les horaires affichés sur le site viennent de <a href="/admin/creneaux">Horaires &amp; services</a> : rien à recopier ici.</p>
      <header class="card__head"><h2>Le resto et les réseaux</h2></header>
      <div class="form-grid">
        <label class="field"><span>Nombre de fournisseurs <small>affiché dans « Le resto »</small></span><input name="suppliers" inputmode="numeric" maxlength="2" pattern="\\d{1,2}" value="${esc(c.suppliers || '5')}"></label>
        <span></span>
        <label class="field"><span>Page Instagram <small>facultatif, lien en bas du site</small></span><input name="instagramUrl" type="url" maxlength="200" placeholder="https://www.instagram.com/…" value="${esc(c.instagramUrl || '')}"></label>
        <label class="field"><span>Page Facebook <small>facultatif, lien en bas du site</small></span><input name="facebookUrl" type="url" maxlength="200" placeholder="https://www.facebook.com/…" value="${esc(c.facebookUrl || '')}"></label>
      </div>
      <button class="btn btn--ink">Mettre à jour le site</button>
    </form>
    ${googleCard()}
    ${reviewAskCard()}`;
}

// Avis Google : seule la clé et l'identifiant de la fiche sont enregistrés, les avis sont demandés à Google à chaque visite.
function googleCard() {
  const g = data.google;
  if (!g) return '';
  const c = g.config;
  const ready = g.keySet && Boolean(c.placeId);
  const status = c.enabled && ready
    ? '<span class="badge badge--ok">Affichés sur l’accueil</span>'
    : `<span class="badge badge--wait">${!g.keySet ? 'Clé Google à enregistrer' : !c.placeId ? 'Fiche Google à trouver' : 'Pas affichés'}</span>`;
  const list = data.googleCandidates;
  const place = list.length > 1
    ? `<label class="field"><span>Fiche Google du resto</span><select class="select" name="placeId">${list.map((p) => `<option value="${esc(p.id)}" ${p.id === c.placeId ? 'selected' : ''}>${esc(p.name)} · ${esc(p.address)}</option>`).join('')}</select></label>`
    : `<p class="field google-place"><span>Fiche Google du resto</span><strong>${list.length ? `${icon('check', 16)}${esc(list[0].name)} <small>${esc(list[0].address)}</small>` : c.placeId ? `${icon('check', 16)}Fiche reliée` : 'Trouvée toute seule après l’enregistrement de la clé'}</strong></p>`;
  return `<form class="card" id="google-form" autocomplete="off">
    <header class="card__head"><h2>Avis Google</h2></header>
    <p class="chift-status">${status}<span class="tiny">Aujourd’hui : ${g.usage.today} appel${g.usage.today > 1 ? 's' : ''} à Google sur ${g.usage.limit} au maximum.</span></p>
    <div class="stack">
      <p class="tiny">Le bloc « Avis » de l’accueil montre la note de votre fiche Google et jusqu’à 3 avis de moins d’un an notés 4 ou 5 étoiles, les plus récents d’abord. Ils sont demandés à Google à chaque visite, donc toujours à jour, et le site n’en garde aucune copie (règle de Google). Au-delà de ${g.usage.limit} appels dans la journée, le bloc se cache jusqu’au lendemain : c’est ce qui garde le service gratuit.</p>
      <label class="switch-card${c.enabled ? ' is-on' : ''}"><input type="checkbox" role="switch" name="enabled" ${c.enabled ? 'checked' : ''}><span class="switch" aria-hidden="true"></span><span><strong>Afficher les avis sur l’accueil</strong><small>${c.enabled ? 'Le bloc apparaît en bas de l’accueil, après « Le resto ».' : 'Allumez-le une fois la clé enregistrée.'}</small></span></label>
      <div class="form-grid">
        <label class="field"><span>Clé d’API Google</span><input name="apiKey" type="password" maxlength="200" autocomplete="new-password" spellcheck="false" placeholder="${g.keyFromEnv ? 'Fournie par l’hébergement' : g.keySet ? '•••••• enregistrée' : 'Commence par AIza…'}" ${g.keyFromEnv ? 'disabled' : ''}></label>
        ${place}
      </div>
      <div class="form-actions">
        <button class="btn btn--ink">Enregistrer</button>
        <button type="button" class="btn btn--ghost" data-google="test" ${ready ? '' : 'disabled'}>${icon('plug', 18)}Tester</button>
        ${g.keySet ? '<button type="button" class="btn btn--ghost" data-google="find">Chercher la fiche à nouveau</button>' : ''}
        ${g.keySet && !g.keyFromEnv ? '<button type="button" class="link-danger" data-google="clear">Effacer la clé</button>' : ''}
      </div>
    </div>
    <details class="howto"${g.keySet ? '' : ' open'}>
      <summary>Obtenir la clé Google (10 minutes, une seule fois)</summary>
      <ol class="steps">
        <li>Ouvrez <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">console.cloud.google.com</a> avec le compte Google du resto et créez un projet (par exemple « P’tit Resto 29 »).</li>
        <li>Ajoutez-lui un <strong>compte de facturation</strong> : Google le demande même pour l’offre gratuite. Les avis sont gratuits jusqu’à 1 000 appels par mois, et le site s’arrête à ${g.usage.limit} par jour.</li>
        <li>Menu « API et services » → « Bibliothèque » : cherchez <strong>Places API (New)</strong> et cliquez « Activer ».</li>
        <li>« API et services » → « Identifiants » → « Créer des identifiants » → « Clé API ». Dans « Restreindre la clé », ne cochez que <strong>Places API (New)</strong>.</li>
        <li>Collez la clé ci-dessus et enregistrez : le site trouve tout seul la fiche du resto avec le nom et l’adresse de cette page. Allumez l’interrupteur, puis « Tester ».</li>
      </ol>
      <p class="tiny">Prudent : dans la console Google, « Facturation » → « Budgets et alertes », créez un budget de 1 € pour être prévenu au moindre centime.</p>
    </details>
  </form>`;
}

// Récolter des avis : lien Google « Demander des avis », bouton sur le site et affiche QR à imprimer.
function reviewAskCard() {
  const g = data.google;
  if (!g) return '';
  const custom = g.config.reviewUrl || '';
  const link = g.reviewLink || '';
  return `<form class="card" id="review-link-form" autocomplete="off">
    <header class="card__head"><h2>Récolter des avis</h2></header>
    <p class="chift-status">${link ? '<span class="badge badge--ok">Bouton « Donnez votre avis » affiché sur le site</span>' : '<span class="badge badge--wait">Lien à coller</span>'}</p>
    <div class="stack">
      <p class="tiny">Avec un lien d’avis, l’accueil montre un bouton « Donnez votre avis », et vous pouvez imprimer une affiche avec un QR code pour le comptoir ou les tables. Les clients contents laissent volontiers un avis quand on leur tend le lien.</p>
      <label class="field"><span>Lien « Demander des avis » de votre fiche Google</span><input name="reviewUrl" type="url" inputmode="url" maxlength="500" spellcheck="false" value="${esc(custom)}" placeholder="https://g.page/r/…/review"></label>
      <p class="tiny">${custom ? 'Lien collé depuis votre fiche Google.' : link ? `Sans lien collé, le site utilise celui fabriqué à partir de votre fiche Google : <a href="${esc(link)}" target="_blank" rel="noopener">tester ce lien</a>.` : 'Où le trouver : sur Google, cherchez « P’tit Resto 29 » en étant connecté au compte du resto → « Demander des avis » → « Copier le lien ».'}</p>
      <div class="form-actions">
        <button class="btn btn--ink">Enregistrer le lien</button>
        ${link ? `<a class="btn btn--ghost" href="${esc(link)}" target="_blank" rel="noopener">${icon('external', 18)}Tester</a>
        <a class="btn btn--gold" href="/affiche-avis" target="_blank" rel="noopener">${icon('printer', 18)}Imprimer l’affiche QR</a>` : ''}
      </div>
    </div>
  </form>`;
}

// ---------- La planche des burgers ----------

const onBoard = () => data.burgers.filter((b) => b.position).sort((a, b) => a.position - b.position);
const burgerPrice = (b) => {
  const product = b.productId ? data.products.find((p) => p.id === b.productId) : null;
  const cents = b.priceCents ?? product?.priceCents;
  return cents != null ? money(cents) : '';
};

function boardSlot(b, i, count, firstEmpty) {
  if (!b) {
    return `<li class="bslot is-empty${firstEmpty ? ' is-next' : ''}"><button type="button" class="bslot__add" data-board-add>${icon('plus', 22)}<span>Poser un burger</span></button><span class="bslot__num">${i + 1}</span></li>`;
  }
  const meta = [burgerPrice(b), b.productId ? 'commande directe' : ''].filter(Boolean).join(' · ');
  return `<li class="bslot">
    <span class="bslot__num">${i + 1}</span>
    <div class="bslot__img"><img src="${esc(safeImage(b.image))}" alt="" loading="lazy"></div>
    <p class="bslot__name"><strong>${esc(b.name)}</strong>${meta ? `<small>${esc(meta)}</small>` : ''}</p>
    <div class="bslot__actions">
      <button type="button" class="icon-btn" data-board-move="-1" data-id="${b.id}" aria-label="Avancer ${esc(b.name)}" title="Avancer" ${i === 0 ? 'disabled' : ''}>${icon('left', 18)}</button>
      <button type="button" class="icon-btn" data-board-move="1" data-id="${b.id}" aria-label="Reculer ${esc(b.name)}" title="Reculer" ${i === count - 1 ? 'disabled' : ''}>${icon('right', 18)}</button>
      <button type="button" class="icon-btn" data-edit-burger="${b.id}" aria-label="Modifier ${esc(b.name)}" title="Modifier">${icon('edit', 18)}</button>
      <button type="button" class="icon-btn" data-board-remove="${b.id}" aria-label="Retirer ${esc(b.name)} de la planche" title="Retirer de la planche">${icon('close', 18)}</button>
    </div>
  </li>`;
}

function galleryItem(b, full) {
  return `<li class="bgal${b.position ? ' is-on' : ''}">
    <div class="bgal__img"><img src="${esc(safeImage(b.image))}" alt="" loading="lazy">${b.position ? `<span class="bgal__badge">Sur la planche · n°${b.position}</span>` : ''}</div>
    <p class="bgal__name"><strong>${esc(b.name)}</strong><small>${esc([burgerPrice(b), b.label].filter(Boolean).join(' · '))}</small></p>
    <div class="bgal__actions">
      ${b.position
        ? `<button type="button" class="btn btn--sm btn--ghost" data-board-remove="${b.id}">Retirer de la planche</button>`
        : `<button type="button" class="btn btn--sm btn--ink" data-board-place="${b.id}" ${full ? 'disabled title="La planche est pleine"' : ''}>${icon('plus', 16)}Poser sur la planche</button>`}
      <button type="button" class="icon-btn" data-edit-burger="${b.id}" aria-label="Modifier ${esc(b.name)}" title="Modifier">${icon('edit', 18)}</button>
      <button type="button" class="icon-btn icon-btn--danger" data-delete-burger="${b.id}" aria-label="Supprimer ${esc(b.name)}" title="Supprimer">${icon('trash', 18)}</button>
    </div>
  </li>`;
}

function planche() {
  const board = onBoard();
  const stored = data.burgers.filter((b) => !b.position);
  const full = board.length >= MAX_BOARD;
  return `${head('Le site', 'La planche des burgers.', `Les burgers qui tournent sur la planche, en haut de l’accueil : ${MAX_BOARD} au plus. Chaque burger détouré reste rangé dans la galerie, prêt à revenir. Le burger de la semaine se pose en n°1 : quand un nouveau prend sa place, l’ancien rejoint tout seul l’Exposition.`)}
    <ol class="howto-steps"><li><b>1</b>« Nouveau burger » : une photo, le fond part tout seul</li><li><b>2</b>Un coup de gomme si besoin, puis son nom</li><li><b>3</b>Posez-le sur la planche ou gardez-le pour plus tard</li></ol>
    <section class="card">
      <header class="card__head card__head--row">
        <div><h2>Sur la planche · ${board.length}/${MAX_BOARD}</h2><p>Le n°1 est celui qu’on voit en arrivant sur le site. Les flèches changent l’ordre.</p></div>
        <a class="btn btn--sm btn--ghost" href="/" target="_blank" rel="noopener">${icon('external', 16)}Voir le site</a>
      </header>
      <ol class="board-slots">${Array.from({ length: MAX_BOARD }, (_, i) => boardSlot(board[i], i, board.length, i === board.length)).join('')}</ol>
      ${board.length ? '' : '<p class="tiny">Planche vide : l’accueil affiche l’ancien carrousel en attendant.</p>'}
    </section>
    <section class="card">
      <header class="card__head card__head--row">
        <div><h2>La galerie · ${stored.length} burger${stored.length > 1 ? 's' : ''} rangé${stored.length > 1 ? 's' : ''}</h2><p>Vos burgers déjà détourés qui ne sont pas sur la planche : un clic pour les reposer.${full ? ' La planche est pleine : retirez-en un pour faire de la place.' : ''}</p></div>
        <button type="button" class="btn btn--gold" data-new-burger>${icon('plus', 18)}Nouveau burger</button>
      </header>
      ${stored.length ? `<ul class="bgallery">${stored.map((b) => galleryItem(b, full)).join('')}</ul>` : `<p class="bgallery__empty">${data.burgers.length ? 'Aucun burger rangé : ceux que vous retirez de la planche arrivent ici.' : 'La galerie est vide : ajoutez votre premier burger avec « Nouveau burger ».'}</p>`}
    </section>`;
}

// ---------- Burger de la semaine (ancien carrousel) ----------

function carrousel() {
  const slides = state.slides;
  return `${head('Le site', 'Burger de la semaine.', 'La photo à la une de l’accueil, avec le bouton « Je le commande ».')}
    <ol class="howto-steps"><li><b>1</b>Ajoutez la photo du nouveau burger</li><li><b>2</b>Donnez-lui son nom</li><li><b>3</b>La semaine suivante : « Passer à l’exposition »</li></ol>
    <div class="drop-card" data-photo-slot="slide:new" data-photo-label="Ajouter une photo"><p><strong>Nouveau burger de la semaine</strong><br>Glissez sa photo ici, ou touchez le bouton.</p></div>
    <section class="card">
      <header class="card__head"><h2>À l’affiche (${slides.length})</h2><p>La première photo est celle qu’on voit en arrivant sur le site ; les autres défilent.</p></header>
      ${slides.length ? `<ul class="slides-admin">${slides.map((s, i) => `<li>
        <div class="slides-admin__photo" data-photo-slot="slide:${s.id}" data-photo-label="Remplacer"><img src="${esc(safeImage(s.image))}" alt="" loading="lazy">${i === 0 ? '<span class="slides-admin__first">En premier</span>' : ''}</div>
        <form class="slides-admin__title" data-slide-title="${s.id}"><label class="field"><span>Nom du burger</span><input name="title" required maxlength="100" value="${esc(s.title)}"></label><button class="btn btn--sm btn--ink">Enregistrer</button></form>
        <div class="slides-admin__actions">
          <button type="button" class="btn btn--sm btn--ghost" data-move-slide="${s.id}" data-move="up" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}Monter</button>
          <button type="button" class="btn btn--sm btn--ghost" data-move-slide="${s.id}" data-move="down" ${i === slides.length - 1 ? 'disabled' : ''}>${icon('down', 16)}Descendre</button>
          <button type="button" class="btn btn--sm btn--gold" data-archive-slide="${s.id}" data-title="${esc(s.title)}">${icon('star', 16)}Passer à l’exposition</button>
          <button type="button" class="btn btn--sm btn--ghost btn--danger-ghost" data-delete-slide="${s.id}">${icon('trash', 16)}Supprimer</button>
        </div>
      </li>`).join('')}</ul>` : '<p class="muted">Aucun burger à l’affiche : l’accueil montre la photo du restaurant.</p>'}
    </section>`;
}

// ---------- Exposition ----------

function exposition() {
  const list = data.exhibits;
  return `${head('Le site', 'Exposition.', 'La galerie des burgers de la semaine passés. Ajoutez plusieurs photos d’un coup (Instagram, Facebook, téléphone), puis nommez-les.')}
    <form class="card" id="expo-form">
      <label class="picker"><input class="picker__input" name="images" type="file" accept="image/png,image/jpeg,image/webp" multiple><span class="picker__btn">${icon('image', 18)}Choisir des photos</span><span class="picker__info" id="expo-files">PNG, JPEG ou WebP · plusieurs à la fois</span></label>
      <div class="form-grid">
        <label class="field"><span>Nom du burger <small>(facultatif)</small></span><input name="title" maxlength="100" placeholder="Ex. Le Blue Burger"></label>
        <label class="field"><span>Semaine du <small>(facultatif)</small></span><input name="weekOf" type="date" max="${addDays(parisNow().date, 14)}"></label>
      </div>
      <div class="form-actions"><p class="tiny" id="expo-progress" aria-live="polite">Les photos lourdes sont réduites automatiquement.</p><button class="btn btn--ink">Ajouter à l’exposition</button></div>
    </form>
    <section class="card">
      <header class="card__head"><h2>${list.length} photo${list.length > 1 ? 's' : ''} exposée${list.length > 1 ? 's' : ''}</h2><p>Les plus récentes s’affichent en premier (selon la semaine indiquée).</p></header>
      ${list.length ? `<ul class="expo-admin">${list.map((e) => `<li>
        <div class="expo-admin__photo" data-photo-slot="exhibit:${e.id}" data-photo-label="Remplacer"><img src="${esc(safeImage(e.image))}" alt="" loading="lazy"></div>
        <form class="expo-admin__form" data-exhibit-form="${e.id}">
          <label class="field"><span>Nom</span><input name="title" maxlength="100" value="${esc(e.title)}" placeholder="Burger de la semaine"></label>
          <label class="field"><span>Semaine du</span><input name="weekOf" type="date" value="${esc(e.weekOf || '')}"></label>
          <div class="expo-admin__actions"><button class="btn btn--ink btn--sm">Enregistrer</button><button type="button" class="btn btn--sm btn--ghost btn--danger-ghost" data-delete-exhibit="${e.id}">${icon('trash', 16)}Retirer</button></div>
        </form>
      </li>`).join('')}</ul>` : '<p class="muted">L’exposition est vide.</p>'}
    </section>`;
}

// ---------- Mon compte ----------

function compte() {
  const u = state.user;
  return `${head('Réglages', 'Mon compte.', 'Changez ici votre mot de passe. Par sécurité, une session d’administration dure 12 heures au plus.')}
    <div class="admin-cols">
      <form class="card stack" id="admin-password-form">
        <header class="card__head"><h2>Mot de passe</h2><p>12 caractères au moins conseillés, à ne réutiliser nulle part ailleurs.</p></header>
        <label class="field"><span>Mot de passe actuel</span><input name="currentPassword" type="password" required autocomplete="current-password"></label>
        <label class="field"><span>Nouveau mot de passe</span><input name="newPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="field"><span>Confirmer le nouveau mot de passe</span><input name="confirmPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <div class="form-actions form-actions--end"><button class="btn btn--ink">Changer le mot de passe</button></div>
      </form>
      <form class="card stack" id="admin-profile-form">
        <header class="card__head"><h2>Identité</h2><p>Adresse de connexion : <strong>${esc(u.email)}</strong></p></header>
        <label class="field"><span>Nom affiché</span><input name="name" required minlength="2" maxlength="80" value="${esc(u.name)}"></label>
        <div class="form-actions form-actions--end"><button class="btn btn--ink">Enregistrer</button></div>
      </form>
    </div>`;
}

// ---------- Rendu ----------

function sectionHtml() {
  return { '': dashboard, frequentation, cuisine, clients, creneaux, liaison, caisse, carte, contenu, planche, carrousel, exposition, compte }[data.section]();
}

function layout() {
  const pending = pendingCount();
  const current = ALL_SECTIONS.find((x) => x.id === data.section) || ALL_SECTIONS[0];
  const link = (x) => `<a href="/admin${x.id ? '/' + x.id : ''}" ${x.id === data.section ? 'aria-current="page"' : ''}>${icon(x.icon)}<span>${esc(x.label)}</span>${x.id === 'clients' && pending ? `<b class="count">${pending}</b>` : ''}</a>`;
  return `<div class="admin">
    <header class="admin__bar">
      <button type="button" class="admin__menu-btn" data-admin-menu aria-expanded="false" aria-controls="admin-side">${icon('menu', 20)}<span>Menu</span>${pending ? `<b class="count">${pending}</b>` : ''}</button>
      <strong class="admin__bar-title">${esc(current.label)}</strong>
      <a class="admin__bar-site" href="/" aria-label="Voir le site" title="Voir le site">${icon('external', 20)}</a>
    </header>
    <div class="admin__scrim" data-admin-menu-close></div>
    <aside class="admin__side" id="admin-side">
      <a class="brand brand--light" href="/admin"><img src="/brand/logo-rond.webp" alt="" width="40" height="40"><span class="brand__name">${esc(state.content?.restaurantName || 'Le P’tit Resto 29')}<small>Administration</small></span></a>
      <nav class="admin__nav" aria-label="Administration">${SECTIONS.map((g) => `<p class="admin__group">${esc(g.group)}</p>${g.items.filter((x) => !x.hidden).map(link).join('')}`).join('')}</nav>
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
document.addEventListener('keydown', (event) => {
  const open = event.key === 'Escape' && document.querySelector('.admin.is-menu-open');
  if (!open) return;
  open.classList.remove('is-menu-open');
  document.documentElement.classList.remove('no-scroll');
});

export function unmount() {
  clearInterval(pollTimer);
  clearInterval(kitchenTimer);
  clearInterval(clockTimer);
  pollTimer = null;
  document.documentElement.classList.remove('no-scroll');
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

  // Case vide de la planche : un burger de la galerie, ou un nouveau.
  function chooseForBoard() {
    const free = data.burgers.filter((b) => !b.position);
    if (!free.length) { newBurger({ products: data.products, boardCount: onBoard().length, onSaved: refresh }); return; }
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog bchoose';
    dialog.innerHTML = `<div class="dialog__body">
      <h2>Poser un burger</h2>
      <p>Choisissez un burger déjà détouré, ou ajoutez-en un nouveau.</p>
      <ul class="bchoose__list">${free.map((b) => `<li><button type="button" data-choose="${b.id}"><img src="${esc(safeImage(b.image))}" alt="" loading="lazy"><span>${esc(b.name)}</span></button></li>`).join('')}</ul>
      <div class="dialog__actions"><button type="button" class="btn btn--ghost" data-close>Annuler</button><button type="button" class="btn btn--gold" data-new>${icon('plus', 18)}Nouveau burger</button></div>
    </div>`;
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('click', async (e) => {
      if (e.target === dialog || e.target.closest('[data-close]')) return dialog.close();
      if (e.target.closest('[data-new]')) { dialog.close(); newBurger({ products: data.products, boardCount: onBoard().length, onSaved: refresh }); return; }
      const pick = e.target.closest('[data-choose]');
      if (pick) {
        const b = data.burgers.find((x) => x.id === pick.dataset.choose);
        dialog.close();
        await run(null, () => api('/api/admin/planche', { method: 'PUT', body: { ids: [...onBoard().map((x) => x.id), pick.dataset.choose] } }), `${b?.name || 'Le burger'} est posé sur la planche.`);
      }
    });
    dialog.showModal();
  }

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

  const setMenu = (open) => {
    const admin = root.querySelector('.admin');
    if (!admin) return;
    admin.classList.toggle('is-menu-open', open);
    root.querySelector('[data-admin-menu]')?.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('no-scroll', open);
  };

  root.addEventListener('click', async (event) => {
    const t = event.target;
    if (t.closest('[data-admin-menu]')) return setMenu(!root.querySelector('.admin')?.classList.contains('is-menu-open'));
    if (t.closest('[data-admin-menu-close]') || t.closest('.admin__nav a, .admin__foot a, .admin__side .brand')) setMenu(false);
    // Planche des burgers
    const savePlanche = (button, ids, message) => run(button, () => api('/api/admin/planche', { method: 'PUT', body: { ids } }), message);
    if (t.closest('[data-new-burger]')) { newBurger({ products: data.products, boardCount: onBoard().length, onSaved: refresh }); return; }
    if (t.closest('[data-board-add]')) { chooseForBoard(); return; }
    const place = t.closest('[data-board-place]');
    if (place) {
      const b = data.burgers.find((x) => x.id === place.dataset.boardPlace);
      return savePlanche(place, [...onBoard().map((x) => x.id), place.dataset.boardPlace], `${b?.name || 'Le burger'} est posé sur la planche.`);
    }
    const unplace = t.closest('[data-board-remove]');
    if (unplace) {
      const b = data.burgers.find((x) => x.id === unplace.dataset.boardRemove);
      return savePlanche(unplace, onBoard().map((x) => x.id).filter((id) => id !== unplace.dataset.boardRemove), `${b?.name || 'Le burger'} est retiré de la planche (il reste dans la galerie).`);
    }
    const shift = t.closest('[data-board-move]');
    if (shift) {
      const ids = onBoard().map((x) => x.id);
      const i = ids.indexOf(shift.dataset.id);
      const j = i + Number(shift.dataset.boardMove);
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      return savePlanche(shift, ids);
    }
    const editB = t.closest('[data-edit-burger]');
    if (editB) {
      const b = data.burgers.find((x) => x.id === editB.dataset.editBurger);
      if (b) editBurgerInfo(b, { products: data.products, onSaved: refresh });
      return;
    }
    const delB = t.closest('[data-delete-burger]');
    if (delB) {
      const b = data.burgers.find((x) => x.id === delB.dataset.deleteBurger);
      if (!(await ask({ title: `Supprimer « ${b?.name} » ?`, message: b?.position ? 'Il quitte la planche et la galerie. Pour le garder, utilisez plutôt « Retirer de la planche ».' : 'Il disparaît de la galerie, avec sa photo détourée.', confirmLabel: 'Supprimer', danger: true }))) return;
      return run(delB, () => api(`/api/admin/burgers/${delB.dataset.deleteBurger}`, { method: 'DELETE' }), 'Burger supprimé.');
    }

    if (t.closest('[data-add-product]')) {
      data.addingProduct = true;
      data.editing = null;
      root.innerHTML = layout();
      $('#product-form [name=name]', root)?.focus();
      return;
    }
    const copy = t.closest('[data-copy]');
    if (copy) {
      const area = root.querySelector('#' + copy.dataset.copy);
      let ok = false;
      try { await navigator.clipboard.writeText(area.value); ok = true; } catch { area.select(); ok = document.execCommand?.('copy'); }
      toast(ok ? 'Message copié. Colle-le dans ton e-mail (appui long → Coller, ou Ctrl + V).' : 'Sélectionne le texte et copie-le à la main.', ok ? undefined : 'error');
      return;
    }
    const guidePath = t.closest('[data-guide-path]');
    if (guidePath) {
      const g = data.caisse?.guide || { done: [] };
      return run(guidePath, async () => {
        await api('/api/admin/caisse/guide', { method: 'PATCH', body: { path: guidePath.dataset.guidePath, done: g.done || [] } });
        window.scrollTo(0, 0);
      });
    }
    if (t.closest('[data-guide-refresh]')) {
      return run(t.closest('[data-guide-refresh]'), async () => {}, 'Vérifié.');
    }
    if (t.closest('[data-guide-off]')) {
      if (!(await ask({ title: 'Éteindre la fermeture automatique ?', message: 'Le site ne fermera plus les heures pleines dans la caisse. Tu pourras la rallumer ici.', confirmLabel: 'Éteindre', danger: true }))) return;
      return run(t.closest('[data-guide-off]'), () => api('/api/admin/caisse', { method: 'PATCH', body: { ...data.caisse.config, enabled: false } }), 'Fermeture automatique éteinte.');
    }
    const tokenBtn = t.closest('[data-caisse-token]');
    if (tokenBtn) {
      if (data.caisse?.tokenCreatedAt && !(await ask({ title: 'Créer un nouveau code ?', message: 'L’ancien code arrêtera de marcher tout de suite. Il faudra donner le nouveau à L’Addition.', confirmLabel: 'Créer un nouveau code', danger: true }))) return;
      return busy(tokenBtn, async () => {
        try {
          const { token } = await api('/api/admin/caisse/token', { method: 'POST' });
          let copied = false;
          try { await navigator.clipboard.writeText(token); copied = true; } catch { /* copie manuelle */ }
          await ask({ title: 'Ton code secret', message: `Note-le dans un endroit sûr : il ne s’affichera plus jamais.${copied ? ' Il est aussi copié : tu peux le coller.' : ''} Donne-le à L’Addition au téléphone ou dans un e-mail à part.`, highlight: token, confirmLabel: 'C’est noté', hideCancel: true });
        } catch (e) { toast(e.message, 'error'); }
        await refresh();
      });
    }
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
    const googleAction = t.closest('[data-google]');
    if (googleAction) {
      return busy(googleAction, async () => {
        try {
          const what = googleAction.dataset.google;
          if (what === 'clear') {
            if (!(await ask({ title: 'Effacer la clé Google ?', message: 'Le bloc d’avis disparaît de l’accueil jusqu’à ce qu’une nouvelle clé soit enregistrée.', confirmLabel: 'Effacer', danger: true }))) return;
            await api('/api/admin/google', { method: 'PATCH', body: { clearKey: true } });
            data.googleCandidates = [];
            toast('Clé Google effacée.');
          } else if (what === 'find') {
            data.googleCandidates = (await api('/api/admin/google/find', { method: 'POST' })).candidates;
            toast(data.googleCandidates.length ? `${data.googleCandidates.length} fiche(s) trouvée(s) : choisissez la bonne puis enregistrez.` : 'Aucune fiche trouvée avec le nom et l’adresse du site.', data.googleCandidates.length ? 'ok' : 'error');
          } else {
            const r = await api('/api/admin/google/test', { method: 'POST' });
            const note = r.rating ? `${r.rating.toLocaleString('fr-FR')} sur 5 (${r.count} avis)` : 'pas encore de note';
            toast(`Google répond : « ${r.name} », ${note}. ${r.shown} avis récent(s) affiché(s) sur l’accueil.`);
          }
        } catch (e) { toast(e.message, 'error'); }
        await refresh();
      });
    }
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
        } catch (e) { if (data.section !== 'liaison') toast(e.message, 'error'); }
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
    if (t.closest('[data-cancel-edit]')) { data.editing = null; data.addingProduct = false; data.allergenWalk = false; root.innerHTML = layout(); return; }
    if (t.closest('[data-allergen-walk]')) {
      const first = allergenTodo()[0];
      if (!first) return;
      data.allergenWalk = true;
      data.addingProduct = false;
      data.editing = first.id;
      root.innerHTML = layout();
      $('#product-form', root)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (t.closest('[data-suggest-allergens]')) {
      const form = t.closest('form');
      const picks = new Set(suggestAllergens({ name: form.elements.name.value, description: form.elements.description.value }));
      $$('[name=allergen]', form).forEach((box) => { box.checked = picks.has(box.value); });
      toast(picks.size ? 'Pré-coché d’après la description : vérifiez avant d’enregistrer.' : 'Aucun allergène repéré dans la description : vérifiez quand même la recette.');
      return;
    }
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
      $$('#client-rows li[data-search]', root).forEach((li) => { li.hidden = Boolean(q) && !li.dataset.search.includes(q); });
    }
    if (event.target.id === 'product-filter') {
      const q = event.target.value.trim().toLowerCase();
      $$('.prow-group', root).forEach((group) => {
        let shown = 0;
        $$('li[data-search]', group).forEach((li) => { li.hidden = Boolean(q) && !li.dataset.search.includes(q); if (!li.hidden) shown++; });
        group.hidden = !shown;
      });
    }
  });

  root.addEventListener('change', async (event) => {
    const t = event.target;
    if (t.id === 'admin-date' && t.value) { data.date = t.value; return run(null, async () => {}); }
    if (t.matches('.picker__input')) {
      const n = t.files?.length || 0;
      const info = $('#expo-files', root);
      if (info) info.textContent = n ? `${n} photo${n > 1 ? 's' : ''} choisie${n > 1 ? 's' : ''}` : 'PNG, JPEG ou WebP · plusieurs à la fois';
      return;
    }
    if (t.matches('[name=allergen]') && event.isTrusted) { const v = t.form?.elements.allergensVerified; if (v) v.checked = true; return; }
    if (t.matches('#caisse-form [role=switch], #chift-form [role=switch]')) { t.closest('.switch-card')?.classList.toggle('is-on', t.checked); return; }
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
    if (t.matches('[data-guide-done]')) {
      const g = data.caisse.guide;
      const id = t.dataset.guideDone;
      const done = t.checked ? [...new Set([...(g.done || []), id])] : (g.done || []).filter((x) => x !== id);
      return run(null, async () => {
        await api('/api/admin/caisse/guide', { method: 'PATCH', body: { path: g.path, done } });
      }, t.checked ? 'Bravo, étape suivante !' : 'Étape décochée.');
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
        reason = await ask({ title: status === 'CANCELLED' ? 'Annuler cette commande ?' : 'Commande retirée ?', message: status === 'CANCELLED' ? 'Le créneau sera libéré.' : 'Les points de fidélité seront crédités au client.', confirmLabel: 'Confirmer', danger: status === 'CANCELLED' });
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
    if (form.matches('[data-guide-chift]')) {
      const c = data.chift.config;
      const body = { enabled: c.enabled, accountId: c.accountId, clientId: c.clientId, consumerId: c.consumerId, locationId: c.locationId };
      for (const [k, v] of fd) body[k] = String(v).trim();
      return run(button, () => api('/api/admin/chift', { method: 'PATCH', body }), 'Enregistré.');
    }
    if (form.matches('[data-guide-activate]')) {
      const g = data.caisse.guide;
      return run(button, async () => {
        if (g.path === 'chift') await api('/api/admin/chift', { method: 'PATCH', body: { ...data.chift.config, enabled: true } });
        await api('/api/admin/caisse', { method: 'PATCH', body: { ...data.caisse.config, enabled: true, reservationThreshold: Number(fd.get('reservationThreshold')), coversThreshold: Number(fd.get('coversThreshold') || 0) } });
      }, 'Fermeture automatique allumée.');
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
      const body = {
        name: fd.get('name'), category: fd.get('category'), description: fd.get('description'), priceCents: Math.round(Number(fd.get('priceEuros')) * 100), available: fd.has('available'),
        allergens: fd.has('allergensVerified') ? fd.getAll('allergen') : null,
      };
      const next = data.allergenWalk ? allergenTodo().find((x) => x.id !== editing) : null;
      return run(button, async () => {
        await api(`/api/admin/products${editing ? '/' + editing : ''}`, { method: editing ? 'PATCH' : 'POST', body });
        data.editing = next ? next.id : null;
        data.addingProduct = false;
        data.allergenWalk = Boolean(next);
        if (!next && editing && body.allergens) setTimeout(() => toast('Tous les allergènes de la carte sont renseignés. Merci !'), 1200);
      }, editing ? (data.allergenWalk ? `« ${body.name} » validé.` : 'Produit enregistré.') : 'Produit ajouté à la carte.');
    }
    if (form.id === 'review-link-form') {
      return run(button, () => api('/api/admin/google/review-link', { method: 'PATCH', body: { reviewUrl: String(fd.get('reviewUrl') || '') } }), 'Lien d’avis enregistré.');
    }
    if (form.id === 'google-form') {
      const body = { enabled: fd.has('enabled'), apiKey: String(fd.get('apiKey') || '').trim() };
      if (fd.has('placeId')) body.placeId = String(fd.get('placeId'));
      return run(button, async () => {
        const r = await api('/api/admin/google', { method: 'PATCH', body });
        if (r.candidates?.length) data.googleCandidates = r.candidates;
      }, 'Réglages des avis enregistrés.');
    }
    if (form.id === 'content-form') {
      return run(button, () => api('/api/admin/content', { method: 'PATCH', body: Object.fromEntries(fd) }), 'Contenu du site mis à jour.');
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
