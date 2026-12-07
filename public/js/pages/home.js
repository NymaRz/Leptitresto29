// Page d'accueil : à la une, carte, click & collect, réservation, exposition, le resto.

import { $, $$, esc, money, safeImage, parisNow, addDays, weekdayOf, DAY_NAMES, DAY_SHORT, dateLong, slotLabel, hourLabel, toMinutes, icon, toast, busy, uid, orderSteps } from '../util.js';
import { api } from '../api.js';
import { state, menuGroups, gourmandProduct } from '../store.js';
import { refreshTracker } from '../tracker.js';
import { plancheHtml, mountPlanche } from '../planche.js';

// ---------- État de la page ----------

const BASKET_KEY = 'pr29_panier';
const order = { basket: new Map(), gourmand: new Set(), group: null, date: '', time: '', slots: undefined, restored: false, requestId: null };
const booking = { guests: 2, date: '', time: '', slots: undefined, requestId: null };
let menuGroup = null;
let menuQuery = '';
let carouselIndex = 0;
let carouselTimer = null;
let liveTimer = null;
let slotTimer = null;
let plancheCleanup = null;

const telHref = () => 'tel:' + (state.content.phone || '').replace(/[^\d+]/g, '');
const mapsHref = () => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${state.content.restaurantName} ${state.content.address}`);
const canBook = () => state.user?.role === 'customer' && state.user.verified;
const isAdmin = () => state.user?.role === 'admin';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const normalize = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const weeklyProduct = () => state.products.find((p) => p.slug === 'burger-semaine');

// Panier conservé sur l'appareil : un rechargement de page ne le vide pas.
function restoreBasket() {
  if (order.restored) return;
  order.restored = true;
  try {
    const saved = JSON.parse(localStorage.getItem(BASKET_KEY) || 'null');
    if (!saved) return;
    order.basket.clear(); order.gourmand.clear();
    for (const [id, qty] of Object.entries(saved.items || {})) {
      if (state.products.some((p) => p.id === id) && Number.isInteger(qty) && qty > 0 && qty <= 12) order.basket.set(id, qty);
    }
    for (const id of saved.gourmand || []) if (order.basket.has(id)) order.gourmand.add(id);
  } catch { /* panier non restauré */ }
}
function saveBasket() {
  try {
    if (!order.basket.size) localStorage.removeItem(BASKET_KEY);
    else localStorage.setItem(BASKET_KEY, JSON.stringify({ items: Object.fromEntries(order.basket), gourmand: [...order.gourmand] }));
  } catch { /* panier non mémorisé */ }
  order.requestId = null; // panier modifié : nouvel envoi
  document.dispatchEvent(new CustomEvent('basket:change', { detail: basketCount() }));
}
export const basketCount = () => [...order.basket.values()].reduce((s, q) => s + q, 0);

// « Recommander » depuis l'espace client : le panier mémorisé est relu à l'arrivée sur l'accueil.
export function reloadBasket() { order.restored = false; }

// ---------- Horaires ----------

const isClosedOn = (date) => state.services.closures.some((c) => c.date === date);
const isOpenDay = (date) => state.services.hours.openWeekdays.includes(weekdayOf(date)) && !isClosedOn(date);
const servicesOf = (h) => [[h.lunchStartMinutes, h.lunchEndMinutes], [h.dinnerStartMinutes, h.dinnerEndMinutes]];

function openDays(count = 10) {
  const days = [];
  const today = parisNow().date;
  for (let i = 0; i < 60 && days.length < count; i++) {
    const date = addDays(today, i);
    if (isOpenDay(date)) days.push(date);
  }
  return days;
}

const duration = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`);

// État d'ouverture en direct, avec compte à rebours quand c'est utile.
export function openStatus() {
  const h = state.services.hours;
  const now = parisNow();
  if (isOpenDay(now.date)) {
    for (const [start, end] of servicesOf(h)) {
      if (now.minutes >= start && now.minutes < end) {
        const left = end - now.minutes;
        return { open: true, text: left <= 60 ? `Ouvert · ferme dans ${duration(left)}` : `Ouvert jusqu’à ${hourLabel(end)}` };
      }
      if (now.minutes < start) {
        const wait = start - now.minutes;
        return { open: false, soon: wait <= 60, text: wait <= 60 ? `Ouvre dans ${duration(wait)}` : `Fermé · ouvre à ${hourLabel(start)}` };
      }
    }
  }
  for (let d = 1; d <= 30; d++) {
    const date = addDays(now.date, d);
    if (isOpenDay(date)) return { open: false, text: `Fermé · réouverture ${d === 1 ? 'demain' : DAY_NAMES[weekdayOf(date)]} à ${hourLabel(h.lunchStartMinutes)}` };
  }
  return { open: false, text: 'Fermé pour le moment' };
}

export function liveChip(extra = '') {
  const s = openStatus();
  return `<p class="live${s.open ? ' is-open' : ''}${s.soon ? ' is-soon' : ''} ${extra}" data-live><span class="live__dot" aria-hidden="true"></span><span>${esc(s.text)}</span></p>`;
}

// ---------- Petits éléments ----------

// Titre « affiche » : début en capitales, fin en italique dorée.
function posterTitle(title) {
  const t = String(title || '').trim();
  const m = t.match(/^(.+?)\s+(qui\s.+)$/i);
  let head = t;
  let tail = '';
  if (m) [, head, tail] = m;
  else {
    const words = t.split(/\s+/);
    if (words.length > 2) { const k = Math.ceil(words.length / 2); head = words.slice(0, k).join(' '); tail = words.slice(k).join(' '); }
  }
  return `<span class="hero__poster">${esc(head)}</span>${tail ? ` <em>${esc(tail)}</em>` : ''}`;
}

function sectionHead(kicker, title, accent, text, align = '') {
  return `<header class="section__head ${align}" data-reveal>
    <p class="kicker">${esc(kicker)}</p>
    <h2 class="title">${esc(title)}${accent ? ` <em>${esc(accent)}</em>` : ''}</h2>
    ${text ? `<p class="section__lead">${esc(text)}</p>` : ''}
  </header>`;
}

function gate(kind) {
  const u = state.user;
  const action = kind === 'order' ? 'commander' : 'réserver';
  if (!u) return `<div class="gate">${icon('lock')}<p>Pour ${action}, <a href="/connexion">connectez-vous ou créez un compte</a>. Le numéro de téléphone est obligatoire.</p></div>`;
  if (u.role === 'admin') return `<div class="gate">${icon('user')}<p>Vous êtes connecté en administrateur. <a href="/admin">Ouvrir le tableau de bord</a>.</p></div>`;
  if (!u.verified) return `<div class="gate gate--warn">${icon('clock')}<p>Bonjour ${esc(u.name)}. Le restaurant doit d’abord valider votre compte avant de débloquer les créneaux.</p></div>`;
  return `<div class="gate gate--ok">${icon('check')}<p>Bonjour ${esc(u.name)}, votre compte est vérifié : les créneaux sont prêts.</p></div>`;
}

const sentence = (m) => String(m).trim().replace(/([^.!?…])$/, '$1.'); // message de l'admin : point final ajouté si oublié

