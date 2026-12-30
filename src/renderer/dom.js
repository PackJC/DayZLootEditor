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

export const byId = (id) => document.getElementById(id);

const numbers = new Intl.NumberFormat('en');
export const formatCount = (count) => numbers.format(count);
export const countOf = (count, noun) => `${formatCount(count)} ${noun}${count === 1 ? '' : 's'}`;

/** 5400 becomes "1 hour 30 minutes". */
export function duration(seconds) {
  const parts = [];
  let left = seconds;
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]) {
    const amount = Math.floor(left / size);
    left %= size;
    if (amount) parts.push(countOf(amount, unit));
  }
  return parts.slice(0, 2).join(' ');
}
