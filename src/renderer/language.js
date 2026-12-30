// The language on screen. `t` is replaced when it changes, so call it when a text is shown.

import { isRightToLeft, loadTexts, localeOf } from '../languages/index.js';

export let language = 'en';
export let t = (key) => key;
let numbers;
let durations;

export async function useLanguage(code) {
  t = await loadTexts(code);
  language = code;
  numbers = new Intl.NumberFormat(localeOf(code));
  durations = new Intl.DurationFormat(localeOf(code), { style: 'long' });
  document.documentElement.lang = code;
  document.documentElement.dir = isRightToLeft(code) ? 'rtl' : 'ltr';
  translate(document.body);
}

/** Fills in the texts named by data-text, data-label and data-hint-text in the page itself. */
function translate(root) {
  for (const node of root.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text, node.dataset);
  for (const node of root.querySelectorAll('[data-label]')) node.ariaLabel = t(node.dataset.label);
  for (const node of root.querySelectorAll('[data-hint-text]')) node.dataset.hint = t(node.dataset.hintText);
  for (const node of root.querySelectorAll('[data-placeholder]')) node.placeholder = t(node.dataset.placeholder);
}

export const formatCount = (count) => numbers.format(count);
export const itemCount = (count) => t('itemCount', { count });

/** 5400 becomes "1 hour, 30 minutes". */
export function duration(seconds) {
  const parts = {};
  let left = seconds;
  for (const [unit, size] of [['days', 86400], ['hours', 3600], ['minutes', 60], ['seconds', 1]]) {
    const amount = Math.floor(left / size);
    left %= size;
    if (amount && Object.keys(parts).length < 2) parts[unit] = amount;
  }
  return durations.format(parts);
}
