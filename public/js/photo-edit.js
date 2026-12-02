// Dépôt de photos par l'administrateur, directement à l'emplacement concerné (glisser-déposer ou bouton).
// Les éléments [data-photo-slot] reçoivent les outils ; le serveur vérifie que l'utilisateur est administrateur.

import { $$, icon, toast } from './util.js';
import { api } from './api.js';
import { state } from './store.js';

// Réduit les photos lourdes (téléphone) avant l'envoi : 2000 px au plus, JPEG.
export async function shrinkImage(file, maxSide = 2000) {
  if (!file || !file.type.startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 3.5 * 1024 * 1024) { bitmap.close?.(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

const isAdmin = () => state.user?.role === 'admin';
const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files');

let guardInstalled = false;
// Une photo lâchée à côté d'une zone ne doit pas ouvrir l'image dans l'onglet.
function installDropGuard() {
  if (guardInstalled) return;
  guardInstalled = true;
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (event) => { if (isAdmin() && hasFiles(event) && !event.target.closest?.('[data-photo-slot]')) event.preventDefault(); });
  }
}

export function enablePhotoEditing(root, { onChange } = {}) {
  if (!isAdmin()) return;
  installDropGuard();

  async function upload(el, file) {
    if (!file.type.startsWith('image/')) return toast('Déposez une image (PNG, JPEG ou WebP).', 'error');
    el.classList.add('is-busy');
    try {
      const body = new FormData();
      body.set('slot', el.dataset.photoSlot);
      body.set('image', await shrinkImage(file));
      if (el.dataset.photoTitle) body.set('title', el.dataset.photoTitle);
      const result = await api('/api/admin/photo', { method: 'POST', body });
      toast('Photo enregistrée.');
      await onChange?.(el.dataset.photoSlot, result.image);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      el.classList.remove('is-busy');
    }
  }

  async function remove(el) {
    el.classList.add('is-busy');
    try {
      await api(`/api/admin/photo?slot=${encodeURIComponent(el.dataset.photoSlot)}`, { method: 'DELETE' });
      toast('Photo retirée.');
      await onChange?.(el.dataset.photoSlot, null);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      el.classList.remove('is-busy');
    }
  }

  const decorateAll = () => { for (const el of $$('[data-photo-slot]', root)) decorate(el); };
  new MutationObserver(decorateAll).observe(root, { childList: true, subtree: true });
  decorateAll();

  function decorate(el) {
    if (el.dataset.photoReady) return;
    el.dataset.photoReady = '1';
    el.classList.add('photo-slot');
    const tools = document.createElement('div');
    tools.className = 'photo-tools';
    tools.innerHTML = `<label class="photo-tools__btn">${icon('image', 16)}<span>${el.dataset.photoLabel || 'Remplacer la photo'}</span><input type="file" accept="image/png,image/jpeg,image/webp" hidden></label>
      ${el.dataset.photoRemovable ? '<button type="button" class="photo-tools__btn photo-tools__btn--ghost" data-photo-remove>Retirer</button>' : ''}
      <span class="photo-tools__hint">ou glissez une photo ici</span>`;
    el.append(tools);
    tools.addEventListener('click', (event) => event.stopPropagation());
    tools.querySelector('input').addEventListener('change', (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) upload(el, file);
    });
    tools.querySelector('[data-photo-remove]')?.addEventListener('click', () => remove(el));
    for (const type of ['dragenter', 'dragover']) {
      el.addEventListener(type, (event) => {
        if (!hasFiles(event) || !document.body.classList.contains('photo-edit')) return;
        event.preventDefault();
        el.classList.add('is-drop');
      });
    }
    el.addEventListener('dragleave', (event) => { if (!el.contains(event.relatedTarget)) el.classList.remove('is-drop'); });
    el.addEventListener('drop', (event) => {
      el.classList.remove('is-drop');
      if (!hasFiles(event) || !document.body.classList.contains('photo-edit')) return;
      event.preventDefault();
      const file = [...event.dataTransfer.files].find((f) => f.type.startsWith('image/'));
      if (file) upload(el, file);
    });
  }
}
