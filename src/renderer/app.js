// Ties the interface together: the open file, what's shown, and what's selected.

import { History } from '../core/history.js';
import { emptyQuery, filterOptions, isFiltering, runQuery, sortItems } from '../core/query.js';
import { setNumber } from '../core/type-item.js';
import { TypesDocument } from '../core/types-document.js';
import { ask, isAsking, notify, showError } from './dialogs.js';
import { byId, countOf, el, formatCount, icon } from './dom.js';
import { Filters } from './filters.js';
import { Inspector, rangeMessage } from './inspector.js';
import { FIELDS } from './labels.js';
import { CHOOSABLE_COLUMNS, Table } from './table.js';

const { app } = window;
const search = byId('search');

let file = null; // { path, name }
let types = null; // the TypesDocument
let history = null;
let query = emptyQuery();
let sort = {};
let shownCount = 0;
let optionNames = '';
let running = null; // The file action in progress, if any.

const filters = new Filters(byId('filters'), () => showItems());
const inspector = new Inspector(byId('inspector'), (label, change) => edit(label, table.selection, change));
const table = new Table(byId('table'), {
  beforeSelect: () => inspector.commit(),
  select: (items) => inspector.show(items),
  sort: sortBy,
  edit: (item, field, value) => edit(`${FIELDS[field].label}: ${value ?? 'none'}`, [item], (raw, style) => setNumber(raw, field, value, style)),
  invalid: (field) => notify(`${FIELDS[field].label} wasn’t changed. ${rangeMessage(field)}.`),
  clearFilters,
});

// ---- Showing ----

/** Applies the search, filters and sort. The selection keeps only what's still visible. */
function showItems({ keepPosition = false } = {}) {
  if (!types) return;
  inspector.commit();
  table.finishEditing();
  const { matches, counts } = runQuery(types, query);
  shownCount = matches.length;
  table.setItems(sortItems(matches, sort), { sort, isChanged: (item) => types.isChanged(item), keepPosition });
  inspector.show(table.selection);
  showCounts(counts);
}

/** After an edit, rows stay where they are even if they no longer match, so nothing jumps away. */
function showEdits() {
  const options = filterOptions(types);
  const names = JSON.stringify(options);
  if (names !== optionNames) {
    optionNames = names;
    filters.build(options, query);
    inspector.setOptions(options);
  }
  table.refresh();
  inspector.show(table.selection);
  showCounts(runQuery(types, query).counts);
}

function showCounts(counts) {
  const total = types.items.length;
  const changed = types.changedCount;
  filters.update({ query, counts, total, changed });

  document.body.classList.toggle('unsaved', changed > 0);
  document.title = `${changed ? '• ' : ''}${file.name} – DayZ Loot Editor`;
  byId('file-name').textContent = file.name;
  byId('file-name').title = file.path;
  const items = isFiltering(query) ? `${formatCount(shownCount)} of ${countOf(total, 'item')}` : countOf(total, 'item');
  byId('status').replaceChildren(el('span', {}, items), ...(changed ? [el('b', {}, `${formatCount(changed)} unsaved`)] : []));
  byId('save').disabled = !changed;

  showHistoryButton('undo', history.undoLabel, 'Ctrl+Z');
  showHistoryButton('redo', history.redoLabel, 'Ctrl+Y');
}

function showHistoryButton(name, label, keys) {
  const button = byId(name);
  const verb = name === 'undo' ? 'Undo' : 'Redo';
  button.disabled = label === null;
  button.title = label === null ? `Nothing to ${name}` : `${verb} “${label}” (${keys})`;
}

function sortBy(column) {
  // First click ascending, second descending, third back to the order in the file.
  if (sort.column !== column) sort = { column, descending: false };
  else sort = sort.descending ? {} : { column, descending: true };
  showItems();
}

function clearFilters() {
  query = Object.assign(query, emptyQuery());
  search.value = '';
  showItems();
}

// ---- Editing ----

function edit(label, items, change) {
  const step = history.apply(label, items, (raw) => change(raw, types.style));
  if (step) showEdits();
  else inspector.show(table.selection);
}

function step(direction) {
  if (!types) return;
  inspector.commit();
  table.finishEditing();
  const done = history[direction]();
  if (!done) return;
  showEdits();
  const items = done.changes.map((change) => change.item);
  table.select(items);
  notify(`${direction === 'undo' ? 'Undid' : 'Redid'} “${done.label}” on ${items.length === 1 ? items[0].view.name : countOf(items.length, 'item')}`);
}

// ---- Files ----

/** Runs one file action at a time, so a double click can't start two. */
async function exclusively(action) {
  if (running) return;
  running = action().catch((error) => showError('Something went wrong', error.message));
  await running;
  running = null;
}

/** Offers to save first. Resolves to false if the person wants to stop. */
async function mayDiscard(action) {
  if (types) {
    inspector.commit();
    table.finishEditing();
  }
  if (!types?.changedCount) return true;
  const answer = await ask({
    title: `Save your changes to ${file.name}?`,
    message: `${countOf(types.changedCount, 'item')} ${types.changedCount === 1 ? 'has' : 'have'} changes that will be lost if you don’t save.`,
    buttons: [['Save', 'save', 'primary'], ['Cancel', null], [`${action} without saving`, 'discard', 'danger']],
  });
  if (answer === 'save') return save();
  return answer === 'discard';
}

