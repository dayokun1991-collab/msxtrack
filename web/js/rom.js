// .ROM export: a cartridge image that plays the song on a real MSX or in an
// emulator. web/rom/songrom.bin is the player (replayer/songrom/songrom.asm,
// built by build.sh); the song's .MTK bytes go straight after it.
export const ROM_BASE = 0x4000, ROM_END = 0xC000;   // a cartridge uses pages 1-2

// how many bytes are left for a song after the player
export const romRoom = (template) => ROM_END - ROM_BASE - template.length;

// template: the player bytes; song: a Song. Returns { rom, patterns, size }
// or throws when the song does not fit.
export function makeRom(template, song) {
  const c = song.compacted();                // only the patterns that play
  const mtk = c.toMTK();
  const used = template.length + mtk.length;
  if (used > ROM_END - ROM_BASE) {
    const per = 768, over = Math.ceil((used - (ROM_END - ROM_BASE)) / per);
    throw new Error(`The song is too big for a cartridge: it plays ${c.usedPatterns()} different patterns; `
      + `a 32KB ROM holds ${c.usedPatterns() - over}. Reuse patterns in the playlist to make it fit.`);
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
