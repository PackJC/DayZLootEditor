import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { decodeFile } from '../../src/main/file-store.js';
import { describeXml, itemsOf } from '../dom.js';
import { samples, TRICKY } from '../samples.js';
import { launch, until } from './launch.js';

const items = (bytes) => itemsOf(describeXml(decodeFile(bytes).text));
const nominalOf = (item) => item.children.find((child) => child.name === 'nominal')?.children[0]?.text;

describe('saving', { concurrency: 4 }, () => {
  for (const { name, bytes } of samples) {
    test(`${name}: a copy is identical, and saving with a filter on keeps every item`, async (t) => {
      const app = await launch(t, bytes);
      const { page } = app;
      const copy = path.join(app.folder, 'copy.xml');

      await page.fill('#search', 'a');
      await app.filter('Category', 'weapons').click();
      await app.answerDialogs(copy);
      await page.click('#save-as');
      await page.waitForFunction(() => document.querySelector('#file-name').textContent === 'copy.xml');
      assert.ok((await app.read('copy.xml')).equals(bytes));

      // Now edit everything the filter shows, and save again with it still on.
      await page.click('#table .row >> nth=0');
      await page.keyboard.press('Control+a');
      await app.field('nominal').fill('77');
      await page.keyboard.press('Control+s');
      await page.waitForSelector('#toast:popover-open');
      await page.waitForSelector('body:not(.unsaved)');

      const before = items(bytes);
      const after = items(await app.read('copy.xml'));
      assert.equal(after.length, before.length);
      let edited = 0;
      after.forEach((item, index) => {
        if (nominalOf(item) === '77' && nominalOf(before[index]) !== '77') edited++;
        else assert.deepEqual(item, before[index]);
      });
      const [shown] = (await app.status()).match(/^[\d,]+/);
      assert.equal(edited, Number(shown.replaceAll(',', '')));
      assert.ok((await app.read('copy.xml.original.xml')).equals(bytes));
      assert.ok((await app.read()).equals(bytes), 'the file it was copied from is untouched');
      assert.deepEqual(app.problems, []);
    });
  }

  test('closing with unsaved changes asks first, and can save', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { electron, page } = app;
    await app.row('ManyEntries').click();
    await app.field('min').fill('4');
    const exited = new Promise((resolve) => { electron.process().once('exit', resolve); });
    const close = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());

    await close(); // The number hasn't even been confirmed with Enter yet.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForSelector('body.unsaved');
    assert.equal((await app.read()).toString(), TRICKY);

    await close();
    await page.locator('#dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await exited;
    assert.equal((await app.read()).toString(), TRICKY.replace('<min>5</min>', '<min>4</min>'));
  });

  test('closing without saving leaves the file alone', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    await app.row('ManyEntries').click();
    await app.field('min').fill('4');
    const exited = new Promise((resolve) => { app.electron.process().once('exit', resolve); });
    await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await app.page.getByRole('button', { name: 'Close without saving' }).click();
    await exited;
    assert.equal((await app.read()).toString(), TRICKY);
    assert.ok(!existsSync(`${app.file}.original.xml`));
  });

  test('warns when another program has changed the file', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { page } = app;
    await app.row('ManyEntries').click();
    await app.field('min').fill('4');
    const theirs = TRICKY.replace('<min>5</min>', '<min>9</min>');
    await writeFile(app.file, theirs);

    await page.keyboard.press('Control+s');
    await page.getByText('types.xml has changed on disk').waitFor();
    await page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await app.read()).toString(), theirs);

    await page.click('#save');
    await page.getByRole('button', { name: 'Replace it' }).click();
    await page.waitForSelector('body:not(.unsaved)');
    assert.match((await app.read()).toString(), /<min>4<\/min>/);
    assert.equal((await app.read('types.xml.original.xml')).toString(), theirs);
  });

  test('says so when saving fails, and keeps the changes', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { page } = app;
    await app.row('ManyEntries').click();
    await app.field('min').fill('4');
    await app.answerDialogs(path.join(app.folder, 'gone', 'types.xml'));
    await page.click('#save-as');
    await page.getByText('Your changes aren’t saved').waitFor();
    await page.getByRole('button', { name: 'OK' }).click();
    await page.waitForSelector('body.unsaved');
    assert.equal(await page.textContent('#file-name'), 'types.xml');
  });

  test('opens a dropped file, after asking about unsaved changes', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { page } = app;
    const other = path.join(app.folder, 'other.xml');
    await writeFile(other, '<types><type name="Dropped"/></types>');
    await app.row('ManyEntries').click();
    await app.field('min').fill('4');

    const devtools = await page.context().newCDPSession(page);
    const drag = (type) => devtools.send('Input.dispatchDragEvent', {
      type, x: 500, y: 400, data: { items: [], files: [other], dragOperationsMask: 1 },
    });
    await drag('dragEnter');
    await page.getByText('Drop to open').waitFor();
    await drag('dragOver');
    await drag('drop');
    await page.getByRole('button', { name: 'Open without saving' }).click();
    await app.row('Dropped').waitFor();
    assert.equal(await page.textContent('#file-name'), 'other.xml');
    assert.equal((await app.read()).toString(), TRICKY);
    assert.deepEqual(app.problems, []);
  });

  test('opens a file with the button, and explains when it’s the wrong kind', async (t) => {
    const app = await launch(t);
    const { page } = app;
    const other = path.join(app.folder, 'events.xml');
    await writeFile(other, '<events/>');
    await app.answerDialogs(other);
    await page.click('#welcome-open');
    await page.getByText('The main element is <events>').waitFor();
    await page.getByRole('button', { name: 'OK' }).click();

    await writeFile(app.file, TRICKY);
    await app.answerDialogs(app.file);
    await page.click('#welcome-open');
    await page.waitForSelector('.row');
    assert.equal(await app.status(), '8 items');
    await rm(other);
    await until(() => page.locator('#welcome').isHidden(), 'the welcome screen to go');
  });
});
