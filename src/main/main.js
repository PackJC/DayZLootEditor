import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen, session, shell, systemPreferences,
} from 'electron';
import electronUpdater from 'electron-updater';
import { isLanguage, loadTexts, pickLanguage } from '../languages/index.js';
import { FileError, FileStore } from './file-store.js';
import { ORIGIN, registerScheme, servePages, START_PAGE } from './page-protocol.js';
import { loadSettings, saveSettings } from './settings.js';

const PRELOAD = fileURLToPath(new URL('../preload.cjs', import.meta.url));
const XML_FILES = [{ name: 'XML', extensions: ['xml'] }];
const THEMES = ['system', 'light', 'dark'];
const TITLE_BAR_HEIGHT = 40;
const COPYRIGHT = 'Smoky Mountain Software © 2022-2026';

/** The only pages the interface can ask to open in the browser. */
const LINKS = {
  guide: 'https://dayz.fandom.com/wiki/Central_Loot_Economy',
  source: 'https://github.com/PackJC/DayZLootEditor',
  company: 'https://www.smokymountainsoftware.com',
};

const store = new FileStore();
let settings = {};
let language = 'en';
let t = null; // Gives texts in that language.
let window = null;
let pageReady = false;
let mayClose = false;

if (app.requestSingleInstanceLock()) {
  registerScheme();
  app.on('second-instance', (event, args, folder) => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
    const file = fileArgument(args);
    if (file) window.webContents.send('open-file', path.resolve(folder, file));
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start);
} else {
  app.quit();
}

async function start() {
  settings = loadSettings();
  await useLanguage(isLanguage(settings.language) ? settings.language : pickLanguage(app.getPreferredSystemLanguages()));
  nativeTheme.themeSource = THEMES.includes(settings.theme) ? settings.theme : 'system';
  servePages();
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  setMenu();
  createWindow();
  checkForUpdates();
}

async function useLanguage(code) {
  t = await loadTexts(code);
  language = code;
}

function createWindow() {
  window = new BrowserWindow({
    ...windowBounds(),
    minWidth: 480,
    minHeight: 400,
    show: false,
    title: 'DayZ Loot Editor',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181b' : '#ffffff',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (settings.maximized) window.maximize();

  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.on('context-menu', (event, { isEditable, selectionText }) => {
    if (isEditable) Menu.buildFromTemplate(['cut', 'copy', 'paste'].map((role) => ({ role, label: t(role) }))).popup({ window });
    else if (selectionText) Menu.buildFromTemplate([{ role: 'copy', label: t('copy') }]).popup({ window });
  });

  const recolor = () => window?.setTitleBarOverlay(titleBarColors());
  nativeTheme.on('updated', recolor);

  // The page decides whether it's safe to close, because only it knows about unsaved work.
  window.on('close', (event) => {
    if (mayClose || !pageReady) {
      rememberWindow();
      return;
    }
    event.preventDefault();
    webContents.send('close-requested');
  });
  window.on('closed', () => {
    nativeTheme.off('updated', recolor);
    window = null;
  });

  // If the page has died, there is nothing left to ask.
  webContents.on('render-process-gone', () => { pageReady = false; });
  window.on('unresponsive', async () => {
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      message: t('notResponding'),
      detail: t('notRespondingText'),
      buttons: [t('wait'), t('close')],
      cancelId: 0,
    });
    if (response === 1) window?.destroy();
  });

  // The page asks to be shown once its texts are in place. If it can't, show whatever there is.
  setTimeout(() => window?.show(), 4000);
  window.loadURL(START_PAGE);
}

function titleBarColors() {
  const ink = nativeTheme.shouldUseDarkColors ? '#f1f2f4' : '#14161a';
  return {
    color: '#00000000',
    symbolColor: nativeTheme.inForcedColorsMode ? systemPreferences.getColor('window-text').slice(0, 7) : ink,
    height: TITLE_BAR_HEIGHT,
  };
}

