// Page d'accueil : à la une, carte, click & collect, réservation, le resto.

import { $, $$, esc, money, safeImage, parisNow, addDays, weekdayOf, DAY_NAMES, DAY_SHORT, dateLong, slotLabel, hourLabel, toMinutes, icon, toast, busy } from '../util.js';
import { api } from '../api.js';
import { state, menuGroups, gourmandProduct } from '../store.js';

const order = { basket: new Map(), gourmand: new Set(), group: null, date: '', time: '', slots: undefined };
const booking = { guests: 2, date: '', time: '', slots: undefined };
let menuGroup = null;
let carouselIndex = 0;
let carouselTimer = null;

const telHref = () => 'tel:' + (state.content.phone || '').replace(/[^\d+]/g, '');
const canBook = () => state.user?.role === 'customer' && state.user.verified;
const isAdmin = () => state.user?.role === 'admin';

// ---------- Horaires ----------

function isClosedOn(date) {
  return state.services.closures.some((c) => c.date === date);
}

function openDays(count = 10) {
  const { hours } = state.services;
  const days = [];
  const today = parisNow().date;
  for (let i = 0; i < 60 && days.length < count; i++) {
    const date = addDays(today, i);
    if (hours.openWeekdays.includes(weekdayOf(date)) && !isClosedOn(date)) days.push(date);
  }
  return days;
}

export function openStatus() {
  const { hours } = state.services;
  const now = parisNow();
  const services = [[hours.lunchStartMinutes, hours.lunchEndMinutes], [hours.dinnerStartMinutes, hours.dinnerEndMinutes]];
  if (hours.openWeekdays.includes(now.weekday) && !isClosedOn(now.date)) {
    for (const [start, end] of services) {
      if (now.minutes >= start && now.minutes < end) return { open: true, text: `Ouvert · jusqu’à ${hourLabel(end)}` };
      if (now.minutes < start) return { open: false, text: `Fermé · ouvre à ${hourLabel(start)}` };
    }
  }
  for (let d = 1; d <= 21; d++) {
    const date = addDays(now.date, d);
    if (hours.openWeekdays.includes(weekdayOf(date)) && !isClosedOn(date)) {
      return { open: false, text: `Fermé · réouverture ${d === 1 ? 'demain' : DAY_NAMES[weekdayOf(date)]} à ${hourLabel(hours.lunchStartMinutes)}` };
    }
  }
  return { open: false, text: 'Fermé pour le moment' };
}

function todayHours() {
  const { hours } = state.services;
  const now = parisNow();
  if (isClosedOn(now.date)) return 'Fermeture exceptionnelle';
  if (!hours.openWeekdays.includes(now.weekday)) return 'Fermé aujourd’hui';
  return `Midi ${hourLabel(hours.lunchStartMinutes)}–${hourLabel(hours.lunchEndMinutes)} · Soir ${hourLabel(hours.dinnerStartMinutes)}–${hourLabel(hours.dinnerEndMinutes)}`;
}

// ---------- Éléments de mise en page ----------

// Titre de section : surtitre, titre (dernier segment en italique doré), filet orné, texte.
function sectionTitle(kicker, title, text, { center = true, accent = null } = {}) {
  const t = accent ? `${esc(title)} <em>${esc(accent)}</em>` : esc(title);
  return `<header class="section-title${center ? ' section-title--center' : ''}" data-reveal>
    <p class="kicker">${esc(kicker)}</p>
    <h2 class="display-2">${t}</h2>
    <div class="ornament" aria-hidden="true"><span></span><i>✦</i><span></span></div>
    ${text ? `<p class="section-title__text">${esc(text)}</p>` : ''}
  </header>`;
}

function stamp() {
  const town = (state.content.town || '').toUpperCase();
  return `<div class="stamp" aria-hidden="true">
    <svg viewBox="0 0 200 200"><defs><path id="stamp-path" d="M100,100 m-76,0 a76,76 0 1,1 152,0 a76,76 0 1,1 -152,0"/></defs>
      <text><textPath href="#stamp-path" textLength="470">BURGERS MAISON ✦ ${esc(town)} ✦ DEPUIS 2015 ✦</textPath></text></svg>
    <img src="/brand/logo-rond.webp" alt="" width="84" height="84">
  </div>`;
}

const MARQUEE = ['Burgers maison', 'Pain bio', 'Frites maison', 'Producteurs locaux', 'Sur place', 'À emporter', 'Pays fouesnantais'];
function marquee() {
  const run = MARQUEE.map((w) => `<span>${esc(w)}</span><i>✦</i>`).join('');
  return `<div class="marquee" aria-hidden="true"><div class="marquee__track">${run}${run}${run}</div></div>`;
}

