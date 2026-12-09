// The sound effects test/sfx/sfx_equiv.mjs fires over the demo song:
// [frame, instrument (0 = mtk_sfx_stop), note, channel]
export const FRAMES = 1400;
export const SCHEDULE = [
  [20, 10, 49, 2],    // laser, ends by itself
  [60, 11, 37, 0],    // explosion (noise, speed 4)
  [110, 4, 49, 1],    // arpeggio, loops until stopped
  [170, 0, 0, 0],     // stop
  [200, 9, 25, 2],    // buzz bass: hardware envelope, loops
  [260, 6, 37, 0],    // kick replaces the looping effect
  [300, 12, 61, 1],   // coin
  [330, 13, 49, 1],   // jump: replaced half-way
  [335, 7, 49, 1],    // snare
  [400, 15, 49, 2],   // siren loops
  [520, 0, 0, 0],
  [560, 14, 37, 0],   // pad loops
  [700, 8, 49, 0],    // hi-hat replaces it
  [720, 2, 85, 2],    // pluck high
  [760, 3, 13, 1],    // bass low, loops
  [900, 1, 96, 0],    // square at the top note replaces it, loops
  [1000, 5, 1, 2],    // arp at the lowest note
  [1100, 0, 0, 0],
  [1150, 10, 49, 1], [1152, 10, 51, 1], [1154, 10, 53, 1],   // re-fired quickly
  [1250, 11, 25, 2],
];
