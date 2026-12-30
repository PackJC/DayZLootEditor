import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen, session, shell,
} from 'electron';
import electronUpdater from 'electron-updater';
import { FileError, FileStore } from './file-store.js';
import { ORIGIN, registerScheme, servePages, START_PAGE } from './page-protocol.js';
import { loadSettings, saveSettings } from './settings.js';

const PRELOAD = fileURLToPath(new URL('../preload.cjs', import.meta.url));
const XML_FILES = [{ name: 'XML', extensions: ['xml'] }];
const THEMES = ['system', 'light', 'dark'];
const TITLE_BAR_HEIGHT = 60;

/** The only pages the interface can ask to open in the browser. */
const LINKS = {
  guide: 'https://dayz.fandom.com/wiki/Central_Loot_Economy',
  readme: 'https://github.com/PackJC/DayZLootEditor#readme',
  source: 'https://github.com/PackJC/DayZLootEditor',
};

const store = new FileStore();
let settings = {};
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

function start() {
  settings = loadSettings();
  nativeTheme.themeSource = THEMES.includes(settings.theme) ? settings.theme : 'system';
  servePages();
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  setMenu();
  createWindow();
  checkForUpdates();
}

function createWindow() {
  window = new BrowserWindow({
    ...windowBounds(),
    minWidth: 1080,
    minHeight: 560,
    show: false,
    title: 'DayZ Loot Editor',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12130e' : '#cfc9b5',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (settings.maximized) window.maximize();

  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.on('context-menu', (event, { isEditable, selectionText }) => {
    if (isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }]).popup({ window });
    else if (selectionText) Menu.buildFromTemplate([{ role: 'copy' }]).popup({ window });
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
      message: 'The editor isn’t responding.',
      detail: 'If you close it now, unsaved changes are lost.',
      buttons: ['Wait', 'Close'],
      cancelId: 0,
    });
    if (response === 1) window?.destroy();
  });

  window.once('ready-to-show', () => window.show());
  window.loadURL(START_PAGE);
}

function titleBarColors() {
  return {
    color: '#00000000',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#ece7d7' : '#22231a',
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
  return { width: Math.min(1400, width), height: Math.min(880, height) };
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

/** Answers a request, but only from the app's own page. Expected errors become messages. */
function handle(channel, action) {
  ipcMain.handle(channel, async (event, ...values) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Unknown sender');
    try {
      return await action(...values);
    } catch (error) {
      if (error instanceof FileError) return { error: error.message };
      throw error;
    }
  });
}

handle('ready', () => {
  pageReady = true;
  return { version: app.getVersion(), theme: nativeTheme.themeSource, file: fileArgument(process.argv) };
});

handle('open', async (filePath) => {
  if (typeof filePath === 'string') return { file: await store.open(path.resolve(filePath)) };
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Open types.xml', properties: ['openFile'], filters: XML_FILES,
  });
  return canceled ? { canceled } : { file: await store.open(filePaths[0]) };
});

handle('save', async (text, { overwrite = false } = {}) => {
  if (!overwrite && await store.changedOnDisk()) return { conflict: true };
  return { file: await store.save(String(text)) };
});

handle('save-as', async (text) => {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Save a copy', defaultPath: store.path ?? 'types.xml', filters: XML_FILES,
  });
  return canceled ? { canceled } : { file: await store.save(String(text), filePath) };
});

handle('set-theme', (theme) => {
  if (!THEMES.includes(theme)) return;
  nativeTheme.themeSource = theme;
  settings = { ...settings, theme };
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

// ---- Updates ----

/** Downloads a newer release in the background. It's installed when the app closes. */
function checkForUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = electronUpdater;
  autoUpdater.on('update-downloaded', ({ version }) => window?.webContents.send('update-ready', version));
  autoUpdater.on('error', (error) => console.warn('Update check failed:', error.message));
  autoUpdater.checkForUpdates().catch(() => {}); // Already reported by the "error" event.
}