// Événement à ajouter à l'agenda (.ics), pour un retrait ou une table.
function calendarFile({ title, date, time, minutes, description }) {
  const stamp = (d, t) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;
  const end = toMinutes(time) + minutes;
  const endTime = `${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  const clean = (v) => String(v).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Le P\'tit Resto 29//FR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${uid()}@leptitresto29`, `DTSTAMP:${now}`,
    `DTSTART;TZID=Europe/Paris:${stamp(date, time)}`, `DTEND;TZID=Europe/Paris:${stamp(date, endTime)}`,
    `SUMMARY:${clean(title)}`, `LOCATION:${clean(`${state.content.restaurantName}, ${state.content.address}`)}`, `DESCRIPTION:${clean(description)}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function downloadCalendar(event) {
  const url = URL.createObjectURL(new Blob([calendarFile(event)], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'le-ptit-resto-29.ics' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- Épuisés du jour ----------

// Un produit épuisé ne peut pas être commandé pour aujourd'hui (il reste possible pour un autre jour).
const pickupDate = () => order.date || openDays(1)[0] || '';
const blockedToday = (p) => Boolean(p?.soldOut) && pickupDate() === parisNow().date;
const soldOutTag = (p) => (p.soldOut ? '<span class="stamp">Épuisé aujourd’hui</span>' : '');

// ---------- À la une ----------

function carouselHtml() {
  const slides = state.slides.filter((s) => safeImage(s.image));
  const addZone = isAdmin() ? '<div class="carousel__add photo-only" data-photo-slot="slide:new" data-photo-label="Ajouter un burger de la semaine"></div>' : '';
  if (!slides.length) return isAdmin() ? `<div class="carousel carousel--empty">${addZone}<p>Aucun burger de la semaine : déposez une photo.</p></div>` : `<div class="carousel carousel--empty"><img src="/photos/terrasse.webp" alt="" loading="lazy"></div>`;
  carouselIndex = Math.min(carouselIndex, slides.length - 1);
  return `<div class="carousel" aria-roledescription="carrousel" aria-label="Les burgers de la semaine">
    ${addZone}
    ${slides.map((s, i) => `<figure class="carousel__slide${i === carouselIndex ? ' is-active' : ''}" aria-hidden="${i !== carouselIndex}" data-photo-slot="slide:${s.id}" data-photo-label="Remplacer ce burger">
      <img src="${esc(safeImage(s.image))}" alt="${esc(s.title)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">
      <figcaption><span>Burger de la semaine</span><strong>${esc(s.title)}</strong></figcaption>
    </figure>`).join('')}
    ${slides.length > 1 ? `<div class="carousel__nav">
      <button type="button" class="round-btn" data-carousel="prev" aria-label="Photo précédente">${icon('left')}</button>
      <div class="carousel__dots">${slides.map((s, i) => `<button type="button" data-carousel-dot="${i}" aria-label="Afficher ${esc(s.title)}" aria-current="${i === carouselIndex}"></button>`).join('')}</div>
      <button type="button" class="round-btn" data-carousel="next" aria-label="Photo suivante">${icon('right')}</button>
    </div>` : ''}
  </div>`;
}

function sticker() {
  const town = (state.content.town || '').toUpperCase();
  return `<div class="sticker" aria-hidden="true">
    <svg viewBox="0 0 200 200"><defs><path id="sticker-path" d="M100,100 m-74,0 a74,74 0 1,1 148,0 a74,74 0 1,1 -148,0"/></defs>
      <text><textPath href="#sticker-path" textLength="458">FAIT MAISON ✦ ${esc(town)} ✦ DEPUIS 2015 ✦</textPath></text></svg>
    <img src="/brand/logo-rond.webp" alt="" width="70" height="70">
  </div>`;
}

// Le burger de la semaine se commande directement depuis l'accueil.
function weeklyStub() {
  const p = weeklyProduct();
  if (!p) return '';
  const cc = state.services.clickCollect.enabled;
  return `<div class="weekly">
    <div class="weekly__price"><small>Burger de la semaine</small><strong>${money(p.priceCents)}</strong></div>
    ${cc ? (p.soldOut ? '<span class="stamp stamp--light">Épuisé aujourd’hui</span>' : `<button type="button" class="btn btn--gold btn--sm" data-add-weekly>${icon('plus', 16)}Je le commande</button>`) : ''}
  </div>`;
}

// Boutons sous le burger de la planche : commande directe s'il est relié à la carte, sinon commande ou carte.
function plancheActions(b) {
  // La carte est juste en dessous : pas de gros bouton « Voir la carte », seulement le prix, discret.
  // Le bouton reste quand il fait gagner un geste : ajouter ce burger au panier.
  const s = state.services;
  const product = b.productId ? state.products.find((p) => p.id === b.productId) : null;
  const cents = b.priceCents ?? product?.priceCents ?? null;
  if (s.clickCollect.enabled && product?.soldOut) return `<span class="stamp stamp--light">Épuisé aujourd’hui</span>`;
  if (s.clickCollect.enabled && product) {
    const price = cents != null ? `<span class="planche__sep" aria-hidden="true">•</span><span>${money(cents)}</span>` : '';
    return `<button type="button" class="btn btn--gold btn--lg" data-add-product="${esc(product.id)}" aria-label="${esc(`Commander ${b.name}${cents != null ? `, ${money(cents)}` : ''}`)}">${icon('bag')}<span>Je le commande</span>${price}</button>`;
  }
  return cents != null ? `<p class="planche__price">${money(cents)}</p>` : '';
}

function hero() {
  const c = state.content;
  const s = state.services;
  if (state.planche?.length) return plancheHtml(state.planche, { actions: plancheActions, admin: isAdmin(), heading: `${c.restaurantName} · ${c.heroTitle}` });
  return `<section class="hero" id="top">
    <div class="hero__glow" aria-hidden="true"></div>
    <div class="wrap hero__grid">
      <div class="hero__text">
        <p class="kicker" data-reveal>${esc(c.heroEyebrow)}</p>
        <h1 class="hero__title" data-reveal>${posterTitle(c.heroTitle)}</h1>
        <p class="hero__lead" data-reveal>${esc(c.heroText)}</p>
        <div class="hero__cta" data-reveal>
          ${s.clickCollect.enabled
            ? `<a class="btn btn--gold btn--lg" href="#commander">${icon('bag')}Commander à emporter</a>`
            : `<a class="btn btn--gold btn--lg" href="#carte">${icon('book')}Découvrir la carte</a>`}
          ${s.reservations.enabled ? `<a class="btn btn--outline-light btn--lg" href="#reserver">${icon('calendar')}Réserver une table</a>` : ''}
        </div>
      </div>
      <div class="hero__visual" data-reveal>
        <div class="hero__frame" data-tilt>${carouselHtml()}${sticker()}</div>
        ${weeklyStub()}
      </div>
    </div>
  </section>`;
}

const MARQUEE = ['Burgers maison', 'Pain bio', 'Frites maison', 'Producteurs locaux', 'Sur place', 'À emporter'];
function bands() {
  const run = (words) => words.map((w) => `<span>${esc(w)}</span><i aria-hidden="true">✦</i>`).join('');
  const a = run(MARQUEE);
  // Le bandeau noir n'annonce que les services réellement ouverts (sinon : commande par téléphone).
  const s = state.services;
  const b = run([
    ...(s.clickCollect.enabled ? ['Click & collect', 'Retrait sur créneau', 'Suivi en direct'] : ['Commande par téléphone', 'Prêt à emporter']),
    s.reservations.enabled ? 'Réservation en ligne' : 'En famille ou entre amis',
    'Fait maison', state.content.town || 'Fouesnant',
  ]);
  return `<div class="bands" aria-hidden="true">
    <div class="band band--ink"><div class="band__track band__track--reverse">${b}${b}${b}</div></div>
    <div class="band band--gold"><div class="band__track">${a}${a}${a}</div></div>
  </div>`;
}

function closureBar() {
  const soon = state.services.closures.filter((c) => c.date <= addDays(parisNow().date, 7));
  if (!soon.length) return '';
  return `<div class="notice">${icon('calendar', 18)}<p>${soon.map((c) => `Fermeture exceptionnelle ${esc(dateLong(c.date))}${c.reason ? ` · ${esc(c.reason)}` : ''}`).join('<br>')}</p></div>`;
}

// ---------- La carte ----------

function gourmandNote() {
  const g = gourmandProduct();
  return g ? `<p class="footnote">* Option Gourmand : ajoutez un supplément de poulet ou de bœuf à votre burger (+${money(g.priceCents)}).</p>` : '';
}

// Le burger de la semaine du moment : le premier de la planche portant cette étiquette.
function weeklyBoard() {
  return (state.planche || []).find((b) => safeImage(b.image) && /semaine/i.test(b.label || 'Burger de la semaine')) || null;
}
// Dans la carte, la ligne « Burger de la semaine » nomme celui du moment et renvoie vers la planche
// (sa description est déjà sur la planche : pas de doublon).
function weeklyLine(p) {
  const wk = p.slug === 'burger-semaine' ? weeklyBoard() : null;
  if (!wk) return `<p>${esc(p.description)}</p>`;
  return `<p>Cette semaine : <strong class="dish__weekly-name">${esc(wk.name)}</strong>.</p>
    <a class="dish__weekly" href="/#top" data-planche-show="${esc(wk.id)}"><img src="${esc(safeImage(wk.image))}" alt="" width="44" height="36" loading="lazy" decoding="async"><span>Voir sur la planche</span>${icon('up', 16)}</a>`;
}
// Texte cherché : le burger de la semaine se trouve aussi par ses ingrédients du moment.
function searchText(p) {
  const wk = p.slug === 'burger-semaine' ? weeklyBoard() : null;
  return `${p.name} ${p.description}${wk ? ` ${wk.name} ${wk.description || ''} ${(wk.tags || []).join(' ')}` : ''}`;
}

function dishHtml(p, gourmand) {
  const photo = p.image || isAdmin();
  return `<article class="dish${p.image ? ' dish--photo' : ''}${p.soldOut ? ' is-soldout' : ''}">
    ${photo ? `<div class="dish__photo${p.image ? '' : ' photo-only'}" data-photo-slot="product:${p.id}" data-photo-label="${p.image ? 'Changer' : 'Ajouter une photo'}" ${p.image ? 'data-photo-removable="1"' : ''}>${p.image ? `<img src="${esc(safeImage(p.image))}" alt="${esc(p.name)}" loading="lazy" decoding="async">` : icon('image', 22)}</div>` : ''}
    <div class="dish__body">
      <div class="dish__line"><h4>${esc(p.name)}${gourmand ? '<sup aria-label="Option Gourmand disponible">*</sup>' : ''}</h4><span class="dish__dots" aria-hidden="true"></span><span class="dish__price">${money(p.priceCents)}</span></div>
      ${weeklyLine(p)}
      ${soldOutTag(p)}
    </div>
  </article>`;
}

function menuPanel(group) {
  return `<div class="menu__head"><h3>${esc(group.title)}</h3><span>${esc(group.eyebrow)}</span></div>
    <div class="dishes">${group.products.map((p) => dishHtml(p, group.gourmand)).join('')}</div>
    ${group.gourmand ? gourmandNote() : ''}`;
}

function searchPanel(query) {
  const q = normalize(query);
  const hits = menuGroups().flatMap((g) => g.products.filter((p) => normalize(searchText(p)).includes(q)).map((p) => ({ p, g })));
  if (!hits.length) return `<div class="menu__empty">${icon('search', 28)}<p>Aucun produit ne correspond à « ${esc(query)} ».</p><button type="button" class="btn btn--outline-light btn--sm" data-clear-search>Effacer la recherche</button></div>`;
  return `<div class="menu__head"><h3>${hits.length} résultat${hits.length > 1 ? 's' : ''}</h3><span>pour « ${esc(query)} »</span></div>
    <div class="dishes">${hits.map(({ p, g }) => dishHtml(p, g.gourmand)).join('')}</div>`;
}

function tabs(groups, current, attr, label) {
  return `<div class="tabs" role="tablist" aria-label="${esc(label)}">${groups.map((g) => `<button type="button" role="tab" class="tab" ${attr}="${g.id}" aria-selected="${g.id === current}">${esc(g.title)}<span class="tab__count">${g.products.length}</span></button>`).join('')}</div>`;
}

function carte() {
  const groups = menuGroups();
  if (!groups.length) return '';
  if (!groups.some((g) => g.id === menuGroup)) menuGroup = groups[0].id;
  return `<section class="section section--cream" id="carte">
    <div class="wrap">
      ${sectionHead('La carte', 'La vraie carte du', 'P’tit Resto.', 'Choisissez une famille ou cherchez un ingrédient : tout est fait maison, et les produits épuisés du jour sont signalés en direct.', 'section__head--split')}
      <div class="board" data-reveal>
        <div class="board__top">
          <label class="search">${icon('search', 18)}<span class="sr-only">Rechercher dans la carte</span>
            <input type="search" id="menu-search" placeholder="Rechercher : cheddar, poulet, chèvre…" autocomplete="off" value="${esc(menuQuery)}"><kbd aria-hidden="true">/</kbd></label>
          <span class="board__count">${state.products.filter((p) => p.slug !== 'le-gourmand').length} produits maison</span>
        </div>
        <div ${menuQuery ? 'hidden' : ''} data-menu-tabs>${tabs(groups, menuGroup, 'data-menu-tab', 'Familles de la carte')}</div>
        <div class="menu" id="menu-panel" role="tabpanel" aria-live="polite">${menuQuery ? searchPanel(menuQuery) : menuPanel(groups.find((g) => g.id === menuGroup))}</div>
      </div>
    </div>
  </section>`;
}

function swapPanel(html) {
  const panel = $('#menu-panel');
  if (!panel) return;
  const apply = () => { panel.innerHTML = html; };
  if (document.startViewTransition && !reducedMotion()) document.startViewTransition(apply); else apply();
}

// ---------- Jours et créneaux ----------

function dayChips(kind, st) {
  const today = parisNow().date;
  const days = openDays(10);
  const other = st.date && !days.includes(st.date);
  return `<div class="days" data-days="${kind}">
    ${days.map((date) => {
      const label = date === today ? 'Auj.' : date === addDays(today, 1) ? 'Demain' : DAY_SHORT[weekdayOf(date)];
      return `<button type="button" class="day" data-day="${date}" aria-pressed="${st.date === date}" aria-label="${esc(dateLong(date))}"><span>${label}</span><strong>${Number(date.slice(8))}</strong><small>${esc(new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z')))}</small></button>`;
    }).join('')}
    <label class="day day--other${other ? ' is-on' : ''}"><span>Autre</span>${icon('calendar', 18)}<input type="date" data-day-input="${kind}" min="${today}" max="${addDays(today, 90)}" value="${other ? st.date : ''}" aria-label="Choisir une autre date"></label>
  </div>`;
}

function slotChips(st) {
  if (!state.user) return '<p class="hint">Connectez-vous pour voir les créneaux disponibles.</p>';
  if (!canBook()) return '<p class="hint">Les créneaux s’affichent dès que votre compte client est validé.</p>';
  if (!st.date) return '<p class="hint">Choisissez d’abord un jour.</p>';
  if (st.slots === null) return `<div class="slots slots--loading" aria-label="Chargement des créneaux">${'<span class="skeleton"></span>'.repeat(6)}</div>`;
  if (!st.slots?.length) return `<p class="hint">Aucun créneau le ${esc(dateLong(st.date))} : le restaurant est fermé ce jour-là.</p>`;
  const dinner = state.services.hours.dinnerStartMinutes;
  const groups = [['Midi', st.slots.filter((s) => toMinutes(s.time) < dinner)], ['Soir', st.slots.filter((s) => toMinutes(s.time) >= dinner)]].filter(([, list]) => list.length);
  const none = !st.slots.some((s) => s.available);
  // « Plus que 2 » seulement pour un créneau déjà en partie pris (pas quand il n'accepte qu'une table).
  const few = (s) => s.available && s.left <= 2 && s.left < (st.capacity ?? Infinity);
  return `${groups.map(([label, list]) => `<div class="slots"><span class="slots__label">${label}</span><div class="slots__row">${list.map((s) => {
    const note = s.available ? (few(s) ? `<small class="slot__left">${s.left === 1 ? 'Dernière place' : `Plus que ${s.left}`}</small>` : '') : `<small>${esc(s.reason || 'complet')}</small>`;
    return `<button type="button" class="slot${few(s) ? ' slot--few' : ''}" data-slot="${s.time}" aria-pressed="${st.time === s.time}" ${s.available ? '' : 'disabled'}>${s.time.replace(':', 'h')}${note}</button>`;
  }).join('')}</div></div>`).join('')}
    ${none ? '<p class="hint">Plus aucun créneau libre ce jour-là. Essayez un autre jour.</p>' : ''}`;
}

async function loadSlots(kind) {
  const st = kind === 'pickup' ? order : booking;
  const box = $(kind === 'pickup' ? '#order-slots' : '#booking-slots');
  if (!box) return;
  st.time = '';
  updateSteps();
  if (!canBook() || !st.date) { st.slots = undefined; box.innerHTML = slotChips(st); return; }
  st.slots = null;
  box.innerHTML = slotChips(st);
  const date = st.date;
  try {
    const result = await api(`/api/slots?kind=${kind}&date=${encodeURIComponent(date)}`);
    if (st.date !== date) return;
    st.slots = result.slots;
    st.capacity = result.capacity;
  } catch (e) {
    st.slots = [];
    toast(e.message, 'error');
  }
  box.innerHTML = slotChips(st);
}

// Créneaux tenus à jour sans recharger : un créneau qui se remplit disparaît, la sélection est vérifiée.
async function refreshSlotsQuietly(kind) {
  const st = kind === 'pickup' ? order : booking;
  const box = $(kind === 'pickup' ? '#order-slots' : '#booking-slots');
  if (!box || !canBook() || !st.date || !Array.isArray(st.slots)) return;
  const date = st.date;
  try {
    const { slots, capacity } = await api(`/api/slots?kind=${kind}&date=${encodeURIComponent(date)}`);
    if (st.date !== date || JSON.stringify(slots) === JSON.stringify(st.slots)) return;
    st.slots = slots;
    st.capacity = capacity;
    if (st.time && !slots.find((s) => s.time === st.time)?.available) {
      toast(`Le créneau de ${st.time.replace(':', 'h')} vient d’être complété : choisissez-en un autre.`, 'error');
      st.time = '';
      updateSteps();
    }
    box.innerHTML = slotChips(st);
  } catch { /* nouvel essai au prochain passage */ }
}

function selectDay(kind, date) {
  const st = kind === 'pickup' ? order : booking;
  st.date = date;
  st.requestId = null;
  const days = $(`${kind === 'pickup' ? '#commander' : '#reserver'} .days`);
  if (days) days.outerHTML = dayChips(kind === 'pickup' ? 'order' : 'booking', st);
  if (kind === 'pickup') refreshPicks();
  loadSlots(kind);
}

// ---------- Click & collect ----------

function basketLines() {
  const lines = [];
  for (const [id, qty] of order.basket) {
    const p = state.products.find((x) => x.id === id);
    if (p) lines.push({ id, name: p.name, qty, total: p.priceCents * qty, blocked: blockedToday(p) });
  }
  const g = gourmandProduct();
  const gCount = [...order.gourmand].reduce((sum, id) => sum + (order.basket.get(id) || 0), 0);
  if (g && gCount) lines.push({ name: 'Supplément Gourmand', qty: gCount, total: g.priceCents * gCount, blocked: blockedToday(g) });
  return lines;
}

function basketSummary() {
  const lines = basketLines();
  if (!lines.length) return `<div class="ticket__empty">${icon('bag', 26)}<p>Votre panier est vide.<br>Ajoutez un burger, des frites, une boisson…</p></div>`;
  const total = lines.reduce((s, l) => s + l.total, 0);
  const blocked = lines.filter((l) => l.blocked);
  return `<ul class="ticket__lines">${lines.map((l) => `<li class="${l.blocked ? 'is-blocked' : ''}"><span class="qty">${l.qty}×</span><span class="name">${esc(l.name)}${l.blocked ? ' <small>épuisé aujourd’hui</small>' : ''}</span><span class="amount">${money(l.total)}</span></li>`).join('')}</ul>
    ${blocked.length ? `<p class="ticket__warn">${icon('flame', 16)}Épuisé aujourd’hui : retirez-le ou choisissez un autre jour de retrait.</p>` : ''}
    <div class="ticket__total"><span>Total</span><strong>${money(total)}</strong></div>`;
}

function picks(group) {
  const g = gourmandProduct();
  return group.products.map((p) => {
    const qty = order.basket.get(p.id) || 0;
    const blocked = blockedToday(p);
    return `<li class="pick${qty ? ' is-selected' : ''}${p.image ? ' pick--photo' : ''}${p.soldOut ? ' is-soldout' : ''}" data-pick="${p.id}">
      ${p.image ? `<img class="pick__photo" src="${esc(safeImage(p.image))}" alt="" loading="lazy" decoding="async">` : ''}
      <div class="pick__info">
        <h4>${esc(p.name)}${group.gourmand ? '<sup aria-label="Option Gourmand disponible">*</sup>' : ''}</h4>
        <p>${esc(p.description)}</p>
      </div>
      <div class="pick__meta"><strong>${money(p.priceCents)}</strong>
        ${group.gourmand && g ? `<label class="option"><input type="checkbox" data-gourmand="${p.id}" ${order.gourmand.has(p.id) ? 'checked' : ''} ${qty ? '' : 'disabled'}><span>Option Gourmand +${money(g.priceCents)}</span></label>` : ''}
        ${soldOutTag(p)}
      </div>
      <div class="stepper" role="group" aria-label="Quantité : ${esc(p.name)}">
        <button type="button" data-qty="-1" data-id="${p.id}" aria-label="Retirer ${esc(p.name)}" ${qty ? '' : 'disabled'}>${icon('minus', 18)}</button>
        <output>${qty}</output>
        <button type="button" data-qty="1" data-id="${p.id}" aria-label="Ajouter ${esc(p.name)}" ${qty >= 12 || blocked ? 'disabled' : ''}>${icon('plus', 18)}</button>
      </div>
    </li>`;
  }).join('');
}

function stepsHtml() {
  const lines = basketLines();
  const done = [lines.length > 0, Boolean(order.date && order.time), false];
  const labels = ['Panier', 'Créneau', 'Validation'];
  const current = done.indexOf(false);
  return labels.map((l, i) => `<li class="${done[i] ? 'is-done' : i === current ? 'is-now' : ''}"><b>${done[i] ? '✓' : i + 1}</b>${l}</li>`).join('');
}
function updateSteps() {
  const el = $('#order-steps');
  if (el) el.innerHTML = stepsHtml();
}

function basketInner() {
  return `<header class="ticket__head"><span>Votre commande</span><small>Retrait au ${esc(state.content.address)}</small>
      <ol class="order-steps" id="order-steps" aria-label="Étapes de la commande">${stepsHtml()}</ol></header>
    <div id="basket-summary">${basketSummary()}</div>
    <form id="order-form" class="ticket__form" novalidate>
      <fieldset class="field"><legend>Jour de retrait</legend>${dayChips('order', order)}</fieldset>
      <fieldset class="field"><legend>Créneau de retrait</legend><div class="slot-box" id="order-slots">${slotChips(order)}</div></fieldset>
      <label class="field"><span>Une précision ?</span><textarea name="note" maxlength="300" rows="2" placeholder="Ex. sans oignons"></textarea></label>
      <button class="btn btn--ink btn--block btn--lg" type="submit">Commander et retirer</button>
    </form>`;
}

function confirmation({ title, lines, total, when, note, link, linkLabel, again, againLabel, steps }) {
  return `<div class="confirm" role="status">
    <span class="confirm__icon">${icon('check', 30)}<i></i><i></i><i></i><i></i><i></i><i></i></span>
    <h3>${esc(title)}</h3>
    <p class="confirm__when">${esc(when)}</p>
    ${steps ? orderSteps('TO_PREPARE') : ''}
    ${lines ? `<ul class="ticket__lines">${lines.map((l) => `<li><span class="qty">${l.quantity}×</span><span class="name">${esc(l.productName)}</span></li>`).join('')}</ul>` : ''}
    ${total ? `<div class="ticket__total"><span>Total</span><strong>${money(total)}</strong></div>` : ''}
    <p class="tiny">${esc(note)}</p>
    <div class="confirm__actions">
      <button type="button" class="btn btn--gold btn--block" data-calendar>${icon('calendar', 18)}Ajouter à mon agenda</button>
      <a class="btn btn--ink btn--block" href="${link}">${esc(linkLabel)}</a>
      <button type="button" class="btn btn--ghost btn--block" data-again="${again}">${esc(againLabel)}</button>
    </div>
  </div>`;
}

// Service en ligne coupé : un bandeau fin et positif (un coup de fil suffit) au lieu d'un grand encadré « en pause ».
// Tant qu'il est là, c'est lui qui porte le numéro dans la page (« Nous trouver » ne le répète pas).
const callBandShown = () => !state.services.clickCollect.enabled || !state.services.reservations.enabled;
const CALL_BANDS = {
  order: { id: 'commander', ask: 'Un burger à emporter ?', note: 'La commande en ligne fait une pause : un coup de fil suffit, on vous prépare tout.' },
  table: { id: 'reserver', ask: 'Une table à réserver ?', note: 'La réservation en ligne fait une pause : appelez-nous, on vous garde une place.' },
  both: { id: 'commander', also: 'reserver', ask: 'À emporter ou sur place ?', note: 'Les commandes et réservations en ligne font une pause : un coup de fil suffit, on s’occupe de tout.' },
};
function callBand(kind) {
  const c = state.content;
  const s = state.services;
  const band = CALL_BANDS[kind];
  const own = kind === 'order' ? [s.clickCollect.message] : kind === 'table' ? [s.reservations.message] : [s.clickCollect.message, s.reservations.message];
  const messages = [...new Set(own.filter((m) => m && m.trim()).map(sentence))];
  // Bandeau or, sauf s'il touche la section « Réserver » (or elle aussi) : il passe alors en noir.
  const tone = kind === 'order' && s.reservations.enabled ? 'ink' : 'gold';
  return `<section class="callband callband--${tone}" id="${band.id}">${band.also ? `<span id="${band.also}"></span>` : ''}<div class="wrap callband__in" data-reveal>
    <p class="callband__text"><strong>${band.ask}</strong> <span>${esc(messages.join(' ') || band.note)}</span></p>
    <a class="btn ${tone === 'ink' ? 'btn--gold' : 'btn--ink'} btn--lg callband__btn" href="${telHref()}">${icon('phone')}<span>Appeler le ${esc(c.phone)}</span></a>
  </div></section>`;
}

// Commandes et réservations fermées toutes les deux : un seul bandeau (téléphone) au lieu de deux.
function services() {
  const cc = state.services.clickCollect;
  const r = state.services.reservations;
  if (cc.enabled || r.enabled) return commander() + reserver();
  return callBand('both');
}

function commander() {
  const cc = state.services.clickCollect;
  if (!cc.enabled) return callBand('order');
  const groups = menuGroups();
  if (!groups.some((g) => g.id === order.group)) order.group = groups[0]?.id;
  const group = groups.find((g) => g.id === order.group);
  return `<section class="section section--tint" id="commander">
    <div class="wrap">
      ${sectionHead('Click & collect', 'Composez,', 'on s’occupe du reste.', 'Choisissez vos produits et votre créneau : la commande part en cuisine et vous suivez son avancement en direct.', 'section__head--split')}
      ${gate('order')}
      <div class="order">
        <div class="order__catalog" data-reveal>
          ${tabs(groups, order.group, 'data-order-tab', 'Gammes de produits')}
          <ul class="picks" id="order-picks">${group ? picks(group) : ''}</ul>
          <div id="order-note">${group?.gourmand ? gourmandNote() : ''}</div>
        </div>
        <div class="ticket-wrap"><aside class="ticket" id="basket" aria-label="Votre panier">${basketInner()}</aside></div>
      </div>
    </div>
    <a class="basket-bar" href="#basket" id="basket-bar" hidden></a>
  </section>`;
}

function refreshPicks() {
  const group = menuGroups().find((g) => g.id === order.group);
  const list = $('#order-picks');
  if (group && list) list.innerHTML = picks(group);
  const summary = $('#basket-summary');
  if (summary) summary.innerHTML = basketSummary();
}

function refreshBasket() {
  refreshPicks();
  updateBasketBar();
  updateSteps();
  saveBasket();
}

function updateBasketBar() {
  const bar = $('#basket-bar');
  if (!bar) return;
  const count = basketCount();
  const total = basketLines().reduce((s, l) => s + l.total, 0);
  bar.innerHTML = `${icon('bag')}<span>${count} article${count > 1 ? 's' : ''} · <strong>${money(total)}</strong></span><span class="basket-bar__go">Mon panier ${icon('right', 16)}</span>`;
  bar.hidden = !count || bar.dataset.basketVisible === 'true' || bar.dataset.sectionVisible !== 'true';
}

// Petite pastille qui « vole » jusqu'au panier, et vibration légère sur téléphone.
function flyToBasket(from) {
  navigator.vibrate?.(12);
  if (reducedMotion() || !from.animate) return;
  const bar = $('#basket-bar');
  const target = (bar && !bar.hidden && bar) || $('#basket') || $('[data-basket-button]');
  if (!target) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (b.bottom < 0 || b.top > innerHeight) { $('[data-basket-button]')?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 380 }); return; }
  const dot = document.createElement('span');
  dot.className = 'fly-dot';
  dot.style.left = `${a.left + a.width / 2 - 8}px`;
  dot.style.top = `${a.top + a.height / 2 - 8}px`;
  document.body.append(dot);
  const dx = b.left + Math.min(b.width / 2, 60) - (a.left + a.width / 2);
  const dy = b.top + 24 - (a.top + a.height / 2);
  dot.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(1.1)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(.4)`, opacity: 0.2 },
  ], { duration: 650, easing: 'cubic-bezier(.3,.7,.3,1)' }).onfinish = () => dot.remove();
}

