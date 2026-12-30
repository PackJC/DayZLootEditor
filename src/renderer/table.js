// The list of items. Only the rows on screen exist in the page, and they are reused while
// scrolling, so twenty thousand items scroll as easily as twenty.

import { cleanNumber, FLAGS, labelOf, NUMBER_FIELDS } from '../core/type-item.js';
import { el } from './dom.js';
import { hintFor, labelFor, shortLabelFor } from './labels.js';
import { t } from './language.js';

const ROW_HEIGHT = 34;
const EXTRA_ROWS = 6;

// `width` is the smallest width, unless the heading needs more. Columns with `grow` share out whatever space is left.
const COLUMNS = [
  { key: 'name', width: 160, grow: 2, always: true },
  { key: 'category', width: 92, grow: 0.6 },
  { key: 'nominal', width: 76 },
  { key: 'min', width: 52 },
  { key: 'lifetime', width: 78 },
  { key: 'restock', width: 72 },
  { key: 'cost', width: 62, optional: true },
  { key: 'quantmin', width: 80, optional: true },
  { key: 'quantmax', width: 82, optional: true },
  { key: 'usage', width: 84, grow: 1.6 },
  { key: 'value', width: 88, grow: 1 },
  { key: 'tag', width: 74, grow: 0.5, optional: true },
  ...FLAGS.map((key) => ({ key, width: 78, optional: true })),
].map((column) => ({ ...column, number: NUMBER_FIELDS.includes(column.key) || FLAGS.includes(column.key) }));

export const CHOOSABLE_COLUMNS = COLUMNS.filter((column) => !column.always)
  .map(({ key, optional }) => ({ key, shown: !optional }));

export class Table {
  #scroller;
  #head;
  #body;
  #message;
  #events;
  #columns = [];
  #items = [];
  #positions = new Map();
  #rows = [];
  #selection = new Set();
  #focused = -1;
  #anchor = -1;
  #sort = {};
  #isChanged = () => false;
  #selectAll;
  #editor = null;
  #frame = 0;

  /**
   * `events` has beforeSelect(), select(items), sort(column), edit(item, field, value),
   * invalid(field) and clearFilters(). Call setColumns() before anything else.
   */
  constructor(root, events) {
    this.#events = events;
    this.#head = el('div', { class: 'head', role: 'row' });
    this.#body = el('div', { class: 'rows', role: 'rowgroup' });
    this.#message = el('div', { class: 'message', hidden: true });
    this.#scroller = el('div', {
      class: 'scroller', tabIndex: 0, role: 'grid', 'aria-multiselectable': 'true',
      onscroll: () => this.#schedule(),
      onkeydown: (event) => this.#onKey(event),
      onfocus: () => this.#scroller.classList.toggle('keyboard', this.#scroller.matches(':focus-visible')),
    }, this.#head, this.#body);
    this.#body.addEventListener('mousedown', (event) => this.#onPress(event));
    this.#body.addEventListener('dblclick', (event) => this.#onDoubleClick(event));
    root.append(this.#scroller, this.#message);
    new ResizeObserver(() => {
      this.#setWidths(); // Nothing can be measured until the list is on screen.
      this.#schedule();
    }).observe(this.#scroller);
  }

  get selection() {
    return this.#items.filter((item) => this.#selection.has(item));
  }

  /** Chooses the columns, and shows them in the language that's in use. */
  setColumns(isShown) {
    this.finishEditing();
    this.#scroller.ariaLabel = t('itemList');
    this.#message.replaceChildren(
      el('p', {}, t('noMatches')),
      el('button', { class: 'button', type: 'button', onclick: () => this.#events.clearFilters() }, t('clearSearch')),
    );
    this.#columns = COLUMNS.filter((column) => column.always || isShown(column.key));
    this.#head.replaceChildren(...this.#columns.map(({ key, number }) => el(
      'div',
      { class: cellClass(key, number), role: 'columnheader', 'data-key': key },
      key === 'name' ? this.#createSelectAll() : null,
      el('button', {
        type: 'button', 'data-hint': `${hintFor(key)} ${t('sortHint')}`.trim(), onclick: () => this.#events.sort(key),
      }, shortLabelFor(key)),
    )));
    this.#showSelectAll();
    this.#scroller.setAttribute('aria-colcount', this.#columns.length);
    this.#showSort();
    for (const row of this.#rows) row.remove();
    this.#rows = [];
    this.#schedule();
  }

