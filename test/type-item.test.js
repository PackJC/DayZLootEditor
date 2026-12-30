import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustNumber, changeList, cleanNumber, readItem, setCategory, setFlag, setNumber,
} from '../src/core/type-item.js';
import { TypesDocument } from '../src/core/types-document.js';

const item = (...lines) => ['<type name="X">', ...lines.map((line) => `        ${line}`), '    </type>'].join('\n');

test('an edit that changes nothing returns the same text', () => {
  const raw = item('<nominal> 5 </nominal>', '<flags crafted="0"/>', '<category name="tools"/>', '<usage name="Town"/>');
  assert.equal(setNumber(raw, 'nominal', '5'), raw);
  assert.equal(setNumber(raw, 'min', null), raw);
  assert.equal(setFlag(raw, 'crafted', '0'), raw);
  assert.equal(setCategory(raw, 'tools'), raw);
  assert.equal(changeList(raw, 'usage', { add: ['Town'], remove: ['Farm'] }), raw);
});

test('a missing number is added in DayZ’s usual order, with the same indentation', () => {
  const raw = item('<lifetime>3</lifetime>', '<flags crafted="0"/>');
  assert.equal(
    setNumber(setNumber(raw, 'nominal', '4'), 'min', '2'),
    item('<nominal>4</nominal>', '<lifetime>3</lifetime>', '<min>2</min>', '<flags crafted="0"/>'),
  );
});

test('clearing a number removes its line and nothing else', () => {
  const raw = item('<nominal>4</nominal>', '<!-- note -->', '<min>2</min> <!-- low -->', '<cost>1</cost>');
  assert.equal(setNumber(raw, 'nominal', null), item('<!-- note -->', '<min>2</min> <!-- low -->', '<cost>1</cost>'));
  assert.match(setNumber(raw, 'min', null), /<!-- low -->/);
});

test('numbers keep comments and spacing around them', () => {
  assert.equal(setNumber(item('<nominal> 4 <!-- was 9 --></nominal>'), 'nominal', '6'), item('<nominal> 6 <!-- was 9 --></nominal>'));
  assert.equal(setNumber(item('<nominal />'), 'nominal', '6'), item('<nominal>6</nominal>'));
  assert.equal(setNumber(item('<nominal></nominal>'), 'nominal', '6'), item('<nominal>6</nominal>'));
  assert.equal(setNumber(item('<nominal><![CDATA[4]]></nominal>'), 'nominal', '6'), item('<nominal><![CDATA[6]]></nominal>'));
});

test('a new usage goes after the others, past any comment on the same line', () => {
  const raw = item('<usage name="Town"/> <!-- a -->', '<value name="Tier1"/>');
  assert.equal(
    changeList(raw, 'usage', { add: ['Farm'] }),
    item('<usage name="Town"/> <!-- a -->', '<usage name="Farm"/>', '<value name="Tier1"/>'),
  );
});

test('usage groups stay groups', () => {
  const raw = item('<usage name="Town"/>', '<usage user="Town"/>');
  assert.deepEqual(readItem(raw).usage, ['Town', 'user:Town']);
  assert.equal(changeList(raw, 'usage', { remove: ['Town'] }), item('<usage user="Town"/>'));
  assert.equal(changeList(raw, 'usage', { remove: ['user:Town'] }), item('<usage name="Town"/>'));
});

test('empty items can be filled in', () => {
  const expected = item('<nominal>1</nominal>');
  assert.equal(setNumber('<type name="X"/>', 'nominal', '1'), expected);
  assert.equal(setNumber('<type name="X"></type>', 'nominal', '1'), expected);
  assert.equal(setNumber('<type name="X">\n    </type>', 'nominal', '1'), expected);
});

test('names are escaped when written and shown unescaped', () => {
  const raw = setCategory(item('<nominal>1</nominal>'), 'a "b" & <c>');
  assert.deepEqual(readItem(raw).category, ['a "b" & <c>']);
  assert.ok(raw.includes('&quot;b&quot; &amp; &lt;c>'));
});

test('only sensible numbers are accepted', () => {
  assert.equal(cleanNumber('nominal', ' 012 '), '12');
  assert.equal(cleanNumber('quantmin', '-1'), '-1');
  for (const [field, value] of [['nominal', '-1'], ['nominal', '1.5'], ['nominal', ''], ['nominal', '1e3'], ['quantmax', '101'], ['lifetime', '9999999999']]) {
    assert.equal(cleanNumber(field, value), null, `${field} ${value}`);
  }
});

test('adjusting rounds, stops at zero and skips items without the number', () => {
  const raw = item('<nominal>5</nominal>');
  assert.equal(readItem(adjustNumber(raw, 'nominal', 'multiply', 1.5)).nominal, '8');
  assert.equal(readItem(adjustNumber(raw, 'nominal', 'subtract', 9)).nominal, '0');
  assert.equal(readItem(adjustNumber(raw, 'nominal', 'add', 3)).nominal, '8');
  assert.equal(adjustNumber(raw, 'min', 'add', 3), raw);
});

test('new elements copy the quotes, spacing and line endings of the file', () => {
  const text = "<types>\r\n\t<type name='A'>\r\n\t\t<usage name='Town' />\r\n\t</type>\r\n\t<type name='B'/>\r\n</types>";
  const { items, style } = TypesDocument.parse(text);
  assert.equal(changeList(items[1].raw, 'usage', { add: ['Farm'] }, style), "<type name='B'>\r\n\t\t<usage name='Farm' />\r\n\t</type>");
});

test('broken files are refused, with the line of the problem', () => {
  const cases = [
    ['<types>\n<type name="A">\n</types>', 'xmlWrongClose', { open: '<type>', close: '</types>', line: 3, column: 1 }],
    ['<types>\n<type name="A>\n</type></types>', 'xmlNoQuote', { attribute: 'name', line: 2, column: 7 }],
    ['<types><type name="A"/>', 'xmlNeverClosed', { tag: '<types>', line: 1, column: 1 }],
    ['<spawnabletypes/>', 'xmlWrongRoot', { tag: '<spawnabletypes>', file: 'types.xml', root: '<types>', line: 1, column: 1 }],
    ['<types/><types/>', 'xmlSecondRoot', { line: 1, column: 9 }],
    ['', 'xmlNoRoot', { root: '<types>', line: 1, column: 1 }],
    ['hello', 'xmlTextOutside', { line: 1, column: 1 }],
    ['<types><!-- x </types>', 'xmlCommentOpen', { line: 1, column: 8 }],
  ];
  for (const [text, key, values] of cases) assert.throws(() => TypesDocument.parse(text), { key, values });
});
