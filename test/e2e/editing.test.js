import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { EXAMPLE, TRICKY } from '../samples.js';
import { launch } from './launch.js';

const example = readFileSync(EXAMPLE);

describe('editing', { concurrency: 4 }, () => {
  test('edits many items at once, then undoes and redoes it', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    const nominal = (name) => app.row(name).locator('.cell').nth(2).textContent();

    await app.row('AK101').click();
    await app.row('AK74').click({ modifiers: ['Shift'] });
    assert.equal(await page.textContent('.item-name'), '4 items');
    assert.equal(await app.field('nominal').getAttribute('placeholder'), 'Mixed');
    assert.equal(await page.isDisabled('#save'), true);

    // AK101 has a nominal of 2, AK74 has 10, and the two in between have 0.
    await page.fill('.adjust input', '1.5');
    await page.click('.adjust button[type="submit"]');
    assert.deepEqual([await nominal('AK101'), await nominal('AK101_Black'), await nominal('AK74')], ['3', '0', '15']);
    assert.equal(await app.status(), '1,530 items\n2 unsaved');
    assert.equal(await page.isDisabled('#save'), false);

    await page.locator('#inspector').getByRole('checkbox', { name: 'Police' }).click();
    assert.equal(await app.status(), '1,530 items\n4 unsaved');
    assert.match(await app.row('AK101').innerText(), /Military, Police/);

    await page.keyboard.press('Control+z');
    assert.equal(await app.status(), '1,530 items\n2 unsaved');
    await page.click('#undo');
    assert.equal(await app.status(), '1,530 items');
    assert.equal(await nominal('AK74'), '10');
    assert.equal(await page.isDisabled('#save'), true);
    assert.equal(await page.isDisabled('#undo'), true);

    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await nominal('AK74'), '15');
    assert.match(await app.row('AK101').innerText(), /Military, Police/);
    assert.deepEqual(app.problems, []);
  });

  test('a number that’s still being typed goes to the item it was typed for', async (t) => {
    const app = await launch(t, example);
    await app.row('AK101').click();
    await app.field('nominal').fill('42');
    await app.row('AK74').click();
    assert.equal(await app.row('AK101').locator('.cell').nth(2).textContent(), '42');
    assert.equal(await app.row('AK74').locator('.cell').nth(2).textContent(), '10');
    assert.equal(await app.field('nominal').inputValue(), '10');
  });

  test('refuses numbers that make no sense, and Escape brings the old one back', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await app.row('AK101').click();
    await app.field('nominal').fill('lots');
    await page.keyboard.press('Enter');
    await page.getByText('Use a whole number, 0 or higher.').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await app.field('nominal').inputValue(), '2');
    assert.equal(await app.status(), '1,530 items');
  });

  test('edits in the table with the mouse and the keyboard', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    const cell = (name, column) => app.row(name).locator('.cell').nth(column).textContent();
    await app.row('AK101').locator('.cell').nth(3).dblclick();
    await page.locator('.cell-editor').fill('7');
    await page.keyboard.press('ArrowDown'); // Same column, next item.
    await page.locator('.cell-editor').fill('8');
    await page.keyboard.press('Tab'); // Next number of the same item.
    await page.locator('.cell-editor').fill('9');
    await page.keyboard.press('Enter');
    assert.deepEqual([await cell('AK101', 3), await cell('AK101_Black', 3), await cell('AK101_Black', 4)], ['7', '8', '9']);

    await page.keyboard.press('ArrowUp');
    assert.equal(await page.textContent('.item-name'), 'AK101');
    await page.keyboard.press('End');
    assert.equal(await page.textContent('.item-name'), await page.locator('.row[aria-rowindex="1531"] .cell').first().textContent());
    await page.keyboard.press('Control+a');
    assert.equal(await page.textContent('.item-name'), '1,530 items');
    await page.keyboard.press('Escape');
    await page.getByText('Select an item to edit it').waitFor();
  });

  test('category, flags and missing numbers', async (t) => {
    const app = await launch(t, Buffer.from(TRICKY));
    const { page } = app;
    await app.row('OnlyLifetime').click();
    assert.equal(await app.field('nominal').getAttribute('placeholder'), 'Not set');
    await app.field('nominal').fill('6');
    await page.keyboard.press('Enter');
    await app.field('crafted').click();
    await page.locator('#category').selectOption({ label: 'tools' });
    await page.keyboard.press('Control+s');
    await page.waitForSelector('body:not(.unsaved)');
    const saved = (await app.read()).toString();
    const expected = TRICKY.replace(
      /(<type name="OnlyLifetime">\n)(.*\n)(.*)crafted="0"(.*\n)/,
      '$1        <nominal>6</nominal>\n$2$3crafted="1"$4        <category name="tools"/>\n',
    );
    assert.equal(saved, expected);

    // Clearing the box takes the number out of the file again.
    await app.field('nominal').fill('');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+s');
    await page.waitForSelector('body:not(.unsaved)');
    assert.equal((await app.read()).toString(), expected.replace('        <nominal>6</nominal>\n', ''));
  });

  test('searches, filters and sorts', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await page.keyboard.press('Control+f');
    await page.keyboard.type('ak74 military');
    const found = await app.names();
    assert.ok(found.includes('AK74_Hndgrd') && !found.includes('AK74_Black'), found.join());
    assert.equal(await app.status(), `${found.length} of 1,530 items`);
    await page.fill('#search', '');

    await app.filter('Category', 'weapons').click();
    assert.equal(await app.status(), '203 of 1,530 items');
    await app.filter('Value', 'Tier4').click();
    const count = await app.filter('Value', 'Tier4').locator('.count').textContent();
    assert.equal(await app.status(), `${count} of 1,530 items`);

    const values = () => page.locator('.row').evaluateAll((rows) => rows
      .sort((a, b) => a.ariaRowIndex - b.ariaRowIndex).map((row) => Number(row.children[2].textContent)));
    await page.getByRole('button', { name: 'Nominal', exact: true }).click();
    const ascending = await values();
    assert.deepEqual(ascending, ascending.toSorted((a, b) => a - b));
    await page.getByRole('button', { name: 'Nominal', exact: true }).click();
    const descending = await values();
    assert.deepEqual(descending, descending.toSorted((a, b) => b - a));
    assert.ok(descending[0] > ascending[0]);

    await page.getByRole('button', { name: 'Clear all' }).click();
    assert.equal(await app.status(), '1,530 items');

    await page.fill('#search', 'nothing has this name');
    await page.getByRole('button', { name: 'Clear search and filters' }).click();
    assert.equal(await app.status(), '1,530 items');
  });

  test('items hidden by a new filter are deselected, so they can’t be edited by accident', async (t) => {
    const app = await launch(t, example);
    const { page } = app;
    await page.click('.row >> nth=0');
    await page.keyboard.press('Control+a');
    await page.fill('#search', 'ak101');
    assert.equal(await page.textContent('.item-name'), '4 items'); // Three rifles and their magazine.
    await app.field('nominal').fill('5');
    await page.keyboard.press('Enter');
    await page.fill('#search', '');
    assert.equal(await app.status(), '1,530 items\n4 unsaved');
  });
});