// ---------- À la une ----------

function accentTitle(title) {
  const words = String(title).trim().split(/\s+/);
  if (words.length < 3) return esc(title);
  const last = words.pop();
  return `${esc(words.join(' '))} <em>${esc(last)}</em>`;
}

function closureBar() {
  const soon = state.services.closures.filter((c) => c.date <= addDays(parisNow().date, 7));
  if (!soon.length) return '';
  return `<div class="notice-bar">${icon('calendar', 18)}<p>${soon.map((c) => `Fermeture exceptionnelle ${esc(dateLong(c.date))}${c.reason ? ` · ${esc(c.reason)}` : ''}`).join('<br>')}</p></div>`;
}

function carouselHtml() {
  const slides = state.slides.filter((s) => safeImage(s.image));
  const addZone = isAdmin() ? '<div class="carousel__add photo-only" data-photo-slot="slide:new" data-photo-label="Ajouter un burger de la semaine"></div>' : '';
  if (!slides.length) return isAdmin() ? `<div class="carousel carousel--empty">${addZone}<p>Aucun burger de la semaine : déposez une photo.</p></div>` : '';
  carouselIndex = Math.min(carouselIndex, slides.length - 1);
  return `<div class="carousel" aria-roledescription="carrousel" aria-label="Les burgers de la semaine">
    ${addZone}
    ${slides.map((s, i) => `<figure class="carousel__slide${i === carouselIndex ? ' is-active' : ''}" aria-hidden="${i !== carouselIndex}" data-photo-slot="slide:${s.id}" data-photo-label="Remplacer ce burger">
      <img src="${esc(safeImage(s.image))}" alt="${esc(s.title)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>
      <figcaption><span class="kicker">Burger de la semaine</span><strong>${esc(s.title)}</strong></figcaption>
    </figure>`).join('')}
    ${slides.length > 1 ? `<div class="carousel__nav">
      <button type="button" class="round-btn" data-carousel="prev" aria-label="Photo précédente">${icon('left')}</button>
      <div class="carousel__dots">${slides.map((s, i) => `<button type="button" data-carousel-dot="${i}" aria-label="Afficher ${esc(s.title)}" aria-current="${i === carouselIndex}"></button>`).join('')}</div>
      <button type="button" class="round-btn" data-carousel="next" aria-label="Photo suivante">${icon('right')}</button>
    </div>` : ''}
  </div>`;
}

