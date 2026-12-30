import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { decodeFile, encodeFile, FileStore } from '../src/main/file-store.js';
import { History } from '../src/core/history.js';
import { emptyQuery, runQuery, sortItems } from '../src/core/query.js';
import { TypesDocument } from '../src/core/types-document.js';
import {
  adjustNumber, changeList, FLAGS, LIST_FIELDS, NUMBER_FIELDS, setCategory, setFlag, setNumber,
} from '../src/core/type-item.js';
import { describeXml, itemsOf } from './dom.js';
import { samples } from './samples.js';

const folder = await mkdtemp(path.join(tmpdir(), 'loot-editor-'));
after(() => rm(folder, { recursive: true, force: true }));

for (const [index, { name, bytes }] of samples.entries()) {
  describe(name, () => {
    const { text, encoding } = decodeFile(bytes);
    const open = () => TypesDocument.parse(text);

    test('opening and saving without an edit writes the same bytes', async () => {
      const file = path.join(folder, `types-${index}.xml`);
      const copy = path.join(folder, `types-${index}-copy.xml`);
      await writeFile(file, bytes);
      await copyFile(file, copy);
      const store = new FileStore();
      const opened = await store.open(file);
      await store.save(TypesDocument.parse(opened.text).toString());
      await store.save(TypesDocument.parse(opened.text).toString(), copy);
      assert.ok((await readFile(file)).equals(bytes));
      assert.ok((await readFile(copy)).equals(bytes));
    });

    test('finds every item and every value that an ordinary XML parser finds', () => {
      const expected = itemsOf(describeXml(text));
      const { items } = open();
      assert.equal(items.length, expected.length);
      for (const [i, { view }] of items.entries()) {
        const { attributes, children } = expected[i];
        const named = (tag) => children.filter((child) => child.name === tag);
        assert.equal(view.name, attributes.name);
        for (const field of NUMBER_FIELDS) {
          assert.equal(view[field], named(field)[0]?.children[0]?.text ?? null, `${view.name} ${field}`);
        }
        for (const field of ['category', ...LIST_FIELDS]) {
          const keys = named(field).map((child) => child.attributes.name ?? `user:${child.attributes.user}`);
          assert.deepEqual(view[field], [...new Set(keys)], `${view.name} ${field}`);
        }
        for (const flag of FLAGS) {
          assert.equal(view.flags[flag], named('flags')[0]?.attributes[flag] ?? null, `${view.name} ${flag}`);
        }
      }
    });

    test('saving with a filter, a search and a sort active keeps every item', () => {
      const document = open();
      const history = new History(document);
      const query = { ...emptyQuery(), text: 'a', category: new Set(['weapons']) };
      const visible = sortItems(runQuery(document, query).matches, { column: 'nominal', descending: true });
      assert.ok(visible.length > 0 && visible.length < document.items.length, 'the filter hides some items');
      assert.ok(encodeFile(document.toString(), encoding).equals(bytes));

      history.apply('Edit', visible, (raw) => setNumber(raw, 'nominal', '77', document.style));
      const before = itemsOf(describeXml(text));
      const saved = itemsOf(describeXml(document.toString()));
      assert.equal(saved.length, before.length);
      const edited = new Set(visible.map((item) => item.index));
      saved.forEach((item, i) => {
        if (edited.has(i)) assert.equal(item.children.find((child) => child.name === 'nominal').children[0].text, '77');
        else assert.deepEqual(item, before[i]);
      });
    });

    test('random edits change exactly what they should, and undo restores the file', () => {
      const document = open();
      const history = new History(document);
      const random = generator(index + 1);
      const pick = (list) => list[Math.floor(random() * list.length)];
      const expected = describeXml(text);
      const expectedItems = itemsOf(expected);

      for (let step = 0; step < 400; step++) {
        const item = pick(document.items);
        const edit = randomEdit(random, pick, item.view);
        history.apply('Edit', [item], (raw) => edit.apply(raw, document.style));
        edit.expect(expectedItems[item.index]);
      }
      const actual = describeXml(document.toString());
      itemsOf(actual).forEach((item, i) => assert.deepEqual(unordered(item), unordered(expectedItems[i])));
      // Outside the items, nothing at all may change.
      const outside = (nodes) => nodes.map((node) => (node.name === 'types'
        ? { ...node, children: node.children.filter((child) => child.name !== 'type') } : node));
      assert.deepEqual(outside(actual), outside(expected));

      const edited = document.toString();
      while (history.undo());
      assert.equal(document.changedCount, 0);
      assert.ok(encodeFile(document.toString(), encoding).equals(bytes));
      while (history.redo());
      assert.equal(document.toString(), edited);
    });
  });
}