function addToBasket(id, from) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  if (blockedToday(p)) { toast(`${p.name} est épuisé aujourd’hui. Choisissez un autre jour de retrait.`, 'error'); return; }
  const next = Math.min(12, (order.basket.get(id) || 0) + 1);
  order.basket.set(id, next);
  if (from) flyToBasket(from);
  refreshBasket();
}

async function submitOrder(form) {
  if (!canBook()) return toast(state.user ? 'Votre compte doit être validé par le restaurant.' : 'Connectez-vous pour commander.', 'error');
  if (!order.basket.size) return toast('Ajoutez au moins un produit à votre panier.', 'error');
  if (!order.date || !order.time) return toast('Choisissez un jour et un créneau de retrait.', 'error');
  if (basketLines().some((l) => l.blocked)) return toast('Un produit du panier est épuisé aujourd’hui : retirez-le ou choisissez un autre jour.', 'error');
  const items = [...order.basket].map(([productId, quantity]) => ({ productId, quantity }));
  const g = gourmandProduct();
  const gCount = [...order.gourmand].reduce((sum, id) => sum + (order.basket.get(id) || 0), 0);
  if (g && gCount) items.push({ productId: g.id, quantity: gCount });
  // Le même identifiant est renvoyé si le réseau a coupé : la commande n'est jamais créée deux fois.
  order.requestId ||= uid();
  await busy(form.querySelector('[type=submit]'), async () => {
    try {
      const result = await api('/api/orders', { method: 'POST', body: { date: order.date, time: order.time, note: form.elements.note.value, items, requestId: order.requestId } });
      const o = result.order;
      order.basket.clear(); order.gourmand.clear(); order.time = '';
      saveBasket();
      refreshPicks();
      updateBasketBar();
      $('#basket').innerHTML = confirmation({
        title: 'Commande envoyée !', when: `Retrait ${slotLabel(o.date, o.time)}`, lines: o.items, total: o.subtotalCents, steps: true,
        note: 'Suivez sa préparation en direct, en haut de la page.',
        link: '/compte', linkLabel: 'Mes commandes', again: 'order', againLabel: 'Nouvelle commande',
      });
      $('#basket').dataset.calendar = JSON.stringify({ title: `Retrait commande · ${state.content.restaurantName}`, date: o.date, time: o.time, minutes: 15, description: o.items.map((i) => `${i.quantity} × ${i.productName}`).join(', ') + ` — total ${money(o.subtotalCents)}.` });
      $('#basket').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      navigator.vibrate?.([20, 60, 20]);
      refreshTracker();
    } catch (e) {
      if (e.status !== 0) order.requestId = null;
      toast(e.message, 'error');
      if (e.status === 409) {
        loadSlots('pickup');
        try { state.products = (await api('/api/catalog')).products; refreshPicks(); } catch { /* carte inchangée */ }
      }
    }
  });
}

