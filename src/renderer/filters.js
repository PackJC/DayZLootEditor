// The sidebar: every category, usage, value and tag in the file, with counts.

import { FILTER_FIELDS, NONE } from '../core/query.js';
import { el, icon } from './dom.js';
import { labelFor, optionLabel } from './labels.js';
import { formatCount, t } from './language.js';

export class Filters {
  #root;
  #onChange;
  #onClear;
  #rows = [];
  #changed;
  #clear;

  /** `onChange()` runs after the query has changed. `onClear()` should empty it. */
  constructor(root, onChange, onClear) {
    this.#root = root;
    this.#onChange = onChange;
    this.#onClear = onClear;
  }

  /** Builds the list. Needed when a file opens, or when an edit adds a new name. */
  build(options, query) {
    const closed = new Set([...this.#root.querySelectorAll('details:not([open])')].map(({ dataset }) => dataset.field));
    this.#rows = [];
    this.#clear = el('button', { class: 'link', type: 'button', onclick: this.#onClear }, t('clearFilters'));
    this.#changed = createRow(t('unsavedChanges'), (on) => {
      query.changedOnly = on;
      this.#onChange();
    });

    const groups = FILTER_FIELDS.map((field) => {
      const rows = [...options[field], NONE].map((key) => {
        const row = createRow(optionLabel(field, key), (on) => {
          if (on) query[field].add(key);
          else query[field].delete(key);
          this.#onChange();
        });
        this.#rows.push({ row, field, key });
        return row;
      });
      return el(
        'details',
        { open: !closed.has(field), 'data-field': field, 'aria-label': labelFor(field) },
        el('summary', {}, icon('chevron'), el('h3', {}, labelFor(field))),
        ...rows,
      );
    });

    const position = this.#root.scrollTop;
    this.#root.replaceChildren(el('div', { class: 'filters-head' }, el('h2', {}, t('filters')), this.#clear), this.#changed, ...groups);
    this.#root.scrollTop = position;
  }

  update({ query, counts, changed }) {
    this.#clear.hidden = !query.changedOnly && FILTER_FIELDS.every((field) => !query[field].size);
    setRow(this.#changed, query.changedOnly, changed);
    for (const { row, field, key } of this.#rows) setRow(row, query[field].has(key), counts[field].get(key) ?? 0);
  }
}

function createRow(label, onchange) {
  return el(
    'label',
    { class: 'filter' },
    el('input', { type: 'checkbox', onchange: (event) => onchange(event.target.checked) }),
    el('span', {}, label),
    el('span', { class: 'count' }),
  );
}

function setRow(row, selected, count) {
  row.firstChild.checked = selected;
  row.classList.toggle('none', count === 0);
  row.lastChild.textContent = formatCount(count);
}
