// What this program is, who makes it, and whether there's a newer one.

import { showPanel } from './dialogs.js';
import { el } from './dom.js';
import { t } from './language.js';

const { app } = window;
const COMPANY = 'Smoky Mountain Software';
const link = (label, name) => el('button', { class: 'link', type: 'button', role: 'link', onclick: () => app.openLink(name) }, label);

export function showAbout({ version, copyright, electron }) {
  const result = el('p', { role: 'status' });
  const update = el('button', {
    class: 'link', type: 'button',
    onclick: async () => {
      result.textContent = t('checking');
      const found = await app.checkForUpdates();
      result.textContent = t(found.state, found);
    },
  }, t('checkUpdates'));

  showPanel(el(
    'div',
    { class: 'about' },
    el(
      'header',
      {},
      el('img', { src: 'icon.svg', alt: '' }),
      el('div', {}, el('h2', { id: 'panel-title', 'aria-label': t('aboutTitle', { app: 'DayZ Loot Editor' }) }, 'DayZ Loot Editor'), el('p', {}, t('version', { version }))),
    ),
    el('p', {}, t('description')),
    el(
      'section',
      { class: 'company' },
      el(
        'picture',
        {},
        el('source', { srcset: 'smoky-mountain-software-dark.png', media: '(prefers-color-scheme: dark)' }),
        el('img', { src: 'smoky-mountain-software.png', alt: '' }),
      ),
      el('div', {}, el('h3', {}, COMPANY), el('p', {}, t('tagline')), link('smokymountainsoftware.com', 'company')),
    ),
    el(
      'dl',
      {},
      el('dt', {}, t('license')), el('dd', {}, t('licenseText')),
      el('dt', {}, t('builtWith')), el('dd', {}, el('bdi', {}, `Electron ${electron}, electron-updater`)),
      el('dt', {}, t('copyright')), el('dd', {}, el('bdi', {}, copyright)),
    ),
    el('nav', { 'aria-label': t('about') }, link(t('openGitHub'), 'source'), link(t('guide'), 'guide'), update),
    result,
  ));
}
