import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeProblem, LANGUAGES, loadTexts, pickLanguage } from '../src/languages/index.js';

const texts = Object.fromEntries(await Promise.all(Object.keys(LANGUAGES).map(async (code) => [code, (await import(`../src/languages/${code}.js`)).default])));
const formsOf = (entry) => (typeof entry === 'string' ? [entry] : Object.values(entry));
const namesIn = (entry) => [...new Set(formsOf(entry).join(' ').match(/\{\w+\}/g))].sort();

for (const code of Object.keys(LANGUAGES)) {
  test(`${LANGUAGES[code]} has every text, with the same blanks to fill in`, () => {
    assert.deepEqual(Object.keys(texts[code]), Object.keys(texts.en));
    for (const [key, english] of Object.entries(texts.en)) {
      const entry = texts[code][key];
      assert.ok(formsOf(entry).every((text) => text.trim()), `${key} is empty`);
      assert.deepEqual(namesIn(entry), namesIn(english), key);
      assert.equal(typeof entry, typeof english, key);
      if (typeof entry === 'object') assert.ok(entry.other, `${key} needs the form "other"`);
    }
  });
}

test('picks the first language of Windows that the editor has', () => {
  assert.equal(pickLanguage(['de-AT', 'en-US']), 'de');
  assert.equal(pickLanguage(['nl-NL', 'zh-Hant-TW', 'fr']), 'zh');
  assert.equal(pickLanguage(['nl-NL']), 'en');
  assert.equal(pickLanguage([]), 'en');
});

test('counts use the right plural form', async () => {
  const t = await loadTexts('ru');
  assert.deepEqual([1, 3, 5, 21, 1530].map((count) => t('itemCount', { count })), ['1 предмет', '3 предмета', '5 предметов', '21 предмет', '1\u00a0530 предметов']);
  const arabic = await loadTexts('ar');
  assert.equal(arabic('itemCount', { count: 2 }), 'عنصران');
  assert.equal(arabic('itemCount', { count: 1530 }), '1,530 عنصرًا');
});

test('problems with a file become a sentence', async () => {
  const t = await loadTexts('en');
  assert.equal(
    describeProblem(t, { key: 'xmlWrongRoot', values: { tag: '<events>', file: 'types.xml', root: '<types>', line: 2, column: 1 } }),
    'The main element is <events>, and a types.xml file starts with <types> (line 2, column 1).',
  );
  assert.equal(
    describeProblem(t, { key: 'cantSave', values: { file: 'types.xml', reason: 'reasonOther', details: 'EIO' } }),
    'Couldn’t save types.xml. Windows reported: EIO',
  );
});
