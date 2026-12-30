// The settings: language, light or dark, and which columns the table shows.

import { LANGUAGES } from '../languages/index.js';
import { showPanel } from './dialogs.js';
import { check, el } from './dom.js';
import { labelFor } from './labels.js';
import { language, t } from './language.js';
import { CHOOSABLE_COLUMNS } from './table.js';

const THEMES = [['system', 'likeWindows'], ['light', 'light'], ['dark', 'dark']];
const COLUMN_KEY = 'columns';

export function loadColumns() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(COLUMN_KEY)) ?? {};
  } catch { /* Damaged settings. Use the defaults. */ }
  return Object.fromEntries(CHOOSABLE_COLUMNS.map(({ key, shown }) => [key, saved[key] ?? shown]));
}

/** `events` has language(code), theme(name) and columns(). `state` is { theme, columns }, and is kept up to date. */
export function showSettings(state, events) {
  const languages = el('select', {
    id: 'language',
    onchange: async (event) => {
      await events.language(event.target.value);
      showSettings(state, events); // Again, in the new language.
      document.getElementById('language').focus();
    },
  }, ...Object.entries(LANGUAGES).map(([code, name]) => el('option', { value: code, lang: code, selected: code === language }, name)));

  const themes = THEMES.map(([value, key]) => check(t(key), {
    type: 'radio', name: 'theme', value, checked: value === state.theme,
    onchange: () => {
      state.theme = value;
      events.theme(value);
    },
  }));

  const columns = CHOOSABLE_COLUMNS.map(({ key }) => check(labelFor(key), {
    checked: state.columns[key],
    onchange: (event) => {
      state.columns[key] = event.target.checked;
      localStorage.setItem(COLUMN_KEY, JSON.stringify(state.columns));
      events.columns();
    },
  }));

  showPanel(el(
    'div',
    { class: 'settings' },
    el('h2', { id: 'panel-title' }, t('settings')),
    el('div', { class: 'field' }, el('label', { htmlFor: 'language' }, t('language')), languages),
    el('fieldset', {}, el('legend', {}, t('appearance')), ...themes),
    el('fieldset', {}, el('legend', {}, t('columns')), el('div', { class: 'checks' }, ...columns)),
  ));
}
