// The panel on the right. It edits everything that's selected, whether that's one item or
// two thousand. Where the selected items differ, it says so instead of guessing.

import {
  adjustNumber, changeList, cleanNumber, FLAGS, isGroup, labelOf, LIST_FIELDS, NUMBER_FIELDS,
  numberLimits, setCategory, setFlag, setNumber,
} from '../core/type-item.js';
import { ask } from './dialogs.js';
import { countOf, duration, el, icon } from './dom.js';
import { FIELDS, KNOWN, optionLabel } from './labels.js';

const MIXED = Symbol('the selected items differ');

const ADJUSTABLE = [
  ['Nominal and min', ['nominal', 'min']], ['Nominal', ['nominal']], ['Min', ['min']],
  ['Lifetime', ['lifetime']], ['Restock', ['restock']], ['Cost', ['cost']],
];
const OPERATIONS = [['Multiply by', 'multiply'], ['Add', 'add'], ['Subtract', 'subtract']];

export class Inspector {
  #edit;
  #items = [];
  #options = {};
  #parts = {};

  /** `edit(label, change)` applies `change(raw, style)` to everything selected. */
  constructor(root, edit) {
    this.#edit = edit;
    const parts = this.#parts;
    parts.name = el('h2', { class: 'item-name' });
    parts.detail = el('p', { class: 'item-detail' });
    parts.category = this.#categorySelect();
    parts.numbers = Object.fromEntries(NUMBER_FIELDS.map((field) => [field, this.#numberRow(field)]));
    parts.flags = Object.fromEntries(FLAGS.map((flag) => [flag, this.#flagRow(flag)]));
    parts.lists = Object.fromEntries(LIST_FIELDS.map((field) => [field, el('div', { class: 'choices', role: 'group', 'aria-label': FIELDS[field].label })]));
    parts.adjust = section('Adjust together', this.#adjustForm());

    const rows = (fields, from) => el('div', { class: 'rows-group' }, ...fields.map((field) => from[field].row));
    parts.form = el(
      'div',
      { class: 'inspector-form' },
      el('header', {}, parts.name, parts.detail),
      el('div', { class: 'rows-group' }, el('label', { class: 'field' }, el('span', {}, 'Category'), parts.category)),
      section('Spawning', rows(['nominal', 'min', 'lifetime', 'restock', 'cost'], parts.numbers)),
      parts.adjust,
      ...LIST_FIELDS.map((field) => section(FIELDS[field].label, parts.lists[field])),
      section('Quantity', rows(['quantmin', 'quantmax'], parts.numbers)),
      section('Counts toward nominal', rows(FLAGS.slice(0, 4), parts.flags)),
      section('Spawns only by', rows(FLAGS.slice(4), parts.flags)),
    );
    parts.nothing = el('p', { class: 'nothing' }, 'Select an item to edit it. Hold Ctrl or Shift to select more than one.');
    root.append(parts.nothing, parts.form);
  }

  setOptions(options) {
    this.#options = Object.fromEntries(['category', ...LIST_FIELDS].map((field) => [
      field, [...new Set([...KNOWN[field], ...options[field]])].sort((a, b) => labelOf(a).localeCompare(labelOf(b), 'en', { numeric: true })),
    ]));
  }

  show(items) {
    this.#items = items;
    const { nothing, form, name, detail, adjust, numbers, flags } = this.#parts;
    nothing.hidden = items.length > 0;
    form.hidden = !items.length;
    if (!items.length) return;

    const several = items.length > 1;
    name.textContent = several ? countOf(items.length, 'item') : items[0].view.name;
    detail.textContent = several ? 'Changes apply to all of them.' : '';
    detail.hidden = !several;
    adjust.hidden = !several;

    this.#showCategory(shared(items, (view) => view.category[0] ?? ''));
    for (const field of NUMBER_FIELDS) numbers[field].show(shared(items, (view) => view[field]));
    for (const flag of FLAGS) flags[flag].show(shared(items, (view) => view.flags[flag]));
    for (const field of LIST_FIELDS) this.#showList(field);
  }

  /** Applies a number that has been typed but not confirmed, before the selection changes. */
  commit() {
    if (this.#parts.form.contains(document.activeElement)) document.activeElement.blur();
  }

  // ---- Category ----

  #categorySelect() {
    return el('select', {
      onchange: async (event) => {
        const { value } = event.target;
        if (value !== 'new') {
          const name = value === 'none' ? null : value.slice(1);
          this.#edit(name ? `Category: ${name}` : 'Category: none', (raw, style) => setCategory(raw, name, style));
          return;
        }
        const name = await askForName('category');
        if (name) this.#edit(`Category: ${name}`, (raw, style) => setCategory(raw, name, style));
        else this.show(this.#items);
      },
    });
  }

  #showCategory(value) {
    const option = (label, id) => el('option', { value: id }, label);
    const select = this.#parts.category;
    // Names get a prefix so that a category called "none" or "new" still works.
    select.replaceChildren(
      ...(value === MIXED ? [el('option', { value: 'mixed', disabled: true, hidden: true }, 'Mixed')] : []),
      option('None', 'none'),
      ...this.#options.category.map((name) => option(name, `=${name}`)),
      option('Other…', 'new'),
    );
    if (value === MIXED) select.value = 'mixed';
    else select.value = value ? `=${value}` : 'none';
  }

  // ---- Numbers ----

  #numberRow(field) {
    const { label, hint, seconds } = FIELDS[field];
    let current = null;
    const note = el('small', { id: `note-${field}` });
    const error = el('small', { class: 'error', role: 'alert', hidden: true });
    const describe = () => {
      const value = cleanNumber(field, input.value);
      note.textContent = seconds && value > 0 ? duration(Number(value)) : '';
      note.hidden = !note.textContent;
    };
    const showError = (message) => {
      error.textContent = message;
      error.hidden = !message;
      input.toggleAttribute('aria-invalid', Boolean(message));
    };
    const input = el('input', {
      type: 'text', inputMode: 'numeric', autocomplete: 'off', 'aria-describedby': note.id, 'data-field': field,
      oninput: () => { showError(''); describe(); },
      onkeydown: (event) => {
        if (event.key === 'Enter') { commit(); input.select(); }
        if (event.key === 'Escape') { show(current); input.select(); event.stopPropagation(); }
      },
      onfocus: () => input.select(),
      onblur: () => { if (!commit()) show(current); },
    });
    const commit = () => {
      const text = input.value.trim();
      if (text === shownText(current)) return true;
      // An empty box means "remove it", unless it was only empty because the items differ.
      const value = text === '' ? null : cleanNumber(field, text);
      if (text !== '' && value === null) {
        showError(rangeMessage(field));
        return false;
      }
      this.#edit(value === null ? `Clear ${label.toLowerCase()}` : `${label}: ${value}`, (raw, style) => setNumber(raw, field, value, style));
      return true;
    };
    const show = (value) => {
      current = value;
      input.value = shownText(value);
      input.placeholder = value === MIXED ? 'Mixed' : 'Not set';
      showError('');
      describe();
    };
    const row = el(
      'label',
      { class: 'field', title: hint },
      el('span', {}, label, note, error),
      input,
    );
    return { row, show };
  }

  #adjustForm() {
    const choice = (label, options) => el('select', { 'aria-label': label }, ...options.map(([text], index) => el('option', { value: index }, text)));
    const field = choice('What to adjust', ADJUSTABLE);
    const operation = choice('How to adjust it', OPERATIONS);
    const amount = el('input', { type: 'text', inputMode: 'decimal', 'aria-label': 'Amount', value: '2', autocomplete: 'off' });
    return el(
      'form',
      {
        class: 'adjust',
        onsubmit: (event) => {
          event.preventDefault();
          const number = Number(amount.value.replace(',', '.'));
          const valid = amount.value.trim() !== '' && Number.isFinite(number) && number >= 0;
          amount.toggleAttribute('aria-invalid', !valid);
          if (!valid) return;
          const [label, fields] = ADJUSTABLE[field.value];
          const [verb, name] = OPERATIONS[operation.value];
          this.#edit(`${label}: ${verb.toLowerCase()} ${number}`, (raw) => fields.reduce((text, key) => adjustNumber(text, key, name, number), raw));
        },
      },
      field,
      el('div', {}, operation, amount, el('button', { class: 'button', type: 'submit' }, 'Apply')),
    );
  }

  // ---- Usage, value and tag ----

  #showList(field) {
    const used = new Map();
    for (const { view } of this.#items) for (const key of view[field]) used.set(key, (used.get(key) ?? 0) + 1);
    const focused = document.activeElement?.dataset.key;
    const container = this.#parts.lists[field];
    const buttons = this.#options[field].map((key) => {
      const count = used.get(key) ?? 0;
      const state = count === this.#items.length ? 'true' : count ? 'mixed' : 'false';
      return el('button', {
        class: 'choice', type: 'button', 'aria-pressed': state, 'data-key': `${field} ${key}`,
        title: state === 'mixed' ? `On ${count} of ${this.#items.length} items` : '',
        onclick: () => this.#toggle(field, key, state !== 'true'),
      }, optionLabel(field, key));
    });
    const add = el('button', {
      class: 'choice add', type: 'button', 'aria-label': `Add another ${field}`, title: `Add another ${field}`,
      onclick: async () => {
        const name = await askForName(field);
        if (name) this.#toggle(field, name, true);
      },
    }, icon('plus'));
    container.replaceChildren(...buttons, add);
    // Redrawing would otherwise drop the keyboard focus.
    if (focused?.startsWith(`${field} `)) buttons.find((button) => button.dataset.key === focused)?.focus();
  }

