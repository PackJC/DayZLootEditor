// Using the editor with the keyboard, large text, a screen reader's view, and other languages.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { LANGUAGES } from '../../src/languages/index.js';
import { EXAMPLE, TRICKY } from '../samples.js';
import { launch } from './launch.js';

const example = readFileSync(EXAMPLE);

describe('access', { concurrency: 4 }, () => {
  test('separate items can be picked with the keyboard or the checkboxes', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await app.row('AK101').click();
    await page.keyboard.press('Control+ArrowDown');
    await page.keyboard.press('Control+ArrowDown');
    await page.keyboard.press('Space');
    assert.equal(await page.textContent('.item-name'), '2 items');
    assert.deepEqual(await page.locator('.row[aria-selected="true"]').count(), 2);

    await app.row('AK74').locator('.tick').click();
    assert.equal(await page.textContent('.item-name'), '3 items');
    await app.row('AK101').locator('.tick').click();
    assert.equal(await page.textContent('.item-name'), '2 items');

    const all = page.getByRole('checkbox', { name: 'Select everything shown' });
    assert.equal(await all.evaluate((node) => node.indeterminate), true);
    await all.click();
    assert.equal(await page.textContent('.item-name'), '1,530 items');
    await all.click();
    await page.getByText('Select an item to edit it').waitFor();
  });

  test('F6 goes around the window, and what has the focus is always marked', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await app.row('AK101').click();
    const area = () => page.evaluate(() => document.activeElement.closest('#toolbar, #filters, #items, #inspector, #side').id);
    const seen = [];
    for (let index = 0; index < 5; index++) {
      await page.keyboard.press('F6');
      seen.push(await area());
      assert.ok(await page.evaluate(() => document.activeElement.matches(':focus-visible')), seen.at(-1));
    }
    assert.deepEqual(seen, ['inspector', 'side', 'toolbar', 'filters', 'items']);
    await page.keyboard.press('Shift+F6');
    assert.equal(await area(), 'filters');
  });

  test('explanations appear for the keyboard too, and Escape hides them', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await app.row('AK101').click();
    await page.keyboard.press('F6');
    await page.keyboard.press('Tab');
    await page.locator('#hint:popover-open').getByText('How many of this item the server aims to keep').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#hint:popover-open').count(), 0);
  });

  test('changing the language keeps the file, the edits and the selection', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { page } = app;
    await app.row('ManyEntries').click();
    await app.field('nominal').fill('12');
    await page.click('#settings');
    for (const language of [...Object.keys(LANGUAGES).slice(1), 'en', 'de']) {
      await page.selectOption('#language', language);
      await page.waitForFunction((code) => document.documentElement.lang === code && document.activeElement.id === 'language', language);
      assert.equal(await page.evaluate(() => document.documentElement.dir), language === 'ar' ? 'rtl' : 'ltr');
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.textContent('#save'), 'Speichern');
    assert.equal(await page.textContent('.item-name'), 'ManyEntries');
    assert.equal(await app.field('nominal').inputValue(), '12');
    assert.equal(await app.status(), '8 Gegenstände\n1 ungespeichert');
    await page.keyboard.press('Control+s');
    await page.waitForSelector('body:not(.unsaved)');
    assert.equal((await app.read()).toString(), TRICKY.replace('<nominal>10</nominal>', '<nominal>12</nominal>'));
    assert.deepEqual(app.problems, []);
  });

  test('large text and small windows lose nothing', async (t) => {
    const app = await launch(t, example, { size: [1280, 800] });
    const { page, electron } = app;
    await app.row('AK101').click();
    for (const zoom of [1.25, 1.5, 2, 4]) {
      await electron.evaluate(({ BrowserWindow }, factor) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor), zoom);
      await page.waitForFunction((width) => window.innerWidth <= width + 2, 1280 / zoom);
      const sideways = await page.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth);
      assert.ok(sideways <= 0, `scrolls sideways by ${sideways} pixels at ${zoom * 100}%`);
      for (const id of ['open', 'save-as', 'search', 'settings', 'about', 'nominal', 'crafted']) {
        const target = id === 'crafted' ? app.field(id) : page.locator(`#${id}`);
        await target.scrollIntoViewIfNeeded();
        assert.ok(await target.isVisible(), `${id} at ${zoom * 100}%`);
      }
    }
  });

  test('the About page names the maker and the version', async (t) => {
    const { page } = await launch(t);
    await page.click('#about');
    const about = page.locator('#panel');
    await about.getByRole('heading', { name: 'Smoky Mountain Software' }).waitFor();
    await about.getByRole('link', { name: 'smokymountainsoftware.com' }).waitFor();
    await about.getByText(/^Version \d+\.\d+\.\d+$/).waitFor();
    assert.ok(await about.locator('.company img').evaluate((image) => image.complete && image.naturalWidth > 0), 'the logo loads');
    await page.keyboard.press('Escape');
    assert.equal(await about.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'about');
  });
});
