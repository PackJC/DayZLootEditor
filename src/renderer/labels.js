// What the interface calls each field, and the names DayZ itself uses.

import { FLAGS, isGroup, labelOf } from '../core/type-item.js';
import { NONE } from '../core/query.js';
import { t } from './language.js';

const SHORT = ['quantmin', 'quantmax', 'deloot'];
const WITHOUT_HINT = ['name', 'category'];
const NO = { category: 'noCategory', usage: 'noUsage', value: 'noValue', tag: 'noTag' };

export const inSeconds = (field) => field === 'lifetime' || field === 'restock';
export const labelFor = (field) => t(field);
export const shortLabelFor = (field) => t(SHORT.includes(field) ? `${field}Short` : field);

/** What the field does, and what it's called in the file if that isn't its label. */
export function hintFor(field) {
  if (WITHOUT_HINT.includes(field)) return '';
  const hint = t(`${field}Hint`);
  return FLAGS.includes(field) || field === labelFor(field).toLowerCase() ? hint : `${hint} (${field})`;
}

/** DayZ's own names, offered even when the open file doesn't use them yet. */
export const KNOWN = {
  category: ['books', 'clothes', 'containers', 'explosives', 'food', 'lootdispatch', 'tools', 'vehiclesparts', 'weapons'],
  usage: [
    'Coast', 'ContaminatedArea', 'Farm', 'Firefighter', 'Historical', 'Hunting', 'Industrial', 'Lunapark', 'Medic',
    'Military', 'Office', 'Police', 'Prison', 'School', 'SeasonalEvent', 'Town', 'Village',
  ],
  value: ['Tier1', 'Tier2', 'Tier3', 'Tier4', 'Unique'],
  tag: ['floor', 'ground', 'shelves'],
};

export function optionLabel(field, key) {
  if (key === NONE) return t(NO[field]);
  return isGroup(key) ? t('group', { name: labelOf(key) }) : key;
}
