// The bridge between the Studio page and the desktop program (main.cjs):
// window.msxdesk. The page has no other access to the computer.
const { contextBridge, ipcRenderer } = require('electron');

// a file from main.cjs: its bytes as an ArrayBuffer
const toFile = (f) => (f ? { path: f.path, name: f.name, data: f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) } : null);
const on = (channel, fn) => ipcRenderer.on(channel, (_e, ...a) => fn(...a));

contextBridge.exposeInMainWorld('msxdesk', {
  platform: process.platform,
  openFile: async () => toFile(await ipcRenderer.invoke('open-file')),
  readFile: async (path) => toFile(await ipcRenderer.invoke('read-file', path)),
  // a Save dialog; resolves to the path written, or null when cancelled
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  writeFile: (path, data) => ipcRenderer.invoke('write-file', path, data),
  askSave: (name) => ipcRenderer.invoke('ask-save', name),
  ready: () => ipcRenderer.invoke('ready'),
  close: () => ipcRenderer.invoke('close'),
  onMenu: (fn) => on('menu', fn),
  onOpenPath: (fn) => on('open-path', fn),
  onCloseRequest: (fn) => on('close-request', fn),
});
