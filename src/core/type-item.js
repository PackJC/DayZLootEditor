// Reading and editing one <type> element, always as text in and text out.
//
// Every edit returns the original text with the smallest possible change, or the very
// same text when there is nothing to change. Attributes, elements and comments the editor
// doesn't know about are never touched.

import { scan, decode, encodeText, encodeAttribute } from './xml-scan.js';

export const NUMBER_FIELDS = ['nominal', 'lifetime', 'restock', 'min', 'quantmin', 'quantmax', 'cost'];
export const LIST_FIELDS = ['usage', 'value', 'tag'];
export const FLAGS = [
  'count_in_cargo', 'count_in_hoarder', 'count_in_map', 'count_in_player', 'crafted', 'deloot',
];

/** The order DayZ's own files use. New elements are slotted in accordingly. */
const ORDER = [...NUMBER_FIELDS, 'flags', 'category', 'tag', 'usage', 'value'];

/** Used when an item has nothing of its own to copy the layout from. */
export const DEFAULT_STYLE = {
  newline: '\n', itemIndent: '    ', childIndent: '        ', slash: '/>', quote: '"',
};

// -1 means "not used" for the two quantities. The other fields can't be negative.
const SMALLEST = { quantmin: -1, quantmax: -1 };
const LARGEST = { quantmin: 100, quantmax: 100 };
const LARGEST_NUMBER = 2147483647;

export function numberLimits(field) {
  return { smallest: SMALLEST[field] ?? 0, largest: LARGEST[field] ?? LARGEST_NUMBER };
}

/** Returns the tidied number as text, or null if `value` isn't allowed in `field`. */
export function cleanNumber(field, value) {
  const text = String(value).trim();
  if (!/^[+-]?\d{1,10}$/.test(text)) return null;
  const number = Number(text);
  const { smallest, largest } = numberLimits(field);
  return number >= smallest && number <= largest ? String(number) : null;
}

// Usages and values can name a single zone (<usage name="Town"/>) or a group the server
// owner has defined (<usage user="TownVillage"/>). Groups get a prefix so that the two
// can't be mixed up.
const GROUP = 'user:';
const keyOf = (element) => {
  const name = attributeOf(element, 'name');
  if (name) return decode(name.value);
  const user = attributeOf(element, 'user');
  return user?.value ? GROUP + decode(user.value) : '';
};
export const isGroup = (key) => key.startsWith(GROUP);
export const labelOf = (key) => (isGroup(key) ? key.slice(GROUP.length) : key);

const attributeOf = (element, name) => element.attributes.find((attribute) => attribute.name === name);

/** Finds the direct children of the <type> element and where they are in the text. */
function parse(raw) {
  const item = { open: null, closeStart: -1, children: [] };
  const stack = [];
  for (const token of scan(raw)) {
    const child = stack.length === 1 ? stack[0] : null;
    if (token.kind === 'open') {
      if (!item.open) {
        item.open = token;
      } else {
        const element = { ...token, innerStart: token.end, innerEnd: token.end, runs: [] };
        if (stack.length === 0) item.children.push(element);
        if (!token.selfClosing) stack.push(element);
      }
    } else if (token.kind === 'close') {
      const element = stack.pop();
      if (element) {
        element.innerEnd = token.start;
        element.end = token.end;
      } else {
        item.closeStart = token.start;
      }
    } else if (child && token.kind === 'text') {
      child.runs.push({ start: token.start, end: token.end });
    } else if (child && token.kind === 'cdata') {
      child.runs.push({ start: token.start + 9, end: token.end - 3, cdata: true });
    }
  }
  return item;
}

function textOf(raw, element) {
  return element.runs
    .map((run) => (run.cdata ? raw.slice(run.start, run.end) : decode(raw.slice(run.start, run.end))))
    .join('')
    .trim();
}

