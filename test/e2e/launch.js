// Starts the real app with its own temporary profile and files.

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';

const PROJECT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Opens the app on a file with the given bytes, or on the welcome screen without them.
 * The test's `after` hook closes the app and deletes the folder.
 */
export async function launch(t, bytes, { size, language = 'en' } = {}) {
  const folder = await mkdtemp(path.join(tmpdir(), 'loot-editor-app-'));
  const file = path.join(folder, 'types.xml');
  if (bytes) await writeFile(file, bytes);
  const profile = path.join(folder, 'profile');
  await mkdir(profile);
  // Not the language of the computer the tests run on.
  await writeFile(path.join(profile, 'settings.json'), JSON.stringify({ language }));
  const electron = await _electron.launch({
    cwd: PROJECT,
    colorScheme: null, // Otherwise Playwright always reports a light theme.
    args: [
      '.', `--user-data-dir=${profile}`,
      // Windows pauses drawing in covered windows, which is right for people but not for tests.
      '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
      ...(bytes ? [file] : []),
    ],
  });
  const page = await electron.firstWindow();
  page.setDefaultTimeout(8000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  t.after(async () => {
    await electron.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await electron.close().catch(() => {});
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  if (size) await electron.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height), size);
  await page.waitForSelector(bytes ? '.row' : '#welcome');

  return {
    electron, page, folder, file, problems,
    read: (name = 'types.xml') => readFile(path.join(folder, name)),
    /** What the next Open or Save dialog will answer, since tests can't click on those. */
    answerDialogs: (filePath) => electron.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] });
      dialog.showSaveDialog = async () => ({ canceled: !chosen, filePath: chosen ?? '' });
    }, filePath),
    row: (name) => page.locator('.row').filter({ has: page.getByText(name, { exact: true }) }),
    field: (name) => page.locator(`#inspector [data-field="${name}"]`),
    filter: (group, name) => page.locator('details').filter({ has: page.getByRole('heading', { name: group, exact: true }) })
      .locator('.filter').filter({ has: page.getByText(name, { exact: true }) }),
    status: () => page.locator('#status').innerText(),
    names: () => page.locator('.row').evaluateAll((rows) => rows
      .sort((a, b) => a.ariaRowIndex - b.ariaRowIndex).map((row) => row.querySelector('.cell').textContent)),
  };
}

/** Waits until `check()` is truthy, for things that happen outside the page. */
export async function until(check, what) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await check()) return;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  throw new Error(`Timed out waiting for ${what}`);
}
