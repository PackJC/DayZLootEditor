// Short explanations of buttons and fields: anything with a data-hint. They appear when the
// mouse rests on it and also when the keyboard reaches it, which the browser's own don't.

import { byId } from './dom.js';

const DELAY = 500;
const hint = byId('hint');
let shownFor = null;
let timer;

function schedule(action, delay) {
  clearTimeout(timer);
  timer = setTimeout(action, delay);
}

function show(target) {
  if (!target.isConnected || !target.dataset.hint) return;
  shownFor = target;
  hint.textContent = target.dataset.hint;
  hint.togglePopover(true);
  const { left, top, bottom, width } = target.getBoundingClientRect();
  const below = bottom + 6 + hint.offsetHeight < window.innerHeight;
  const middle = left + (width - hint.offsetWidth) / 2;
  hint.style.top = `${below ? bottom + 6 : Math.max(0, top - 6 - hint.offsetHeight)}px`;
  hint.style.left = `${Math.max(8, Math.min(middle, window.innerWidth - hint.offsetWidth - 8))}px`;
}

function hide() {
  clearTimeout(timer);
  shownFor = null;
  hint.togglePopover(false);
}

function consider(target) {
  if (hint.contains(target)) clearTimeout(timer); // The mouse may move onto the hint itself.
  else {
    const next = target.closest?.('[data-hint]');
    if (!next) schedule(hide, 150);
    else if (next === shownFor) clearTimeout(timer);
    else schedule(() => show(next), DELAY);
  }
}

document.addEventListener('pointerover', (event) => consider(event.target));
document.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) consider(event.target); });
document.addEventListener('pointerdown', hide, true);
document.addEventListener('scroll', hide, true);
document.addEventListener('keydown', hide, true);
