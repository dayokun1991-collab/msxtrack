// Checks every library sound: valid bytes, and it makes sound in the engine.
// usage: node test/web/presets_test.mjs
import { PRESETS, CATEGORIES, presetBytes } from '../../web/js/presets.js';
import { Song, INSSZ, STEPS } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';

let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

check(`${PRESETS.length} sounds in ${CATEGORIES.length} categories`, PRESETS.length >= 40 && CATEGORIES.every((c) => PRESETS.some((p) => p.cat === c)));
check('names are unique and fit in 8 letters', new Set(PRESETS.map((p) => p.name)).size === PRESETS.length && PRESETS.every((p) => p.name.length <= 8 && /^[ -~]+$/.test(p.name)));
for (const p of PRESETS) {
  const b = presetBytes(p);
  const len = b[0], loop = b[1];
  const steps = p.steps.map((s) => s.split('/').map(Number));
  const okSteps = steps.every(([v, a, sw, n, f]) => v >= 0 && v <= 15 && a >= -96 && a <= 96 && sw >= -128 && sw <= 127 && n >= 0 && n <= 31 && f >= 0 && f <= 7 && [v, a, sw, n, f].every(Number.isInteger));
  const okHead = b.length === INSSZ && len >= 1 && len <= STEPS && (loop === 255 || loop < len) && b[2] >= 1 && b[3] <= 15 && b[4] <= 3;
  // play it: the engine must make it audible on voice A
  const s = new Song();
  s.data.set(b, s.insOffset(1));
  const e = new Engine(s.data);
  e.jam(0, 37, 0x10, 0, 0, 0xff);
  let loud = 0, env = 0;
  for (let f = 0; f < 60; f++) {
    e.frame();
    const v = e.reg[8];
    const toneOn = !(e.reg[7] & 1), noiseOn = !(e.reg[7] & 8);
    if ((toneOn || noiseOn) && (v & 15)) loud++;
    if (v & 16) env++;
  }
  check(`${p.cat} / ${p.name}`, okSteps && okHead && (loud + env) > 0, `len ${len}, ${loud + env} audible frames`);
}
console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