// ---------- Réservation ----------

function bookingForm() {
  return `<form class="booking__form" id="booking-form" novalidate data-reveal>
    ${gate('reservation')}
    <div class="field"><span class="field__label">Nombre de personnes</span>
      <div class="stepper stepper--lg" role="group" aria-label="Nombre de personnes">
        <button type="button" data-guests="-1" aria-label="Une personne de moins">${icon('minus', 18)}</button>
        <output id="guests">${booking.guests}</output>
        <button type="button" data-guests="1" aria-label="Une personne de plus">${icon('plus', 18)}</button>
      </div>
    </div>
    <fieldset class="field"><legend>Jour</legend>${dayChips('booking', booking)}</fieldset>
    <fieldset class="field"><legend>Créneau</legend><div class="slot-box" id="booking-slots">${slotChips(booking)}</div></fieldset>
    <div class="form-row">
      <label class="field"><span>Téléphone</span><input name="phone" type="tel" required maxlength="24" autocomplete="tel" inputmode="tel" value="${esc(state.user?.phone || '')}"></label>
      <label class="field"><span>Demande particulière</span><input name="note" maxlength="500" placeholder="Allergie, poussette, terrasse…"></label>
    </div>
    <button class="btn btn--ink btn--block btn--lg" type="submit">Réserver cette table</button>
  </form>`;
}

