// Questions, errors and short notices.

import { byId, el } from './dom.js';

const dialog = byId('dialog');

/**
 * Asks a question and resolves to the chosen button's value, or null for Escape.
 * Buttons are [label, value, style]. With `input`, resolves to the text typed instead.
 */
export function ask({ title, message, buttons, input }) {
  return new Promise((resolve) => {
    let answer = null;
    const field = input && el('input', { class: 'text-field', type: 'text', 'aria-label': input, spellcheck: false });
    const finish = (value) => {
      answer = value !== null && field ? field.value.trim() || null : value;
      dialog.close();
    };
    const form = el(
      'form',
      { onsubmit: (event) => { event.preventDefault(); finish(event.submitter?.value ?? buttons[0][1]); } },
      el('h2', { id: 'dialog-title' }, title),
      message ? el('p', {}, message) : null,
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

export function showError(title, message) {
  return ask({ title, message, buttons: [['OK', 'ok', 'primary']] });
}

const toast = byId('toast');
let toastTimer;

/** A notice at the bottom of the window. With an action, it stays until it's dismissed. */
export function notify(message, action) {
  clearTimeout(toastTimer);
  const hide = () => toast.togglePopover(false);
  toast.replaceChildren(el('span', {}, message));
  if (action) {
    toast.append(
      el('button', { class: 'link', type: 'button', onclick: () => { hide(); action.run(); } }, action.label),
      el('button', { class: 'link quiet', type: 'button', onclick: hide }, 'Later'),
    );
  } else {
    toastTimer = setTimeout(hide, 4000);
  }
  toast.togglePopover(true);
}