  #toggle(field, key, on) {
    const label = `${on ? 'Add' : 'Remove'} ${isGroup(key) ? `${labelOf(key)} group` : key}`;
    this.#edit(label, (raw, style) => changeList(raw, field, on ? { add: [key] } : { remove: [key] }, style));
  }

  // ---- Flags ----

  #flagRow(flag) {
    const { label, detail } = FIELDS[flag];
    let current = null;
    const button = el('button', {
      class: 'switch', type: 'button', role: 'checkbox', 'aria-label': label, 'data-field': flag,
      onclick: () => {
        const value = current === '1' ? '0' : '1';
        this.#edit(`${label}: ${value === '1' ? 'on' : 'off'}`, (raw, style) => setFlag(raw, flag, value, style));
      },
    });
    const note = el('small');
    const row = el('div', { class: 'field', title: flag }, el('span', {}, label, note), button);
    const show = (value) => {
      current = value;
      button.setAttribute('aria-checked', value === MIXED ? 'mixed' : String(value === '1'));
      note.textContent = value === null ? `${detail}. Not set.` : detail;
    };
    return { row, show };
  }
}

function section(title, content) {
  return el('section', {}, el('h3', {}, title), content);
}

const shownText = (value) => (value === MIXED ? '' : value ?? '');

/** The value every item has, or MIXED. */
function shared(items, read) {
  const first = read(items[0].view);
  return items.every((item) => read(item.view) === first) ? first : MIXED;
}

export function rangeMessage(field) {
  const { smallest, largest } = numberLimits(field);
  return largest <= 100 ? `Use a whole number from ${smallest} to ${largest}` : 'Use a whole number, 0 or higher';
}

function askForName(field) {
  return ask({
    title: `Add another ${field}`,
    message: 'Use a name your server’s cfglimitsdefinition.xml lists, or DayZ will ignore it.',
    input: 'Name',
    buttons: [['Add', 'add', 'primary'], ['Cancel', null]],
  });
}