function reserver() {
  const r = state.services.reservations;
  if (!r.enabled) return callBand('table');
  return `<section class="section section--gold" id="reserver">
    <div class="wrap booking">
      <div class="booking__intro" data-reveal>
        <p class="kicker">Réservation sur place</p>
        <h2 class="title">Une table, <em>un créneau clair.</em></h2>
        <p class="section__lead">Les créneaux sont réglés par le restaurant et tenus à jour en direct : un créneau complet disparaît aussitôt.</p>
        <ul class="perks" role="list">
          <li>${icon('users')}<span>Jusqu’à ${r.maxGuests} personnes par réservation</span></li>
          <li>${icon('check')}<span>Confirmation immédiate, à ajouter à votre agenda</span></li>
          <li>${icon('phone')}<span>Un grand groupe ? <a href="${telHref()}">Appelez-nous</a>.</span></li>
        </ul>
      </div>
      ${bookingForm()}
    </div>
  </section>`;
}

async function submitBooking(form) {
  if (!canBook()) return toast(state.user ? 'Votre compte doit être validé par le restaurant.' : 'Connectez-vous pour réserver.', 'error');
  if (!booking.date || !booking.time) return toast('Choisissez un jour et un créneau.', 'error');
  if (!form.elements.phone.value.trim()) return toast('Indiquez un numéro de téléphone.', 'error');
  booking.requestId ||= uid();
  await busy(form.querySelector('[type=submit]'), async () => {
    try {
      const result = await api('/api/reservations', { method: 'POST', body: { phone: form.elements.phone.value, guests: booking.guests, date: booking.date, time: booking.time, note: form.elements.note.value, requestId: booking.requestId } });
      const r = result.reservation;
      booking.time = '';
      booking.requestId = null;
      const box = document.createElement('div');
      box.className = 'booking__form';
      box.dataset.calendar = JSON.stringify({ title: `Table pour ${r.guests} · ${state.content.restaurantName}`, date: r.date, time: r.time, minutes: 90, description: `Réservation pour ${r.guests} personne(s).` });
      box.innerHTML = confirmation({
        title: 'Table réservée !', when: `${r.guests} personne${r.guests > 1 ? 's' : ''} · ${slotLabel(r.date, r.time)}`,
        note: 'Un empêchement ? Annulez depuis votre compte ou appelez le restaurant.',
        link: '/compte', linkLabel: 'Voir mes réservations', again: 'booking', againLabel: 'Nouvelle réservation',
      });
      form.replaceWith(box);
      navigator.vibrate?.([20, 60, 20]);
    } catch (e) {
      if (e.status !== 0) booking.requestId = null;
      toast(e.message, 'error');
      if (e.status === 409) loadSlots('reservation');
    }
  });
}