function hero() {
  const c = state.content;
  const s = state.services;
  const status = openStatus();
  const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${c.restaurantName} ${c.address}`);
  return `<section class="hero2" id="top">
    <div class="hero2__glow" aria-hidden="true"></div>
    <div class="wrap hero2__grid">
      <div class="hero2__copy">
        <p class="kicker" data-reveal>${esc(c.heroEyebrow)}</p>
        <h1 class="display" data-reveal>${accentTitle(c.heroTitle)}</h1>
        <p class="hero2__lead" data-reveal>${esc(c.heroText)}</p>
        <div class="hero2__cta" data-reveal>
          ${s.clickCollect.enabled
            ? `<a class="btn btn--gold btn--lg" href="#commander">${icon('bag')}Commander à emporter</a>`
            : `<a class="btn btn--gold btn--lg" href="#carte">${icon('book')}Découvrir la carte</a>`}
          ${s.reservations.enabled ? `<a class="btn btn--line btn--lg" href="#reserver">${icon('calendar')}Réserver une table</a>` : ''}
        </div>
        <p class="status-pill status-pill--dark${status.open ? ' is-open' : ''}" data-reveal><span class="dot" aria-hidden="true"></span>${esc(status.text)}</p>
      </div>
      <div class="hero2__visual" data-reveal>
        <div class="arch"><div class="arch__inner">${carouselHtml()}</div></div>
        ${stamp()}
      </div>
    </div>
    <div class="wrap">
      <dl class="infobar2" data-reveal>
        <div><dt>${icon('clock', 18)}Aujourd’hui</dt><dd>${esc(todayHours())}</dd></div>
        <div><dt>${icon('calendar', 18)}Horaires</dt><dd>${esc(c.openingHours)}</dd></div>
        <div><dt>${icon('pin', 18)}Adresse</dt><dd><a href="${esc(mapUrl)}" target="_blank" rel="noopener">${esc(c.address)}</a></dd></div>
        <div><dt>${icon('phone', 18)}Réserver ou commander</dt><dd><a class="infobar2__phone" href="${telHref()}">${esc(c.phone)}</a></dd></div>
      </dl>
    </div>
  </section>
  ${marquee()}`;
}

// ---------- La carte ----------

function gourmandNote() {
  const g = gourmandProduct();
  return g ? `<p class="footnote">* Option Gourmand : ajoutez un supplément de poulet ou de bœuf à votre burger (+${money(g.priceCents)}).</p>` : '';
}

function menuPanel(group) {
  return `<header class="menu-card__head"><p class="kicker">${esc(group.eyebrow)}</p><h3>${esc(group.title)}</h3><div class="ornament ornament--small" aria-hidden="true"><span></span><i>✦</i><span></span></div></header>
    <div class="dishes">${group.products.map((p) => `<article class="dish${p.image ? ' dish--photo' : ''}">
      ${p.image || isAdmin() ? `<div class="dish__photo${p.image ? '' : ' photo-only'}" data-photo-slot="product:${p.id}" data-photo-label="${p.image ? 'Changer' : 'Ajouter une photo'}" ${p.image ? 'data-photo-removable="1"' : ''}>${p.image ? `<img src="${esc(safeImage(p.image))}" alt="${esc(p.name)}" loading="lazy">` : icon('image', 22)}</div>` : ''}
      <div class="dish__line"><h4>${esc(p.name)}${group.gourmand ? '<sup aria-label="Option Gourmand disponible">*</sup>' : ''}</h4><span class="dish__leader" aria-hidden="true"></span><span class="dish__price">${money(p.priceCents)}</span></div>
      <p>${esc(p.description)}</p>
    </article>`).join('')}</div>
    ${group.gourmand ? gourmandNote() : ''}`;
}

function tabs(groups, current, attr, label) {
  return `<div class="tabs" role="tablist" aria-label="${esc(label)}">${groups.map((g) => `<button type="button" role="tab" class="tab" ${attr}="${g.id}" aria-selected="${g.id === current}">${esc(g.title)}<span class="tab__count">${g.products.length}</span></button>`).join('')}</div>`;
}

function carte() {
  const groups = menuGroups();
  if (!groups.length) return '';
  if (!groups.some((g) => g.id === menuGroup)) menuGroup = groups[0].id;
  return `<section class="section section--paper carte2" id="carte">
    <div class="wrap">
      ${sectionTitle('La carte', 'La vraie carte du', 'Choisissez une famille pour explorer la carte, sans faire défiler une liste interminable.', { accent: 'P’tit Resto.' })}
      ${tabs(groups, menuGroup, 'data-menu-tab', 'Familles de la carte')}
      <div class="menu-card" id="menu-panel" role="tabpanel" data-reveal>${menuPanel(groups.find((g) => g.id === menuGroup))}</div>
    </div>
  </section>`;
}

// ---------- Choix du jour et du créneau ----------

function gate(kind) {
  const u = state.user;
  const action = kind === 'order' ? 'commander' : 'réserver';
  if (!u) return `<div class="gate">${icon('lock')}<p>Pour ${action}, <a href="/connexion">connectez-vous ou créez un compte</a>. Le numéro de téléphone est obligatoire.</p></div>`;
  if (u.role === 'admin') return `<div class="gate">${icon('user')}<p>Vous êtes connecté en administrateur. <a href="/admin">Ouvrir le tableau de bord</a>.</p></div>`;
  if (!u.verified) return `<div class="gate gate--warn">${icon('clock')}<p>Bonjour ${esc(u.name)}. Le restaurant doit d’abord valider votre compte avant de débloquer les créneaux.</p></div>`;
  return `<div class="gate gate--ok">${icon('check')}<p>Bonjour ${esc(u.name)}, votre compte est vérifié : les créneaux disponibles sont prêts.</p></div>`;
}

function dayChips(kind, st) {
  const today = parisNow().date;
  const days = openDays(10);
  const other = st.date && !days.includes(st.date);
  return `<div class="day-chips" data-days="${kind}">
    ${days.map((date) => {
      const label = date === today ? 'Aujourd’hui' : date === addDays(today, 1) ? 'Demain' : DAY_SHORT[weekdayOf(date)];
      return `<button type="button" class="day-chip" data-day="${date}" aria-pressed="${st.date === date}"><span>${label}</span><strong>${Number(date.slice(8))}</strong><small>${esc(new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z')))}</small></button>`;
    }).join('')}
    <label class="day-chip day-chip--other${other ? ' is-on' : ''}"><span>Autre</span>${icon('calendar', 18)}<input type="date" data-day-input="${kind}" min="${today}" max="${addDays(today, 90)}" value="${other ? st.date : ''}" aria-label="Choisir une autre date"></label>
  </div>`;
}

function slotChips(st) {
  if (!state.user) return '<p class="hint">Connectez-vous pour voir les créneaux disponibles.</p>';
  if (!canBook()) return '<p class="hint">Les créneaux s’affichent dès que votre compte client est validé.</p>';
  if (!st.date) return '<p class="hint">Choisissez d’abord un jour.</p>';
  if (st.slots === null) return '<p class="hint">Chargement des créneaux…</p>';
  if (!st.slots?.length) return `<p class="hint">Aucun créneau le ${esc(dateLong(st.date))} : le restaurant est fermé ce jour-là.</p>`;
  const dinner = state.services.hours.dinnerStartMinutes;
  const groups = [['Midi', st.slots.filter((s) => toMinutes(s.time) < dinner)], ['Soir', st.slots.filter((s) => toMinutes(s.time) >= dinner)]].filter(([, list]) => list.length);
  const none = !st.slots.some((s) => s.available);
  return `${groups.map(([label, list]) => `<div class="slot-group"><span class="slot-group__label">${label}</span><div class="slot-row">${list.map((s) => `<button type="button" class="slot-chip" data-slot="${s.time}" aria-pressed="${st.time === s.time}" ${s.available ? '' : 'disabled'}>${s.time.replace(':', 'h')}${s.available ? '' : `<small>${esc(s.reason || 'complet')}</small>`}</button>`).join('')}</div></div>`).join('')}
    ${none ? `<p class="hint">Plus aucun créneau libre ce jour-là. Essayez un autre jour.</p>` : ''}`;
}

async function loadSlots(kind) {
  const st = kind === 'pickup' ? order : booking;
  const box = $(kind === 'pickup' ? '#order-slots' : '#booking-slots');
  if (!box) return;
  st.time = '';
  if (!canBook() || !st.date) { st.slots = undefined; box.innerHTML = slotChips(st); return; }
  st.slots = null;
  box.innerHTML = slotChips(st);
  const date = st.date;
  try {
    const result = await api(`/api/slots?kind=${kind}&date=${encodeURIComponent(date)}`);
    if (st.date !== date) return;
    st.slots = result.slots;
  } catch (e) {
    st.slots = [];
    toast(e.message, 'error');
  }
  box.innerHTML = slotChips(st);
}

function selectDay(kind, date) {
  const st = kind === 'pickup' ? order : booking;
  st.date = date;
  const scope = kind === 'pickup' ? '#commander' : '#reserver';
  const days = $(`${scope} .day-chips`);
  if (days) days.outerHTML = dayChips(kind === 'pickup' ? 'order' : 'booking', st);
  loadSlots(kind);
}

// ---------- Click & collect ----------

function basketLines() {
  const lines = [];
  for (const [id, qty] of order.basket) {
    const p = state.products.find((x) => x.id === id);
    if (p) lines.push({ name: p.name, qty, total: p.priceCents * qty });
  }
  const g = gourmandProduct();
  const gCount = [...order.gourmand].reduce((sum, id) => sum + (order.basket.get(id) || 0), 0);
  if (g && gCount) lines.push({ name: 'Supplément Gourmand', qty: gCount, total: g.priceCents * gCount });
  return lines;
}

function basketSummary() {
  const lines = basketLines();
  if (!lines.length) return '<p class="receipt__empty">Votre panier est vide. Choisissez un burger, un accompagnement, une boisson…</p>';
  const total = lines.reduce((s, l) => s + l.total, 0);
  return `<ul class="receipt__lines">${lines.map((l) => `<li><span class="qty">${l.qty}×</span><span class="name">${esc(l.name)}</span><span class="amount">${money(l.total)}</span></li>`).join('')}</ul>
    <div class="receipt__total"><span>Total à régler sur place</span><strong>${money(total)}</strong></div>`;
}

function picks(group) {
  const g = gourmandProduct();
  return group.products.map((p) => {
    const qty = order.basket.get(p.id) || 0;
    return `<li class="pick${qty ? ' is-selected' : ''}${p.image ? ' pick--photo' : ''}">
      ${p.image ? `<img class="pick__photo" src="${esc(safeImage(p.image))}" alt="" loading="lazy">` : ''}
      <div class="pick__info">
        <h4>${esc(p.name)}${group.gourmand ? '<sup aria-label="Option Gourmand disponible">*</sup>' : ''}</h4>
        <p>${esc(p.description)}</p>
      </div>
      <div class="pick__meta"><strong>${money(p.priceCents)}</strong>
        ${group.gourmand && g ? `<label class="toggle-pill"><input type="checkbox" data-gourmand="${p.id}" ${order.gourmand.has(p.id) ? 'checked' : ''} ${qty ? '' : 'disabled'}><span>Option Gourmand +${money(g.priceCents)}</span></label>` : ''}
      </div>
      <div class="stepper" role="group" aria-label="Quantité : ${esc(p.name)}">
        <button type="button" data-qty="-1" data-id="${p.id}" aria-label="Retirer ${esc(p.name)}" ${qty ? '' : 'disabled'}>${icon('minus', 18)}</button>
        <output>${qty}</output>
        <button type="button" data-qty="1" data-id="${p.id}" aria-label="Ajouter ${esc(p.name)}" ${qty >= 12 ? 'disabled' : ''}>${icon('plus', 18)}</button>
      </div>
    </li>`;
  }).join('');
}

function closedCard(id, tone, iconName, eyebrow, title, message) {
  return `<section class="section ${tone}" id="${id}"><div class="wrap"><div class="closed-card">
    <span class="closed-card__icon">${icon(iconName, 28)}</span>
    <div><p class="kicker">${esc(eyebrow)}</p><h2 class="display-2">${esc(title)}</h2><p>${esc(message)} Vous pouvez toujours nous appeler au <a href="${telHref()}">${esc(state.content.phone)}</a>.</p></div>
  </div></div></section>`;
}

function commander() {
  const cc = state.services.clickCollect;
  if (!cc.enabled) return closedCard('commander', 'section--noir', 'bag', 'Click & collect', 'Le click & collect fait une pause.', cc.message || 'Les commandes à emporter en ligne sont momentanément fermées.');
  const groups = menuGroups();
  if (!groups.some((g) => g.id === order.group)) order.group = groups[0]?.id;
  const group = groups.find((g) => g.id === order.group);
  return `<section class="section section--noir commande2" id="commander">
    <div class="wrap">
      ${sectionTitle('Click & collect', 'Composez votre commande,', 'Aucun paiement en ligne. La commande est transmise au restaurant dès la validation du créneau.', { accent: 'réglez au retrait.' })}
      ${gate('order')}
      <div class="order">
        <div class="order__catalog" data-reveal>
          ${tabs(groups, order.group, 'data-order-tab', 'Gammes de produits')}
          <ul class="picks" id="order-picks">${group ? picks(group) : ''}</ul>
          <div id="order-note">${group?.gourmand ? gourmandNote() : ''}</div>
        </div>
        <aside class="receipt" id="basket" aria-label="Votre panier">${basketInner()}</aside>
      </div>
    </div>
    <a class="basket-bar" href="#basket" id="basket-bar" hidden></a>
  </section>`;
}

function basketInner() {
  return `<header class="receipt__head"><span>Votre commande</span><small>Retrait au ${esc(state.content.address)}</small></header>
    <div id="basket-summary">${basketSummary()}</div>
    <form id="order-form" class="receipt__form" novalidate>
      <fieldset class="field"><legend>Jour de retrait</legend>${dayChips('order', order)}</fieldset>
      <fieldset class="field"><legend>Créneau de retrait</legend><div class="slot-chips" id="order-slots">${slotChips(order)}</div></fieldset>
      <label class="field"><span>Une précision ?</span><textarea name="note" maxlength="300" rows="2" placeholder="Ex. sans oignons"></textarea></label>
      <button class="btn btn--ink btn--block" type="submit">Commander et retirer</button>
      <p class="tiny">Le paiement se fait directement au restaurant.</p>
    </form>`;
}

function confirmation({ title, lines, total, when, note, link, linkLabel, again, againLabel }) {
  return `<div class="confirm" role="status">
    <span class="confirm__icon">${icon('check', 30)}</span>
    <h3>${esc(title)}</h3>
    <p class="confirm__when">${esc(when)}</p>
    ${lines ? `<ul class="receipt__lines">${lines.map((l) => `<li><span class="qty">${l.quantity}×</span><span class="name">${esc(l.productName)}</span></li>`).join('')}</ul>` : ''}
    ${total ? `<div class="receipt__total"><span>À régler au retrait</span><strong>${money(total)}</strong></div>` : ''}
    <p class="tiny">${esc(note)}</p>
    <div class="confirm__actions"><a class="btn btn--ink btn--block" href="${link}">${esc(linkLabel)}</a><button type="button" class="btn btn--ghost btn--block" data-again="${again}">${esc(againLabel)}</button></div>
  </div>`;
}

function refreshBasket() {
  const groups = menuGroups();
  const group = groups.find((g) => g.id === order.group);
  if (group) $('#order-picks').innerHTML = picks(group);
  $('#basket-summary').innerHTML = basketSummary();
  updateBasketBar();
}

function updateBasketBar() {
  const bar = $('#basket-bar');
  if (!bar) return;
  const lines = basketLines();
  const count = [...order.basket.values()].reduce((s, q) => s + q, 0);
  const total = lines.reduce((s, l) => s + l.total, 0);
  bar.innerHTML = `${icon('bag')}<span>${count} article${count > 1 ? 's' : ''} · <strong>${money(total)}</strong></span><span class="basket-bar__go">Mon panier ${icon('right', 16)}</span>`;
  bar.hidden = !count || bar.dataset.basketVisible === 'true' || bar.dataset.sectionVisible !== 'true';
}

async function submitOrder(form) {
  if (!canBook()) return toast(state.user ? 'Votre compte doit être validé par le restaurant.' : 'Connectez-vous pour commander.', 'error');
  if (!order.basket.size) return toast('Ajoutez au moins un produit à votre panier.', 'error');
  if (!order.date || !order.time) return toast('Choisissez un jour et un créneau de retrait.', 'error');
  const items = [...order.basket].map(([productId, quantity]) => ({ productId, quantity }));
  const g = gourmandProduct();
  const gCount = [...order.gourmand].reduce((sum, id) => sum + (order.basket.get(id) || 0), 0);
  if (g && gCount) items.push({ productId: g.id, quantity: gCount });
  await busy(form.querySelector('[type=submit]'), async () => {
    try {
      const result = await api('/api/orders', { method: 'POST', body: { date: order.date, time: order.time, note: form.elements.note.value, items } });
      order.basket.clear(); order.gourmand.clear(); order.time = '';
      const group = menuGroups().find((g) => g.id === order.group);
      if (group) $('#order-picks').innerHTML = picks(group);
      updateBasketBar();
      $('#basket').innerHTML = confirmation({
        title: 'Commande envoyée !', when: `Retrait ${slotLabel(result.order.date, result.order.time)}`,
        lines: result.order.items, total: result.order.subtotalCents,
        note: 'Le restaurant la prépare pour votre créneau. Paiement sur place, au retrait.',
        link: '/compte', linkLabel: 'Suivre ma commande', again: 'order', againLabel: 'Nouvelle commande',
      });
      $('#basket').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      toast(e.message, 'error');
      if (e.status === 409) loadSlots('pickup');
    }
  });
}

// ---------- Réservation ----------

function reserver() {
  const r = state.services.reservations;
  if (!r.enabled) return closedCard('reserver', 'section--beige', 'calendar', 'Réservation sur place', 'Les réservations en ligne sont en pause.', r.message || 'La réservation en ligne est momentanément fermée.');
  return `<section class="section section--beige reserver2" id="reserver">
    <div class="deco-fans" aria-hidden="true"></div>
    <div class="wrap booking">
      <div class="booking__intro" data-reveal>
        <p class="kicker">Réservation sur place</p>
        <h2 class="display-2">Une table, <em>un créneau clair.</em></h2>
        <div class="ornament ornament--left" aria-hidden="true"><span></span><i>✦</i><span></span></div>
        <p>Les créneaux sont réglés par le restaurant : un créneau complet devient immédiatement indisponible.</p>
        <ul class="checklist">
          <li>${icon('check')}Jusqu’à ${r.maxGuests} personnes par réservation</li>
          <li>${icon('check')}Confirmation immédiate à l’écran</li>
          <li>${icon('phone')}Un grand groupe, une question ? <a href="${telHref()}">${esc(state.content.phone)}</a></li>
        </ul>
      </div>
      ${bookingForm()}
    </div>
  </section>`;
}

function bookingForm() {
  return `<form class="card booking__form" id="booking-form" novalidate>
        ${gate('reservation')}
        <div class="field"><span class="field__label">Nombre de personnes</span>
          <div class="stepper stepper--lg" role="group" aria-label="Nombre de personnes">
            <button type="button" data-guests="-1" aria-label="Une personne de moins">${icon('minus', 18)}</button>
            <output id="guests">${booking.guests}</output>
            <button type="button" data-guests="1" aria-label="Une personne de plus">${icon('plus', 18)}</button>
          </div>
        </div>
        <fieldset class="field"><legend>Jour</legend>${dayChips('booking', booking)}</fieldset>
        <fieldset class="field"><legend>Créneau</legend><div class="slot-chips" id="booking-slots">${slotChips(booking)}</div></fieldset>
        <label class="field"><span>Téléphone</span><input name="phone" type="tel" required maxlength="24" autocomplete="tel" inputmode="tel" value="${esc(state.user?.phone || '')}"></label>
        <label class="field"><span>Demande particulière</span><textarea name="note" maxlength="500" rows="2" placeholder="Allergie, poussette, préférence de table…"></textarea></label>
        <button class="btn btn--mustard btn--block" type="submit">Demander cette réservation</button>
      </form>`;
}

async function submitBooking(form) {
  if (!canBook()) return toast(state.user ? 'Votre compte doit être validé par le restaurant.' : 'Connectez-vous pour réserver.', 'error');
  if (!booking.date || !booking.time) return toast('Choisissez un jour et un créneau.', 'error');
  if (!form.elements.phone.value.trim()) return toast('Indiquez un numéro de téléphone.', 'error');
  await busy(form.querySelector('[type=submit]'), async () => {
    try {
      const result = await api('/api/reservations', { method: 'POST', body: { phone: form.elements.phone.value, guests: booking.guests, date: booking.date, time: booking.time, note: form.elements.note.value } });
      const r = result.reservation;
      booking.time = '';
      form.outerHTML = `<div class="card booking__form">${confirmation({
        title: 'Table réservée !', when: `${r.guests} personne${r.guests > 1 ? 's' : ''} · ${slotLabel(r.date, r.time)}`,
        note: 'Un empêchement ? Annulez depuis votre compte ou appelez le restaurant.',
        link: '/compte', linkLabel: 'Voir mes réservations', again: 'booking', againLabel: 'Nouvelle réservation',
      })}</div>`;
    } catch (e) {
      toast(e.message, 'error');
      if (e.status === 409) loadSlots('reservation');
    }
  });
}

// ---------- Le resto ----------

function resto() {
  const c = state.content;
  return `<section class="section section--paper resto resto2" id="resto">
    <div class="wrap resto__grid">
      <div class="resto__media" data-reveal>
        <figure class="resto__facade" data-photo-slot="site:restoMain" data-photo-label="Remplacer la photo"><img src="${esc(safeImage(state.photos.restoMain) || '/photos/terrasse.webp')}" alt="Le P’tit Resto 29 à Fouesnant" width="1600" height="900" loading="lazy">
          <figcaption><span>Bienvenue chez nous</span><strong>${esc(c.address)}</strong></figcaption></figure>
        <figure class="resto__kitchen" data-photo-slot="site:restoInset" data-photo-label="Remplacer"><img src="${esc(safeImage(state.photos.restoInset) || '/photos/burger-oignons.webp')}" alt="Un burger maison du P’tit Resto 29" width="956" height="538" loading="lazy"></figure>
      </div>
      <div class="resto__story" data-reveal>
        <p class="kicker">Le resto · depuis 2015</p>
        <h2 class="display-2">Une maison de burgers, <em>au cœur de ${esc(c.town)}.</em></h2>
        <div class="ornament ornament--left" aria-hidden="true"><span></span><i>✦</i><span></span></div>
        <p class="lead">Ici, on cuisine des burgers et des frites maison avec des produits frais, choisis auprès de producteurs et d’éleveurs locaux.</p>
        <p>Sur place, l’ambiance est simple et conviviale : une table où l’on vient partager un bon moment, en famille ou entre amis. À emporter, la même cuisine généreuse vous accompagne à la maison, au bureau ou pour profiter du pays fouesnantais.</p>
        <p class="resto__since" aria-hidden="true">2015</p>
        <ul class="values">
          <li>${icon('burger', 26)}<strong>Fait maison</strong><p>Burgers et frites préparés avec soin.</p></li>
          <li>${icon('star', 26)}<strong>Produits frais</strong><p>Une cuisine franche, locale et gourmande.</p></li>
          <li>${icon('bag', 26)}<strong>Sur place ou à emporter</strong><p>Le même goût, selon votre envie.</p></li>
        </ul>
      </div>
    </div>
  </section>`;
}

// ---------- Page ----------

function expoTeaser() {
  const list = state.exhibits.filter((e) => safeImage(e.image)).slice(0, 4);
  if (!list.length) return '';
  return `<section class="section section--noir expo-teaser gallery-wall" id="exposition">
    <div class="wrap">
      ${sectionTitle('L’exposition', 'Les burgers de la semaine', 'Une nouvelle recette chaque semaine : voici celles qui sont déjà sorties de la cuisine.', { accent: 'passés.' })}
      <div class="expo-teaser__grid">${list.map((e, i) => `<a href="/exposition" class="frame" data-reveal style="--i:${i}"><span class="frame__inner"><img src="${esc(safeImage(e.image))}" alt="${esc(e.title || 'Burger de la semaine')}" loading="lazy"></span><span class="frame__label">${esc(e.title || 'Burger de la semaine')}</span></a>`).join('')}</div>
      <div class="center"><a class="btn btn--line btn--lg" href="/exposition">${icon('image')}Visiter l’exposition (${state.exhibits.length})</a></div>
    </div>
  </section>`;
}

export function render() {
  return closureBar() + hero() + carte() + commander() + reserver() + expoTeaser() + resto();
}

function showSlide(index) {
  const slides = $$('.carousel__slide');
  if (!slides.length) return;
  carouselIndex = (index + slides.length) % slides.length;
  slides.forEach((s, i) => { s.classList.toggle('is-active', i === carouselIndex); s.setAttribute('aria-hidden', String(i !== carouselIndex)); });
  $$('[data-carousel-dot]').forEach((d, i) => d.setAttribute('aria-current', String(i === carouselIndex)));
}

export function mount(root) {
  // Carrousel : défilement automatique, en pause au survol, désactivé si l'utilisateur limite les animations.
  clearInterval(carouselTimer);
  const car = $('.carousel', root);
  if (car && $$('.carousel__slide', car).length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    carouselTimer = setInterval(() => { if (!document.hidden && !car.matches(':hover, :focus-within')) showSlide(carouselIndex + 1); }, 6500);
  }

  root.addEventListener('click', (event) => {
    const t = event.target;
    const nav = t.closest('[data-carousel]');
    if (nav) return showSlide(carouselIndex + (nav.dataset.carousel === 'next' ? 1 : -1));
    const dot = t.closest('[data-carousel-dot]');
    if (dot) return showSlide(Number(dot.dataset.carouselDot));

    const menuTab = t.closest('[data-menu-tab]');
    if (menuTab) {
      menuGroup = menuTab.dataset.menuTab;
      $$('[data-menu-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b === menuTab)));
      $('#menu-panel').innerHTML = menuPanel(menuGroups().find((g) => g.id === menuGroup));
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
      const next = Math.max(0, Math.min(12, (order.basket.get(id) || 0) + Number(qty.dataset.qty)));
      if (next) order.basket.set(id, next); else { order.basket.delete(id); order.gourmand.delete(id); }
      refreshBasket();
      $(`[data-qty="${qty.dataset.qty}"][data-id="${id}"]`)?.focus();
      return;
    }
    const day = t.closest('[data-day]');
    if (day) return selectDay(day.closest('#commander') ? 'pickup' : 'reservation', day.dataset.day);
    const slot = t.closest('[data-slot]');
    if (slot && !slot.disabled) {
      const st = slot.closest('#order-slots') ? order : booking;
      st.time = slot.dataset.slot;
      $$('[data-slot]', slot.closest('.slot-chips')).forEach((b) => b.setAttribute('aria-pressed', String(b === slot)));
      return;
    }
    const again = t.closest('[data-again]');
    if (again) {
      if (again.dataset.again === 'order') { $('#basket').innerHTML = basketInner(); updateBasketBar(); loadSlots('pickup'); }
      else { again.closest('.booking__form').outerHTML = bookingForm(); loadSlots('reservation'); }
      return;
    }
    const guests = t.closest('[data-guests]');
    if (guests) {
      booking.guests = Math.max(1, Math.min(state.services.reservations.maxGuests, booking.guests + Number(guests.dataset.guests)));
      $('#guests').textContent = booking.guests;
    }
  });

  root.addEventListener('change', (event) => {
    const t = event.target;
    if (t.matches('[data-gourmand]')) {
      if (t.checked) order.gourmand.add(t.dataset.gourmand); else order.gourmand.delete(t.dataset.gourmand);
      $('#basket-summary').innerHTML = basketSummary();
      updateBasketBar();
    }
    if (t.matches('[data-day-input]') && t.value) selectDay(t.dataset.dayInput === 'order' ? 'pickup' : 'reservation', t.value);
  });

  root.addEventListener('submit', (e) => {
    if (e.target.id === 'order-form') { e.preventDefault(); submitOrder(e.target); }
    if (e.target.id === 'booking-form') { e.preventDefault(); submitBooking(e.target); }
  });

  // Onglets : flèches gauche / droite.
  root.addEventListener('keydown', (e) => {
    const tab = e.target.closest('[role=tab]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const list = $$('[role=tab]', tab.parentElement);
    const next = list[(list.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
    next.focus(); next.click(); e.preventDefault();
  });

  // Barre « Mon panier » sur mobile, masquée quand le panier est déjà à l'écran.
  const basket = $('#basket', root);
  const bar = $('#basket-bar', root);
  if (basket && bar && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { bar.dataset.basketVisible = String(entry.isIntersecting); updateBasketBar(); }).observe(basket);
    new IntersectionObserver(([entry]) => { bar.dataset.sectionVisible = String(entry.isIntersecting); updateBasketBar(); }).observe($('#commander', root));
  }
  updateBasketBar();

  // Premier jour ouvert présélectionné pour les comptes validés.
  if (canBook()) {
    const first = openDays(1)[0];
    if (first && state.services.clickCollect.enabled && !order.date) selectDay('pickup', first);
    else if (order.date && $('#order-slots')) loadSlots('pickup');
    if (first && state.services.reservations.enabled && !booking.date) selectDay('reservation', first);
    else if (booking.date && $('#booking-slots')) loadSlots('reservation');
  }
}

export function unmount() {
  clearInterval(carouselTimer);
}
