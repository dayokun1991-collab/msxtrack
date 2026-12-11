// Checks .mid import and export (web/js/midifile.js):
//  - songs exported as MIDI read back to the same notes at the same times
//  - a hand-made MIDI file (running status, note-on velocity 0, chords,
//    General MIDI drums, tempo) imports as expected
// usage: node test/web/midi_test.mjs
import { readFileSync } from 'node:fs';
import { Song, NOTE_OFF } from '../../web/js/mtk.js';
import { parseMidi, songToMidi, midiToSong, defaultVoices, toMidiNote } from '../../web/js/midifile.js';

let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };

// the notes a song plays, per voice: [{ row, note }] (rows from the start)
function stream(song, withIns = false) {
  const out = [[], [], []], ins = [0, 0, 0];
  let row = 0;
  for (let pos = 0; pos < song.length; pos++) {
    const p = song.order(pos);
    let last = song.patlen;
    for (let r = 0; r < last; r++, row++) for (let v = 0; v < 3; v++) {
      const c = song.getCell(p, r, v);
      if (c.fx === 0xd) last = Math.min(last, r + 1);
      if (c.ins) ins[v] = c.ins;
      if (c.note && c.note !== NOTE_OFF) out[v].push(`${row}:${c.note}${withIns ? `:${ins[v]}` : ''}`);
    }
  }
  return out;
}

for (const path of ['web/songs/demo.mtk', 'songs/neon_run.mtk', 'songs/pixel_sunrise.mtk']) {
  const song = Song.fromMTK(readFileSync(path));
  const mid = songToMidi(song);
  const m = parseMidi(mid);
  const name = path.split('/').pop();
  check(`${name}: MIDI header, 96 ticks per beat`, String.fromCharCode(...mid.subarray(0, 4)) === 'MThd' && m.ppq === 96);
  const fps = 59.923, bpm = 60e6 / m.tempo;
  check(`${name}: tempo from the speed`, Math.abs(bpm - (fps * 60) / (song.speed * 4)) < 0.5, bpm.toFixed(1));
  // each track is "A PLUCK" etc.: send it back to its voice
  const voices = defaultVoices(m.groups), sounds = {};
  for (const g of m.groups) sounds[g.key] = [...Array(16).keys()].find((i) => i && song.insName(i) === g.name.slice(2));
  check(`${name}: MSXTRACK's tracks go back to their voices`, m.groups.every((g) => voices[g.key] === 'ABC'.indexOf(g.name[0])));
  check(`${name}: one named track per voice and instrument`, m.groups.every((g) => /^[ABC] /.test(g.name)), m.groups.map((g) => g.name).join(', '));
  const { song: back, cut } = midiToSong(m, { voices, sounds, drums: [{ ins: 6, note: 25 }, { ins: 7, note: 37 }, { ins: 8, note: 61 }], base: song });
  const a = stream(song, true), b = stream(back, true);
  for (let v = 0; v < 3; v++) {
    check(`${name}: voice ${'ABC'[v]} has the same notes and sounds at the same rows`, a[v].join() === b[v].join(), `${a[v].length} notes`);
  }
  check(`${name}: nothing cut`, cut === 0);
  check(`${name}: the speed comes back`, back.speed === song.speed, `${back.speed}`);
}

