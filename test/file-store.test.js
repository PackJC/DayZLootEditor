import assert from 'node:assert/strict';
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { FileStore } from '../src/main/file-store.js';

const xml = (nominal) => `<types><type name="A"><nominal>${nominal}</nominal></type></types>`;
let folder;
let file;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'loot-editor-'));
  file = path.join(folder, 'types.xml');
  await writeFile(file, xml(1));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const read = (name) => readFile(path.join(folder, name), 'utf8');

async function opened() {
  const store = new FileStore();
  await store.open(file);
  return store;
}

test('the first save keeps the original, and later saves leave it alone', async () => {
  const store = await opened();
  assert.equal((await store.save(xml(2))).backup, 'types.xml.original.xml');
  assert.equal((await store.save(xml(3))).backup, null);
  assert.equal(await read('types.xml'), xml(3));
  assert.equal(await read('types.xml.original.xml'), xml(1));
  assert.deepEqual(await readdir(folder), ['types.xml', 'types.xml.original.xml']);
});

test('in a later session the file is backed up again, beside the original', async () => {
  await (await opened()).save(xml(2));
  await writeFile(file, xml(50)); // for example, a new file from a DayZ update
  assert.equal((await (await opened()).save(xml(51))).backup, 'types.xml.previous.xml');
  assert.equal(await read('types.xml.original.xml'), xml(1));
  assert.equal(await read('types.xml.previous.xml'), xml(50));
});

test('saving over a different existing file backs that one up too', async () => {
  const other = path.join(folder, 'other.xml');
  await writeFile(other, 'something else');
  const store = await opened();
  assert.equal((await store.save(xml(2), other)).backup, 'other.xml.original.xml');
  assert.equal(await read('other.xml.original.xml'), 'something else');
  assert.equal(await read('types.xml'), xml(1));
  assert.equal(store.path, other);
});

test('saving without a change writes nothing and makes no backup', async () => {
  assert.equal((await (await opened()).save(xml(1))).backup, null);
  assert.deepEqual(await readdir(folder), ['types.xml']);
});

test('notices when another program changes or removes the file', async () => {
  const store = await opened();
  assert.equal(await store.changedOnDisk(), false);
  await writeFile(file, xml(9));
  assert.equal(await store.changedOnDisk(), true);
  await store.save(xml(2));
  assert.equal(await store.changedOnDisk(), false);
  await rm(file);
  assert.equal(await store.changedOnDisk(), true);
});

test('a read-only file is left alone, with a clear message', async () => {
  const store = await opened();
  await chmod(file, 0o444);
  await assert.rejects(store.save(xml(2)), ({ key, values }) => key === 'cantSave' && values.file === 'types.xml' && values.reason === 'reasonReadOnly');
  await chmod(file, 0o666);
  assert.equal(await read('types.xml'), xml(1));
  assert.deepEqual(await readdir(folder), ['types.xml']);
});

test('broken output is never written', async () => {
  const store = await opened();
  await assert.rejects(store.save('<types><type></types>'), { key: 'badOutput' });
  await assert.rejects(store.save(''), { key: 'badOutput' });
  assert.equal(await read('types.xml'), xml(1));
});

test('files that aren’t types.xml are refused', async () => {
  await writeFile(file, '<events/>');
  await assert.rejects(new FileStore().open(file), { key: 'xmlWrongRoot' });
  await assert.rejects(new FileStore().open(path.join(folder, 'gone.xml')), ({ key, values }) => key === 'cantOpen' && values.reason === 'reasonGone');
});

test('older encodings survive', async () => {
  const names = [Buffer.from('<types><!-- caf\xe9 --></types>', 'latin1'), Buffer.from('\ufeff<types><!-- café --></types>', 'utf16le')];
  for (const bytes of names) {
    await writeFile(file, bytes);
    const store = new FileStore();
    const { text } = await store.open(file);
    assert.ok(text.includes('café'));
    await store.save(text.replace('café', 'bar'));
    await store.save(text);
    assert.ok((await readFile(file)).equals(bytes));
  }
});
