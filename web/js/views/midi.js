// MIDI: play and record from a MIDI keyboard (Web MIDI), and import .mid
// files onto the three MSX voices.
import { NOTE_OFF, clamp } from '../mtk.js';
import { parseMidi, midiToSong, defaultVoices, fromMidiNote } from '../midifile.js';
import { app, $, hex, edit, jam, jamOff, loadSong, showStatus } from '../core.js';
import { enterNote } from './tracker.js';

// ---------------------------------------------------------------------------
// a MIDI keyboard
// ---------------------------------------------------------------------------
let voiceOf = () => 0;                 // the voice the keys play (set by app.js)
const held = new Map();                // MIDI note -> { voice, note, pat, row }

export function setMidiVoice(fn) { voiceOf = fn; }

// one MIDI message (also used by the tests)
export function midiMessage(data) {
  const [st, d1, d2] = data;
  const kind = st & 0xf0;
  if (kind === 0x90 && d2 > 0) noteOn(d1);
  else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) noteOff(d1);
}

function noteOn(m) {
  const note = fromMidiNote(m);
  if (note < 1 || note > 96) return;
  const v = voiceOf();
  const h = { voice: v, note, pat: -1, row: -1 };
  held.set(m, h);
  jam(note, v);
  if (!app.rec) return;
  if (app.playing && app.playRow >= 0) {
    // live recording: the note goes on the row that is playing
    h.pat = app.playPat; h.row = app.playRow;
    edit(() => app.song.setCell(h.pat, h.row, v, { ...app.song.getCell(h.pat, h.row, v), note, ins: app.ins }));
  } else if (app.view === 'tracker') {
    enterNote(note);                    // step recording at the cursor
  }
}

function noteOff(m) {
  const h = held.get(m);
  if (!h) return;
  held.delete(m);
  if (![...held.values()].some((x) => x.voice === h.voice)) jamOff(h.voice);
  // a recorded note ends where the key is let go (if nothing is there)
  if (h.row >= 0 && app.playing && app.playPat === h.pat && app.playRow > h.row) {
    const c = app.song.getCell(h.pat, app.playRow, h.voice);
    if (!c.note) edit(() => app.song.setCell(h.pat, app.playRow, h.voice, { ...c, note: NOTE_OFF }));
  }
}

let access = null;
async function connect() {
  if (!navigator.requestMIDIAccess) { showStatus('This browser has no Web MIDI (try Chrome or Edge)'); return; }
  try {
    access = access || await navigator.requestMIDIAccess();
  } catch {
    showStatus('MIDI access was not allowed');
    return;
  }
  const hook = () => {
    let n = 0;
    for (const input of access.inputs.values()) { input.onmidimessage = (e) => midiMessage(e.data); n++; }
    $('btn-midi').classList.toggle('on', n > 0);
    $('btn-midi').setAttribute('aria-pressed', n > 0);
    return n;
  };
  access.onstatechange = hook;
  const n = hook();
  showStatus(n ? `MIDI: ${n} keyboard${n > 1 ? 's' : ''} connected – play to hear, REC + play to record`
    : 'MIDI: no keyboard found – plug one in');
}
$('btn-midi').onclick = connect;

// ---------------------------------------------------------------------------
// importing a .mid file
// ---------------------------------------------------------------------------
const dlg = $('dlg-midi');
let parsed = null, fileName = '';

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const midiName = (m) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
const findIns = (re, fallback) => {
  for (let i = 1; i < 16; i++) if (re.test(app.song.insName(i))) return i;
  return fallback;
};

export function openMidiImport(buf, name) {
  parsed = parseMidi(buf);
  if (!parsed.notes.length) throw new Error('The MIDI file has no notes');
  fileName = name.replace(/\.midi?$/i, '');
  const voices = defaultVoices(parsed.groups);
  const opts = (sel) => ['Voice A', 'Voice B', 'Voice C', '— leave out'].map((t, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${t}</option>`).join('');
  // a sound for each track: one of the same name (MSXTRACK's own files),
  // else the bass for low parts and a lead for the others
  const lead = findIns(/PLUCK|LEAD|SQUARE/, 1), bass = findIns(/^BASS/, 3);
  const soundFor = (g) => {
    const named = g.name.replace(/^[ABC] /, '').toUpperCase();
    for (let i = 1; i < 16; i++) if (named && app.song.insName(i) === named) return i;
    return g.hi < 60 ? bass : lead;
  };
  const insOpts = (sel) => Array.from({ length: 15 }, (_, k) => k + 1)
    .map((i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${hex(i, 1)} ${app.song.insName(i)}</option>`).join('');
  $('mi-groups').innerHTML = `<tr><th>Track</th><th>Notes</th><th>Range</th><th>Voice</th><th>Sound</th></tr>${parsed.groups.map((g) => {
    const nm = g.name || `Track ${g.track + 1}`;
    return `<tr><td>${nm} <small>ch ${g.ch + 1}${g.drums ? ' · drums' : ''}</small></td>
      <td>${g.count}</td><td>${g.drums ? '' : `${midiName(g.lo)}–${midiName(g.hi)}`}</td>
      <td><select data-g="${g.key}" aria-label="Voice for ${nm}">${opts(voices[g.key] ?? 3)}</select></td>
      <td>${g.drums ? '<small>kick, snare, hi-hat</small>' : `<select data-s="${g.key}" aria-label="Sound for ${nm}">${insOpts(soundFor(g))}</select>`}</td></tr>`;
  }).join('')}`;
  $('mi-bpm').textContent = `${Math.round(60e6 / parsed.tempo)} BPM`;
  $('mi-msg').textContent = '';
  dlg.showModal();
}

$('mi-go').addEventListener('click', (e) => {
  e.preventDefault();
  const voices = {};
  dlg.querySelectorAll('[data-g]').forEach((s) => { if (+s.value < 3) voices[s.dataset.g] = +s.value; });
  if (!Object.keys(voices).length) { $('mi-msg').textContent = 'Choose a voice for at least one track.'; return; }
  const sounds = {};
  dlg.querySelectorAll('[data-s]').forEach((s) => { sounds[s.dataset.s] = +s.value; });
  const rackNote = (i, n) => app.rack.find((c) => c.ins === i)?.note || n;
  const kick = findIns(/KICK/, 6), snare = findIns(/SNARE/, 7), hat = findIns(/HAT/, 8);
  const drums = [{ ins: kick, note: rackNote(kick, 25) }, { ins: snare, note: rackNote(snare, 37) }, { ins: hat, note: rackNote(hat, 61) }];
  const { song, cut } = midiToSong(parsed, {
    voices, sounds, drums, base: app.song, hz: app.hz,
    rowsPerBeat: +$('mi-rows').value, transpose: clamp(+$('mi-tr').value || 0, -48, 48), name: fileName.toUpperCase(),
  });
  dlg.close();
  loadSong(song, `Imported ${fileName}: ${song.length} positions${cut ? ` (the last ${cut} rows did not fit)` : ''}`);
  app.saved = false;
});