// ---- a hand-made file ----
const bytes = [];
const vlq = (n) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
const trk = (evs) => { const d = evs.flat(); return [0x4d, 0x54, 0x72, 0x6b, 0, 0, (d.length >> 8) & 255, d.length & 255, ...d]; };
const PPQ = 480, Q = PPQ / 4;   // a 16th note = one row
bytes.push(0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, PPQ >> 8, PPQ & 255);
// tempo 150 BPM
bytes.push(...trk([[0, 0xff, 0x51, 3, 0x06, 0x1a, 0x80], [0, 0xff, 0x2f, 0]]));
// melody on channel 1 with running status and note-on velocity 0 as note-off:
// C4 for 2 rows, a chord E4+G4 (G4 wins) for 4 rows, then a rest, C5 to the end
bytes.push(...trk([
  [0, 0xff, 0x03, 4, ...Array.from('LEAD', (c) => c.charCodeAt(0))],
  [0, 0x91, 60, 100], [...vlq(2 * Q), 60, 0],
  [0, 64, 90], [0, 67, 90], [...vlq(4 * Q), 64, 0], [0, 67, 0],
  [...vlq(2 * Q), 72, 80], [...vlq(Q), 0x81, 72, 0],
  [0, 0xff, 0x2f, 0],
]));
// drums on channel 10: kick, hat, snare, hat on rows 0, 2, 4, 6
bytes.push(...trk([
  [0, 0x99, 36, 100], [...vlq(Q), 36, 0], [...vlq(Q), 42, 100], [...vlq(Q), 42, 0],
  [...vlq(Q), 38, 100], [...vlq(Q), 38, 0], [...vlq(Q), 42, 100], [...vlq(Q), 42, 0],
  [0, 0xff, 0x2f, 0],
]));
const m = parseMidi(new Uint8Array(bytes));
check('hand-made: two note groups found (lead, drums)', m.groups.length === 2 && m.groups.some((g) => g.name === 'LEAD') && m.groups.some((g) => g.drums));
check('hand-made: tempo 150 BPM', Math.round(60e6 / m.tempo) === 150);
const dv = defaultVoices(m.groups);
check('hand-made: the lead gets voice A, the drums voice B', dv[m.groups.find((g) => !g.drums).key] === 0 && dv[m.groups.find((g) => g.drums).key] === 1);
const base = Song.fromMTK(readFileSync('web/songs/demo.mtk'));
const lead = m.groups.find((g) => !g.drums).key;
const { song } = midiToSong(m, { voices: dv, sounds: { [lead]: 2 }, drums: [{ ins: 6, note: 25 }, { ins: 7, note: 37 }, { ins: 8, note: 61 }], base, name: 'HAND MADE' });
const c = (r, v) => song.getCell(0, r, v);
check('hand-made: C4 (note 37) with the lead instrument on row 0', c(0, 0).note === 37 && c(0, 0).ins === 2, JSON.stringify(c(0, 0)));
check('hand-made: a chord keeps its highest note (G4 = 44)', c(2, 0).note === 44, c(2, 0).note);
check('hand-made: a rest ends the chord with a note-off on row 6', c(6, 0).note === NOTE_OFF);
check('hand-made: C5 on row 8', c(8, 0).note === 49);
check('hand-made: drums on voice B: kick, hat, snare, hat', [0, 2, 4, 6].map((r) => c(r, 1).ins).join() === '6,8,7,8');
check('hand-made: drums get no note-offs', [1, 3, 5, 7].every((r) => !c(r, 1).note));
check('hand-made: speed for 150 BPM at 60 Hz (6)', song.speed === 6, song.speed);
check('hand-made: the name', song.name === 'HAND MADE');
check('MSX note 37 is MIDI 60 (middle C)', toMidiNote(37) === 60);