  /** Shows a new list. Items that aren't in it any more are deselected, so edits can't reach them. */
  setItems(items, { sort, isChanged, keepPosition = false }) {
    this.finishEditing();
    const focusedItem = this.#items[this.#focused];
    this.#items = items;
    this.#sort = sort;
    this.#isChanged = isChanged;
    this.#positions = new Map(items.map((item, index) => [item, index]));
    this.#selection = new Set([...this.#selection].filter((item) => this.#positions.has(item)));
    this.#focused = this.#positions.get(focusedItem) ?? -1;
    this.#anchor = this.#focused;
    this.#body.style.height = `${items.length * ROW_HEIGHT}px`;
    this.#scroller.setAttribute('aria-rowcount', items.length + 1);
    this.#message.hidden = items.length > 0;
    this.#showSelectAll();
    this.#showSort();
    if (!keepPosition) this.#scroller.scrollTop = 0;
    this.refresh();
    this.#draw(); // At once, so a click can never land on a row from the old list.
  }

  /** Redraws the rows on screen, after an edit for example. */
  refresh() {
    for (const row of this.#rows) row.outdated = true;
    this.#schedule();
  }

  select(items) {
    this.#selection = new Set(items.filter((item) => this.#positions.has(item)));
    const [first] = this.selection;
    this.#focused = this.#positions.get(first) ?? -1;
    this.#anchor = this.#focused;
    if (first) this.#reveal(this.#focused);
    this.#selected();
  }

  focus(options) {
    this.#scroller.focus({ preventScroll: true, ...options });
  }

  /** Commits the cell being edited, if any. */
  finishEditing() {
    this.#editor?.finish(true);
  }

  /** Headings are longer in some languages, so they're measured. */
  #setWidths() {
    const { style } = this.#scroller;
    style.setProperty('--columns', `repeat(${this.#columns.length}, max-content)`);
    const widths = this.#columns.map(({ width }, index) => Math.max(width, Math.ceil(this.#head.children[index].offsetWidth)));
    style.setProperty('--columns', this.#columns.map(({ grow }, index) => (grow ? `minmax(${widths[index]}px, ${grow}fr)` : `${widths[index]}px`)).join(' '));
    style.setProperty('--columns-width', `${widths.reduce((sum, width) => sum + width, 0)}px`);
  }

  #createSelectAll() {
    this.#selectAll = el('input', {
      type: 'checkbox', 'aria-label': t('selectAll'),
      onchange: (event) => {
        this.#events.beforeSelect();
        this.#selection = new Set(event.target.checked ? this.#items : []);
        this.#selected();
      },
    });
    return el('label', { class: 'tick', 'data-hint': t('selectAll') }, this.#selectAll);
  }

  #showSelectAll() {
    this.#selectAll.checked = this.#items.length > 0 && this.#selection.size === this.#items.length;
    this.#selectAll.indeterminate = this.#selection.size > 0 && !this.#selectAll.checked;
  }

  // ---- Drawing ----

  #schedule() {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      this.#draw();
    });
  }

  #draw() {
    const { scrollTop, clientHeight } = this.#scroller;
    const needed = Math.min(this.#items.length, Math.ceil(clientHeight / ROW_HEIGHT) + EXTRA_ROWS * 2);
    while (this.#rows.length < needed) this.#rows.push(this.#createRow());
    while (this.#rows.length > needed) this.#rows.pop().remove();
    const first = Math.max(0, Math.min(Math.floor(scrollTop / ROW_HEIGHT) - EXTRA_ROWS, this.#items.length - needed));
    for (let position = first; position < first + needed; position++) {
      // A row keeps its place on screen as long as possible, so scrolling redraws only new rows.
      const row = this.#rows[position % needed];
      if (row.outdated || row.position !== position) this.#fillRow(row, position);
    }
    const active = this.#rows.find((row) => row.position === this.#focused);
    if (active) this.#scroller.setAttribute('aria-activedescendant', active.id);
    else this.#scroller.removeAttribute('aria-activedescendant');
  }

  #createRow() {
    const row = el(
      'div',
      { class: 'row', role: 'row' },
      ...this.#columns.map(({ key, number }) => el('div', { class: cellClass(key, number), role: 'gridcell' }, ...(key === 'name' ? [
        // Shows what aria-selected says, so screen readers and the Tab key skip it.
        el('span', { class: 'tick', 'aria-hidden': 'true' }, el('input', { type: 'checkbox', tabIndex: -1 })),
        el('span', { class: 'dot' }),
        el('span', { dir: 'ltr' }),
      ] : []))),
    );
    this.#body.append(row);
    row.position = -1;
    return row;
  }

  #fillRow(row, position) {
    if (this.#editor?.row === row && row.position !== position) this.finishEditing();
    const item = this.#items[position];
    const selected = this.#selection.has(item);
    row.position = position;
    row.outdated = false;
    row.id = `row-${position}`;
    row.style.transform = `translateY(${position * ROW_HEIGHT}px)`;
    row.setAttribute('aria-rowindex', position + 2);
    row.setAttribute('aria-selected', selected);
    row.querySelector('.tick input').checked = selected;
    const changed = this.#isChanged(item);
    row.classList.toggle('changed', changed);
    row.ariaDescription = changed ? t('unsaved') : null;
    row.classList.toggle('focused', position === this.#focused);
    this.#columns.forEach(({ key }, index) => {
      const cell = key === 'name' ? row.children[index].lastChild : row.children[index];
      const text = cellText(item.view, key);
      if (cell.textContent !== (text ?? '–')) cell.textContent = text ?? '–';
      cell.title = key === 'name' || text?.includes(', ') ? text : '';
      cell.classList.toggle('missing', text === null);
    });
  }

  #showSort() {
    for (const cell of this.#head.children) {
      const active = cell.dataset.key === this.#sort.column;
      if (active) cell.setAttribute('aria-sort', this.#sort.descending ? 'descending' : 'ascending');
      else cell.removeAttribute('aria-sort');
    }
    this.#setWidths(); // The arrow needs room too.
  }

  // ---- Selecting ----

  #onPress(event) {
    const row = event.target.closest('.row');
    if (!row || event.target.closest('.cell-editor')) return;
    if (event.button !== 0) return;
    const { position } = row;
    this.#scroller.classList.remove('keyboard');
    this.#events.beforeSelect();
    if (event.shiftKey) {
      event.preventDefault(); // Stops the browser from selecting the text in between.
      this.#selectRange(position, event.ctrlKey);
    } else if (event.ctrlKey || event.target.closest('.tick')) {
      event.preventDefault(); // The checkbox is redrawn from the selection.
      this.#toggle(position);
    } else {
      this.#selection = new Set([this.#items[position]]);
      this.#anchor = position;
    }
    this.#focused = position;
    this.focus();
    this.#selected();
  }

  #toggle(position) {
    const item = this.#items[position];
    if (!this.#selection.delete(item)) this.#selection.add(item);
    this.#anchor = position;
  }

  #selectRange(position, add) {
    const from = this.#anchor === -1 ? position : this.#anchor;
    const range = this.#items.slice(Math.min(from, position), Math.max(from, position) + 1);
    this.#selection = new Set(add ? [...this.#selection, ...range] : range);
    if (this.#anchor === -1) this.#anchor = position;
  }

  #selected() {
    this.refresh();
    this.#showSelectAll();
    this.#events.select(this.selection);
  }

  #reveal(position) {
    const top = position * ROW_HEIGHT;
    const head = this.#head.offsetHeight;
    const { scrollTop, clientHeight } = this.#scroller;
    if (top < scrollTop) this.#scroller.scrollTop = top;
    else if (top + ROW_HEIGHT + head > scrollTop + clientHeight) {
      this.#scroller.scrollTop = top + ROW_HEIGHT + head - clientHeight;
    }
  }

  #onKey(event) {
    if (event.target !== this.#scroller || !this.#items.length || event.altKey) return;
    this.#scroller.classList.add('keyboard');
    const page = Math.max(1, Math.floor((this.#scroller.clientHeight - this.#head.offsetHeight) / ROW_HEIGHT) - 1);
    const target = {
      ArrowDown: this.#focused + 1,
      ArrowUp: this.#focused === -1 ? 0 : this.#focused - 1,
      PageDown: this.#focused + page,
      PageUp: this.#focused - page,
      Home: 0,
      End: this.#items.length - 1,
    }[event.key];
    if (target !== undefined) {
      event.preventDefault();
      this.#events.beforeSelect();
      const position = Math.max(0, Math.min(this.#items.length - 1, target));
      if (event.shiftKey) this.#selectRange(position, false);
      else if (!event.ctrlKey) { // Ctrl only moves, so that Space can pick separate items.
        this.#selection = new Set([this.#items[position]]);
        this.#anchor = position;
      }
      this.#focused = position;
      this.#reveal(position);
      this.#selected();
    } else if (event.key === ' ' && this.#focused !== -1) {
      event.preventDefault();
      this.#events.beforeSelect();
      this.#toggle(this.#focused);
      this.#selected();
    } else if (event.key.toLowerCase() === 'a' && event.ctrlKey) {
      event.preventDefault();
      this.#events.beforeSelect();
      this.#selection = new Set(this.#items);
      this.#selected();
    } else if (event.key === 'Escape' && this.#selection.size) {
      this.#events.beforeSelect();
      this.#selection.clear();
      this.#selected();
    } else if ((event.key === 'Enter' || event.key === 'F2') && this.#focused !== -1) {
      event.preventDefault();
      this.#edit(this.#focused, this.#columns.findIndex(({ key }) => NUMBER_FIELDS.includes(key)));
    }
  }

  // ---- Editing in place ----

  #onDoubleClick(event) {
    const cell = event.target.closest('.cell');
    const row = event.target.closest('.row');
    if (row && cell && !event.ctrlKey && !event.shiftKey && !event.target.closest('.tick')) this.#edit(row.position, [...row.children].indexOf(cell));
  }

  #edit(position, columnIndex) {
    const column = this.#columns[columnIndex];
    if (!column || !NUMBER_FIELDS.includes(column.key) || !this.#items[position]) return;
    this.finishEditing();
    this.#reveal(position);
    this.#draw();
    const row = this.#rows.find((candidate) => candidate.position === position);
    const item = this.#items[position];
    const input = el('input', {
      class: 'cell-editor', type: 'text', inputMode: 'numeric', value: item.view[column.key] ?? '',
      'aria-label': `${labelFor(column.key)}, ${item.view.name}`,
    });
    // The input floats over the cell, so redrawing the row can't disturb it.
    input.style.gridColumn = columnIndex + 1;
    const editor = {
      row,
      finish: (save) => {
        if (this.#editor !== editor) return true;
        const text = input.value.trim();
        const value = text === '' ? null : cleanNumber(column.key, text);
        const valid = text === '' || value !== null;
        this.#editor = null;
        input.remove();
        if (save && valid && value !== item.view[column.key]) this.#events.edit(item, column.key, value);
        else if (save && !valid) this.#events.invalid(column.key);
        return valid;
      },
    };
    const move = (rows, columns) => {
      if (!editor.finish(true)) return;
      let next = columnIndex + columns;
      while (this.#columns[next] && !NUMBER_FIELDS.includes(this.#columns[next].key)) next += columns;
      if (this.#items[position + rows] && this.#columns[next]) {
        this.select([this.#items[position + rows]]);
        this.#edit(position + rows, next);
      } else this.focus();
    };
    input.addEventListener('keydown', (event) => {
      const action = {
        Enter: () => { editor.finish(true); this.focus(); },
        Escape: () => { editor.finish(false); this.focus(); },
        ArrowDown: () => move(1, 0),
        ArrowUp: () => move(-1, 0),
        Tab: () => move(0, event.shiftKey ? -1 : 1),
      }[event.key];
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    });
    input.addEventListener('blur', () => editor.finish(true));
    this.#editor = editor;
    row.append(input);
    input.select();
    input.focus({ preventScroll: true });
  }
}

function cellText(view, key) {
  if (key === 'name' || NUMBER_FIELDS.includes(key)) return view[key];
  if (FLAGS.includes(key)) return { 0: t('no'), 1: t('yes') }[view.flags[key]] ?? view.flags[key];
  return view[key].length ? view[key].map(labelOf).join(', ') : null;
}

const cellClass = (key, number) => `cell${number ? ' number' : ''}${key === 'name' ? ' name' : ''}`;
