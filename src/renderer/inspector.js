// The panel beside the list. It edits everything that's selected, whether that's one item or
// two thousand. Where the selected items differ, it says so instead of guessing.

import {
  adjustNumber, changeList, cleanNumber, FLAGS, labelOf, LIST_FIELDS, NUMBER_FIELDS,
  numberLimits, setCategory, setFlag, setNumber,
} from '../core/type-item.js';
import { ask } from './dialogs.js';
import { check, el } from './dom.js';
import { hintFor, inSeconds, KNOWN, labelFor, optionLabel } from './labels.js';
import { duration, itemCount, t } from './language.js';

const MIXED = Symbol('the selected items differ');

const ADJUSTABLE = [
  ['nominalAndMin', ['nominal', 'min']], ['nominal', ['nominal']], ['min', ['min']],
  ['lifetime', ['lifetime']], ['restock', ['restock']], ['cost', ['cost']],
];
const OPERATIONS = [['multiplyBy', 'multiply', '×'], ['addNumber', 'add', '+'], ['subtract', 'subtract', '−']];
const ADD = { category: 'addCategory', usage: 'addUsage', value: 'addValue', tag: 'addTag' };

export class Inspector {
  #root;
  #edit;
  #items = [];
  #options = {};
  #parts = {};

  /** `edit(label, change)` applies `change(raw, style)` to everything selected. `label()` names it for undo. */
  constructor(root, edit) {
    this.#root = root;
    this.#edit = edit;
  }

  /** Builds the form, in the language that's in use. */
  build() {
    const parts = {};
    this.#parts = parts;
    parts.name = el('h2', { class: 'item-name' });
    parts.detail = el('p', {}, el('small', {}, t('changesApplyToAll')));
    parts.category = this.#categorySelect();
    parts.numbers = Object.fromEntries(NUMBER_FIELDS.map((field) => [field, this.#numberRow(field)]));
    parts.flags = Object.fromEntries(FLAGS.map((flag) => [flag, this.#flagRow(flag)]));
    parts.lists = Object.fromEntries(LIST_FIELDS.map((field) => [field, el('div', { class: 'checks', role: 'group', 'aria-label': labelFor(field) })]));
    parts.adjust = section(t('adjustTogether'), this.#adjustForm());

    const rows = (fields, from) => fields.map((field) => from[field].row);
    parts.form = el(
      'div',
      { class: 'inspector-form' },
      el('header', {}, parts.name, parts.detail),
      el('div', { class: 'field' }, el('label', { htmlFor: 'category' }, labelFor('category')), parts.category),
      section(t('spawning'), ...rows(['nominal', 'min', 'lifetime', 'restock', 'cost'], parts.numbers)),
      parts.adjust,
      ...LIST_FIELDS.map((field) => section(labelFor(field), parts.lists[field], el('button', {
        class: 'link', type: 'button',
        onclick: async () => {
          const name = await askForName(field);
          if (name) this.#toggle(field, name, true);
        },
      }, t(ADD[field])))),
      section(t('quantity'), ...rows(['quantmin', 'quantmax'], parts.numbers)),
      section(t('countsTowardNominal'), el('div', { class: 'flags' }, ...rows(FLAGS.slice(0, 4), parts.flags))),
      section(t('spawnsOnlyBy'), el('div', { class: 'flags' }, ...rows(FLAGS.slice(4), parts.flags))),
    );
    parts.nothing = el('p', { class: 'nothing' }, t('nothingSelected'));
    this.#root.replaceChildren(parts.nothing, parts.form);
  }

  setOptions(options) {
    this.#options = Object.fromEntries(['category', ...LIST_FIELDS].map((field) => [
      field, [...new Set([...KNOWN[field], ...options[field]])].sort((a, b) => labelOf(a).localeCompare(labelOf(b), 'en', { numeric: true })),
    ]));
    for (const field of LIST_FIELDS) {
      this.#parts.lists[field].replaceChildren(...this.#options[field].map((key) => check(optionLabel(field, key), {
        value: key, onchange: (event) => this.#toggle(field, key, event.target.checked),
      })));
    }
  }

  show(items) {
    this.#items = items;
    const { nothing, form, name, detail, adjust, numbers, flags } = this.#parts;
    nothing.hidden = items.length > 0;
    form.hidden = !items.length;
    if (!items.length) return;

    const several = items.length > 1;
    name.textContent = several ? itemCount(items.length) : items[0].view.name;
    name.dir = several ? '' : 'auto';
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
    const label = (name) => () => `${labelFor('category')}: ${name ?? t('none')}`;
    return el('select', {
      id: 'category',
      onchange: async (event) => {
        const { value } = event.target;
        const name = value === 'new' ? await askForName('category') : value.slice(1) || null;
        if (value === 'new' && !name) this.show(this.#items);
        else this.#edit(label(name), (raw, style) => setCategory(raw, name, style));
      },
    });
  }

  #showCategory(value) {
    const option = (label, id) => el('option', { value: id }, label);
    const select = this.#parts.category;
    // Names get a prefix so that a category called "new" still works.
    select.replaceChildren(
      ...(value === MIXED ? [el('option', { value: 'mixed', disabled: true, hidden: true }, t('mixed'))] : []),
      option(t('none'), '='),
      ...this.#options.category.map((name) => option(name, `=${name}`)),
      option(t('other'), 'new'),
    );
    select.value = value === MIXED ? 'mixed' : `=${value}`;
  }