/** Element order between different kinds of element is the inserter's choice, so ignore it. */
function unordered(item) {
  const children = item.children.map((child) => JSON.stringify(child)).sort();
  return { ...item, children };
}

/** An edit, and the same change made independently to the expected description. */
function randomEdit(random, pick, view) {
  const element = (name, attributes, text) => ({ name, attributes, children: text === undefined ? [] : [{ text }] });
  const drop = (item, test) => { item.children = item.children.filter((child) => !test(child)); };
  const kind = pick(['number', 'clear', 'multiply', 'flag', 'category', 'list']);
  if (kind === 'number') {
    const field = pick(NUMBER_FIELDS);
    const value = String(Math.floor(random() * 100));
    return {
      apply: (raw, style) => setNumber(raw, field, value, style),
      expect(item) {
        const existing = item.children.filter((child) => child.name === field);
        for (const child of existing) child.children = [{ text: value }];
        if (!existing.length) item.children.push(element(field, {}, value));
      },
    };
  }
  if (kind === 'clear') {
    const field = pick(NUMBER_FIELDS);
    return {
      apply: (raw) => setNumber(raw, field, null),
      expect: (item) => drop(item, (child) => child.name === field),
    };
  }
  if (kind === 'multiply') {
    return {
      apply: (raw) => adjustNumber(raw, 'lifetime', 'multiply', 1.5),
      expect(item) {
        for (const child of item.children) {
          if (child.name === 'lifetime') {
            child.children = [{ text: String(Math.min(2147483647, Math.round(child.children[0].text * 1.5))) }];
          }
        }
      },
    };
  }
  if (kind === 'flag') {
    const flag = pick(FLAGS);
    const value = pick(['0', '1']);
    return {
      apply: (raw, style) => setFlag(raw, flag, value, style),
      expect(item) {
        const flags = item.children.find((child) => child.name === 'flags');
        if (flags) flags.attributes[flag] = value;
        else item.children.push(element('flags', { [flag]: value }));
      },
    };
  }
  if (kind === 'category') {
    const value = pick([null, 'weapons', 'R&D "new" <x>']);
    return {
      apply: (raw, style) => setCategory(raw, value, style),
      expect(item) {
        const existing = item.children.find((child) => child.name === 'category');
        if (value === null) drop(item, (child) => child.name === 'category');
        else if (existing) existing.attributes.name = value;
        else item.children.push(element('category', { name: value }));
      },
    };
  }
  const field = pick(LIST_FIELDS);
  const add = [pick(['Coast', 'Prison', 'user:MyGroup'])];
  const remove = view[field].length && random() < 0.5 ? [pick(view[field])] : [];
  const matches = (child, key) => child.name === field
    && (key.startsWith('user:') ? child.attributes.user === key.slice(5) : child.attributes.name === key);
  return {
    apply: (raw, style) => changeList(raw, field, { add, remove }, style),
    expect(item) {
      const [key] = add;
      if (!remove.includes(key) && !item.children.some((child) => matches(child, key))) {
        item.children.push(element(field, key.startsWith('user:') ? { user: key.slice(5) } : { name: key }));
      }
      for (const gone of remove) drop(item, (child) => matches(child, gone));
    },
  };
}

/** Repeatable random numbers, so a failure can be reproduced. */
function generator(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
