// Small helpers for building the page. Text always goes in as text, never as HTML.

const SVG = 'http://www.w3.org/2000/svg';

/** el('button', { class: 'x', onclick }, 'Save') creates an element. */
export function el(tag, properties = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else if (name in node && !name.startsWith('aria')) node[name] = value;
    else if (value !== null && value !== undefined) node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

/** A checkbox with its label. `row.input` is the checkbox itself. */
export function check(label, { note = null, ...properties } = {}) {
  const input = el('input', { type: 'checkbox', ...properties });
  const row = el('label', { class: 'check' }, input, el('span', {}, label, note));
  row.input = input;
  return row;
}

export const byId = (id) => document.getElementById(id);
