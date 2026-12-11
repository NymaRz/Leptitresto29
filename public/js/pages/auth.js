// Connexion et création de compte.

import { $, $$, esc, icon, toast, busy } from '../util.js';
import { api } from '../api.js';
import { state } from '../store.js';

let tab = 'login';

export function render() {
  return `<main class="auth">
    <div class="wrap auth__grid">
      <section class="auth__intro">
        <p class="kicker">Un accès unique</p>
        <h1>Votre espace s’ouvre automatiquement.</h1>
        <p class="lead">Un client rejoint la carte, ses réservations et ses commandes. L’administrateur est dirigé vers la gestion du restaurant.</p>
        <ul class="checklist">
          <li>${icon('phone')}Téléphone obligatoire pour les comptes clients</li>
          <li>${icon('check')}Réservations et retraits réservés aux comptes validés</li>
        </ul>
      </section>
      <section class="card auth__card">
        <div class="segmented" role="tablist" aria-label="Connexion ou inscription">
          <button type="button" role="tab" data-auth-tab="login" aria-selected="${tab === 'login'}">Connexion</button>
          <button type="button" role="tab" data-auth-tab="register" aria-selected="${tab === 'register'}">Créer un compte</button>
        </div>
        <form id="login-form" class="stack" ${tab === 'login' ? '' : 'hidden'}>
          <label class="field"><span>Adresse e-mail</span><input required name="email" type="email" autocomplete="email"></label>
          <label class="field"><span>Mot de passe</span><input required name="password" type="password" autocomplete="current-password"></label>
          <button class="btn btn--ink btn--block">Se connecter</button>
          <p class="tiny">Mot de passe oublié ? Appelez le restaurant au <a href="tel:${esc((state.content.phone || '').replace(/[^\d+]/g, ''))}">${esc(state.content.phone)}</a> : il vous donnera un mot de passe provisoire, à changer ensuite dans votre compte.</p>
        </form>
        <form id="register-form" class="stack" ${tab === 'register' ? '' : 'hidden'}>
          <label class="field"><span>Prénom et nom</span><input required name="name" minlength="2" maxlength="80" autocomplete="name"></label>
          <label class="field"><span>Numéro de téléphone</span><input required name="phone" type="tel" minlength="8" maxlength="24" autocomplete="tel" inputmode="tel"></label>
          <label class="field"><span>Adresse e-mail</span><input required name="email" type="email" autocomplete="email"></label>
          <label class="field"><span>Mot de passe <small>(10 caractères minimum)</small></span><input required name="password" type="password" minlength="10" maxlength="128" autocomplete="new-password"></label>
          <div class="hp" aria-hidden="true"><label>Site web <input name="website" tabindex="-1" autocomplete="off"></label></div>
          <button class="btn btn--ink btn--block">Créer mon compte</button>
          <p class="tiny">Votre compte sera validé par le restaurant avant de réserver ou commander. En créant un compte, vous acceptez notre <a href="/mentions-legales">politique de confidentialité</a>.</p>
        </form>
      </section>
    </div>
  </main>`;
}

export function mount(root, { navigate }) {
  // Anti-spam : temps passé sur le formulaire (un robot l'envoie instantanément).
  const shownAt = Date.now();
  $$('[data-auth-tab]', root).forEach((button) => button.addEventListener('click', () => {
    tab = button.dataset.authTab;
    $$('[data-auth-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b === button)));
    $('#login-form', root).hidden = tab !== 'login';
    $('#register-form', root).hidden = tab !== 'register';
    $(`#${tab}-form input`, root).focus();
  }));
  $('#login-form', root).addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    await busy(form.querySelector('button'), async () => {
      try {
        const result = await api('/api/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
        state.user = result.user;
        navigate(result.redirect);
      } catch (e) { toast(e.message, 'error'); }
    });
  });
  $('#register-form', root).addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    await busy(form.querySelector('button'), async () => {
      try {
        const result = await api('/api/auth/register', { method: 'POST', body: { ...Object.fromEntries(new FormData(form)), elapsed: Date.now() - shownAt } });
        state.user = result.user;
        toast('Compte créé. Le restaurant va le valider : vous pourrez alors réserver et commander.');
        navigate('/compte');
      } catch (e) { toast(e.message, 'error'); }
    });
  });
}
