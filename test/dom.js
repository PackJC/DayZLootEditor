// A second opinion. This reads XML with an unrelated parser, so a mistake in the editor's
// own scanner can't hide itself.

import { DOMParser } from '@xmldom/xmldom';

export function parseXml(text) {
  const problems = [];
  const document = new DOMParser({ onError: (level, message) => problems.push(message) })
    .parseFromString(text.replace(/^\ufeff/, ''), 'text/xml');
  if (problems.length) throw new Error(problems[0]);
  return document;
}

/** Describes an element and everything in it, ignoring only the layout. */
export function describe(node) {
  if (node.nodeType === 8) return { comment: node.data };
  if (node.nodeType === 3 || node.nodeType === 4) return node.data.trim() ? { text: node.data.trim() } : null;
  if (node.nodeType !== 1) return null;
  return {
    name: node.nodeName,
    attributes: Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value])),
    children: [...node.childNodes].map(describe).filter(Boolean),
  };
}

export const describeXml = (text) => [...parseXml(text).childNodes].map(describe).filter(Boolean);
export const itemsOf = (description) => description.find((node) => node.name === 'types')
  .children.filter((node) => node.name === 'type');
