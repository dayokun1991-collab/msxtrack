// A test song that uses the instrument and pattern extensions: groove,
// chained instruments, fine pitch steps and the second effect column.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Song, I_NEXT, I_LEN, I_LOOP, I_SPEED, I_STEPS, STEPSZ } from '../../web/js/mtk.js';
import { root } from './harness.mjs';

export function extSong() {
  const s = Song.fromMTK(readFileSync(path.join(root, 'replayer/example/demo.mtk')));
  s.patlen = 64;                       // rows past 42 check the row * 6 offset
  s.groove = [9, 3, 7, 5];
  // pluck (2) runs on into the coin (12); jump (13) and coin chain in a circle
  s.setInsByte(2, I_NEXT, 12);
  s.setInsByte(13, I_NEXT, 12);
  s.setInsByte(12, I_NEXT, 13);
  // square (1): fine pitch steps (F flag) around the note, looping
  s.setInsByte(1, I_LEN, 4); s.setInsByte(1, I_LOOP, 0); s.setInsByte(1, I_SPEED, 2);
  [[15, 0, 3, 0, 9], [14, 0, -3, 0, 9], [13, 0, 6, 0, 9], [14, 0, 0, 0, 1]].forEach((st, k) =>
    st.forEach((v, f) => s.setStepByte(1, k, f, v)));
  // the bass sweeps normally but with a fine step in between
  s.setStepByte(3, 1, 2, 5); s.setStepByte(3, 1, 4, 9);
  // second effect column: a spread of effects on every voice
  const fx = [[0, 0x37], [4, 0x46], [10, 0x0f], [3, 0x10], [1, 0x08], [14, 0x05], [12, 3], [8, 0x10], [2, 0x04], [10, 0x20], [0, 0]];
  const used = new Set(); for (let i = 0; i < s.length; i++) used.add(s.order(i));
  let k = 0;
  for (const p of used) {
    for (let r = 0; r < s.patlen; r += 3) {
      const [f, prm] = fx[k++ % fx.length];
      s.setFx2(p, r, k % 3, f, prm);
    }
  }
  // two running effects at once: vibrato + volume slide, arpeggio + vibrato,
  // a delayed note that keeps its row's second effect, portamento from col 2
  const p0 = s.order(0);
  s.setCell(p0, 1, 0, { note: 49, ins: 1, vol: null, fx: 4, param: 0x46 }); s.setFx2(p0, 1, 0, 10, 0x01);
  s.setCell(p0, 4, 1, { note: 52, ins: 1, vol: null, fx: 0, param: 0x37 }); s.setFx2(p0, 4, 1, 4, 0x24);
  s.setCell(p0, 7, 2, { note: 44, ins: 1, vol: null, fx: 9, param: 2 }); s.setFx2(p0, 7, 2, 4, 0x34);
  s.setCell(p0, 10, 0, { note: 0, ins: 0, vol: null, fx: null, param: 0 }); s.setFx2(p0, 10, 0, 3, 0x20);
  s.setCell(p0, 11, 0, { note: 61, ins: 0, vol: null, fx: 4, param: 0x23 }); s.setFx2(p0, 11, 0, null, 0);
  // late in the song a speed change turns the groove off
  s.setFx2([...used][2], 20, 1, 15, 5);
  return s;
}
