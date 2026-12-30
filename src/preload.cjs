// The only bridge between the page and the rest of the app. The page gets these functions
// and nothing else: no Node.js, no Electron and no direct access to files.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (listener) => ipcRenderer.on(channel, (event, value) => listener(value));

contextBridge.exposeInMainWorld('app', {
  ready: () => ipcRenderer.invoke('ready'),
  show: () => ipcRenderer.invoke('show'),
  chooseFile: () => ipcRenderer.invoke('open'),
  openFile: (path) => ipcRenderer.invoke('open', path),
  pathOf: (file) => webUtils.getPathForFile(file),
  save: (text, options) => ipcRenderer.invoke('save', text, options),
  saveAs: (text) => ipcRenderer.invoke('save-as', text),
  setTheme: (theme) => ipcRenderer.invoke('set-theme', theme),
  setLanguage: (code) => ipcRenderer.invoke('set-language', code),
  openLink: (name) => ipcRenderer.invoke('open-link', name),
  close: () => ipcRenderer.invoke('close'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onCloseRequested: on('close-requested'),
  onOpenFile: on('open-file'),
  onUpdateReady: on('update-ready'),
});
