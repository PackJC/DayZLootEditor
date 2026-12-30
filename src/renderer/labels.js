// The words the interface uses for each field, and what each field does.

import { isGroup, labelOf } from '../core/type-item.js';
import { NONE } from '../core/query.js';

export const FIELDS = {
  name: { label: 'Name' },
  category: { label: 'Category', none: 'No category' },
  nominal: { label: 'Nominal', hint: 'How many of this item the server aims to keep in the world.' },
  min: { label: 'Min', hint: 'When fewer than this are left, the server starts spawning more.' },
  lifetime: { label: 'Lifetime', hint: 'Seconds before an untouched item disappears.', seconds: true },
  restock: { label: 'Restock', hint: 'Seconds the server waits before it spawns more.', seconds: true },
  cost: { label: 'Cost', hint: 'Spawn priority compared with other items. Almost always 100.' },
  quantmin: { label: 'Quantity min', short: 'Qty min', hint: 'Least the item can be filled when it spawns, in percent. Use -1 for items that aren’t filled.' },
  quantmax: { label: 'Quantity max', short: 'Qty max', hint: 'Most the item can be filled when it spawns, in percent. Use -1 for items that aren’t filled.' },
  usage: { label: 'Usage', none: 'No usage', hint: 'The kinds of place where the item spawns.' },
  value: { label: 'Value', none: 'No value', hint: 'The map tiers where the item spawns.' },
  tag: { label: 'Tag', none: 'No tag', hint: 'Where in a building the item is placed.' },
  count_in_cargo: { label: 'Cargo', detail: 'Inside vehicles, bags and clothes' },
  count_in_hoarder: { label: 'Hoarder', detail: 'Inside tents, barrels and other storage' },
  count_in_map: { label: 'Map', detail: 'Lying in the world' },
  count_in_player: { label: 'Player', detail: 'Carried by players' },
  crafted: { label: 'Crafted', detail: 'Only made by players, never spawned' },
  deloot: { label: 'Dynamic event', short: 'Event', detail: 'Only spawned by events such as helicopter crashes' },
};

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
  if (key === NONE) return FIELDS[field].none;
  return isGroup(key) ? `${labelOf(key)} (group)` : key;
}
