// Searching, filtering and sorting. Nothing here changes the document.

import { NUMBER_FIELDS, FLAGS, labelOf } from './type-item.js';

export const FILTER_FIELDS = ['category', 'usage', 'value', 'tag'];

/** Stands for "has none", for example items without a category. */
export const NONE = '';

export function emptyQuery() {
  return { text: '', changedOnly: false, category: new Set(), usage: new Set(), value: new Set(), tag: new Set() };
}

export function isFiltering(query) {
  return Boolean(query.text.trim()) || query.changedOnly || FILTER_FIELDS.some((field) => query[field].size);
}

const searchText = new WeakMap();

function searchable(view) {
  let text = searchText.get(view);
  if (text === undefined) {
    const lists = FILTER_FIELDS.flatMap((field) => view[field].map(labelOf));
    text = [view.name, ...lists].join('\n').toLowerCase();
    searchText.set(view, text);
  }
  return text;
}

/**
 * Finds the matching items, and counts how many there would be for each filter option.
 * The counts for a group ignore that group's own selection, so they show what you would
 * get by picking another option in it.
 */
export function runQuery(document, query) {
  const words = query.text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = [];
  const counts = Object.fromEntries(FILTER_FIELDS.map((field) => [field, new Map()]));

  for (const item of document.items) {
    const { view } = item;
    if (query.changedOnly && !document.isChanged(item)) continue;
    if (words.length) {
      const text = searchable(view);
      if (!words.every((word) => text.includes(word))) continue;
    }
    const failed = FILTER_FIELDS.filter((field) => !passes(view[field], query[field]));
    if (failed.length > 1) continue;
    for (const field of failed.length ? failed : FILTER_FIELDS) {
      const keys = view[field].length ? view[field] : [NONE];
      for (const key of keys) counts[field].set(key, (counts[field].get(key) ?? 0) + 1);
    }
    if (!failed.length) matches.push(item);
  }
  return { matches, counts };
}

function passes(keys, wanted) {
  if (!wanted.size) return true;
  return keys.length ? keys.some((key) => wanted.has(key)) : wanted.has(NONE);
}

/** Every option in the file for each filter, in alphabetical order. */
export function filterOptions(document) {
  return Object.fromEntries(FILTER_FIELDS.map((field) => {
    const keys = new Set(document.items.flatMap((item) => item.view[field]));
    return [field, [...keys].sort((a, b) => collator.compare(labelOf(a), labelOf(b)))];
  }));
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function sortKey(view, column) {
  if (NUMBER_FIELDS.includes(column)) {
    return view[column] === null || Number.isNaN(Number(view[column])) ? null : Number(view[column]);
  }
  if (FLAGS.includes(column)) return view.flags[column] === null ? null : Number(view.flags[column]);
  if (column === 'name') return view.name;
  return view[column].map(labelOf).join(', ') || null;
}

/** Sorts a copy. Items without a value always go last. No column means file order. */
export function sortItems(items, { column, descending }) {
  if (!column) return [...items];
  const direction = descending ? -1 : 1;
  return items
    .map((item) => ({ item, key: sortKey(item.view, column) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) return (a.key === null) - (b.key === null) || a.item.index - b.item.index;
      const order = typeof a.key === 'number' ? a.key - b.key : collator.compare(a.key, b.key);
      return order * direction || a.item.index - b.item.index;
    })
    .map(({ item }) => item);
}
