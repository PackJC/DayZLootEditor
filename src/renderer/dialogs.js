// Questions, errors, short notices, and the panels for the settings and the About page.

import { byId, el } from './dom.js';
import { t } from './language.js';

const dialog = byId('dialog');
const panel = byId('panel');

/**
 * Asks a question and resolves to the chosen button's value, or null for Escape.
 * Buttons are [label, value, style]. With `input`, resolves to the text typed instead.
 */
export function ask({ title, message, buttons, input }) {
  return new Promise((resolve) => {
    let answer = null;
    const field = input && el('input', { type: 'text', 'aria-label': input, spellcheck: false });
    const finish = (value) => {
      answer = value !== null && field ? field.value.trim() || null : value;
      dialog.close();
    };
    const form = el(
      'form',
      { onsubmit: (event) => { event.preventDefault(); finish(event.submitter?.value ?? buttons[0][1]); } },
      el('h2', { id: 'dialog-title' }, title),
      el('p', { id: 'dialog-text' }, message),
      field,
      el('div', { class: 'dialog-buttons' }, ...buttons.map(([label, value, style = '']) => el('button', {
        class: `button ${style}`, type: value === null ? 'button' : 'submit', value: value ?? '', onclick: value === null ? () => finish(null) : () => {},
      }, label))),
    );
    dialog.replaceChildren(form);
    dialog.addEventListener('close', () => resolve(answer), { once: true });
    dialog.showModal();
    (field ?? form.querySelector('.primary')).focus();
  });
}

export const isAsking = () => dialog.open;
export const isPanelOpen = () => panel.open;

export function showError(title, message) {
  return ask({ title, message, buttons: [[t('ok'), 'ok', 'primary']] });
}

/** Opens the panel, or replaces what's in it. It needs a heading with the id "panel-title". */
export function showPanel(content) {
  const close = el('button', { class: 'button primary', type: 'button', onclick: () => panel.close() }, t('close'));
  panel.replaceChildren(content, el('div', { class: 'dialog-buttons' }, close));
  if (!panel.open) panel.showModal();
}

const toast = byId('toast');
const announcement = byId('announcement');
let toastTimer;

function hideToast() {
  clearTimeout(toastTimer);
  toast.togglePopover(false);
}

/** A notice at the bottom of the window. With an action, it stays until it's dismissed. */
export function notify(message, action) {
  clearTimeout(toastTimer);
  toast.replaceChildren(el('span', {}, message));
  if (action) {
    toast.append(
      el('button', { type: 'button', onclick: () => { hideToast(); action.run(); } }, action.label),
      el('button', { type: 'button', onclick: hideToast }, t('later')),
    );
  } else {
    toastTimer = setTimeout(hideToast, 6000);
  }
  toast.togglePopover(true);
  announcement.textContent = message; // Read out by screen readers.
}
