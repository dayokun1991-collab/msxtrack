// MSXTRACK Studio as a desktop program: the web Studio (../web) in an
// Electron window, with native file dialogs, a menu and "save changes?" on
// close. The page talks to this file only through preload.cjs.
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SCHEME = 'msxtrack';
const ORIGIN = `${SCHEME}://studio`;
// the packaged app has a copy of web/ next to this file; when run from the
// repository, it uses ../web directly
const WEB = fs.existsSync(path.join(__dirname, 'web', 'index.html'))
  ? path.join(__dirname, 'web') : path.join(__dirname, '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.md': 'text/plain; charset=utf-8',
};

// a secure, standard scheme: ES modules, fetch() and the AudioWorklet work
// as on a web server, and localStorage (the autosave) is kept between runs
protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
}]);

// only one copy runs: opening another song file hands it to the open window
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let win = null;
let pageReady = false;
let allowClose = false;
const pending = [];                 // files to open once the page is ready
const allowed = new Set();          // files the user chose: the only ones the page may read or overwrite
let lastDir = app.getPath('documents');

const SONG_EXT = /\.(mtk|mid|midi)$/i;
const songArg = (argv) => argv.slice(1).find((a) => SONG_EXT.test(a) && fs.existsSync(a));

function openPath(p) {
  if (!p) return;
  p = path.resolve(p);
  allowed.add(p);
  if (pageReady && win) win.webContents.send('open-path', p);
  else pending.push(p);
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
}

app.on('second-instance', (_e, argv) => openPath(songArg(argv)));
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });     // macOS: double-click or drop on the icon

function serve() {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(WEB, rel));
    if (url.host !== 'studio' || (file !== WEB && !file.startsWith(WEB + path.sep))) return new Response('Not found', { status: 404 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function permissions() {
  // MIDI keyboards (Web MIDI) are allowed; nothing else is asked for
  const ok = (p) => p === 'midi';
  session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(ok(p)));
  session.defaultSession.setPermissionCheckHandler((_wc, p) => ok(p));
}

const send = (cmd) => () => win?.webContents.send('menu', cmd);
function menu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: '&File',
      submenu: [
        { label: 'New', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: '&Edit',
      submenu: [
        // the page's own undo (the song), or a text field's
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: 'Redo', accelerator: mac ? 'Cmd+Shift+Z' : 'Ctrl+Y', click: send('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: '&View',
      submenu: [
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
      ],
    },
    {
      label: '&Help',
      submenu: [
        { label: 'MSXTRACK Help', accelerator: 'F1', click: send('help') },
        { label: 'Project page', click: () => shell.openExternal('https://github.com/dayokun1991-collab/msxtrack') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: '#1e2226', show: false, title: 'MSXTRACK Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  // stay on the Studio: links to the web open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) e.preventDefault(); });
  // closing: the page asks to save changes first, then calls close()
  win.on('close', (e) => {
    if (allowClose || !pageReady) return;
    e.preventDefault();
    win.webContents.send('close-request');
  });
  win.on('closed', () => { win = null; });
  win.loadURL(`${ORIGIN}/index.html`);
}

// ---- what the page may ask for (preload.cjs) ----
const fromPage = (e) => e.senderFrame && e.senderFrame.url.startsWith(ORIGIN);
const handle = (name, fn) => ipcMain.handle(name, (e, ...a) => { if (!fromPage(e)) throw new Error('not allowed'); return fn(...a); });
const fileResult = async (p) => ({ path: p, name: path.basename(p), data: await fs.promises.readFile(p) });

handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, {
    defaultPath: lastDir,
    filters: [{ name: 'Songs and MIDI files', extensions: ['mtk', 'mid', 'midi'] }, { name: 'All files', extensions: ['*'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  lastDir = path.dirname(p);
  allowed.add(p);
  return fileResult(p);
});

handle('read-file', async (p) => {
  if (!allowed.has(p)) throw new Error('That file was not opened here');
  return fileResult(p);
});

async function saveDialog(name, filter) {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.isAbsolute(name) ? name : path.join(lastDir, path.basename(String(name))),
    filters: filter ? [filter] : [],
  });
  if (r.canceled || !r.filePath) return null;
  lastDir = path.dirname(r.filePath);
  return r.filePath;
}

handle('save-file', async ({ name, data, filter }) => {
  const p = await saveDialog(name, filter);
  if (!p) return null;
  await fs.promises.writeFile(p, Buffer.from(data));
  if (/\.mtk$/i.test(p)) allowed.add(p);
  return p;
});

// Save into the song's own file; one the user has not picked in this run
// (e.g. remembered from last time) goes through the Save dialog
handle('write-file', async (p, data) => {
  if (!allowed.has(p)) {
    p = await saveDialog(p, { name: 'MSXTRACK song', extensions: ['mtk'] });
    if (!p) return null;
    allowed.add(p);
  }
  await fs.promises.writeFile(p, Buffer.from(data));
  return p;
});

handle('ask-save', async (name) => {
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2,
    message: `Save the changes to ${name}?`, detail: 'Your changes are lost if you don\'t save them.',
  });
  return ['save', 'discard', 'cancel'][r.response];
});

handle('ready', () => {
  pageReady = true;
  while (pending.length) win.webContents.send('open-path', pending.shift());
});

handle('close', () => { allowClose = true; win?.close(); });

app.whenReady().then(() => {
  serve();
  permissions();
  menu();
  openPath(songArg(process.argv));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