// ---- tempo changes, a re-struck note, the old song's groove ----
{
  const b2 = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, PPQ >> 8, PPQ & 255];
  // 150 BPM, then 75 BPM at row 32
  b2.push(...trk([[0, 0xff, 0x51, 3, 0x06, 0x1a, 0x80], [...vlq(32 * Q), 0xff, 0x51, 3, 0x0c, 0x35, 0x00], [0, 0xff, 0x2f, 0]]));
  // C4 on at row 0, struck again at row 2, the first off at row 4, the second at row 20
  b2.push(...trk([
    [0, 0x90, 60, 100], [...vlq(2 * Q), 60, 90], [...vlq(2 * Q), 0x80, 60, 0], [...vlq(16 * Q), 60, 0],
    [...vlq(24 * Q), 0x90, 64, 90], [...vlq(Q), 0x80, 64, 0],
    [0, 0xff, 0x2f, 0],
  ]));
  const m2 = parseMidi(new Uint8Array(b2));
  check('tempo changes are read', m2.tempos.length === 2 && m2.tempos[1].tick === 32 * Q, JSON.stringify(m2.tempos));
  const grooved = Song.fromMTK(readFileSync('web/songs/demo.mtk'));
  grooved.groove = [8, 4];
  const g2 = m2.groups[0].key;
  const { song: s2 } = midiToSong(m2, { voices: { [g2]: 0 }, sounds: { [g2]: 2 }, drums: [], base: grooved, name: 'T' });
  check('import: the old song\'s groove is not kept', s2.groove.length === 0, s2.groove.join(' '));
  check('import: speed 6 for 150 BPM', s2.speed === 6, s2.speed);
  const f = s2.getCell(0, 32, 0);
  check('import: the tempo change becomes F0C on row 32', f.fx === 0xf && f.param === 12, JSON.stringify(f));
  check('import: a re-struck note keeps its own length (no note-off on row 4)', s2.getCell(0, 2, 0).note === 37 && s2.getCell(0, 4, 0).note === 0);
  check('import: it ends on row 20', s2.getCell(0, 20, 0).note === NOTE_OFF);
}

