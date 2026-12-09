// Checks the Konami SCC voices: the MTKPLAY replayer, with an SCC cartridge
// in openMSX, writes the same SCC registers and waveforms as the web engine
// (and the same PSG registers), frame by frame. Also: a song without SCC
// voices leaves the SCC alone, and a machine without one still plays the PSG.
// usage: node test/replayer/scc_equiv.mjs [machine] [expander]
// (expander: the SCC sits in a slot expander, i.e. in a secondary slot)
import { Song } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';
import { runReplayer, diffFrame } from './harness.mjs';
import { sccSong } from './scc_song.mjs';

const machine = process.argv[2] || 'C-BIOS_MSX1';
const FRAMES = 2500;
const exts = process.argv[3] === 'expander' ? ['slotexpander', 'scc'] : ['scc'];
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

const song = sccSong();
const mtk = song.toMTK();
check('SCC voices survive a save and load', Song.fromMTK(mtk).data.every((x, i) => x === song.data[i]));
const schedule = [[300, 10, 49, 1], [500, 0, 0, 0]];

function jsFrames(data, n) {
  const e = new Engine(data);
  e.playStart(1, 0, 0);
  const out = [];
  let r13 = 0, k = 0;
  for (let f = 1; f <= n; f++) {
    if (e.frame()) r13 = e.reg[13];
    const psg = Array.from(e.reg); psg[13] = r13;
    const scc = [];
    for (const w of e.sccWave) scc.push(...w);
    scc.push(...e.sccReg);
    out.push({ psg, scc });
    while (k < schedule.length && schedule[k][0] === f) {
      const [, i, note, c] = schedule[k++];
      if (i) e.sfx(i, note, c); else e.sfxStop();
    }
  }
  return out;
}
const js = jsFrames(Song.fromMTK(mtk).data, FRAMES);

const ref = runReplayer(mtk, { frames: FRAMES, machine, schedule, exts, scc: true });
let badP = [], badS = [], compared = 0, sounding = 0, waves = new Set();
for (let f = 1; f <= FRAMES; f++) {
  const a = ref.get(f);
  if (!a) continue;
  compared++;
  const { psg, scc } = js[f - 1];
  const d = diffFrame(a.slice(0, 14), psg);
  if (d !== undefined) badP.push(`frame ${f} R${d}: z80=${a[d]} js=${psg[d]}`);
  const z = a.slice(14);
  const i = z.findIndex((v, k) => v !== scc[k]);
  if (i >= 0) badS.push(`frame ${f} ${i < 128 ? `wave ${i >> 5} byte ${i & 31}` : `reg 988${(i - 128).toString(16)}`}: z80=${z[i]} js=${scc[i]}`);
  if (scc[143]) sounding++;
  waves.add(scc.slice(0, 128).join());
}
check(`PSG registers with SCC voices on ${machine}: ${compared} frames, ${badP.length} differ`, !badP.length && compared >= FRAMES - 5);
badP.slice(0, 5).forEach((s) => console.log('  ' + s));
check(`SCC registers and waveforms (${exts.join(' + ')}): ${compared} frames, ${badS.length} differ`, !badS.length && compared >= FRAMES - 5);
badS.slice(0, 8).forEach((s) => console.log('  ' + s));
check('the SCC is busy: voices sound and the waveforms change', sounding > FRAMES / 2 && waves.size > 20, `${sounding} frames sounding, ${waves.size} wave sets`);

// the same song on a machine without an SCC: the PSG part is unchanged
const noScc = runReplayer(mtk, { frames: 600, machine, schedule });
let badN = 0;
for (let f = 1; f <= 600; f++) { const a = noScc.get(f); if (a && diffFrame(a.slice(0, 14), js[f - 1].psg) !== undefined) badN++; }
check('without an SCC the PSG voices play the same', badN === 0, `${badN} frames differ`);

// a song without SCC voices does not touch the SCC
const plain = Song.fromMTK(mtk);
plain.data.fill(0, 75424, 157344);
const pl = runReplayer(plain.toMTK(), { frames: 200, machine, exts, scc: true });
let touched = 0;
const first = pl.get(1).slice(14).join();
for (const [, v] of pl) if (v.slice(14).join() !== first || v[14 + 143]) touched++;
check('a song without SCC voices leaves the SCC as it was at power-on (nothing enabled)', touched === 0, `${touched} frames`);

console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
