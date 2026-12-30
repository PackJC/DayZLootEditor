import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyQuery, filterOptions, NONE, runQuery, sortItems } from '../src/core/query.js';
import { setNumber } from '../src/core/type-item.js';
import { TypesDocument } from '../src/core/types-document.js';
import { TRICKY } from './samples.js';

const document = TypesDocument.parse(TRICKY);
const names = (items) => items.map((item) => item.view.name);
const find = (query) => names(runQuery(document, { ...emptyQuery(), ...query }).matches);

test('search matches every word, in names and in usages', () => {
  assert.deepEqual(find({ text: 'many ENTRIES' }), ['ManyEntries']);
  assert.deepEqual(find({ text: 'police tier4' }), ['ManyEntries']);
  assert.deepEqual(find({ text: 'police nothing' }), []);
});

test('options in one filter widen the results, and different filters narrow them', () => {
  assert.deepEqual(find({ category: new Set(['weapons', 'tools']) }), ['ManyEntries', 'A & B "quoted" é']);
  assert.deepEqual(find({ category: new Set(['weapons', 'tools']), usage: new Set(['Town']) }), ['ManyEntries']);
  assert.equal(find({ category: new Set([NONE]) }).length, document.items.length - 2);
});

test('counts ignore the filter they belong to', () => {
  const { counts } = runQuery(document, { ...emptyQuery(), category: new Set(['weapons']) });
  assert.equal(counts.category.get('tools'), 1);
  assert.equal(counts.usage.get('Town'), 1);
  assert.equal(counts.usage.get(NONE), undefined);
});

test('options list every group once', () => {
  assert.deepEqual(filterOptions(document).usage, ['Farm', 'Military', 'Police', 'Town', 'user:TownVillage', 'Village']);
});

test('sorting is numeric, and items without a value stay last both ways', () => {
  const ascending = sortItems(document.items, { column: 'nominal' }).map((item) => item.view.nominal);
  assert.deepEqual(ascending, ['1', '1', '2', '7', '10', null, null, null]);
  const descending = sortItems(document.items, { column: 'nominal', descending: true }).map((item) => item.view.nominal);
  assert.deepEqual(descending, ['10', '7', '2', '1', '1', null, null, null]);
  assert.deepEqual(sortItems(document.items, {}), document.items);
});

test('the unsaved filter follows edits and saves', () => {
  const [first] = document.items;
  const original = first.raw;
  document.setRaw(first, setNumber(first.raw, 'nominal', '99'));
  assert.deepEqual(find({ changedOnly: true }), ['ManyEntries']);
  document.setRaw(first, original);
  assert.deepEqual(find({ changedOnly: true }), []);
});
