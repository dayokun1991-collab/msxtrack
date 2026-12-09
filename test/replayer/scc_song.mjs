// A test song for the SCC voices: the demo, with all five SCC voices
// playing waveform changes, effects, slides, chains and fine pitch.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Song, NOTE_OFF, I_NEXT, I_STEPS, STEPSZ, SCCIBASE, INSSZ } from '../../web/js/mtk.js';
import { sccDefaults } from '../../web/js/sccdefaults.js';
import { root } from './harness.mjs';

export function sccSong() {
  const s = Song.fromMTK(readFileSync(path.join(root, 'replayer/example/demo.mtk')));
  s.patlen = 64;
  sccDefaults(s);
  const ins = (i, off) => SCCIBASE + i * INSSZ + off;
  s.data[ins(9, I_NEXT)] = 14;                       // PLUCK chains into ECHO
  s.data[ins(6, I_STEPS + 1 * STEPSZ + 2)] = 3;      // FLUTE: a fine-pitch step
  s.data[ins(6, I_STEPS + 1 * STEPSZ + 4)] = 9;
  s.data[ins(2, I_STEPS + 2 * STEPSZ + 2)] = 0xfe;   // SAW LEAD: a sweep
  const used = new Set(); for (let i = 0; i < s.length; i++) used.add(s.order(i));
  const cells = [];
  let seed = 5;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const fx = [null, null, null, [0, 0x47], [1, 0x10], [2, 0x08], [3, 0x20], [4, 0x46], [8, 0x05], [10, 0x02], [12, 3], [9, 2], [14, 0x04], [10, 0x10]];
  for (const p of used) {
    for (let r = 0; r < s.patlen; r++) {
      for (let v = 0; v < 5; v++) {
        if (rnd(3)) continue;
        const f = fx[rnd(fx.length)];
        const note = rnd(9) ? 25 + rnd(48) : NOTE_OFF;
        const c = { note, ins: 1 + rnd(15), vol: rnd(4) ? null : 5 + rnd(11), fx: f ? f[0] : null, param: f ? f[1] : 0 };
        s.setCell(p, r, 3 + v, c);
        cells.push(c);
      }
    }
  }
  return s;
}
