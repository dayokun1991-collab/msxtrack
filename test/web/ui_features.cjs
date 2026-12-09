// Browser test of the newer MSXTRACK Studio features: MIDI (keyboard
// input, .mid import and export), the instrument library, piano roll
// editing tools and the sound effect tester.
// usage: node test/web/ui_features.cjs http://localhost:8765/ <download dir>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const url = process.argv[2] || 'http://localhost:8765/';
const outDir = process.argv[3] || '/tmp';
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.msxtrack && window.msxtrack.app.song.name === 'DEMO TUNE');
  const ev = (f, a) => page.evaluate(f, a);
  const cell = (p, r, v) => ev(([p, r, v]) => window.msxtrack.app.song.getCell(p, r, v), [p, r, v]);
  const midi = (bytes) => ev((b) => window.msxtrack.midi(b), bytes);

  // ===================== MIDI =====================
  // export the demo as .mid
  await page.click('#btn-export');
  await page.check('input[name=fmt][value=mid]');
  check('MIDI export hides the audio options', await ev(() => document.getElementById('exp-audio').hidden));
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exp-go')]);
  const midPath = path.join(outDir, 'demo.mid');
  await d.saveAs(midPath);
  await page.click('#dlg-export button[value=cancel]');
  const mid = fs.readFileSync(midPath);
  check('export .mid: a type 1 MIDI file', mid.toString('latin1', 0, 4) === 'MThd' && mid[9] === 1, `${mid.length} bytes`);
  const demoNotes = await ev(() => { const s = window.msxtrack.app.song; let n = 0; for (let i = 0; i < s.length; i++) for (let r = 0; r < s.patlen; r++) for (let v = 0; v < 3; v++) { const c = s.getCell(s.order(i), r, v); if (c.note && c.note < 97) n++; } return n; });

  // import it again through Open…
  await page.setInputFiles('#file-open', midPath);
  await page.waitForSelector('#dlg-midi[open]');
  const groups = await page.locator('#mi-groups select').count();
  check('Open… with a .mid shows the import dialog with its tracks', groups >= 6, groups);
  const auto = await ev(() => [...document.querySelectorAll('#mi-groups tr')].slice(1).every((tr) => {
    const name = tr.querySelector('td').firstChild.textContent.trim();     // "A ARP MIN"
    return tr.querySelector('[data-g]').value === String('ABC'.indexOf(name[0]))
      && tr.querySelector('[data-s] option:checked').textContent.slice(2) === name.slice(2);
  }));
  check('MSXTRACK\'s own tracks go back to their voices and sounds by themselves', auto);
  await page.click('#mi-go');
  await page.waitForFunction(() => window.msxtrack.app.song.name === 'DEMO_TUNE' || window.msxtrack.app.song.name === 'DEMO TUNE' || !document.getElementById('dlg-midi').open);
  const imp = await ev(() => { const s = window.msxtrack.app.song; let n = 0; for (let i = 0; i < s.length; i++) for (let r = 0; r < s.patlen; r++) for (let v = 0; v < 3; v++) { const c = s.getCell(s.order(i), r, v); if (c.note && c.note < 97) n++; } return { n, name: s.name, len: s.length }; });
  check('importing it gives a new song with every note', imp.n === demoNotes, `${imp.n} of ${demoNotes}, "${imp.name}"`);
  check('the imported song is in the rack', (await page.locator('.rk-row').count()) >= 3);
  await page.keyboard.press('Control+z');

  // a MIDI keyboard: notes in the tracker (step recording)
  await page.click('#tab-tracker');
  await page.click('#grid .prow[data-row="4"] .cell[data-ch="1"] .f[data-col="0"]');
  const p0 = await ev(() => window.msxtrack.app.pat);
  await ev(() => { window.msxtrack.app.ins = 3; });
  await midi([0x90, 60, 100]);
  await midi([0x80, 60, 0]);
  let c = await cell(p0, 4, 1);
  check('MIDI keyboard: middle C (60) types C-4 at the tracker cursor', c.note === 37 && c.ins === 3, JSON.stringify(c));
  await midi([0x90, 72, 100]); await midi([0x90, 72, 0]);
  check('... and the cursor moves on (note-on velocity 0 ends a note)', (await ev(() => window.msxtrack.app.row)) > 5 && (await cell(p0, 4 + (await ev(() => window.msxtrack.app.step)), 1)).note === 49);
  // with REC off it only plays
  await page.click('#btn-rec');
  const before = JSON.stringify(await cell(p0, 10, 1));
  await ev(() => { window.msxtrack.app.row = 10; });
  await midi([0x90, 64, 100]); await midi([0x80, 64, 0]);
  check('REC off: the MIDI keyboard only plays', JSON.stringify(await cell(p0, 10, 1)) === before);
  await page.click('#btn-rec');
  // live recording while it plays
  await page.click('#tab-roll');
  await page.click('.voices [data-voice="2"]');
  await page.click('#pat-new');
  const pl = await ev(() => window.msxtrack.app.pat);
  await page.click('#mode-pat');
  await page.click('#btn-play');
  await page.waitForFunction(() => window.msxtrack.app.playRow >= 2);
  await midi([0x90, 67, 100]);
  const r0 = await ev(() => window.msxtrack.app.song.getCell(window.msxtrack.app.pat, 0, 2) && window.msxtrack.app.playRow);
  await page.waitForFunction((r) => window.msxtrack.app.playRow >= r + 3 || window.msxtrack.app.playRow < r, r0);
  await midi([0x80, 67, 0]);
  await page.click('#btn-stop');
  const rec = await ev((p) => { const s = window.msxtrack.app.song, out = []; for (let r = 0; r < s.patlen; r++) { const c = s.getCell(p, r, 2); if (c.note) out.push(`${r}:${c.note}`); } return out; }, pl);
  check('live recording: the note lands on the playing row, with a note-off where the key was let go', rec.length === 2 && rec[0].endsWith(':44') && rec[1].endsWith(':97'), rec.join(' '));

  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`RESULT fails=${fails}`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