// ---------- Exposition (aperçu) ----------

function expoTeaser() {
  const list = state.exhibits.filter((e) => safeImage(e.image)).slice(0, 8);
  if (!list.length) return '';
  return `<section class="section section--night" id="exposition">
    <div class="wrap">
      ${sectionHead('L’exposition', 'Les burgers de la semaine', 'passés.', 'Une nouvelle recette chaque semaine. Faites défiler, ou visitez toute la galerie.', 'section__head--split')}
    </div>
    <div class="rail" data-reveal>
      <div class="rail__track">${list.map((e, i) => `<a href="/exposition#burger-${esc(e.id)}" class="rail__item"><img src="${esc(safeImage(e.image))}" alt="${esc(e.title || 'Burger de la semaine')}" loading="lazy" decoding="async"><b class="rail__num">N°${String(i + 1).padStart(2, '0')}</b><span>${esc(e.title || 'Burger de la semaine')}</span></a>`).join('')}
        <a href="/exposition" class="rail__item rail__item--more"><strong data-count="${state.exhibits.length}">${state.exhibits.length}</strong><span>burgers exposés</span><em>Voir la galerie ${icon('arrow', 16)}</em></a>
      </div>
    </div>
  </section>`;
}

// ---------- Le resto ----------

// Plan dessiné (scripts/build-plan.mjs) : position du resto sur public/photos/plan-fouesnant.svg, en %.
const PLAN_SPOT = { left: 45.8, top: 75.9 };

function weekHours() {
  const h = state.services.hours;
  const today = parisNow();
  const order7 = [1, 2, 3, 4, 5, 6, 0];
  return `<table class="hours"><caption class="sr-only">Horaires de la semaine</caption><tbody>
    ${order7.map((d) => `<tr${d === today.weekday ? ' class="is-today"' : ''}><th scope="row">${esc(DAY_NAMES[d][0].toUpperCase() + DAY_NAMES[d].slice(1))}</th><td>${h.openWeekdays.includes(d) ? servicesOf(h).map(([a, b]) => `${hourLabel(a)}–${hourLabel(b)}`).join(' · ') : '<span class="muted">Fermé</span>'}</td></tr>`).join('')}
  </tbody></table>`;
}

// Des chiffres qui parlent aux clients (le nombre de produits est déjà affiché sur la carte).
function numbers() {
  const year = new Date().getFullYear();
  const suppliers = /^\d{1,2}$/.test(state.content.suppliers || '') ? Number(state.content.suppliers) : 5;
  return `<ul class="numbers" role="list">
    <li data-reveal><strong data-count="2015">2015</strong><span>Ouvert depuis ${year - 2015} ans</span></li>
    <li data-reveal><strong><b data-count="100">100</b>%</strong><span>Burgers et frites faits maison</span></li>
    <li data-reveal><strong><b data-count="125">125</b>&nbsp;g</strong><span>De bœuf haché dans nos burgers</span></li>
    <li data-reveal><strong data-count="${suppliers}">${suppliers}</strong><span>Fournisseurs choisis : bière, pommes de terre, poulet…</span></li>
  </ul>`;
}

function resto() {
  const c = state.content;
  return `<section class="section section--cream" id="resto">
    <div class="wrap">
      ${sectionHead('Le resto', 'Une maison de burgers,', `au cœur de ${c.town}.`, '', 'section__head--split')}
      ${numbers()}
      <div class="bento">
        <figure class="bento__photo" data-photo-slot="site:restoMain" data-photo-label="Remplacer la photo" data-reveal>
          <img src="${esc(safeImage(state.photos.restoMain) || '/photos/terrasse.webp')}" alt="Le P’tit Resto 29 à ${esc(c.town)}" loading="lazy" decoding="async">
          <figcaption>Bienvenue chez nous</figcaption>
        </figure>
        <div class="bento__card bento__story" data-reveal>
          <p class="bento__quote">Ici, on cuisine des burgers et des frites maison avec des produits frais, choisis auprès de producteurs et d’éleveurs locaux.</p>
          <p>Sur place, l’ambiance est simple et conviviale : une table où l’on vient partager un bon moment, en famille ou entre amis. À emporter, la même cuisine généreuse vous accompagne à la maison, au bureau ou pour profiter du pays fouesnantais.</p>
        </div>
        <div class="bento__card bento__hours" data-reveal>
          <div class="bento__title">${icon('clock', 18)}<h3>Horaires</h3></div>
          ${weekHours()}
        </div>
        <div class="bento__card bento__visit" data-reveal>
          <figure class="bento__inset" data-photo-slot="site:restoInset" data-photo-label="Remplacer"><img src="${esc(safeImage(state.photos.restoInset) || '/photos/burger-oignons.webp')}" alt="Un burger maison du P’tit Resto 29" loading="lazy" decoding="async"></figure>
          <div class="bento__title">${icon('pin', 18)}<h3>Nous trouver</h3></div>
          <p>${esc(c.address)}</p>
          <div class="plan">
            <a class="plan__map" href="${esc(mapsHref())}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">
              <img src="/photos/plan-fouesnant.svg" alt="" width="640" height="360" loading="lazy" decoding="async">
              <span class="plan__dot" style="left:${PLAN_SPOT.left}%;top:${PLAN_SPOT.top}%"></span>
              <span class="plan__pin" style="left:${PLAN_SPOT.left}%;top:${PLAN_SPOT.top}%"><img src="/brand/logo-rond.webp" alt="" width="38" height="38"></span>
            </a>
            <div class="bento__actions plan__actions"><a class="btn btn--ink btn--sm" href="${esc(mapsHref())}" target="_blank" rel="noopener">${icon('external', 16)}Itinéraire</a>${callBandShown() ? '' : `<a class="btn btn--ghost btn--sm" href="${telHref()}">${icon('phone', 16)}${esc(c.phone)}</a>`}</div>
            <small class="plan__credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

// ---------- Avis Google ----------
// Demandés à Google quand le bloc approche de l'écran (rien n'est stocké côté site) ;
// gardés en mémoire le temps de l'onglet pour ne pas redemander à chaque retour sur l'accueil.

let reviewsData;
let reviewsLoading = null;
const STAR = '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z"/>';
const decimal = (n) => n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function stars(rating, label, size = 16) {
  const row = Array.from({ length: 5 }, () => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${STAR}</svg>`).join('');
  const fill = Math.max(0, Math.min(100, (rating / 5) * 100)).toFixed(1);
  return `<span class="stars" role="img" aria-label="${esc(label)}"><span class="stars__base">${row}</span><span class="stars__on" style="width:${fill}%">${row}</span></span>`;
}

