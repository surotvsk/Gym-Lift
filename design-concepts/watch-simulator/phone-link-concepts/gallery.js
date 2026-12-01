import * as a from './concept-a.js';
import * as b from './concept-b.js';
import * as c from './concept-c.js';

const variants = [
  { id: 'a', name: 'A · Status card', summary: 'Recommended. One clear status; help stays folded.', module: a },
  { id: 'b', name: 'B · What works now', summary: 'Availability first. More information to scroll through.', module: b },
  { id: 'c', name: 'C · Guided setup', summary: 'One next step. Most useful when linking for the first time.', module: c },
];
const gallery = document.getElementById('gallery');
const controls = document.getElementById('controls');
const dialog = document.getElementById('confirmation');
let copy;
let opener;

function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'text') node.textContent = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}
function state() {
  const link = controls.elements.link.value;
  return {
    link,
    pending: link !== 'unlinked' && controls.elements.pending.checked ? 2 : 0,
    perms: { calendar: controls.elements.calendar.checked, messages: controls.elements.messages.checked },
    offlineGranted: link !== 'unlinked' && controls.elements.offline.checked,
    cacheValid: controls.elements.cache.checked,
  };
}
function closeConfirmation() {
  if (dialog.open) dialog.close();
}
function render() {
  closeConfirmation();
  const sample = state();
  controls.elements.pending.disabled = sample.link === 'unlinked';
  controls.elements.offline.disabled = sample.link === 'unlinked';
  for (const input of controls.querySelectorAll('input[type="checkbox"]')) {
    input.closest('label').hidden = sample.link === 'unlinked';
  }
  document.documentElement.style.setProperty('--diameter', controls.elements.size.value + 'px');
  gallery.replaceChildren(...variants.map((variant) => h('article', { class: 'concept', 'data-variant': variant.id },
    h('h2', { text: variant.name }),
    h('p', { class: 'description', text: variant.summary }),
    h('div', { class: 'face', 'data-link': sample.link },
      h('div', { class: 'face-content', tabindex: '0', role: 'region', 'aria-label': variant.name + ' watch screen' },
        variant.module.render(sample, copy, h))),
  )));
}
controls.addEventListener('change', render);
gallery.addEventListener('click', (event) => {
  const action = event.target.closest('button[data-action="unlink"]');
  if (!action) return;
  const sample = state();
  if (sample.link === 'unlinked') return;
  const variant = variants.find((item) => item.id === action.closest('[data-variant]').dataset.variant);
  opener = action;
  document.getElementById('confirm-body').replaceChildren(variant.module.confirmUnlink(sample, copy, h));
  dialog.showModal();
  document.getElementById('cancel').focus();
});
document.getElementById('cancel').addEventListener('click', closeConfirmation);
document.getElementById('confirm').addEventListener('click', () => {
  document.getElementById('notice').textContent = 'Preview only: unlink shown. No connection or workout data was changed.';
  closeConfirmation();
});
dialog.addEventListener('close', () => {
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
});
try {
  const response = await fetch('./copy.json');
  if (!response.ok) throw new Error('Concept copy unavailable');
  copy = await response.json();
  render();
  document.body.dataset.ready = 'true';
} catch (error) {
  document.getElementById('notice').textContent = 'Design options could not load. Reload this page to try again.';
  console.error(error);
}
