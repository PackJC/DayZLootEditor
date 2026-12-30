// The panel on the left: every category, usage, value and tag in the file, with counts.

import { FILTER_FIELDS, NONE } from '../core/query.js';
import { el, formatCount, icon } from './dom.js';
import { FIELDS, optionLabel } from './labels.js';

export class Filters {
  #root;
  #onChange;
  #rows = new Map();
  #scopes;

  constructor(root, onChange) {
    this.#root = el('div', { class: 'filter-list' });
    root.append(this.#root);
    this.#onChange = onChange;
  }

  /** Builds the list. Needed when a file opens, or when an edit adds a new name. */
  build(options, query) {
    this.#rows.clear();
    this.#scopes = {
      all: this.#row('All items', () => {
        query.changedOnly = false;
        for (const field of FILTER_FIELDS) query[field].clear();
        this.#onChange();
      }),
      changed: this.#row('Unsaved changes', () => {
        query.changedOnly = !query.changedOnly;
        this.#onChange();
      }),
    };

    const groups = FILTER_FIELDS.map((field) => {
      const rows = [...options[field], NONE].map((key) => {
        const row = this.#row(optionLabel(field, key), () => {
          if (!query[field].delete(key)) query[field].add(key);
          this.#onChange();
        });
        this.#rows.set(`${field}\n${key}`, { row, field, key });
        return row;
      });
      const { label } = FIELDS[field];
      const clear = el('button', {
        class: 'link', type: 'button', 'aria-label': `Clear the ${label.toLowerCase()} filter`,
        onclick: (event) => { event.preventDefault(); query[field].clear(); this.#onChange(); },
      }, 'Clear');
      const summary = el('summary', {}, icon('chevron'), el('h2', {}, label), clear);
      this.#rows.set(field, { clear, field });
      return el('details', { open: true }, summary, ...rows);
    });

    const position = this.#root.scrollTop;
    this.#root.replaceChildren(this.#scopes.all, this.#scopes.changed, ...groups);
    this.#root.scrollTop = position;
  }

  update({ query, counts, total, changed }) {
    setRow(this.#scopes.all, !query.changedOnly && FILTER_FIELDS.every((field) => !query[field].size), total);
    setRow(this.#scopes.changed, query.changedOnly, changed);
    for (const { row, clear, field, key } of this.#rows.values()) {
      if (clear) clear.hidden = !query[field].size;
      else setRow(row, query[field].has(key), counts[field].get(key) ?? 0);
    }
  }

  #row(label, onclick) {
    return el('button', { class: 'filter', type: 'button', onclick }, el('span', {}, label), el('span', { class: 'count' }));
  }
}

function setRow(row, selected, count) {
  row.setAttribute('aria-pressed', selected);
  row.classList.toggle('none', count === 0);
  row.lastChild.textContent = formatCount(count);
}
