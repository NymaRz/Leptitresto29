// Outils partagés : échappement, formats, dates (heure de Paris), icônes, notifications.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' };
export const esc = (value) => String(value ?? '').replace(/[&<>'"]/g, (c) => ESCAPES[c]);

export const money = (cents) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(cents || 0) / 100);

// Seules les images servies par le site sont affichées.
export const safeImage = (url) => (/^\/(photos|exposition|media|brand)\/[\w./-]+$/.test(url || '') ? url : '');

export function parisNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday: weekdayOf(date) };
}

export function addDays(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const weekdayOf = (date) => new Date(date + 'T12:00:00Z').getUTCDay();
export const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const DAY_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

const fmt = (options) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options });
export const dateLong = (date) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(date + 'T12:00:00Z'));
export const dateShort = (date) => fmt({ day: 'numeric', month: 'short' }).format(new Date(date + 'T12:00:00Z'));
export const dateFull = (date) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(date + 'T12:00:00Z'));
export const slotLabel = (date, time) => `${dateLong(date)} à ${time.replace(':', 'h')}`;

export const clock = (minutes) => String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
export const hourLabel = (minutes) => `${Math.floor(minutes / 60)}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`;
export const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export const STATUS = {
  PENDING: ['À confirmer', 'wait'], CONFIRMED: ['Confirmée', 'ok'], COMPLETED: ['Terminée', 'done'],
  TO_PREPARE: ['À préparer', 'wait'], PREPARING: ['En préparation', 'wait'], READY: ['Prête au retrait', 'ok'],
  COLLECTED: ['Retirée', 'done'], CANCELLED: ['Annulée', 'off'],
};
export const statusBadge = (status) => {
  const [label, tone] = STATUS[status] || [status, 'wait'];
  return `<span class="badge badge--${tone}">${esc(label)}</span>`;
};

// Icônes au trait (24 × 24), dessinées pour le site.
const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  bag: '<path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  book: '<path d="M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4V4Z"/><path d="M9 9h6M9 13h6"/>',
  phone: '<path d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4v-9Z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .8 3.2 2.4 3.7 5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8Z"/><path d="M12 17v4"/>',
  burger: '<path d="M4 10a8 5 0 0 1 16 0H4Z"/><path d="M3 13.5h18M4 17h16a0 0 0 0 1 0 0 3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="M14 6l4 4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z"/>',
  flame: '<path d="M12 21c-3.9 0-7-2.8-7-6.6 0-3.1 2-5.2 3.6-7 .4 1.7 1.3 2.9 2.6 3.5C11.1 7.4 12.5 4.6 15 3c-.3 2.7.9 4.4 2.3 6.1 1 1.3 1.7 2.8 1.7 5.3C19 18.2 15.9 21 12 21Z"/>',
  printer: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  repeat: '<path d="M4 12a7 7 0 0 1 12-5l2 2"/><path d="M18 4v5h-5"/><path d="M20 12a7 7 0 0 1-12 5l-2-2"/><path d="M6 20v-5h5"/>',
  wifi: '<path d="M3 9a14 14 0 0 1 18 0M6 12.5a9 9 0 0 1 12 0M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  bolt: '<path d="M13 3L5 13h6l-1 8 8-10h-6l1-8Z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6" fill="currentColor"/>',
  facebook: '<path d="M14.5 21v-7.5h2.7l.4-3.2h-3.1V8.4c0-.9.3-1.6 1.6-1.6h1.7V4a21 21 0 0 0-2.5-.1c-2.5 0-4.1 1.5-4.1 4.2v2.2H8.4v3.2h2.8V21"/>',
};
export const icon = (name, size = 20) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

let toastTimer;
export function toast(message, type = 'ok') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.className = `toast toast--${type} is-visible`;
  el.innerHTML = `${icon(type === 'error' ? 'close' : 'check', 18)}<span>${esc(message)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 6000);
}

// Boîte de dialogue de confirmation (avec saisie facultative), sans window.prompt.
export function ask({ title, message = '', input = null, confirmLabel = 'Confirmer', danger = false, hideCancel = false, highlight = '' }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog';
    dialog.innerHTML = `<form method="dialog" class="dialog__body">
      <h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}
      ${highlight ? `<p class="dialog__highlight">${esc(highlight)}</p>` : ''}
      ${input ? `<label class="field"><span>${esc(input.label)}</span><input name="value" type="${input.type || 'text'}" required minlength="${input.minLength || 0}" maxlength="${input.maxLength || 200}" placeholder="${esc(input.placeholder || '')}" ${input.type === 'password' ? 'autocomplete="current-password"' : ''}></label>` : ''}
      <div class="dialog__actions">${hideCancel ? '' : '<button type="button" class="btn btn--ghost" value="cancel">Annuler</button>'}<button class="btn ${danger ? 'btn--danger' : 'btn--ink'}" value="ok">${esc(confirmLabel)}</button></div>
    </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    dialog.querySelector('[value="cancel"]')?.addEventListener('click', () => dialog.close('cancel'));
    form.addEventListener('submit', (event) => {
      if (input && !form.reportValidity()) { event.preventDefault(); return; }
    });
    dialog.addEventListener('close', () => {
      const ok = dialog.returnValue === 'ok';
      const value = input ? (input.type === 'password' ? form.elements.value.value : form.elements.value.value.trim()) : true;
      dialog.remove();
      resolve(ok ? value : false);
    });
    dialog.showModal();
    (dialog.querySelector('input') || dialog.querySelector('[value="ok"]')).focus();
  });
}

// Empêche le double envoi d'un formulaire pendant une requête.
export async function busy(button, task) {
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  try { return await task(); } finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); } }
}

// Identifiant unique d'un envoi (anti-doublon côté serveur).
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

// Étapes du suivi d'une commande à emporter.
export const ORDER_STEPS = [
  ['TO_PREPARE', 'Reçue'], ['PREPARING', 'En cuisine'], ['READY', 'Prête'], ['COLLECTED', 'Retirée'],
];
export function orderSteps(status) {
  const index = ORDER_STEPS.findIndex(([s]) => s === status);
  return `<ol class="steps-track" aria-label="Avancement de la commande">${ORDER_STEPS.map(([s, label], i) => `<li class="${i < index ? 'is-done' : i === index ? 'is-now' : ''}"${i === index ? ' aria-current="step"' : ''}><span></span>${esc(label)}</li>`).join('')}</ol>`;
}
