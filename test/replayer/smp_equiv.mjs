// Checks the sample drums: the web engine writes the same samples as the Z80
// replayer (the per-frame PSG registers and every sample write), and the
// replayer's timing matches the one the web player uses.
// usage: node test/replayer/smp_equiv.mjs [machine]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Song, I_SHAPE } from '../../web/js/mtk.js';
import { Engine, SMP_T } from '../../web/js/engine.js';
import { kitSample } from '../../web/js/samples.js';
import { runReplayer, diffFrame, root } from './harness.mjs';

const machine = process.argv[2] || 'C-BIOS_MSX1';
const FRAMES = 1500;
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

// the demo with sample drums: kick, snare and hi-hat (and a sample on the
// laser, so a sound effect has one too), leaving a gap in the numbering
const song = Song.fromMTK(readFileSync(path.join(root, 'replayer/example/demo.mtk')));
song.setSample(1, kitSample(0)); song.setSample(2, kitSample(1)); song.setSample(4, kitSample(3));
song.setSample(5, kitSample(6).slice(0, 101));           // an odd length
const shape = (i, k) => song.setInsByte(i, I_SHAPE, (song.insByte(i, I_SHAPE) & 15) | (k << 4));
shape(6, 1); shape(7, 2); shape(8, 4); shape(10, 5); shape(11, 3);   // 3 is empty: no sample
const mtk = song.toMTK();
check('samples survive a save and load', Song.fromMTK(mtk).getSample(2).every((v, i) => v === song.getSample(2)[i]) && Song.fromMTK(mtk).sampleLength(5) === 101);
// effects over the sample channel, and a sample instrument as an effect
const schedule = [[100, 10, 49, 0], [240, 6, 49, 2], [400, 7, 49, 1], [420, 0, 0, 0], [700, 10, 37, 2]];
const ref = runReplayer(mtk, { frames: FRAMES, machine, schedule, writes: true });

const e = new Engine(Song.fromMTK(mtk).data);
e.playStart(1, 0, 0);
let k = 0, r13 = 0, compared = 0, sampleFrames = 0, samples = 0;
const bad = [], badW = [];
const byFrame = new Map();
for (const [f, reg, v] of ref.writes) { if (!byFrame.has(f)) byFrame.set(f, []); byFrame.get(f).push([reg, v]); }
for (let n = 1; n <= FRAMES; n++) {
  if (e.frame()) r13 = e.reg[13];
  const a = ref.get(n), b = Array.from(e.reg);
  b[13] = r13;
  if (a) {
    compared++;
    const d = diffFrame(a, b);
    if (d !== undefined) bad.push(`frame ${n} R${d}: z80=${a[d]} js=${b[d]}`);
  }
  // the sample writes: everything after the first write to that register
  const w = byFrame.get(n) || [];
  const reg = e.burst ? 8 + e.burst.ch : -1;
  const z = reg < 0 ? [] : w.filter(([r]) => r === reg).slice(1).map(([, v]) => v);
  const extra = w.length - 3 - z.length;           // the 3 volume writes of the PSG update
  const js = e.burst ? Array.from(e.burst.vals) : [];
  if (js.length) { sampleFrames++; samples += js.length; }
  if (extra !== 0 || z.join() !== js.join()) badW.push(`frame ${n}: z80 ${z.length} samples, js ${js.length}${extra ? `, ${extra} other writes` : ''}`);
  while (k < schedule.length && schedule[k][0] === n) {
    const [, i, note, c] = schedule[k++];
    if (i) e.sfx(i, note, c); else e.sfxStop();
  }
}
check(`PSG registers each frame on ${machine}: ${compared} frames, ${bad.length} differ`, !bad.length && compared >= FRAMES - 5);
bad.slice(0, 6).forEach((s) => console.log('  ' + s));
check(`every sample written: ${samples} samples in ${sampleFrames} frames, ${badW.length} frames differ`, !badW.length && samples > 20000);
badW.slice(0, 6).forEach((s) => console.log('  ' + s));
// timing: the gaps between sample writes in a full frame, in T-states
const gaps = [[], []];
for (const [f, list] of byFrame) {
  const ws = ref.writes.filter((x) => x[0] === f);
  if (ws.length < 100) continue;
  const reg = ws[ws.length - 1][1], ts = ws.filter((x) => x[1] === reg).slice(1).map((x) => x[3]);
  for (let i = 1; i < ts.length; i++) gaps[(i - 1) & 1].push((ts[i] - ts[i - 1]) * 3579545);
  if (gaps[0].length > 2000) break;
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const g0 = avg(gaps[0]), g1 = avg(gaps[1]);
check(`sample timing on the Z80 matches the web player (${g0.toFixed(1)} and ${g1.toFixed(1)} T-states; web ${SMP_T.join(' and ')})`,
  Math.abs(g0 - SMP_T[0]) < 1.5 && Math.abs(g1 - SMP_T[1]) < 1.5);
console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
