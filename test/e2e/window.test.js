import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TRICKY } from '../samples.js';
import { launch, until } from './launch.js';

describe('the window', { concurrency: 4 }, () => {
  test('text from the file is never treated as HTML, and the page can’t reach Node.js', async (t) => {
    const attack = '&lt;img src=x onerror=&quot;window.hacked=1&quot;>';
    const app = await launch(t, Buffer.from(`<types><type name="${attack}"><category name="${attack}"/><usage name="${attack}"/></type></types>`));
    const { page, electron } = app;
    await page.click('.row >> nth=0');
    const result = await page.evaluate(() => {
      let refused = false;
      try {
        document.createElement('div').innerHTML = '<b>x</b>';
      } catch {
        refused = true;
      }
      return {
        refused,
        name: document.querySelector('.item-name').textContent,
        images: document.querySelectorAll('img:not([src="icon.svg"])').length,
        hacked: window.hacked,
        node: [typeof require, typeof process, typeof module],
        bridge: Object.keys(window.app).sort(),
      };
    });
    assert.equal(result.name, '<img src=x onerror="window.hacked=1">');
    assert.equal(result.images, 0);
    assert.equal(result.hacked, undefined);
    assert.equal(result.refused, true, 'innerHTML is blocked');
    assert.deepEqual(result.node, ['undefined', 'undefined', 'undefined']);
    assert.ok(!result.bridge.includes('ipcRenderer'));

    const preferences = await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    assert.equal(preferences.contextIsolation, true);
    assert.equal(preferences.nodeIntegration, false);
    assert.equal(preferences.sandbox, true);
  });

  test('nothing is loaded from the internet', async (t) => {
    const { page } = await launch(t, Buffer.from(TRICKY));
    const requested = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.reload();
    await page.waitForSelector('.row');
    assert.ok(requested.length > 8, requested.join());
    assert.deepEqual(requested.filter((url) => !url.startsWith('app://editor/')), []);
  });

  test('the page can’t read files or leave the app', async (t) => {
    const { page } = await launch(t, Buffer.from(TRICKY));
    const status = (url) => page.evaluate((address) => fetch(address).then((response) => response.status, () => 'blocked'), url);
    assert.equal(await status('app://editor/main/main.js'), 'blocked');
    assert.equal(await status('https://example.com/'), 'blocked');
    await page.evaluate(() => { window.location.href = 'https://example.com/'; });
    await page.waitForTimeout(200);
    assert.equal(page.url(), 'app://editor/renderer/index.html');
  });

  test('remembers the theme and the columns', async (t) => {
    const { page, electron } = await launch(t, Buffer.from(TRICKY));
    const isDark = () => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    await page.click('#view');
    await page.getByText('Dark', { exact: true }).click();
    await until(isDark, 'the dark theme');
    await page.locator('#view-menu').getByText('Cost').click();
    await page.getByRole('columnheader', { name: 'Cost' }).waitFor();
    await page.getByText('Light', { exact: true }).click();
    await until(async () => !await isDark(), 'the light theme');
    await page.getByText('Dark', { exact: true }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Open types.xml' }).or(page.locator('.row').first()).waitFor();
    assert.equal(await electron.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'dark');
    await page.getByRole('columnheader', { name: 'Cost' }).waitFor({ state: 'attached' });
  });

  test('twenty thousand items stay quick', async (t) => {
    const item = (index) => `<type name="Item_${index}"><nominal>${index % 90}</nominal><min>1</min><category name="tools"/><usage name="Town"/></type>`;
    const app = await launch(t, Buffer.from(`<types>\n${Array.from({ length: 20000 }, (unused, index) => item(index)).join('\n')}\n</types>`));
    const { page } = app;
    assert.ok(await page.locator('.row').count() < 80, 'only the visible rows exist');
    // Generous limits, so a slow computer passes but a return to drawing every row doesn't.
    const time = await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      const measure = async (action) => {
        const start = performance.now();
        action();
        await frame();
        return performance.now() - start;
      };
      const search = document.querySelector('#search');
      const scroller = document.querySelector('.scroller');
      const result = {
        search: await measure(() => { search.value = 'item_19'; search.dispatchEvent(new Event('input')); }),
        clear: await measure(() => { search.value = ''; search.dispatchEvent(new Event('input')); }),
      };
      const frames = [];
      for (let index = 0; index < 60; index++) frames.push(await measure(() => { scroller.scrollTop += 900; }));
      result.scroll = Math.max(...frames);
      return result;
    });
    t.diagnostic(`search ${time.search.toFixed()} ms, clear ${time.clear.toFixed()} ms, slowest scroll step ${time.scroll.toFixed()} ms`);
    assert.ok(time.search < 400 && time.clear < 400 && time.scroll < 200, JSON.stringify(time));
  });
});