/** The last size and position, unless that screen is no longer connected. */
function windowBounds() {
  const { bounds } = settings;
  const usable = bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isInteger)
    && screen.getAllDisplays().some(({ workArea }) => bounds.x < workArea.x + workArea.width - 100
      && bounds.x + bounds.width > workArea.x + 100
      && bounds.y >= workArea.y - 10 && bounds.y < workArea.y + workArea.height - 100);
  if (usable) return bounds;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1440, width), height: Math.min(900, height) };
}

function rememberWindow() {
  settings = { ...settings, bounds: window.getNormalBounds(), maximized: window.isMaximized() };
  saveSettings(settings);
}

/** There's no menu bar. This only provides the zoom shortcuts, and the developer tools. */
function setMenu() {
  const developer = app.isPackaged ? [] : [{ role: 'toggleDevTools' }, { role: 'reload' }];
  Menu.setApplicationMenu(Menu.buildFromTemplate([{
    label: 'View',
    submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'Ctrl+=', visible: false },
      { role: 'zoomOut' }, ...developer,
    ],
  }]));
}

function fileArgument(args) {
  return args.slice(1).find((argument) => /\.xml$/i.test(argument) && !argument.startsWith('-')) ?? null;
}

// ---- Requests from the page ----

/** Answers a request, but only from the app's own page. Expected problems become answers. */
function handle(channel, action) {
  ipcMain.handle(channel, async (event, ...values) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Unknown sender');
    try {
      return await action(...values);
    } catch (error) {
      if (error instanceof FileError) return { error: { key: error.key, values: error.values } };
      throw error;
    }
  });
}

handle('ready', () => {
  pageReady = true;
  return {
    version: app.getVersion(), copyright: COPYRIGHT, electron: process.versions.electron,
    theme: nativeTheme.themeSource, language, file: fileArgument(process.argv),
  };
});

handle('show', () => window?.show());

handle('open', async (filePath) => {
  if (typeof filePath === 'string') return { file: await store.open(path.resolve(filePath)) };
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: t('openTypes', { file: 'types.xml' }), properties: ['openFile'], filters: XML_FILES,
  });
  return canceled ? { canceled } : { file: await store.open(filePaths[0]) };
});

handle('save', async (text, { overwrite = false } = {}) => {
  if (!overwrite && await store.changedOnDisk()) return { conflict: true };
  return { file: await store.save(String(text)) };
});

handle('save-as', async (text) => {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: t('saveCopy'), defaultPath: store.path ?? 'types.xml', filters: XML_FILES,
  });
  return canceled ? { canceled } : { file: await store.save(String(text), filePath) };
});

handle('set-theme', (theme) => {
  if (!THEMES.includes(theme)) return;
  nativeTheme.themeSource = theme;
  settings = { ...settings, theme };
  saveSettings(settings);
});

handle('set-language', async (code) => {
  if (!isLanguage(code)) return;
  await useLanguage(code);
  settings = { ...settings, language: code };
  saveSettings(settings);
});

handle('open-link', (name) => (Object.hasOwn(LINKS, name) ? shell.openExternal(LINKS[name]) : undefined));

handle('close', () => {
  mayClose = true;
  window?.close();
});

handle('install-update', () => {
  mayClose = true;
  rememberWindow();
  electronUpdater.autoUpdater.quitAndInstall();
});

handle('check-for-updates', async () => {
  try {
    const { isUpdateAvailable, updateInfo } = await electronUpdater.autoUpdater.checkForUpdates();
    return isUpdateAvailable ? { state: 'updateFound', version: updateInfo.version } : { state: 'upToDate' };
  } catch (error) {
    return { state: error.code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' ? 'upToDate' : 'updateFailed' };
  }
});

// ---- Updates ----

/** Downloads a newer release in the background. It's installed when the app closes. */
function checkForUpdates() {
  const { autoUpdater } = electronUpdater;
  autoUpdater.on('update-downloaded', ({ version }) => window?.webContents.send('update-ready', version));
  autoUpdater.on('error', (error) => console.warn('Update check failed:', error.message));
  if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); // Already reported by the "error" event.
}
