// .ROM export: a cartridge image that plays the song on a real MSX or in an
// emulator. web/rom/songrom.bin is the player (replayer/songrom/songrom.asm,
// built by build.sh); the song's .MTK bytes go straight after it.
import { I_NEXT, I_SHAPE } from './mtk.js';
export const ROM_BASE = 0x4000, ROM_END = 0xC000;   // a cartridge uses pages 1-2

// how many bytes are left for a song after the player
export const romRoom = (template) => ROM_END - ROM_BASE - template.length;

// template: the player bytes; song: a Song. Returns { rom, patterns, size }
// or throws when the song does not fit.
// the sample drums the song can play: those of the PSG instruments its
// patterns play (instrument 1 too: each voice starts with it), and of the
// instruments they chain to
export function playedSamples(song) {
  const ins = new Set([1]);
  for (let p = 0; p < song.usedPatterns(); p++) {
    for (let r = 0; r < song.patlen; r++) for (let v = 0; v < 3; v++) { const i = song.getCell(p, r, v).ins; if (i) ins.add(i); }
  }
  for (const i of [...ins]) {                // follow the chains
    let n = song.insByte(i, I_NEXT) & 15;
    while (n && !ins.has(n)) { ins.add(n); n = song.insByte(n, I_NEXT) & 15; }
  }
  return new Set([...ins].map((i) => song.insByte(i, I_SHAPE) >> 4).filter((k) => k));
}

export function makeRom(template, song) {
  const c = song.compacted();                // only the patterns that play
  const keep = playedSamples(c);             // and the sample drums they play
  for (let k = 1; k < 16; k++) if (!keep.has(k) && c.sampleLength(k)) c.setSample(k, []);
  const mtk = c.toMTK();
  const used = template.length + mtk.length;
  if (used > ROM_END - ROM_BASE) {
    let smp = 0;
    for (let k = 1; k < 16; k++) smp += (c.sampleLength(k) + 1) >> 1;
    throw new Error(`The song is too big for a cartridge: it plays ${c.usedPatterns()} different patterns`
      + `${smp ? ` and has ${smp} bytes of sample drums` : ''}; it is ${used - (ROM_END - ROM_BASE)} bytes over 32KB. `
      + `Reuse patterns in the playlist${smp ? ' or use shorter samples' : ''} to make it fit.`);
  }
  const size = used <= 0x4000 ? 0x4000 : 0x8000;
  const rom = new Uint8Array(size).fill(0xff);
  rom.set(template, 0);
  rom.set(mtk, template.length);
  return { rom, patterns: c.usedPatterns(), size };
}

let cached = null;
export async function loadTemplate() {
  if (!cached) {
    const r = await fetch(new URL('../rom/songrom.bin', import.meta.url));
    if (!r.ok) throw new Error('The cartridge player could not be loaded');
    cached = new Uint8Array(await r.arrayBuffer());
  }
  return cached;
}
