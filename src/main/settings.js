// The app's own preferences: the theme, the language, and where the window was.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

const file = () => path.join(app.getPath('userData'), 'settings.json');

export function loadSettings() {
  try {
    const settings = JSON.parse(readFileSync(file(), 'utf8'));
    return settings && typeof settings === 'object' ? settings : {};
  } catch {
    return {}; // First run, or a damaged file. The defaults are fine either way.
  }
}

export function saveSettings(settings) {
  try {
    writeFileSync(file(), JSON.stringify(settings, null, 2));
  } catch (error) {
    console.warn('Could not save the settings:', error.message);
  }
}
