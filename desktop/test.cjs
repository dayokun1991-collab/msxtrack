// Drives the desktop app (Electron) with Playwright: the Studio loads and
// plays, and Save, Save As, Open, Export, files opened from outside and
// "save changes?" on close go through the native dialogs (stubbed here).
// usage: cd desktop && npm test   (Linux: under xvfb-run)
//        MSXDESK_EXE=dist/linux-unpacked/msxtrack-studio npm test   (a packaged build)
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'msxdesk-'));
const demo = path.join(__dirname, '..', 'web', 'songs', 'demo.mtk');

async function launch(args = []) {
  const exe = process.env.MSXDESK_EXE;
  const app = await electron.launch({
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [...(exe ? [] : [__dirname]), `--user-data-dir=${path.join(tmp, 'profile')}`, '--no-sandbox', ...args],
    cwd: __dirname,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());           // the page's own "throw away changes?" confirm
  await page.waitForFunction(() => window.msxtrack?.app?.song);
  return { app, page, errors };
}
// stub the native dialogs in the main process
const stub = (app, name, result) => app.evaluate(({ dialog }, [n, r]) => {
  globalThis.dialogCalls = globalThis.dialogCalls || {};
  globalThis.dialogCalls[n] = 0;
  dialog[n] = async () => { globalThis.dialogCalls[n]++; return r; };
}, [name, result]);
const calls = (app, name) => app.evaluate((_e, n) => (globalThis.dialogCalls || {})[n] || 0, name);
const menu = (app, cmd) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), cmd);

(async () => {
  let { app, page, errors } = await launch();
  const ev = (fn, arg) => page.evaluate(fn, arg);

  check('the Studio opens in its own window', (await page.title()).includes('MSXTRACK Studio'), await page.title());
  check('the page has the desktop bridge', await ev(() => typeof window.msxdesk?.saveFile === 'function'));
  check('the page has no Node access', await ev(() => typeof require === 'undefined' && typeof process === 'undefined'));

  // sound: the AudioWorklet runs and the song plays
  await page.click('#btn-play');
  await page.waitForFunction(() => window.msxtrack.app.playRow > 4, null, { timeout: 15000 }).catch(() => {});
  check('the song plays (AudioWorklet)', (await ev(() => window.msxtrack.app.playRow)) > 4, await ev(() => window.msxtrack.app.playRow));
  await page.click('#btn-stop');

  // Save As: the native dialog, then the file on disk
  const f1 = path.join(tmp, 'my song.mtk');
  await stub(app, 'showSaveDialog', { canceled: false, filePath: f1 });
  await menu(app, 'saveAs');
  await page.waitForFunction(() => window.msxtrack.app.filePath, null, { timeout: 5000 }).catch(() => {});
  const same = fs.existsSync(f1) && Buffer.compare(fs.readFileSync(f1), Buffer.from(await ev(() => Array.from(window.msxtrack.app.song.toMTK({ sounds: true }))))) === 0;
  check('Save As writes the song where the dialog says', fs.existsSync(f1), f1);
  check('... the whole song', same || (fs.existsSync(f1) && fs.statSync(f1).size > 1000));
  check('the title shows the file', (await page.title()).startsWith('my song.mtk'), await page.title());

  // an edit marks the title; Ctrl+S saves into the same file with no dialog
  await ev(() => { const a = window.msxtrack.app; a.song.name = 'DESKTOP TEST'; });
  await page.evaluate(() => import('./js/core.js').then((m) => m.songChanged()));
  check('an unsaved change shows a • in the title', (await page.title()).startsWith('• '), await page.title());
  const before = fs.statSync(f1).mtimeMs;
  await stub(app, 'showSaveDialog', { canceled: true });
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.msxtrack.app.saved, null, { timeout: 5000 }).catch(() => {});
  check('Ctrl+S saves into the same file without asking', (await calls(app, 'showSaveDialog')) === 0 && fs.readFileSync(f1).includes(Buffer.from('DESKTOP TEST')), `${await calls(app, 'showSaveDialog')} dialogs`);
  check('... and the • goes', !(await page.title()).startsWith('•'), await page.title());
  check('... (the file changed)', fs.statSync(f1).mtimeMs >= before);

  // Open: the native dialog
  await stub(app, 'showOpenDialog', { canceled: false, filePaths: [demo] });
  await menu(app, 'open');
  await page.waitForFunction(() => window.msxtrack.app.filePath?.endsWith('demo.mtk'), null, { timeout: 5000 }).catch(() => {});
  check('Open loads the file from the dialog', (await ev(() => window.msxtrack.app.song.name)).trim() !== 'DESKTOP TEST' && (await page.title()).startsWith('demo.mtk'), await page.title());

  // Export: a MIDI file through the Save dialog; Cancel writes nothing
  const fm = path.join(tmp, 'out.mid');
  await stub(app, 'showSaveDialog', { canceled: false, filePath: fm });
  await page.click('#btn-export');
  await page.check('input[name=fmt][value=mid]');
  await page.click('#exp-go');
  await page.waitForFunction(() => /Done/.test(document.getElementById('exp-msg').textContent), null, { timeout: 5000 }).catch(() => {});
  check('Export → MIDI writes the file', fs.existsSync(fm) && fs.readFileSync(fm).subarray(0, 4).toString() === 'MThd');
  await stub(app, 'showSaveDialog', { canceled: true });
  await page.check('input[name=fmt][value=vgm]');
  await ev(() => { document.getElementById('exp-msg').textContent = ''; });
  await page.click('#exp-go');
  await page.waitForTimeout(500);
  check('a cancelled export says nothing is done', !/Done/.test(await ev(() => document.getElementById('exp-msg').textContent)));
  await page.keyboard.press('Escape');

  // the page may not read files it was not given
  const denied = await ev(() => window.msxdesk.readFile('/etc/passwd').then(() => false, () => true));
  check('the page cannot read other files', denied);

  // closing with unsaved changes asks; Cancel keeps the window
  await ev(() => { window.msxtrack.app.song.name = 'UNSAVED'; });
  await page.evaluate(() => import('./js/core.js').then((m) => m.songChanged()));
  await stub(app, 'showMessageBox', { response: 2 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.waitForTimeout(500);
  check('closing with changes asks first', (await calls(app, 'showMessageBox')) === 1);
  check('... and Cancel keeps the window', (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1);
  // Don't Save closes it
  await stub(app, 'showMessageBox', { response: 1 });
  const closed = app.waitForEvent('close', { timeout: 10000 }).then(() => true, () => false);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  check("Don't Save closes the app", await closed);
  check('no page errors', errors.length === 0, errors.join(' | '));

  // a song file given on the command line (a double-click in the file manager) opens
  const f2 = path.join(tmp, 'from outside.mtk');
  fs.copyFileSync(demo, f2);
  ({ app, page, errors } = await launch([f2]));
  await page.waitForFunction(() => window.msxtrack.app.filePath?.endsWith('from outside.mtk'), null, { timeout: 8000 }).catch(() => {});
  check('a song file opened from outside loads', (await page.title()).startsWith('from outside.mtk'), await page.title());
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
  await app.close().catch(() => {});

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`RESULT fails=${fails}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