// ---- export: Dxx starts the next position at its row, Bxx jumps, groove tempo ----
{
  const s = Song.fromMTK(readFileSync('web/songs/new.mtk'));
  const E = { note: 0, ins: 0, vol: null, fx: null, param: 0 };
  for (let p = 0; p < 3; p++) for (let r = 0; r < s.patlen; r++) for (let v = 0; v < 3; v++) s.setCell(p, r, v, E);
  s.setCell(0, 0, 0, { note: 37, ins: 1, vol: null, fx: null, param: 0 });
  s.setCell(0, 3, 1, { ...E, fx: 0xd, param: 8 });          // break to row 8 of the next position
  s.setCell(1, 0, 0, { note: 61, ins: 1, vol: null, fx: null, param: 0 });   // skipped
  s.setCell(1, 8, 0, { note: 49, ins: 1, vol: null, fx: null, param: 0 });
  s.setCell(1, 9, 1, { ...E, fx: 0xb, param: 0 });          // jump back to the start: the end
  s.setCell(2, 0, 0, { note: 73, ins: 1, vol: null, fx: null, param: 0 });   // never played
  s.setOrder(0, 0); s.setOrder(1, 1); s.setOrder(2, 2); s.length = 3;
  s.speed = 3; s.groove = [8, 4];
  const mm = parseMidi(songToMidi(s, { hz: 60 }));
  const ons = mm.notes.map((n) => [n.tick / (96 / 4), n.note - 23]);
  check('export: Dxx skips the rows before its target row', ons.length === 2 && ons[0].join() === '0,37' && ons[1].join() === '4,49', JSON.stringify(ons));
  const bpm2 = 60e6 / mm.tempo;
  check('export: a groove plays at its average speed (8 4 -> 6 frames a row: 150 BPM)', Math.abs(bpm2 - 59.923 * 60 / 24) < 0.5, bpm2.toFixed(1));
}
// Cxx and 9xx: notes as long as they sound; the file lasts as long as the song
{
  const s = Song.fromMTK(readFileSync('web/songs/new.mtk'));
  const E = { note: 0, ins: 0, vol: null, fx: null, param: 0 };
  for (let r = 0; r < s.patlen; r++) for (let v = 0; v < 8; v++) s.setCell(0, r, v, E);
  s.patlen = 16; s.speed = 6; s.groove = []; s.setOrder(0, 0); s.length = 1;
  s.setCell(0, 0, 0, { note: 37, ins: 1, vol: null, fx: 0xc, param: 2 });    // cut after 2 frames
  s.setCell(0, 4, 0, { note: 39, ins: 1, vol: null, fx: 0x9, param: 3 });    // 3 frames late
  s.setCell(0, 6, 0, { note: 97, ins: 0, vol: null, fx: null, param: 0 });
  s.setCell(0, 8, 0, { note: 41, ins: 1, vol: null, fx: 0xc, param: 0 });    // cut at once: silent
  s.setCell(0, 12, 1, { note: 43, ins: 1, vol: null, fx: null, param: 0 });  // rings to the end
  const mm = parseMidi(songToMidi(s, { hz: 60 }));
  const ns = mm.notes.map((n) => [n.note - 23, n.tick, n.end]);           // 24 ticks a row, 4 a frame
  check('export: C02 makes a 2-frame note', ns.some(([n, a, b]) => n === 37 && a === 0 && b === 8), JSON.stringify(ns));
  check('export: 903 starts the note 3 frames late', ns.some(([n, a, b]) => n === 39 && a === 4 * 24 + 12 && b === 6 * 24), JSON.stringify(ns));
  check('export: a C00 note is left out', !ns.some(([n]) => n === 41), JSON.stringify(ns));
  check('export: the file ends where the song does', mm.end === 16 * 24 && ns.some(([n, , b]) => n === 43 && b === 16 * 24), mm.end);
  const back = midiToSong(mm, { voices: defaultVoices(mm.groups), sounds: {}, drums: [], base: Song.fromMTK(readFileSync('web/songs/new.mtk')), hz: 60 }).song;
  let rows = 0;
  for (let k = 0; k < back.length; k++) {
    const p = back.order(k);
    let last = back.patlen;
    for (let r = 0; r < last; r++) for (let v = 0; v < 3; v++) if (back.getCell(p, r, v).fx === 0xd) last = r + 1;
    rows += last;
  }
  check('import of it: the song is as long as the file (16 rows)', rows === 16, rows);
}
// an SCC song's MIDI file imports back to voices D-H, with the SCC sounds
{
  const { sccDefaults } = await import('../../web/js/sccdefaults.js');
  const { SCCINS } = await import('../../web/js/mtk.js');
  const s = Song.fromMTK(readFileSync('web/songs/new.mtk'));
  const E = { note: 0, ins: 0, vol: null, fx: null, param: 0 };
  for (let r = 0; r < s.patlen; r++) for (let v = 0; v < 8; v++) s.setCell(0, r, v, E);
  sccDefaults(s);
  s.setCell(0, 0, 0, { note: 37, ins: 1, vol: null, fx: null, param: 0 });
  s.setCell(0, 4, 3, { note: 49, ins: SCCINS + 2, vol: null, fx: null, param: 0 });
  s.setCell(0, 8, 7, { note: 61, ins: SCCINS + 3, vol: null, fx: null, param: 0 });
  s.setOrder(0, 0); s.length = 1;
  const mm = parseMidi(songToMidi(s, { hz: 60 }));
  const voices = defaultVoices(mm.groups);
  check('SCC tracks go back to their voices D-H', Object.values(voices).sort().join() === '0,3,7', JSON.stringify(voices));
  const sounds = {};
  for (const g of mm.groups) sounds[g.key] = g.name[0] === 'D' ? 2 : g.name[0] === 'H' ? 3 : 1;
  const { song } = midiToSong(mm, { voices, sounds, drums: [], base: Song.fromMTK(readFileSync('web/songs/new.mtk')), hz: 60 });
  const d = song.getCell(0, 4, 3), h = song.getCell(0, 8, 7);
  check('an imported SCC track plays its SCC instrument', d.note === 49 && d.ins === SCCINS + 2 && h.note === 61 && h.ins === SCCINS + 3, JSON.stringify([d, h]));
  check('the imported song has SCC sounds', song.usesScc() && song.insName(SCCINS + 2) !== '', song.insName(SCCINS + 2));
}