async function open(path) {
  if (!await mayDiscard('Open')) return;
  const result = path ? await app.openFile(path) : await app.chooseFile();
  if (result.canceled) return;
  if (result.error) {
    await showError('That file couldn’t be opened', result.error);
    return;
  }
  file = result.file;
  types = TypesDocument.parse(file.text);
  delete file.text;
  history = new History(types);
  query = emptyQuery();
  sort = {};
  search.value = '';
  const options = filterOptions(types);
  optionNames = JSON.stringify(options);
  document.body.classList.remove('empty');
  filters.build(options, query);
  inspector.setOptions(options);
  showItems();
  table.select([]);
  table.focus();
}

/** Resolves to true if the file was saved. */
async function save({ copy = false, overwrite = false } = {}) {
  if (!types) return false;
  inspector.commit();
  table.finishEditing();
  if (!copy && !types.changedCount) return true;

  const written = types.snapshot();
  const text = types.toString();
  const result = copy ? await app.saveAs(text) : await app.save(text, { overwrite });
  if (result.canceled) return false;
  if (result.error) {
    await showError('Your changes aren’t saved', result.error);
    return false;
  }
  if (result.conflict) {
    const answer = await ask({
      title: `${file.name} has changed on disk`,
      message: 'Another program changed or moved it after you opened it. Saving here replaces that version, after making a backup of it.',
      buttons: [['Save a copy', 'copy', 'primary'], ['Cancel', null], ['Replace it', 'overwrite', 'danger']],
    });
    return answer ? save({ [answer]: true }) : false;
  }

  file = result.file;
  types.markSaved(written);
  if (query.changedOnly) showItems();
  else showEdits();
  notify(file.backup ? `Saved. The earlier version is in ${file.backup}` : `Saved ${file.name}`);
  return true;
}

// ---- Controls ----

byId('open').onclick = () => exclusively(open);
byId('welcome-open').onclick = () => exclusively(open);
byId('save').onclick = () => exclusively(save);
byId('save-as').onclick = () => exclusively(() => save({ copy: true }));
byId('undo').onclick = () => step('undo');
byId('redo').onclick = () => step('redo');

search.addEventListener('input', () => {
  query.text = search.value;
  showItems();
});
search.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
  event.preventDefault();
  table.focus();
});

/** True while an input has text that hasn't been applied, so Ctrl+Z should undo the typing. */
function isTyping() {
  const active = document.activeElement;
  return active === search || active?.matches('.cell-editor, dialog input');
}

window.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.altKey || isAsking()) return;
  const key = event.key.toLowerCase();
  const action = {
    o: () => exclusively(open),
    s: () => exclusively(() => save({ copy: event.shiftKey })),
    f: () => { search.focus(); search.select(); },
    z: isTyping() ? null : () => step(event.shiftKey ? 'redo' : 'undo'),
    y: isTyping() ? null : () => step('redo'),
  }[key];
  if (!action) return;
  event.preventDefault();
  action();
});

// ---- Dropping a file onto the window ----

const dropTarget = byId('drop');
const hasFile = (event) => event.dataTransfer.types.includes('Files');
window.addEventListener('dragenter', (event) => { if (hasFile(event)) dropTarget.hidden = false; });
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('dragleave', (event) => { if (!event.relatedTarget) dropTarget.hidden = true; });
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dropTarget.hidden = true;
  const [dropped] = event.dataTransfer.files;
  const path = dropped && app.pathOf(dropped);
  if (path) exclusively(() => open(path));
});

// ---- The view menu ----

const COLUMN_KEY = 'columns';

function columnChoices() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(COLUMN_KEY)) ?? {};
  } catch { /* Damaged settings. Use the defaults. */ }
  return Object.fromEntries(CHOOSABLE_COLUMNS.map(({ key, shown }) => [key, saved[key] ?? shown]));
}

function buildViewMenu({ version, theme }) {
  const columns = columnChoices();
  table.setColumns((key) => columns[key]);

  const themes = el('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Appearance' }, ...[['System', 'system'], ['Light', 'light'], ['Dark', 'dark']].map(([label, value]) => el(
    'label',
    {},
    el('input', { type: 'radio', name: 'theme', value, checked: value === theme, onchange: () => app.setTheme(value) }),
    el('span', {}, label),
  )));
  const toggles = CHOOSABLE_COLUMNS.map(({ key }) => el(
    'label',
    { class: 'check' },
    el('input', {
      type: 'checkbox', checked: columns[key],
      onchange: (event) => {
        columns[key] = event.target.checked;
        localStorage.setItem(COLUMN_KEY, JSON.stringify(columns));
        table.setColumns((name) => columns[name]);
      },
    }),
    icon('check'),
    el('span', {}, FIELDS[key].label),
  ));
  const link = (label, name) => el('button', { class: 'link', type: 'button', onclick: () => app.openLink(name) }, label);
  byId('view-menu').append(
    el('h2', {}, 'Appearance'),
    themes,
    el('h2', {}, 'Columns'),
    el('div', { class: 'checks' }, ...toggles),
    el('footer', {}, link('Loot economy guide', 'guide'), link('Read me', 'readme'), link('Source code', 'source'), el('small', {}, `Version ${version}`)),
  );
}

// ---- Starting, closing and updating ----

app.onOpenFile((path) => exclusively(() => open(path)));
app.onCloseRequested(async () => {
  if (isAsking()) return;
  await running; // Let a save finish first.
  exclusively(async () => {
    if (await mayDiscard('Close')) app.close();
  });
});
app.onUpdateReady((version) => notify(`Version ${version} is ready to install`, {
  label: 'Restart now',
  run: () => exclusively(async () => {
    if (await mayDiscard('Restart')) app.installUpdate();
  }),
}));

const info = await app.ready();
buildViewMenu(info);
if (info.file) await exclusively(() => open(info.file));