/** Everything the interface shows about an item. Missing values are null. */
export function readItem(raw) {
  const { open, children } = parse(raw);
  const view = { name: decode(attributeOf(open, 'name')?.value ?? ''), flags: {}, category: [], usage: [], value: [], tag: [] };
  for (const field of NUMBER_FIELDS) {
    const element = children.find((child) => child.name === field);
    view[field] = element ? textOf(raw, element) || null : null;
  }
  const flags = children.find((child) => child.name === 'flags');
  for (const flag of FLAGS) view.flags[flag] = (flags && attributeOf(flags, flag)?.value) ?? null;
  for (const child of children) {
    if (child.name === 'category' || LIST_FIELDS.includes(child.name)) {
      const key = keyOf(child);
      if (key && !view[child.name].includes(key)) view[child.name].push(key);
    }
  }
  return view;
}

/** Sets a number, adding the element if it's missing. `null` removes it. */
export function setNumber(raw, field, value, style = DEFAULT_STYLE) {
  const elements = parse(raw).children.filter((child) => child.name === field);
  if (value === null) return splice(raw, elements.map((element) => removal(raw, element)));
  const text = encodeText(value);
  if (!elements.length) return insert(raw, field, `<${field}>${text}</${field}>`, style);

  const changes = [];
  for (const element of elements) {
    if (textOf(raw, element) === value) continue;
    const runs = element.runs.filter((run) => raw.slice(run.start, run.end).trim());
    if (runs.length) {
      runs.forEach((run, index) => {
        const current = raw.slice(run.start, run.end);
        const start = run.start + current.length - current.trimStart().length;
        changes.push({ start, end: start + current.trim().length, text: index ? '' : text });
      });
    } else if (element.selfClosing) {
      const start = element.start + raw.slice(element.start, element.end - 2).trimEnd().length;
      changes.push({ start, end: element.end, text: `>${text}</${field}>` });
    } else {
      const end = raw.slice(element.innerStart, element.innerEnd).trim() ? element.innerStart : element.innerEnd;
      changes.push({ start: element.innerStart, end, text });
    }
  }
  return splice(raw, changes);
}

/** Adds to, subtracts from or multiplies a number. Items without the number are left alone. */
export function adjustNumber(raw, field, operation, amount) {
  const current = cleanNumber(field, readItem(raw)[field] ?? '');
  if (current === null || Number(current) < 0) return raw;
  const { smallest, largest } = numberLimits(field);
  const result = {
    add: Number(current) + amount,
    subtract: Number(current) - amount,
    multiply: Number(current) * amount,
  }[operation];
  return setNumber(raw, field, String(Math.min(largest, Math.max(smallest, 0, Math.round(result)))));
}

export function setFlag(raw, flag, value, style = DEFAULT_STYLE) {
  const elements = parse(raw).children.filter((child) => child.name === 'flags');
  const text = encodeAttribute(value);
  if (!elements.length) {
    const { quote, slash } = style;
    return insert(raw, 'flags', `<flags ${flag}=${quote}${text}${quote}${slash}`, style);
  }
  return splice(raw, elements.map((element) => {
    const attribute = attributeOf(element, flag);
    if (attribute) return { start: attribute.valueStart, end: attribute.valueEnd, text };
    const last = element.attributes.at(-1);
    const position = last ? last.end : element.start + 1 + element.name.length;
    const quote = last?.quote ?? style.quote;
    return { start: position, end: position, text: ` ${flag}=${quote}${text}${quote}` };
  }));
}

/** An item has one category, so setting it replaces whatever is there. `null` removes it. */
export function setCategory(raw, name, style = DEFAULT_STYLE) {
  const [first, ...others] = parse(raw).children.filter((child) => child.name === 'category');
  if (name === null) return first ? splice(raw, [first, ...others].map((element) => removal(raw, element))) : raw;
  if (!first) return insert(raw, 'category', tagFor('category', name, style), style);
  const attribute = attributeOf(first, 'name');
  const position = first.start + 1 + first.name.length;
  const { quote } = attribute ?? style;
  return splice(raw, [
    attribute
      ? { start: attribute.valueStart, end: attribute.valueEnd, text: encodeAttribute(name, quote) }
      : { start: position, end: position, text: ` name=${quote}${encodeAttribute(name, quote)}${quote}` },
    ...others.map((element) => removal(raw, element)),
  ]);
}

