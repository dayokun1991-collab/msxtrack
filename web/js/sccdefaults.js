// Starting sounds for the Konami SCC voices: 32 waveforms and 15 instruments,
// put in a song that has none yet. A waveform is 32 signed samples.
import { NWAVES, WAVESZ, SCCIBASE, SCCWBASE, INSSZ, I_LEN, I_LOOP, I_SPEED, I_NAME, I_STEPS, STEPSZ } from './mtk.js';

const W = (f) => Array.from({ length: WAVESZ }, (_, i) => Math.max(-128, Math.min(127, Math.round(f(i / WAVESZ) * 127))));
const harm = (amps) => (t) => amps.reduce((a, v, k) => a + v * Math.sin(2 * Math.PI * (k + 1) * t), 0) / amps.reduce((a, v) => a + Math.abs(v), 0);
export const WAVES = [
  ['SINE', W((t) => Math.sin(2 * Math.PI * t))],
  ['TRIANGLE', W((t) => (t < 0.5 ? 4 * t - 1 : 3 - 4 * t))],
  ['SAW', W((t) => 2 * t - 1)],
  ['SQUARE', W((t) => (t < 0.5 ? 1 : -1))],
  ['PULSE 25', W((t) => (t < 0.25 ? 1 : -1))],
  ['PULSE 12', W((t) => (t < 0.125 ? 1 : -1))],
  ['ORGAN', W(harm([1, 0.5, 0.33, 0, 0.25]))],
  ['BRASS', W(harm([1, 0.8, 0.6, 0.45, 0.3, 0.2]))],
  ['FLUTE', W(harm([1, 0.12, 0.05]))],
  ['BELL', W(harm([1, 0, 0.6, 0, 0, 0.4, 0, 0.3]))],
  ['BASS', W(harm([1, 0.7, 0.2, 0.1]))],
  ['NASAL', W(harm([0.3, 1, 0.2, 0.7]))],
  ['HOLLOW', W(harm([1, 0, 0.5, 0, 0.3]))],
  ['DOUBLE', W((t) => Math.sin(4 * Math.PI * t))],
  ['STRINGS', W(harm([1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14]))],
  ['VOICE', W(harm([0.4, 1, 0.6, 0.1, 0.3]))],
];
while (WAVES.length < NWAVES) WAVES.push([`WAVE ${WAVES.length}`, new Array(WAVESZ).fill(0)]);

// [name, speed, loop, steps: [volume, arp, sweep, wave, flags]]
const T = 1;
const INSTRUMENTS = [
  ['SINE', 1, 0, [[15, 0, 0, 0, T]]],
  ['SAW LEAD', 2, 3, [[15, 0, 0, 2, T], [14, 0, 0, 2, T], [13, 0, 0, 2, T], [12, 0, 0, 2, T]]],
  ['SQUARE', 2, 2, [[15, 0, 0, 3, T], [13, 0, 0, 3, T], [12, 0, 0, 3, T]]],
  ['ORGAN', 1, 0, [[13, 0, 0, 6, T]]],
  ['BRASS', 2, 4, [[9, 0, 0, 7, T], [12, 0, 0, 7, T], [14, 0, 0, 7, T], [14, 0, 0, 7, T], [13, 0, 0, 7, T]]],
  ['BASS', 2, 3, [[15, 0, 0, 10, T], [14, 0, 0, 10, T], [13, 0, 0, 10, T], [12, 0, 0, 10, T]]],
  ['FLUTE', 3, 2, [[10, 0, 0, 8, T], [13, 0, 0, 8, T], [12, 0, 0, 8, T]]],
  ['BELL', 3, 255, [[15, 0, 0, 9, T], [13, 0, 0, 9, T], [11, 0, 0, 9, T], [9, 0, 0, 9, T], [7, 0, 0, 9, T], [5, 0, 0, 9, T], [3, 0, 0, 9, T], [1, 0, 0, 9, T]]],
  ['STRINGS', 4, 3, [[6, 0, 0, 14, T], [10, 0, 0, 14, T], [12, 0, 0, 14, T], [12, 0, 0, 14, T]]],
  ['PLUCK', 2, 255, [[15, 0, 0, 4, T], [13, 0, 0, 5, T], [11, 0, 0, 3, T], [9, 0, 0, 0, T], [6, 0, 0, 0, T], [3, 0, 0, 0, T]]],
  ['ARP MAJ', 1, 0, [[13, 0, 0, 2, T], [13, 4, 0, 2, T], [13, 7, 0, 2, T]]],
  ['ARP MIN', 1, 0, [[13, 0, 0, 3, T], [13, 3, 0, 3, T], [13, 7, 0, 3, T]]],
  ['VOICE', 2, 2, [[11, 0, 0, 15, T], [13, 0, 0, 15, T], [12, 0, 0, 15, T]]],
  ['TRIANGLE', 1, 0, [[15, 0, 0, 1, T]]],
  ['ECHO', 3, 255, [[14, 0, 0, 11, T], [9, 0, 0, 11, T], [11, 0, 0, 11, T], [6, 0, 0, 11, T], [8, 0, 0, 11, T], [4, 0, 0, 11, T], [5, 0, 0, 11, T], [2, 0, 0, 11, T]]],
];

// fill the SCC waveforms and instruments, if the song has none
export function sccDefaults(song) {
  const d = song.data;
  if (d.subarray(SCCIBASE, SCCWBASE + NWAVES * WAVESZ).some((x) => x)) return false;
  WAVES.forEach(([, w], k) => song.setWave(k, w));
  INSTRUMENTS.forEach(([name, speed, loop, steps], k) => {
    const o = SCCIBASE + (k + 1) * INSSZ;
    d[o + I_LEN] = steps.length; d[o + I_LOOP] = loop; d[o + I_SPEED] = speed;
    for (let j = 0; j < 8; j++) d[o + I_NAME + j] = j < name.length ? name.charCodeAt(j) : 32;
    steps.forEach((st, j) => st.forEach((v, f) => { d[o + I_STEPS + j * STEPSZ + f] = v & 255; }));
  });
  return true;
}

// true when the song's SCC sounds are the starting ones above (or none):
// a song with the SCC switched off then has nothing of its own to keep
export function sccIsDefault(song) {
  const a = SCCIBASE, b = SCCWBASE + NWAVES * WAVESZ, d = song.data;
  if (!d.subarray(a, b).some((x) => x)) return true;
  const t = { data: new Uint8Array(d.length), setWave: song.setWave, waveOffset: song.waveOffset };
  sccDefaults(t);
  for (let i = a; i < b; i++) if (d[i] !== t.data[i]) return false;
  return true;
}