function visitLabel(v) {
  if (!v?.year || !v?.month) return '';
  return 'Visite en ' + new Date(Date.UTC(v.year, v.month - 1, 15)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

const GMAPS = '<span class="gmaps" translate="no">Google Maps</span>';

function reviewCard(r) {
  const initial = esc((r.author || '?').trim().charAt(0).toUpperCase());
  const avatar = r.photo
    ? `<img src="${esc(r.photo)}" alt="" width="44" height="44" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : `<span aria-hidden="true">${initial}</span>`;
  const who = r.authorUri
    ? `<a href="${esc(r.authorUri)}" target="_blank" rel="noopener nofollow">${esc(r.author)}</a>`
    : esc(r.author);
  const meta = [r.when, visitLabel(r.visit)].filter(Boolean).map(esc).join(' · ');
  const lang = (l) => (l ? ` lang="${esc(l)}"` : '');
  return `<li class="review">
    <div class="review__who"><span class="review__avatar">${avatar}</span><span><strong>${who}</strong>${meta ? `<small>${meta}</small>` : ''}</span></div>
    ${stars(r.rating, `Note : ${r.rating} sur 5`)}
    <div class="review__body">
      <p class="review__text" data-review-text${lang(r.lang)}>${esc(r.text)}</p>
      ${r.translated ? `<p class="review__text" data-review-original hidden${lang(r.originalLang)}>${esc(r.original)}</p>` : ''}
    </div>
    <p class="review__tools">
      <button type="button" class="review__more" data-review-more hidden>Lire la suite</button>
      ${r.translated ? `<span class="review__tr">Traduit par Google · <button type="button" data-review-swap>Voir l’original</button></span>` : ''}
    </p>
    <p class="review__links">
      ${r.mapsUri ? `<a href="${esc(r.mapsUri)}" target="_blank" rel="noopener">Voir sur ${GMAPS}</a>` : ''}
      ${r.flagUri ? `<a href="${esc(r.flagUri)}" target="_blank" rel="noopener">${icon('flag', 14)}Signaler</a>` : ''}
    </p>
  </li>`;
}

function reviewsHtml(d) {
  const score = Number.isFinite(d.rating) && d.rating > 0;
  const count = Number.isInteger(d.count) ? `${d.count.toLocaleString('fr-FR')} avis` : 'Tous les avis';
  const scoreBlock = `<a class="reviews__score" href="${esc(d.reviewsUri || d.link)}" target="_blank" rel="noopener">
      ${score ? `<strong>${decimal(d.rating)}</strong>${stars(d.rating, `Note moyenne : ${decimal(d.rating)} sur 5`, 20)}` : ''}
      <span>${count} sur ${GMAPS} ${icon('external', 14)}</span>
    </a>`;
  return `<section class="section section--tint reviews" id="avis" aria-labelledby="avis-titre">
    <div class="wrap">
      <header class="section__head section__head--split reviews__head">
        <p class="kicker">Avis Google</p>
        <h2 class="title" id="avis-titre">Ce qu’en disent <em>nos clients.</em></h2>
        ${scoreBlock}
      </header>
      ${d.reviews.length ? `<ul class="reviews__list" role="list">${d.reviews.map(reviewCard).join('')}</ul>` : ''}
      <p class="reviews__notice">${d.reviews.length
        ? 'Avis publiés depuis moins d’un an et notés 4 ou 5 étoiles, du plus récent au plus ancien, parmi ceux que Google met en avant sur notre fiche.'
        : 'Retrouvez tous les avis de nos clients sur notre fiche.'} Le site ne modifie pas les avis. <a href="https://support.google.com/contributionpolicy/answer/7422880" target="_blank" rel="noopener">Règles des avis Google</a></p>
    </div>
  </section>`;
}

const reviewsSlot = () => (state.reviewsEnabled ? '<div class="reviews-slot" data-reviews-slot></div>' : '');

function showReviews(slot) {
  if (!slot?.isConnected || !reviewsData) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = reviewsHtml(reviewsData);
  const section = wrap.firstElementChild;
  slot.replaceWith(section);
  requestAnimationFrame(() => {
    section.classList.add('is-shown');
    // « Lire la suite » seulement pour les avis coupés.
    for (const card of section.querySelectorAll('.review')) {
      const t = card.querySelector('[data-review-text]');
      if (t && t.scrollHeight > t.clientHeight + 2) card.querySelector('[data-review-more]').hidden = false;
    }
  });
}

function loadReviews(slot) {
  if (reviewsData !== undefined) return showReviews(slot);
  reviewsLoading ||= api('/api/reviews')
    .then((d) => { reviewsData = d && Array.isArray(d.reviews) && (d.reviews.length || d.rating) ? d : null; })
    .catch(() => { reviewsData = undefined; })
    .finally(() => { reviewsLoading = null; });
  reviewsLoading.then(() => showReviews(slot));
}

function mountReviews(root) {
  const slot = $('[data-reviews-slot]', root);
  if (!slot) return;
  if (!('IntersectionObserver' in window)) return loadReviews(slot);
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    loadReviews(slot);
  }, { rootMargin: '600px 0px' });
  io.observe(slot);
}

// ---------- Page ----------

export function render() {
  restoreBasket();
  return closureBar() + hero() + bands() + carte() + services() + expoTeaser() + resto() + reviewsSlot();
}

function showSlide(index) {
  const slides = $$('.carousel__slide');
  if (!slides.length) return;
  carouselIndex = (index + slides.length) % slides.length;
  slides.forEach((s, i) => { s.classList.toggle('is-active', i === carouselIndex); s.setAttribute('aria-hidden', String(i !== carouselIndex)); });
  $$('[data-carousel-dot]').forEach((d, i) => d.setAttribute('aria-current', String(i === carouselIndex)));
}

// Photo à la une qui suit légèrement la souris (ordinateur seulement).
function setupTilt(root) {
  const frame = $('[data-tilt]', root);
  const hero = $('.hero', root);
  if (!frame || !hero || reducedMotion() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let raf = 0;
  hero.addEventListener('pointermove', (e) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      frame.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
      frame.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
    });
  });
  hero.addEventListener('pointerleave', () => { frame.style.setProperty('--ry', '0deg'); frame.style.setProperty('--rx', '0deg'); });
}

export function mount(root) {
  clearInterval(carouselTimer);
  clearInterval(liveTimer);
  clearInterval(slotTimer);
  const car = $('.carousel', root);
  if (car && $$('.carousel__slide', car).length > 1 && !reducedMotion()) {
    carouselTimer = setInterval(() => { if (!document.hidden && !car.matches(':hover, :focus-within')) showSlide(carouselIndex + 1); }, 6000);
  }
  setupTilt(root);
  mountReviews(root);
  plancheCleanup?.();
  plancheCleanup = mountPlanche($('[data-planche]', root), { burgers: state.planche || [], actions: plancheActions });
  // Statut d'ouverture et horaires du jour, mis à jour chaque minute.
  liveTimer = setInterval(() => {
    const s = openStatus();
    $$('[data-live]').forEach((el) => {
      el.classList.toggle('is-open', s.open);
      el.classList.toggle('is-soon', Boolean(s.soon));
      el.lastElementChild.textContent = s.text;
    });
  }, 60000);
  // Créneaux revérifiés toutes les 45 secondes tant que la page est visible.
  slotTimer = setInterval(() => {
    if (document.hidden || $('dialog[open]')) return;
    refreshSlotsQuietly('pickup');
    refreshSlotsQuietly('reservation');
  }, 45000);

  root.addEventListener('click', (event) => {
    const t = event.target;
    // « Voir sur la planche » : le lien remonte en haut (#top), la planche tourne jusqu'au burger.
    // Avis : texte entier, ou texte d'origine à la place de la traduction de Google.
    const more = t.closest('[data-review-more]');
    if (more) {
      const open = more.closest('.review').classList.toggle('is-open');
      more.textContent = open ? 'Réduire' : 'Lire la suite';
      return;
    }
    const swap = t.closest('[data-review-swap]');
    if (swap) {
      const card = swap.closest('.review');
      const original = $('[data-review-original]', card);
      const showOriginal = original.hidden;
      original.hidden = !showOriginal;
      $('[data-review-text]', card).hidden = showOriginal;
      swap.textContent = showOriginal ? 'Voir la traduction' : 'Voir l’original';
      return;
    }
    const show = t.closest('[data-planche-show]');
    if (show) $('[data-planche]', root)?.dispatchEvent(new CustomEvent('planche:show', { detail: { id: show.dataset.plancheShow } }));
    const nav = t.closest('[data-carousel]');
    if (nav) return showSlide(carouselIndex + (nav.dataset.carousel === 'next' ? 1 : -1));
    const dot = t.closest('[data-carousel-dot]');
    if (dot) return showSlide(Number(dot.dataset.carouselDot));

    const weekly = t.closest('[data-add-weekly], [data-add-product]');
    if (weekly) {
      const p = weekly.dataset.addProduct ? state.products.find((x) => x.id === weekly.dataset.addProduct) : weeklyProduct();
      if (!p) return;
      const group = menuGroups().find((g) => g.products.some((x) => x.id === p.id));
      if (group && group.id !== order.group) {
        order.group = group.id;
        $$('[data-order-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.orderTab === group.id)));
        $('#order-note').innerHTML = group.gourmand ? gourmandNote() : '';
      }
      addToBasket(p.id, weekly);
      if (order.basket.has(p.id)) {
        toast(`${p.name} ajouté au panier.`);
        $('#commander')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
      }
      return;
    }

    const menuTab = t.closest('[data-menu-tab]');
    if (menuTab) {
      menuGroup = menuTab.dataset.menuTab;
      $$('[data-menu-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b === menuTab)));
      swapPanel(menuPanel(menuGroups().find((g) => g.id === menuGroup)));
      return;
    }
    if (t.closest('[data-clear-search]')) {
      const input = $('#menu-search', root);
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      return;
    }
    const orderTab = t.closest('[data-order-tab]');
    if (orderTab) {
      order.group = orderTab.dataset.orderTab;
      $$('[data-order-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b === orderTab)));
      const group = menuGroups().find((g) => g.id === order.group);
      $('#order-picks').innerHTML = picks(group);
      $('#order-note').innerHTML = group.gourmand ? gourmandNote() : '';
      return;
    }
    const qty = t.closest('[data-qty]');
    if (qty) {
      const id = qty.dataset.id;
      const step = Number(qty.dataset.qty);
      if (step > 0) addToBasket(id, qty);
      else {
        const next = Math.max(0, (order.basket.get(id) || 0) - 1);
        if (next) order.basket.set(id, next); else { order.basket.delete(id); order.gourmand.delete(id); }
        refreshBasket();
      }
      $(`[data-qty="${qty.dataset.qty}"][data-id="${id}"]`)?.focus();
      return;
    }
    const day = t.closest('[data-day]');
    if (day) return selectDay(day.closest('#commander') ? 'pickup' : 'reservation', day.dataset.day);
    const slot = t.closest('[data-slot]');
    if (slot && !slot.disabled) {
      const st = slot.closest('#order-slots') ? order : booking;
      st.time = slot.dataset.slot;
      st.requestId = null;
      $$('[data-slot]', slot.closest('.slot-box')).forEach((b) => b.setAttribute('aria-pressed', String(b === slot)));
      updateSteps();
      return;
    }
    const cal = t.closest('button[data-calendar]');
    if (cal) {
      const holder = cal.closest('#basket, .booking__form');
      try { downloadCalendar(JSON.parse(holder.dataset.calendar)); } catch { toast('Impossible de créer l’événement.', 'error'); }
      return;
    }
    const again = t.closest('[data-again]');
    if (again) {
      if (again.dataset.again === 'order') { delete $('#basket').dataset.calendar; $('#basket').innerHTML = basketInner(); updateBasketBar(); loadSlots('pickup'); }
      else { again.closest('.booking__form').outerHTML = bookingForm(); $('#booking-form')?.classList.add('is-in'); loadSlots('reservation'); }
      return;
    }
    const guests = t.closest('[data-guests]');
    if (guests) {
      booking.guests = Math.max(1, Math.min(state.services.reservations.maxGuests, booking.guests + Number(guests.dataset.guests)));
      booking.requestId = null;
      $('#guests').textContent = booking.guests;
    }
  });

  root.addEventListener('change', (event) => {
    const t = event.target;
    if (t.matches('[data-gourmand]')) {
      if (t.checked) order.gourmand.add(t.dataset.gourmand); else order.gourmand.delete(t.dataset.gourmand);
      $('#basket-summary').innerHTML = basketSummary();
      updateBasketBar();
      saveBasket();
    }
    if (t.matches('[data-day-input]') && t.value) selectDay(t.dataset.dayInput === 'order' ? 'pickup' : 'reservation', t.value);
  });

  // Recherche dans la carte, sans accents ni majuscules.
  root.addEventListener('input', (event) => {
    if (event.target.id !== 'menu-search') return;
    menuQuery = event.target.value.trim();
    $('[data-menu-tabs]', root).hidden = Boolean(menuQuery);
    const panel = $('#menu-panel', root);
    panel.innerHTML = menuQuery ? searchPanel(menuQuery) : menuPanel(menuGroups().find((g) => g.id === menuGroup));
  });

  root.addEventListener('submit', (e) => {
    if (e.target.id === 'order-form') { e.preventDefault(); submitOrder(e.target); }
    if (e.target.id === 'booking-form') { e.preventDefault(); submitBooking(e.target); }
  });

  root.addEventListener('keydown', (e) => {
    const tab = e.target.closest('[role=tab]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const list = $$('[role=tab]', tab.parentElement);
    const next = list[(list.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
    next.focus(); next.click(); e.preventDefault();
  });

  // Barre « Mon panier » sur mobile, seulement dans la section click & collect.
  const basket = $('#basket', root);
  const bar = $('#basket-bar', root);
  if (basket && bar && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { bar.dataset.basketVisible = String(entry.isIntersecting); updateBasketBar(); }).observe(basket);
    new IntersectionObserver(([entry]) => { bar.dataset.sectionVisible = String(entry.isIntersecting); updateBasketBar(); }).observe($('#commander', root));
  }
  updateBasketBar();
  document.dispatchEvent(new CustomEvent('basket:change', { detail: basketCount() }));

  if (canBook()) {
    const first = openDays(1)[0];
    if (first && state.services.clickCollect.enabled && !order.date) selectDay('pickup', first);
    else if (order.date && $('#order-slots')) loadSlots('pickup');
    if (first && state.services.reservations.enabled && !booking.date) selectDay('reservation', first);
    else if (booking.date && $('#booking-slots')) loadSlots('reservation');
  }
}

export function unmount() {
  plancheCleanup?.();
  plancheCleanup = null;
  clearInterval(carouselTimer);
  clearInterval(liveTimer);
  clearInterval(slotTimer);
}

// Raccourci « / » : rechercher dans la carte (hors champ de saisie).
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.target.closest('input, textarea, select, [contenteditable]')) return;
  const input = document.getElementById('menu-search');
  if (!input) return;
  e.preventDefault();
  input.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  input.focus({ preventScroll: true });
});
