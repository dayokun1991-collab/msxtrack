// Every function of the channel settings' "Knobs" style, in headless Chromium:
// each knob (drag, Shift+drag, wheel, keys, double-click, limits), each step
// lane (drag, Shift fine drag, wheel, keys, double-click, limits), the LEDs,
// undo/redo, Classic <-> Knobs consistency, and that the pitch sliders really
// change the sound.
// usage: node test/web/ui_knobs.cjs http://localhost:8765/
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://localhost:8765/';
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.msxtrack && window.msxtrack.app.song.name === 'DEMO TUNE');
  const ev = (f, a) => page.evaluate(f, a);
  const INS = 2;
  await page.locator(`#ins-list button[data-i="${INS}"]`).click();
  await page.click('.ins-ui [data-ui="knobs"]');
  check('Knobs shows knobs, Classic is hidden', await page.isVisible('#ins-knobs') && !(await page.isVisible('#ins-classic')));

  // song access
  const ib = (k) => ev(([i, k]) => window.msxtrack.app.song.insByte(i, k), [INS, k]);
  const sb = (st, f) => ev(([i, st, f]) => window.msxtrack.app.song.stepByte(i, st, f), [INS, st, f]);
  const s8 = (v) => (v > 127 ? v - 256 : v);
  const undoLen = () => ev(() => window.msxtrack.app.undo.length);
  const insData = () => ev((i) => { const s = window.msxtrack.app.song, o = s.insOffset(i); return Array.from(s.data.slice(o, o + 96)).join(','); }, INS);
  const start = await insData();
  const u0 = await undoLen();
  // count the previews the page asks the sound engine for
  await ev(() => { const a = window.msxtrack.audio, c = a.cmd.bind(a); window.jams = 0; a.cmd = (m) => { if (m.type === 'jam') window.jams++; return c(m); }; });

  // ===== knobs =====
  const K = {
    len: { get: () => ib(0), min: 1, max: 16, def: 1 },
    // the loop goes to a step of the sound: up to Steps - 1 (Steps is 1 here: the
    // Steps knob was just reset)
    loop: { get: async () => { const v = await ib(1); return v < 16 ? v : -1; }, min: -1, max: 0, def: -1 },
    speed: { get: () => ib(2), min: 1, max: 63, def: 1 },
    shape: { get: async () => (await ib(3)) & 15, min: 0, max: 15, def: 0 },
    emode: { get: async () => Math.min(4, await ib(4)), min: 0, max: 4, def: 0 },
    eper: { get: async () => (await ib(5)) | ((await ib(6)) << 8), min: 0, max: 65535, def: 0 },
  };
  const knob = (k) => page.locator(`.knob[data-k="${k}"]`);
  const drag = async (k, dy, shift = false) => {
    const b = await knob(k).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + 30);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + 30 - dy, { steps: 10 });
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  };
  for (const [k, d] of Object.entries(K)) {
    const ua = await undoLen();
    await drag(k, -400);   // all the way down
    check(`knob ${k}: dragging down stops at ${d.min}`, (await d.get()) === d.min, await d.get());
    await drag(k, 400);    // all the way up
    check(`knob ${k}: dragging up stops at ${d.max}`, (await d.get()) === d.max, await d.get());
    const ub = await undoLen();
    check(`knob ${k}: each drag is one undo step`, ub - ua <= 2 && ub - ua >= 1, ub - ua);
    const shown = await knob(k).getAttribute('aria-valuenow');
    check(`knob ${k}: shows the value it set`, +shown === (await d.get()), shown);
    // fine drag moves less than a normal one
    await knob(k).focus(); await page.keyboard.press('Home');
    check(`knob ${k}: Home goes to the minimum`, (await d.get()) === d.min);
    await knob(k).focus(); await page.keyboard.press('End');
    check(`knob ${k}: End goes to the maximum`, (await d.get()) === d.max);
    await knob(k).focus(); await page.keyboard.press('Home');
    await knob(k).focus(); await page.keyboard.press('ArrowUp');
    const one = await d.get();
    check(`knob ${k}: ↑ raises it`, one > d.min && one <= d.min + 1 + (k === 'eper' ? 1 : 0), one);
    await knob(k).focus(); await page.keyboard.press('ArrowDown');
    check(`knob ${k}: ↓ lowers it back`, (await d.get()) === d.min);
    await knob(k).focus(); await page.keyboard.press('PageUp');
    check(`knob ${k}: PgUp is a bigger step`, (await d.get()) > d.min);
    await knob(k).hover(); await page.mouse.wheel(0, -100);
    const w = await d.get();
    await page.mouse.wheel(0, 100);
    check(`knob ${k}: the mouse wheel turns it both ways`, w > (await d.get()), `${w} > ${await d.get()}`);
    await knob(k).focus(); await page.keyboard.press('Home');
    await drag(k, 40);
    const coarse = await d.get();
    await knob(k).focus(); await page.keyboard.press('Home');
    await drag(k, 40, true);
    const fineV = await d.get();
    check(`knob ${k}: Shift+drag is finer`, fineV <= coarse && (d.max - d.min < 8 || fineV < coarse), `${fineV} <= ${coarse}`);
    await knob(k).dblclick();
    check(`knob ${k}: double-click resets to ${d.def}`, (await d.get()) === d.def, await d.get());
  }
  check('letting go of a knob plays a preview', (await ev(() => window.jams)) > 0, await ev(() => window.jams));
  // the knobs undo back to where they started
  while ((await undoLen()) > u0) await page.click('#btn-undo');
  check('undoing every knob gesture restores the instrument exactly', (await insData()) === start);

  // ===== length and loop shown on the lanes =====
  await knob('len').focus(); await page.keyboard.press('Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');           // 6 steps
  check('Steps 6: ten sliders are dimmed', (await page.locator('#kn-lane .ks.off').count()) === 10);
  check('Steps 6: ten LEDs per row are dimmed', (await page.locator('#kn-leds .led.off').count()) === 40);   // 4 rows: tone, noise, envelope, fine
  await knob('loop').focus(); await page.keyboard.press('Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');           // loop to step 2
  check('Loop → 2 marks step 2', (await page.locator('#kn-lane .hd.loop').getAttribute('data-hd')) === '2');
  check('the loop knob says where it goes', (await knob('loop').locator('.kn-val').textContent()).includes('2'));
  await knob('len').focus(); await page.keyboard.press('End');                // all 16 again

  // ===== step lanes =====
  const lanes = [
    { i: 0, key: 0, min: 0, max: 15, def: 15, get: async (st) => (await sb(st, 0)) & 15 },
    { i: 1, key: 1, min: -96, max: 96, def: 0, big: 12, get: async (st) => s8(await sb(st, 1)) },
    { i: 2, key: 2, min: -128, max: 127, def: 0, big: 16, get: async (st) => s8(await sb(st, 2)) },
    { i: 3, key: 3, min: 0, max: 31, def: 0, get: async (st) => (await sb(st, 3)) & 31 },
  ];
  const slider = (st) => page.locator(`#kn-lane .ks[data-step="${st}"]`);
  for (const L of lanes) {
    await page.locator(`#kn-lanes [data-lane="${L.i}"]`).click();
    const name = await page.locator(`#kn-lanes [data-lane="${L.i}"]`).textContent();
    const scale = await page.locator('#kn-lane .ks-scale').textContent();
    check(`${name}: the scale shows ${L.max} to ${L.min}`, scale.startsWith(String(L.max)) && scale.endsWith(String(L.min)), scale);
    // top and bottom of a slider are the limits
    let b = await slider(4).boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + 1);
    check(`${name}: clicking the top sets ${L.max}`, (await L.get(4)) === L.max, await L.get(4));
    await page.mouse.click(b.x + b.width / 2, b.y + b.height - 1);
    check(`${name}: clicking the bottom sets ${L.min}`, (await L.get(4)) === L.min, await L.get(4));
    // drawing across several steps is one undo step
    const ua = await undoLen();
    const a = await slider(5).boundingBox(), z = await slider(9).boundingBox();
    await page.mouse.move(a.x + 4, a.y + 2); await page.mouse.down();
    await page.mouse.move(z.x + 4, z.y + 2, { steps: 12 }); await page.mouse.up();
    const drawn = [];
    for (let st = 5; st <= 9; st++) drawn.push(await L.get(st));
    check(`${name}: dragging across steps 5-9 draws them all`, drawn.every((v) => v === L.max), drawn.join(','));
    check(`${name}: ... as one undo step`, (await undoLen()) - ua === 1, (await undoLen()) - ua);
    // the keyboard
    await slider(4).focus();
    await page.keyboard.press('Delete');
    check(`${name}: Delete resets a step to ${L.def}`, (await L.get(4)) === L.def);
    await page.keyboard.press('Home');
    check(`${name}: Home → ${L.min}`, (await L.get(4)) === L.min);
    await page.keyboard.press('ArrowUp');
    check(`${name}: ↑ → ${L.min + 1}`, (await L.get(4)) === L.min + 1);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowDown');
    check(`${name}: End, ↓ → ${L.max - 1}`, (await L.get(4)) === L.max - 1);
    await page.keyboard.press('ArrowRight');
    check(`${name}: → moves to the next step`, (await ev(() => document.activeElement.dataset.step)) === '5');
    // the wheel
    await page.keyboard.press('Delete');
    await slider(5).hover(); await page.mouse.wheel(0, -100);
    const w1 = await L.get(5);
    check(`${name}: wheel up adds one`, w1 === Math.min(L.max, L.def + 1), w1);
    // double-click resets
    await slider(5).dblclick();
    check(`${name}: double-click resets`, (await L.get(5)) === L.def, await L.get(5));
    // Shift+drag: 4 px per value from where it was
    await slider(6).focus(); await page.keyboard.press('Delete');
    b = await slider(6).boundingBox();
    const y = b.y + b.height / 2;
    await page.mouse.move(b.x + 4, y);
    await page.keyboard.down('Shift');
    await page.mouse.down(); await page.mouse.move(b.x + 4, y - 20, { steps: 5 }); await page.mouse.up();
    await page.keyboard.up('Shift');
    const f = await L.get(6);
    check(`${name}: Shift+drag 20 px up adds about 5`, Math.abs(f - Math.min(L.max, L.def + 5)) <= 1 || (L.def === L.max && f === L.max), `${L.def} -> ${f}`);
    // the slider shows the value
    check(`${name}: the slider shows its value`, +(await slider(6).locator('span').textContent()) === f);
  }

  // ===== pitch: the full ±96 range, octave keys and how it's stored =====
  await page.locator('#kn-lanes [data-lane="1"]').click();
  await slider(0).focus(); await page.keyboard.press('Delete');
  await page.keyboard.press('PageUp');
  check('Pitch: PgUp is one octave (+12)', s8(await sb(0, 1)) === 12);
  for (let i = 0; i < 10; i++) await page.keyboard.press('PageUp');
  check('Pitch: PgUp stops at +96', s8(await sb(0, 1)) === 96);
  await page.keyboard.press('Home');
  check('Pitch: -96 is stored as the byte 160', (await sb(0, 1)) === 160);
  await slider(0).hover(); await page.keyboard.down('Shift'); await page.mouse.wheel(0, -100); await page.keyboard.up('Shift');
  check('Pitch: Shift+wheel is one octave', s8(await sb(0, 1)) === -84, s8(await sb(0, 1)));
  check('Pitch: the sliders show octave lines', (await page.locator('#kn-lane .ks.oct').count()) === 16);
  await page.click('.ins-ui [data-ui="classic"]');
  check('Classic shows the same pitch (-84) in its ARP row', (await page.inputValue('#steps input[data-key="1"][data-step="0"]')) === '-84');
  await page.fill('#steps input[data-key="1"][data-step="0"]', '-50');
  await page.press('#steps input[data-key="1"][data-step="0"]', 'Enter');
  await page.click('.ins-ui [data-ui="knobs"]');
  await page.locator('#kn-lanes [data-lane="1"]').click();
  check('Knobs shows a value typed in Classic (-50)', (await slider(0).locator('span').textContent()) === '-50');

  // ===== LEDs =====
  for (const [bit, name] of [[1, 'tone'], [2, 'noise'], [4, 'envelope'], [8, 'fine pitch']]) {
    const before = await sb(7, 4);
    await page.locator(`#kn-leds .led[data-step="7"][data-bit="${bit}"]`).click();
    const after = await sb(7, 4);
    check(`LED ${name} toggles only its own bit`, (before ^ after) === bit, `${before} -> ${after}`);
    check(`LED ${name} lights up`, (await page.locator(`#kn-leds .led[data-step="7"][data-bit="${bit}"]`).getAttribute('aria-pressed')) === String(!!(after & bit)));
    await page.locator(`#kn-leds .led[data-step="7"][data-bit="${bit}"]`).click();
    check(`LED ${name} toggles back`, (await sb(7, 4)) === before);
  }

  // ===== Classic and Knobs show the same instrument =====
  await knob('speed').focus(); await page.keyboard.press('Home'); for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  await knob('shape').focus(); await page.keyboard.press('Home'); for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  await knob('emode').focus(); await page.keyboard.press('End');
  await knob('eper').focus(); await page.keyboard.press('Home'); for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp');
  const kn = {};
  for (const k of Object.keys(K)) kn[k] = await K[k].get();
  await page.click('.ins-ui [data-ui="classic"]');
  const cl = {
    len: +(await page.inputValue('#ins-len')), speed: +(await page.inputValue('#ins-speed')), shape: +(await page.inputValue('#ins-shape')),
    emode: +(await page.inputValue('#ins-emode')), eper: +(await page.inputValue('#ins-eper')),
    loop: (+(await page.inputValue('#ins-loop'))) === 255 ? -1 : +(await page.inputValue('#ins-loop')),
  };
  check('Classic shows every knob value', Object.keys(K).every((k) => cl[k] === kn[k]), JSON.stringify({ kn, cl }));
  await page.fill('#ins-speed', '33'); await page.press('#ins-speed', 'Enter');
  await page.click('.ins-ui [data-ui="knobs"]');
  check('Knobs shows a speed typed in Classic', (await knob('speed').getAttribute('aria-valuenow')) === '33');

  // ===== another instrument =====
  await page.locator('#ins-list button[data-i="5"]').click();
  check('choosing another instrument shows its knobs', (await knob('speed').getAttribute('aria-valuenow')) === String(await ev(() => window.msxtrack.app.song.insByte(5, 2))));
  await page.locator(`#ins-list button[data-i="${INS}"]`).click();

  // ===== undo and redo of everything =====
  const edited = await insData();
  let n = 0;
  while ((await undoLen()) > u0) { await page.click('#btn-undo'); n++; }
  check(`undoing all ${n} steps restores the instrument`, (await insData()) === start);
  for (let i = 0; i < n; i++) await page.click('#btn-redo');
  check('redoing them gives the edits back', (await insData()) === edited);

  // ===== the pitch slider changes the sound =====
  const freq = await ev(async () => {
    const { Song } = await import('./js/mtk.js');
    const { renderSong } = await import('./js/export.js');
    const app = window.msxtrack.app;
    const tone = async (arp) => {
      const s = new Song(app.song.data);               // the edited instruments, a one-note song
      s.length = 1; s.setOrder(0, 0); s.loop = 0; s.patlen = 16; s.speed = 6;
      for (let r = 0; r < 64; r++) for (let v = 0; v < 3; v++) s.setCell(0, r, v, { note: 0, ins: 0, vol: null, fx: null, param: 0 });
      s.setCell(0, 0, 0, { note: 37, ins: 9, vol: null, fx: null, param: 0 });
      const o = s.insOffset(9);
      s.data.fill(0, o, o + 96);
      s.data[o] = 1; s.data[o + 1] = 255; s.data[o + 2] = 1;         // 1 step, hold
      s.setStepByte(9, 0, 0, 15); s.setStepByte(9, 0, 1, arp); s.setStepByte(9, 0, 4, 1);   // vol 15, pitch, tone
      const r = await renderSong(s.data, { hz: 60, loops: 1, fade: false });
      const x = r.left.subarray(4410, 4410 + 22050);
      let mean = 0; for (const v of x) mean += v; mean /= x.length;
      let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] - mean) < 0 && (x[i] - mean) >= 0) n++;
      return n * 2;   // cycles per second (half a second analysed)
    };
    return { base: await tone(0), up: await tone(12), down: await tone(-12), top: await tone(96), bottom: await tone(-96 & 255) };
  });
  check('pitch +12 sounds an octave higher', Math.abs(freq.up / freq.base - 2) < 0.08, JSON.stringify(freq));
  check('pitch -12 sounds an octave lower', Math.abs(freq.base / freq.down - 2) < 0.08);
  check('pitch +96 and -96 clamp to the highest and lowest notes', freq.top > freq.up && freq.bottom < freq.down && freq.bottom > 0);

  // ===== the style is remembered =====
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForFunction(() => window.msxtrack && window.msxtrack.app.song);
  await page.waitForTimeout(300);
  check('reload keeps the Knobs style', await page.isVisible('#ins-knobs'));

  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`RESULT fails=${fails}`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
