// Checks the song extensions (groove, chained instruments, fine pitch, the
// second effect column) play the same in the web engine and the Z80 replayer.
// usage: node test/replayer/ext_equiv.mjs [machine]
import { Song } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';
import { runReplayer, diffFrame } from './harness.mjs';
import { extSong } from './ext_song.mjs';

const machine = process.argv[2] || 'C-BIOS_MSX1';
const FRAMES = 3000;
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

const song = extSong();
const mtk = song.toMTK();
const back = Song.fromMTK(mtk);
check('.MTK with extensions reads back the same', back.data.every((b, i) => b === song.data[i]), `${mtk.length} bytes`);
check('a plain song has no extension trailer', Song.fromMTK(new Song(song.data.subarray(0, 1696)).toMTK()).extChunks().length === 0);
const ref = runReplayer(mtk, { frames: FRAMES, machine });
const e = new Engine(back.data);
e.playStart(1, 0, 0);
let r13 = 0, compared = 0;
const bad = [];
for (let n = 1; n <= FRAMES; n++) {
  if (e.frame()) r13 = e.reg[13];
  const a = ref.get(n), b = Array.from(e.reg);
  b[13] = r13;
  if (!a) continue;
  compared++;
  const d = diffFrame(a, b);
  if (d !== undefined) bad.push(`frame ${n} R${d}: z80=${a[d]} js=${b[d]}`);
}
check(`groove, chains, fine pitch and 2nd effects on ${machine}: ${compared} frames compared, ${bad.length} differ`, !bad.length && compared >= FRAMES - 5);
bad.slice(0, 8).forEach((s) => console.log('  ' + s));
// and the extensions really change the sound
const plain = new Engine(Song.fromMTK(new Song(back.data.subarray(0, 1696 + 64 * 768)).toMTK()).data);
plain.playStart(1, 0, 0);
const e2 = new Engine(back.data); e2.playStart(1, 0, 0);
let differ = 0;
for (let n = 0; n < 600; n++) { plain.frame(); e2.frame(); if (plain.reg.some((v, i) => v !== e2.reg[i])) differ++; }
check('the extensions change the sound', differ > 200, `${differ} of 600 frames`);
console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