/** Adds and removes usages, values or tags. Entries that aren't mentioned stay as they are. */
export function changeList(raw, field, { add = [], remove = [] }, style = DEFAULT_STYLE) {
  const elements = parse(raw).children.filter((child) => child.name === field);
  const unwanted = elements.filter((element) => remove.includes(keyOf(element)));
  const present = new Set(elements.map(keyOf));
  // Adding first means a new entry copies the layout of its siblings even if they all go.
  let result = raw;
  const missing = add.filter((key) => key && !present.has(key) && !remove.includes(key));
  for (const key of new Set(missing)) result = insert(result, field, tagFor(field, key, style), style);
  if (!unwanted.length) return result;
  const leftovers = parse(result).children
    .filter((child) => child.name === field && remove.includes(keyOf(child)));
  return splice(result, leftovers.map((element) => removal(result, element)));
}

function tagFor(name, key, { quote, slash }) {
  return `<${name} ${isGroup(key) ? 'user' : 'name'}=${quote}${encodeAttribute(labelOf(key), quote)}${quote}${slash}`;
}

/** Applies non-overlapping replacements to the text. */
function splice(raw, changes) {
  let result = '';
  let position = 0;
  for (const { start, end, text = '' } of changes.toSorted((a, b) => a.start - b.start)) {
    result += raw.slice(position, start) + text;
    position = end;
  }
  return result + raw.slice(position);
}

/** The range to cut to remove an element, including its line if nothing else is on it. */
function removal(raw, element) {
  const newline = raw.lastIndexOf('\n', element.start);
  const alone = newline !== -1 && !raw.slice(newline, element.start).trim();
  const rest = /[ \t]*(?=\r?\n)/y;
  rest.lastIndex = element.end;
  const trailing = rest.exec(raw);
  if (!alone || !trailing) return { start: element.start, end: element.end };
  return { start: raw[newline - 1] === '\r' ? newline - 1 : newline, end: element.end + trailing[0].length };
}

/** The line break and indentation (or whatever else) in front of an element. */
function leadOf(raw, element) {
  const before = /(?:\r?\n)?[ \t]*$/.exec(raw.slice(0, element.start));
  return before[0];
}

function insert(raw, name, markup, style) {
  const item = parse(raw);
  const { children } = item;
  const firstLine = style.newline + style.childIndent + markup;
  if (item.open.selfClosing) {
    const open = raw.slice(0, item.open.end - 2).trimEnd();
    return `${open}>${firstLine}${style.newline}${style.itemIndent}</type>`;
  }
  if (!children.length) {
    const hasLineBreak = raw.slice(item.open.end, item.closeStart).includes('\n');
    const text = hasLineBreak ? firstLine : firstLine + style.newline + style.itemIndent;
    return splice(raw, [{ start: item.open.end, end: item.open.end, text }]);
  }
  const rank = ORDER.indexOf(name);
  const previous = children.findLast((child) => child.name === name)
    ?? children.findLast((child) => ORDER.includes(child.name) && ORDER.indexOf(child.name) < rank);
  if (!previous) {
    const { start } = children[0];
    return splice(raw, [{ start, end: start, text: markup + leadOf(raw, children[0]) }]);
  }
  // A comment at the end of the line belongs to the element in front of it.
  const comment = /(?:[ \t]*<!--(?:(?!-->)[^\r\n])*-->)+(?=[ \t]*\r?\n)/y;
  comment.lastIndex = previous.end;
  const position = previous.end + (comment.exec(raw)?.[0].length ?? 0);
  return splice(raw, [{ start: position, end: position, text: leadOf(raw, previous) + markup }]);
}
