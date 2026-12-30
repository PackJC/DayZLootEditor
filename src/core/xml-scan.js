// A small XML scanner that reports where every piece of markup starts and ends.
//
// The editor never rebuilds a file from parsed data. It keeps the original text and
// replaces only the characters an edit touches, so it needs exact positions, which
// ordinary XML parsers don't give. Anything that could change the structure of the file
// is an error. Harmless oddities (a bare "&", "--" inside a comment) are let through,
// because they are written back exactly as they were found.

/** `key` and `values` name a text in src/languages, so the message can be shown in any language. */
export class XmlError extends Error {
  constructor(key, values, text, position) {
    const { line, column } = lineAndColumn(text, position);
    super(`${key} (line ${line}, column ${column})`);
    this.name = 'XmlError';
    this.key = key;
    this.values = { ...values, line, column };
  }
}

function lineAndColumn(text, position) {
  let line = 1;
  let lineStart = 0;
  for (let i = text.indexOf('\n'); i !== -1 && i < position; i = text.indexOf('\n', i + 1)) {
    line++;
    lineStart = i + 1;
  }
  return { line, column: position - lineStart + 1 };
}

const NAME = /[A-Za-z_:\u0080-\uffff][\w:.\-\u0080-\uffff]*/y;
const SPACE = /[ \t\r\n]*/y;

function matchAt(pattern, text, position) {
  pattern.lastIndex = position;
  const match = pattern.exec(text);
  return match ? match[0] : '';
}

/**
 * Yields tokens in document order. Every token has `kind`, `start` and `end`.
 *   open   name, attributes, selfClosing
 *   close  name
 *   text, cdata, comment, instruction, doctype
 * Each attribute has `name`, `value` (still escaped), `quote`, and the positions
 * `start`, `end`, `valueStart` and `valueEnd`.
 */
export function* scan(text) {
  let position = 0;
  while (position < text.length) {
    const start = position;
    if (text[start] !== '<') {
      const next = text.indexOf('<', start);
      position = next === -1 ? text.length : next;
      yield { kind: 'text', start, end: position };
    } else if (text.startsWith('<!--', start)) {
      position = endOf(text, '-->', start + 4, start, 'xmlCommentOpen');
      yield { kind: 'comment', start, end: position };
    } else if (text.startsWith('<![CDATA[', start)) {
      position = endOf(text, ']]>', start + 9, start, 'xmlCdataOpen');
      yield { kind: 'cdata', start, end: position };
    } else if (text.startsWith('<?', start)) {
      position = endOf(text, '?>', start + 2, start, 'xmlInstructionOpen');
      yield { kind: 'instruction', start, end: position };
    } else if (text.startsWith('<!DOCTYPE', start)) {
      position = endOfDoctype(text, start);
      yield { kind: 'doctype', start, end: position };
    } else if (text[start + 1] === '/') {
      const name = matchAt(NAME, text, start + 2);
      const end = start + 2 + name.length + matchAt(SPACE, text, start + 2 + name.length).length;
      if (!name || text[end] !== '>') throw new XmlError('xmlCloseBroken', {}, text, start);
      position = end + 1;
      yield { kind: 'close', name, start, end: position };
    } else {
      const token = openTag(text, start);
      position = token.end;
      yield token;
    }
  }
}

function endOf(text, marker, from, start, key) {
  const found = text.indexOf(marker, from);
  if (found === -1) throw new XmlError(key, {}, text, start);
  return found + marker.length;
}

function endOfDoctype(text, start) {
  let depth = 0;
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const character = text[i];
    if (quote) {
      if (character === quote) quote = '';
    } else if (character === '"' || character === "'") quote = character;
    else if (character === '[') depth++;
    else if (character === ']') depth--;
    else if (character === '>' && depth <= 0) return i + 1;
  }
  throw new XmlError('xmlDoctypeOpen', {}, text, start);
}

function openTag(text, start) {
  const name = matchAt(NAME, text, start + 1);
  if (!name) throw new XmlError('xmlStrayBracket', {}, text, start);
  const attributes = [];
  let position = start + 1 + name.length;
  for (;;) {
    const space = matchAt(SPACE, text, position);
    position += space.length;
    if (text[position] === '>') {
      return { kind: 'open', name, attributes, selfClosing: false, start, end: position + 1 };
    }
    if (text.startsWith('/>', position)) {
      return { kind: 'open', name, attributes, selfClosing: true, start, end: position + 2 };
    }
    const attributeStart = position;
    const attribute = matchAt(NAME, text, position);
    if (!attribute || !space) throw new XmlError('xmlTagBroken', { tag: `<${name}>` }, text, position);
    position += attribute.length;
    position += matchAt(SPACE, text, position).length;
    if (text[position] !== '=') {
      throw new XmlError('xmlNoValue', { attribute }, text, attributeStart);
    }
    position += 1;
    position += matchAt(SPACE, text, position).length;
    const quote = text[position];
    const valueStart = position + 1;
    const valueEnd = quote === '"' || quote === "'" ? text.indexOf(quote, valueStart) : -1;
    const value = valueEnd === -1 ? '' : text.slice(valueStart, valueEnd);
    // A "<" can't appear in an attribute. If one does, a quote is missing further back.
    if (valueEnd === -1 || value.includes('<')) {
      throw new XmlError('xmlNoQuote', { attribute }, text, attributeStart);
    }
    position = valueEnd + 1;
    attributes.push({
      name: attribute, value, quote, start: attributeStart, end: position, valueStart, valueEnd,
    });
  }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decode(value) {
  if (!value.includes('&')) return value;
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (all, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

export function encodeText(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function encodeAttribute(value, quote = '"') {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/[\t\r\n]/g, (character) => `&#${character.charCodeAt(0)};`)
    .replaceAll(quote, quote === '"' ? '&quot;' : '&apos;');
}