// files from other programs
{
  const vq = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };
  const tk = (evs) => { const d = evs.flat(); return [0x4d, 0x54, 0x72, 0x6b, 0, 0, (d.length >> 8) & 255, d.length & 255, ...d]; };
  const head = (n) => [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, n, 0, 96];
  // a SysEx message before the notes, an unknown chunk, a UTF-8 track name
  const name = [...new TextEncoder().encode('Bässe\u0001')];
  const f = [...head(1), 0x58, 0x59, 0x5a, 0x5a, 0, 0, 0, 3, 1, 2, 3, ...tk([
    [0, 0xf0, 5, 0x7e, 0x7f, 9, 1, 0xf7],
    [0, 0xff, 0x03, name.length, ...name],
    [0, 0x90, 60, 100], [...vq(24), 0x80, 60, 0], [0, 0xff, 0x2f, 0],
  ])];
  let mm = null, err = '';
  try { mm = parseMidi(new Uint8Array(f)); } catch (e) { err = e.message; }
  check('a SysEx message and an unknown chunk are skipped', mm && mm.notes.length === 1 && mm.notes[0].note === 60 && mm.notes[0].end === 24, err || JSON.stringify(mm?.notes));
  check('a UTF-8 track name, without control characters', mm?.groups[0]?.name === 'Bässe', mm?.groups[0]?.name);
  check('a whole file is not marked as cut short', mm && !mm.truncated);
  const cutFile = new Uint8Array(f.slice(0, f.length - 4));
  let cm = null;
  try { cm = parseMidi(cutFile); } catch { /* */ }
  check('a file cut short is marked so', cm && cm.truncated);
  // a tempo change: the song starts each loop at the first tempo again
  const t = [...head(1), ...tk([
    [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20], [0, 0x90, 60, 100], [...vq(24), 0x80, 60, 0],
    [...vq(72), 0xff, 0x51, 3, 0x03, 0xd0, 0x90], [0, 0x90, 62, 100], [...vq(96), 0x80, 62, 0], [0, 0xff, 0x2f, 0],
  ])];
  const tm = parseMidi(new Uint8Array(t));
  const base = Song.fromMTK(readFileSync('web/songs/new.mtk'));
  const { song } = midiToSong(tm, { voices: { [tm.groups[0].key]: 0 }, sounds: {}, drums: [], base, hz: 60 });
  const c0 = song.getCell(0, 0, 0);
  check('tempo changes: row 0 sets the first speed again (Fxx)', c0.fx === 0xf && c0.param === song.speed, JSON.stringify(c0));
  // drums never go on an SCC voice
  const dr = [...head(1), ...tk([[0, 0x99, 36, 100], [...vq(24), 0x89, 36, 0], [0, 0xff, 0x2f, 0]])];
  const dm = parseMidi(new Uint8Array(dr));
  const { song: ds } = midiToSong(dm, { voices: { [dm.groups[0].key]: 4 }, sounds: {}, drums: [{ ins: 6, note: 25 }, { ins: 7, note: 37 }, { ins: 8, note: 61 }], base, hz: 60 });
  check('drums sent to an SCC voice are left out', !ds.getCell(0, 0, 4).note);
  // the exported file names each track before its first note
  const s = Song.fromMTK(readFileSync('web/songs/demo.mtk'));
  const mid = songToMidi(s);
  let ok = true, o = 14;
  while (o < mid.length) {
    const len = (mid[o + 4] << 24) | (mid[o + 5] << 16) | (mid[o + 6] << 8) | mid[o + 7];
    if (o > 14 && mid[o + 8] === 0 && (mid[o + 9] & 0xf0) !== 0xf0) ok = false;   // first event at tick 0 is a note
    o += 8 + len;
  }
  check('exported MIDI: the track name comes before the notes at tick 0', ok);
}

let threw = false;
try { parseMidi(new Uint8Array([1, 2, 3])); } catch { threw = true; }
check('not a MIDI file: a clear error', threw);

console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