  // ---- Numbers ----

  #numberRow(field) {
    const label = labelFor(field);
    let current = null;
    const note = el('small', { id: `${field}-note` });
    const error = el('small', { id: `${field}-error`, class: 'error', role: 'alert', hidden: true });
    const describe = () => {
      const value = cleanNumber(field, input.value);
      note.textContent = inSeconds(field) && value > 0 ? duration(Number(value)) : '';
      note.hidden = !note.textContent;
    };
    const showError = (message) => {
      error.textContent = message;
      error.hidden = !message;
      input.toggleAttribute('aria-invalid', Boolean(message));
    };
    const input = el('input', {
      id: field, type: 'text', inputMode: 'numeric', autocomplete: 'off', 'data-field': field,
      'aria-describedby': `${note.id} ${error.id}`, 'aria-description': hintFor(field),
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
      this.#edit(numberLabel(field, value), (raw, style) => setNumber(raw, field, value, style));
      return true;
    };
    const show = (value) => {
      current = value;
      input.value = shownText(value);
      input.placeholder = value === MIXED ? t('mixed') : t('notSet');
      showError('');
      describe();
    };
    const row = el('div', { class: 'field', 'data-hint': hintFor(field) }, el('div', {}, el('label', { htmlFor: field }, label), note, error), input);
    return { row, show };
  }

  #adjustForm() {
    const choice = (label, options) => el('select', { 'aria-label': label }, ...options.map(([key], index) => el('option', { value: index }, t(key))));
    const field = choice(t('adjustWhat'), ADJUSTABLE);
    const operation = choice(t('adjustHow'), OPERATIONS);
    const error = el('small', { id: 'amount-error', class: 'error', role: 'alert', hidden: true }, t('amountError'));
    const amount = el('input', {
      type: 'text', inputMode: 'decimal', 'aria-label': t('amount'), 'aria-describedby': error.id, value: '2', autocomplete: 'off',
    });
    return el(
      'form',
      {
        class: 'adjust',
        onsubmit: (event) => {
          event.preventDefault();
          const number = Number(amount.value.replace(',', '.'));
          const valid = amount.value.trim() !== '' && Number.isFinite(number) && number >= 0;
          amount.toggleAttribute('aria-invalid', !valid);
          error.hidden = valid;
          if (!valid) return;
          const [key, fields] = ADJUSTABLE[field.value];
          const [, name, sign] = OPERATIONS[operation.value];
          this.#edit(() => `${t(key)} ${sign} ${number}`, (raw) => fields.reduce((text, each) => adjustNumber(text, each, name, number), raw));
        },
      },
      field,
      el('div', {}, operation, amount),
      error,
      el('button', { class: 'button', type: 'submit' }, t('apply')),
    );
  }

  // ---- Usage, value and tag ----

  #showList(field) {
    const used = new Map();
    for (const { view } of this.#items) for (const key of view[field]) used.set(key, (used.get(key) ?? 0) + 1);
    for (const { input } of this.#parts.lists[field].children) {
      const count = used.get(input.value) ?? 0;
      input.checked = count === this.#items.length;
      input.indeterminate = count > 0 && !input.checked;
    }
  }

  #toggle(field, key, on) {
    this.#edit(() => `${labelFor(field)}: ${on ? '+' : '−'}${optionLabel(field, key)}`, (raw, style) => changeList(raw, field, on ? { add: [key] } : { remove: [key] }, style));
  }

  // ---- Flags ----

  #flagRow(flag) {
    const note = el('small');
    const row = check(labelFor(flag), {
      note,
      'data-field': flag,
      onchange: (event) => {
        const value = event.target.checked ? '1' : '0';
        this.#edit(() => `${labelFor(flag)}: ${t(value === '1' ? 'yes' : 'no')}`, (raw, style) => setFlag(raw, flag, value, style));
      },
    });
    const show = (value) => {
      row.input.checked = value === '1';
      row.input.indeterminate = value === MIXED;
      note.textContent = value === null ? `${hintFor(flag)} (${t('notSet')})` : hintFor(flag);
    };
    return { row, show };
  }
}

function section(title, ...content) {
  return el('section', {}, el('h3', {}, title), ...content);
}

const shownText = (value) => (value === MIXED ? '' : value ?? '');

/** The value every item has, or MIXED. */
function shared(items, read) {
  const first = read(items[0].view);
  return items.every((item) => read(item.view) === first) ? first : MIXED;
}

export const numberLabel = (field, value) => () => `${labelFor(field)}: ${value ?? t('none')}`;

export function rangeMessage(field) {
  const { smallest, largest } = numberLimits(field);
  return largest <= 100 ? t('rangeBetween', { smallest, largest }) : t('rangeAny');
}

function askForName(field) {
  return ask({
    title: t(ADD[field]),
    message: t('addNameText', { file: 'cfglimitsdefinition.xml' }),
    input: t('name'),
    buttons: [[t('add'), 'add', 'primary'], [t('cancel'), null]],
  });
}
