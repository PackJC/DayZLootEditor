// A types.xml file, held as its original text cut into items and the gaps between them.
// Putting the pieces back together gives the file, so an item nobody edited is written
// back character for character, along with every comment and blank line around it.

import { scan, XmlError } from './xml-scan.js';
import { readItem, DEFAULT_STYLE } from './type-item.js';

export class TypesDocument {
  #gaps;
  #changed = new Set();

  constructor(gaps, rawItems, style) {
    this.#gaps = gaps;
    this.style = style;
    this.items = rawItems.map((raw, index) => ({ index, raw, savedRaw: raw, view: readItem(raw) }));
  }

  static parse(text) {
    const gaps = [];
    const items = [];
    const stack = [];
    let gapStart = 0;
    let itemStart = 0;
    let rootSeen = false;

    const finishItem = (end) => {
      gaps.push(text.slice(gapStart, itemStart));
      items.push(text.slice(itemStart, end));
      gapStart = end;
    };

    for (const token of scan(text)) {
      if (token.kind === 'open') {
        if (stack.length === 0) {
          if (rootSeen) throw new XmlError('xmlSecondRoot', {}, text, token.start);
          if (token.name !== 'types') {
            throw new XmlError('xmlWrongRoot', { tag: `<${token.name}>`, file: 'types.xml', root: '<types>' }, text, token.start);
          }
          rootSeen = true;
        }
        const isItem = stack.length === 1 && token.name === 'type';
        if (isItem) itemStart = token.start;
        if (!token.selfClosing) stack.push(token);
        else if (isItem) finishItem(token.end);
      } else if (token.kind === 'close') {
        const open = stack.pop();
        if (!open) throw new XmlError('xmlStrayClose', { tag: `</${token.name}>` }, text, token.start);
        if (open.name !== token.name) {
          throw new XmlError('xmlWrongClose', { open: `<${open.name}>`, close: `</${token.name}>` }, text, token.start);
        }
        if (stack.length === 1 && token.name === 'type') finishItem(token.end);
      } else if ((token.kind === 'text' || token.kind === 'cdata') && stack.length === 0
          && text.slice(token.start, token.end).trim()) {
        throw new XmlError('xmlTextOutside', {}, text, token.start);
      }
    }
    if (stack.length) throw new XmlError('xmlNeverClosed', { tag: `<${stack.at(-1).name}>` }, text, stack.at(-1).start);
    if (!rootSeen) throw new XmlError('xmlNoRoot', { root: '<types>' }, text, 0);
    gaps.push(text.slice(gapStart));
    return new TypesDocument(gaps, items, detectStyle(text, gaps, items));
  }

  toString() {
    return this.items.map((item, index) => this.#gaps[index] + item.raw).join('') + this.#gaps.at(-1);
  }

  setRaw(item, raw) {
    if (item.raw === raw) return;
    item.raw = raw;
    item.view = readItem(raw);
    this.#track(item);
  }

  isChanged(item) {
    return this.#changed.has(item);
  }

  get changedCount() {
    return this.#changed.size;
  }

  /** Remembers what is being written, so edits made while saving still count as unsaved. */
  snapshot() {
    return this.items.map((item) => item.raw);
  }

  markSaved(snapshot = this.snapshot()) {
    this.items.forEach((item, index) => {
      item.savedRaw = snapshot[index];
      this.#track(item);
    });
  }

  #track(item) {
    if (item.raw === item.savedRaw) this.#changed.delete(item);
    else this.#changed.add(item);
  }
}

/** New elements should look like the ones already in the file. */
function detectStyle(text, gaps, items) {
  const style = { ...DEFAULT_STYLE };
  if (text.split('\r\n').length > text.split('\n').length / 2) style.newline = '\r\n';
  const sample = items.find((raw) => /\n[ \t]*</.test(raw));
  if (sample) {
    style.childIndent = /\n([ \t]*)</.exec(sample)[1];
    style.itemIndent = /\n([ \t]*)$/.exec(gaps[items.indexOf(sample)])?.[1] ?? style.itemIndent;
  }
  const tag = items.join('\n').match(/<(?:usage|category|value|tag)\s+\w+\s*=\s*(["'])[^"'<>]*\1(\s*\/>)/);
  if (tag) [, style.quote, style.slash] = tag;
  return style;
}
