// Checks that the web engine's sound effects (Engine.sfx) write the same PSG
// registers as the game replayer's mtk_sfx, frame by frame, over the demo.
// usage: node test/replayer/sfx_equiv.mjs [machine]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Song } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';
import { SCHEDULE, FRAMES } from './sfx_schedule.mjs';
import { runReplayer, diffFrame, root } from './harness.mjs';

const machine = process.argv[2] || 'C-BIOS_MSX1';
const mtk = new Uint8Array(readFileSync(path.join(root, 'replayer/example/demo.mtk')));
// chained instruments as effects: the laser (10) goes on into the coin (12),
// and the jump (13) into itself (a chain that goes round: until replaced)
const INS = 8 + 32 + 128;
mtk[INS + 10 * 96 + 7] = 12;
mtk[INS + 13 * 96 + 7] = 13;
const ref = runReplayer(mtk, { frames: FRAMES, schedule: SCHEDULE, machine });
const e = new Engine(Song.fromMTK(mtk).data);
e.playStart(1, 0, 0);
let k = 0, r13 = 0, compared = 0, sfxFrames = 0;
const bad = [];
for (let n = 1; n <= FRAMES; n++) {
  if (e.frame()) r13 = e.reg[13];
  if (e.sfxOn) sfxFrames++;
  const a = ref.get(n), b = Array.from(e.reg);
  b[13] = r13;
  if (a) {
    compared++;
    const d = diffFrame(a, b);
    if (d !== undefined) bad.push(`frame ${n} R${d}: z80=${a[d]} js=${b[d]}`);
  }
  while (k < SCHEDULE.length && SCHEDULE[k][0] === n) {
    const [, i, note, c] = SCHEDULE[k++];
    if (i) e.sfx(i, note, c); else e.sfxStop();
  }
}
const fail = bad.length || compared < FRAMES - 5;
console.log(`${fail ? 'FAIL' : 'PASS'} sound effects over the music on ${machine}: ${compared} frames compared, ${bad.length} differ, effects sounding in ${sfxFrames} frames`);
bad.slice(0, 8).forEach((s) => console.log('  ' + s));
console.log(`RESULT fails=${fail ? 1 : 0}`);
process.exit(fail ? 1 : 0);
