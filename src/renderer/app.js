// Ties the interface together: the open file, what's shown, and what's selected.

import { History } from '../core/history.js';
import { emptyQuery, filterOptions, isFiltering, runQuery, sortItems } from '../core/query.js';
import { setNumber } from '../core/type-item.js';
import { TypesDocument } from '../core/types-document.js';
import { describeProblem } from '../languages/index.js';
import { showAbout } from './about.js';
import { ask, isAsking, isPanelOpen, notify, showError } from './dialogs.js';
import { byId, el } from './dom.js';
import { Filters } from './filters.js';
import { Inspector, numberLabel, rangeMessage } from './inspector.js';
import { labelFor } from './labels.js';
import { itemCount, t, useLanguage } from './language.js';
import { loadColumns, showSettings } from './settings.js';
import { Table } from './table.js';
import './hints.js';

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

const filters = new Filters(byId('filters'), () => showItems(), () => {
  clearFilters();
  search.focus();
});
const inspector = new Inspector(byId('inspector'), (label, change) => edit(label, table.selection, change));
const table = new Table(byId('table'), {
  beforeSelect: () => inspector.commit(),
  select: (items) => inspector.show(items),
  sort: sortBy,
  edit: (item, field, value) => edit(numberLabel(field, value), [item], (raw, style) => setNumber(raw, field, value, style)),
  invalid: (field) => notify(`${t('notChanged', { field: labelFor(field) })} ${rangeMessage(field)}`),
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
  filters.update({ query, counts, changed });

  document.body.classList.toggle('unsaved', changed > 0);
  document.title = `${changed ? '• ' : ''}${file.name} – DayZ Loot Editor`;
  byId('file-name').textContent = file.name;
  byId('file-name').title = file.path;
  const items = isFiltering(query) ? t('shownCount', { shown: shownCount, count: total }) : itemCount(total);
  byId('status').replaceChildren(el('span', {}, items), ...(changed ? [el('b', {}, t('unsavedCount', { count: changed }))] : []));
  byId('save').disabled = !changed;

  showHistoryButton('undo', history.undoLabel);
  showHistoryButton('redo', history.redoLabel);
}

function showHistoryButton(name, label) {
  const button = byId(name);
  button.disabled = !label;
  button.dataset.hint = label ? t(`${name}Hint`, { change: label() }) : '';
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
  notify(t(direction === 'undo' ? 'undone' : 'redone', {
    change: done.label(), items: items.length === 1 ? items[0].view.name : itemCount(items.length),
  }));
}

// ---- Files ----

/** Runs one file action at a time, so a double click can't start two. */
async function exclusively(action) {
  if (running) return;
  running = action().catch((error) => showError(t('wentWrong'), error.message));
  await running;
  running = null;
}

/** Offers to save first. Resolves to false if the person wants to stop. `action` names the button for not saving. */
async function mayDiscard(action) {
  if (types) {
    inspector.commit();
    table.finishEditing();
  }
  if (!types?.changedCount) return true;
  const answer = await ask({
    title: t('saveChanges', { file: file.name }),
    message: t('changesLost', { count: types.changedCount }),
    buttons: [[t('save'), 'save', 'primary'], [t('cancel'), null], [t(action), 'discard', 'danger']],
  });
  if (answer === 'save') return save();
  return answer === 'discard';
}

async function open(path) {
  if (!await mayDiscard('openWithoutSaving')) return;
  const result = path ? await app.openFile(path) : await app.chooseFile();
  if (result.canceled) return;
  if (result.error) {
    await showError(t('openFailed'), describeProblem(t, result.error));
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
  table.focus({ focusVisible: false });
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
    await showError(t('saveFailed'), describeProblem(t, result.error));
    return false;
  }
  if (result.conflict) {
    const answer = await ask({
      title: t('changedOnDisk', { file: file.name }),
      message: t('changedOnDiskText'),
      buttons: [[t('saveCopy'), 'copy', 'primary'], [t('cancel'), null], [t('replaceIt'), 'overwrite', 'danger']],
    });
    return answer ? save({ [answer]: true }) : false;
  }

  file = result.file;
  types.markSaved(written);
  if (query.changedOnly) showItems();
  else showEdits();
  notify(file.backup ? t('savedWithBackup', { backup: file.backup }) : t('saved', { file: file.name }));
  return true;
}

// ---- Controls ----

byId('open').onclick = () => exclusively(open);
byId('welcome-open').onclick = () => exclusively(open);
byId('save').onclick = () => exclusively(save);
byId('save-as').onclick = () => exclusively(() => save({ copy: true }));
byId('undo').onclick = () => step('undo');
byId('redo').onclick = () => step('redo');
byId('settings').onclick = () => showSettings(settings, {
  language: async (code) => {
    await app.setLanguage(code);
    await showLanguage(code);
  },
  theme: (theme) => app.setTheme(theme),
  columns: showColumns,
});
byId('about').onclick = () => showAbout(info);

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
  return active === search || active?.matches('.cell-editor');
}

/** F6 goes from one part of the window to the next, as in other Windows programs. */
function nextArea(backward) {
  const areas = ['toolbar', 'filters', 'items', 'inspector', 'side'].map(byId);
  const here = areas.findIndex((area) => area.contains(document.activeElement));
  for (let count = 1; count <= areas.length; count++) {
    const area = areas.at((here + (backward ? -count : count)) % areas.length);
    const targets = area.id === 'side' ? '.side-foot button' : area.id === 'items' ? '.scroller' : 'button:enabled, input, select';
    const target = [...area.querySelectorAll(targets)].find((node) => node.checkVisibility());
    if (target) {
      target.focus({ focusVisible: true });
      return;
    }
  }
}

window.addEventListener('keydown', (event) => {
  if (isAsking() || isPanelOpen()) return;
  if (event.key === 'F6') {
    event.preventDefault();
    nextArea(event.shiftKey);
  }
  if (!event.ctrlKey || event.altKey) return;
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

// ---- Settings ----

const settings = { theme: 'system', columns: loadColumns() };

function showColumns() {
  table.setColumns((key) => settings.columns[key]);
}

/** Puts everything on screen into another language. The open file and the selection stay as they are. */
async function showLanguage(code) {
  await useLanguage(code);
  inspector.build();
  showColumns();
  if (!types) return;
  optionNames = ''; // Rebuilds the filters and the choices too.
  showEdits();
}

// ---- Starting, closing and updating ----

app.onOpenFile((path) => exclusively(() => open(path)));
app.onCloseRequested(async () => {
  if (isAsking()) return;
  await running; // Let a save finish first.
  exclusively(async () => {
    if (await mayDiscard('closeWithoutSaving')) app.close();
  });
});
app.onUpdateReady((version) => notify(t('updateReady', { version }), {
  label: t('restartNow'),
  run: () => exclusively(async () => {
    if (await mayDiscard('restartWithoutSaving')) app.installUpdate();
  }),
}));

const info = await app.ready();
settings.theme = info.theme;
await showLanguage(info.language);
app.show();
if (info.file) await exclusively(() => open(info.file));
