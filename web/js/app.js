// MSXTRACK Studio: an FL Studio-style editor for MSX music.
import { Song, MAXPAT, clamp } from './mtk.js';
import { FX } from './hints.js';
import { sccIsDefault } from './sccdefaults.js';
import { renderSong, toWav, toMp3, MAX_SECONDS } from './export.js';
import { makeRom, loadTemplate } from './rom.js';
import { makeVgm } from './vgm.js';
import { songToMidi } from './midifile.js';
import { openMidiImport, setMidiVoice, midiMessage } from './views/midi.js';
import './views/sfx.js';
import {
  app, $, hex, audio, registerView, renderAll, emit, edit, undoRedo, togglePlay, stop, play, jam, jamOff,
  loadSong, fetchSong, confirmDiscard, restoreSong, restoreUI, saveUI, saveNow, showStatus, patColor, isSccIns, setVal, updateTitle,
} from './core.js';
import './views/browser.js';
import './views/playlist.js';
import './views/rack.js';
import { onRollEdit } from './views/pianoroll.js';
import { trackerKey, noteFromCode, buildPiano, grid, updateHint } from './views/tracker.js';
import { setIns, setInsUi } from './views/instrument.js';
import './views/mixer.js';

// ---------------------------------------------------------------------------
// transport
// ---------------------------------------------------------------------------
function setMode(mode) {
  app.mode = mode;
  $('mode-pat').setAttribute('aria-checked', mode === 'pat');
  $('mode-song').setAttribute('aria-checked', mode === 'song');
  saveUI();
  if (app.playing) { stop(); play(); }
  updateLcd();
}
$('mode-pat').onclick = () => setMode('pat');
$('mode-song').onclick = () => setMode('song');
$('btn-play').onclick = () => togglePlay();
$('btn-stop').onclick = () => stop();
function setRec(on) {
  app.rec = on;
  const b = $('btn-rec');
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
  updateHint();
  showStatus(on ? 'Recording: typing in the tracker writes notes' : 'Jam: keys only play notes');
}
$('btn-rec').onclick = () => { setRec(!app.rec); if (app.view === 'tracker') grid.focus(); };   // typing goes on into the tracker
$('btn-follow').onclick = () => {
  app.follow = !app.follow;
  $('btn-follow').classList.toggle('on', app.follow);
  $('btn-follow').setAttribute('aria-pressed', app.follow);
};

const hzRate = () => app.hz;
function bpm() { return Math.round((hzRate() * 60) / (app.song.rowTicks * 4)); }
$('bpm').addEventListener('change', (e) => {
  const want = parseInt(e.target.value, 10);
  if (!want) { renderTransport(); return; }
  if (app.song.groove.length) { showStatus('This song has a groove: its ticks per row set the tempo (Browser → Song → Groove)'); renderAll(); return; }
  edit(() => { app.song.speed = clamp(Math.round((hzRate() * 60) / (want * 4)), 1, 31); });
  showStatus(`${bpm()} BPM (speed ${app.song.speed}: the MSX plays whole frames per row)`);
});

function updateLcd() {
  let t;
  const len = app.song.patlen;
  if (app.playing) t = (app.playing === 1 ? app.playOrd * len : 0) + Math.max(0, app.playRow);
  else t = app.mode === 'song' ? app.ord * len : 0;
  $('lcd-time').textContent = `${String(Math.floor(t / 16) + 1).padStart(3, '0')}:${Math.floor((t % 16) / 4) + 1}:${(t % 4) + 1}`;
  const b = $('btn-play');
  b.textContent = app.playing ? '❚❚' : '▶';
  b.classList.toggle('on', !!app.playing);
  b.setAttribute('aria-label', app.playing ? 'Stop' : 'Play');
}

function renderTransport() {
  const sel = $('pat-sel'), s = app.song;
  let h = '';
  for (let p = 0; p < MAXPAT; p++) {
    const used = s.usedInSong(p), empty = s.patternEmpty(p);
    h += `<option value="${p}">Pattern ${hex(p)}${used ? '' : empty ? ' (empty)' : ' (not in song)'}</option>`;
  }
  sel.innerHTML = h;
  sel.value = app.pat;
  sel.style.borderColor = patColor(app.pat, 55);
  setVal('bpm', bpm());
  updateLcd();
  const v = app.view;
  $('ed-title').textContent = v === 'roll' ? `Pattern ${hex(app.pat)} · voice ${'ABCDEFGH'[app.rollVoice]}` : `Pattern ${hex(app.pat)}`;
}
registerView({ render: renderTransport, onPos: updateLcd });

$('pat-sel').onchange = (e) => { app.pat = +e.target.value; renderAll(); };
$('pat-prev').onclick = () => { app.pat = (app.pat + MAXPAT - 1) % MAXPAT; renderAll(); };
$('pat-next').onclick = () => { app.pat = (app.pat + 1) % MAXPAT; renderAll(); };
function newPattern(clone) {
  const free = app.song.freePattern();
  if (free < 0) { showStatus('All 64 patterns are in use'); return; }
  if (clone) edit(() => { app.song.copyPattern(app.pat, free); });
  app.pat = free;
  renderAll();
  showStatus(`Pattern ${hex(free)}${clone ? ': a copy to change' : ' is empty'} – click after the end of the playlist to add it to the song`);
}
$('pat-new').onclick = () => newPattern(false);
$('pat-clone').onclick = () => newPattern(true);

// ---------------------------------------------------------------------------
// windows
// ---------------------------------------------------------------------------
function setView(v) {
  app.view = v;
  for (const id of ['rack', 'roll', 'tracker']) {
    $(`view-${id}`).hidden = id !== v;
    $(`tab-${id}`).setAttribute('aria-selected', id === v);
    $(`v-${id}`).classList.toggle('on', id === v);
  }
  saveUI();
  renderAll();
  if (v === 'tracker') grid.focus();
}
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });

function togglePanel(btn, el) {
  el.hidden = !el.hidden;
  btn.classList.toggle('on', !el.hidden);
  btn.setAttribute('aria-pressed', !el.hidden);
  renderAll();
}
$('v-playlist').onclick = () => togglePanel($('v-playlist'), $('w-playlist'));
$('v-mixer').onclick = () => togglePanel($('v-mixer'), $('w-mixer'));
$('mx-close').onclick = () => togglePanel($('v-mixer'), $('w-mixer'));

// piano roll edits also change the playlist previews and the rack
onRollEdit(() => renderAll());

// ---------------------------------------------------------------------------
// keyboard
// ---------------------------------------------------------------------------
const held = new Map();   // key code -> voice playing it

function isTyping(el) {
  // (a checkbox is not a text field: Ctrl+Z and the other shortcuts work there)
  return el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') && !['range', 'checkbox'].includes(el.type);
}

function previewVoice() {
  if (app.view === 'roll') return app.rollVoice;
  if (app.view === 'tracker') return app.ch;
  const ch = app.rack.find((c) => c.ins === app.ins);
  return ch ? ch.voice : (isSccIns(app.ins) ? 3 : 0);
}
setMidiVoice(previewVoice);

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key;
  const fkeys = { F5: () => $('v-playlist').click(), F6: () => setView('rack'), F7: () => setView('roll'), F8: () => setView('tracker'), F9: () => $('v-mixer').click() };
  if (fkeys[k]) { e.preventDefault(); fkeys[k](); return; }
  if (mod && (k === 's' || k === 'S')) { e.preventDefault(); saveMTK(e.shiftKey && !!desk); return; }   // also from a text field
  if (isTyping(e.target)) return;
  if ((e.target.tagName === 'BUTTON' || ['checkbox', 'radio'].includes(e.target.type)) && (k === 'Enter' || k === ' ')) return;

  if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); undoRedo(e.shiftKey); return; }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); undoRedo(true); return; }
  if (k === 'Escape') { stop(); return; }
  if (k === ' ' && !mod) { e.preventDefault(); togglePlay(); return; }
  if (!mod && !e.altKey) {
    if (k === '[') { setOctave(app.octave - 1); return; }
    if (k === ']') { setOctave(app.octave + 1); return; }
    if (k === ',') { setIns(app.ins - 1); return; }
    if (k === '.') { setIns(app.ins + 1); return; }
    if (e.code === 'Backquote') { setRec(!app.rec); return; }
  }
  if (e.target === grid) {
    if (trackerKey(e, held, setIns)) e.preventDefault();
    return;
  }
  // everywhere else the piano keys play the selected instrument
  const n = !mod && !e.altKey && noteFromCode(e.code);
  if (n) {
    e.preventDefault();
    if (!e.repeat) { const v = previewVoice(); held.set(e.code, v); jam(n, v); }
  }
});

function release(code) {
  if (!held.has(code)) return;
  const v = held.get(code);
  held.delete(code);
  if (![...held.values()].includes(v)) jamOff(v);
}
document.addEventListener('keyup', (e) => release(e.code));
window.addEventListener('blur', () => [...held.keys()].forEach(release));

function setOctave(o) { app.octave = clamp(o, 1, 8); $('oct').textContent = app.octave; buildPiano(); }
$('oct-dn').onclick = () => setOctave(app.octave - 1);
$('oct-up').onclick = () => setOctave(app.octave + 1);

// ---------------------------------------------------------------------------
// files and export
// ---------------------------------------------------------------------------
$('btn-undo').onclick = () => undoRedo(false);
$('btn-redo').onclick = () => undoRedo(true);
$('hz').onchange = (e) => { app.hz = +e.target.value; audio.send({ type: 'hz', hz: app.hz }); saveUI(); renderAll(); };
$('volume').oninput = (e) => { audio.volume = e.target.value / 100; audio.send({ type: 'volume', volume: audio.volume }); renderAll(); };

$('btn-new').onclick = async () => {
  if (!confirmDiscard()) return;
  try { loadSong(await fetchSong('new.mtk'), 'New song'); } catch (err) { showStatus(err.message); }
};
// the desktop app (desktop/preload.cjs) gives native file dialogs; in a
// browser this is undefined and the page uses downloads and <input type=file>
const desk = window.msxdesk;

// a song file (.mtk) or a MIDI file to import; path: where it is on disk (desktop)
function openBytes(buf, name, path = null) {
  try {
    const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (String.fromCharCode(...head) === 'MThd') openMidiImport(buf, name);
    else loadSong(Song.fromMTK(buf), `Opened ${name}`, null, { path });
  } catch (err) { showStatus(err.message); }
}
async function openDialog() {
  if (!confirmDiscard()) return;
  if (!desk) { $('file-open').click(); return; }
  const f = await desk.openFile();
  if (f) openBytes(f.data, f.name, f.path);
}
$('btn-open').onclick = openDialog;
$('file-open').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  openBytes(await f.arrayBuffer(), f.name);
};

function fileBase() {
  return (app.song.name || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'song';
}

// hand a file to the user: a Save dialog on the desktop (resolves to the path,
// or null when cancelled), a download in a browser
const FILTERS = {
  mtk: 'MSXTRACK song', mid: 'MIDI file', vgm: 'VGM file', rom: 'MSX cartridge', wav: 'WAV audio', mp3: 'MP3 audio',
};
async function download(blob, name) {
  if (desk) {
    const ext = name.split('.').pop();
    return desk.saveFile({ name, data: new Uint8Array(await blob.arrayBuffer()), filter: { name: FILTERS[ext] || ext, extensions: [ext] } });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return name;
}

// Save: on the desktop, back into the file it came from (Save As asks where)
async function saveMTK(as = false) {
  const data = app.song.toMTK({ sounds: app.scc || !sccIsDefault(app.song) });
  let where;
  try {
    if (desk && app.filePath && !as) where = await desk.writeFile(app.filePath, data);
    else where = await download(new Blob([data], { type: 'application/octet-stream' }), `${fileBase()}.mtk`);
  } catch (err) { showStatus(`Not saved: ${err.message}`); return false; }
  if (!where) return false;                  // cancelled
  if (desk) app.filePath = where;
  app.saved = true;
  saveNow();
  updateTitle();
  showStatus(desk ? `Saved ${where.split(/[\\/]/).pop()} – it also loads on a real MSX` : 'Saved as .MTK – it also loads on a real MSX');
  return true;
}
$('btn-save').onclick = () => saveMTK();

const dlgExport = $('dlg-export');
const EXP_ABOUT = {
  mp3: 'Played by the same engine and sound chip emulation as on a real MSX.',
  wav: 'Played by the same engine and sound chip emulation as on a real MSX. Uncompressed.',
  rom: 'A cartridge image (up to 32KB) that plays the song on any MSX, or in an emulator such as openMSX or WebMSX. SPACE stops and starts it.',
  mid: 'The notes of each voice and instrument as MIDI tracks, for other music programs (the MSX sounds themselves stay behind).',
  vgm: 'The sound chip\'s register writes (VGM 1.61: the AY-3-8910, and the K051649 SCC when the song uses voices D–H) for VGM players such as foobar2000 or VGMPlay. Loops at the song\'s loop point; uses the 50/60 Hz setting.',
};
function expFormat() {
  const fmt = dlgExport.querySelector('input[name=fmt]:checked').value;
  $('exp-about').textContent = EXP_ABOUT[fmt];
  $('exp-audio').hidden = fmt === 'rom' || fmt === 'vgm' || fmt === 'mid';
  $('exp-rate').closest('.field').hidden = fmt !== 'mp3';
  return fmt;
}
dlgExport.querySelector('.fmts').addEventListener('change', expFormat);
$('btn-export').onclick = () => { $('exp-msg').textContent = ''; $('exp-progress').hidden = true; expFormat(); dlgExport.showModal(); };

async function exportMidi() {
  const mid = songToMidi(app.song, { hz: app.hz });
  if (!await download(new Blob([mid], { type: 'audio/midi' }), `${fileBase()}.mid`)) return;
  $('exp-msg').textContent = `Done: ${(mid.length / 1024).toFixed(1)} KB.`;
}

async function exportVgm() {
  const { vgm, seconds, loopSeconds } = makeVgm(app.song.data, { hz: app.hz, title: app.song.name, date: new Date().toISOString().slice(0, 10) });
  if (!await download(new Blob([vgm], { type: 'application/octet-stream' }), `${fileBase()}.vgm`)) return;
  const t = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  $('exp-msg').textContent = `Done: ${t(seconds)} (loop ${t(loopSeconds)}), ${(vgm.length / 1024).toFixed(0)} KB.`;
}

async function exportRom() {
  const { rom, patterns, size } = makeRom(await loadTemplate(), app.song);
  if (!await download(new Blob([rom], { type: 'application/octet-stream' }), `${fileBase()}.rom`)) return;
  $('exp-msg').textContent = `Done: a ${size / 1024}KB cartridge with ${patterns} pattern${patterns > 1 ? 's' : ''}.`;
}
$('exp-go').addEventListener('click', async (e) => {
  e.preventDefault();
  const fmt = expFormat();
  const prog = $('exp-progress'), btn = $('exp-go');
  if (fmt === 'rom' || fmt === 'vgm' || fmt === 'mid') {
    try { if (fmt === 'rom') await exportRom(); else if (fmt === 'vgm') await exportVgm(); else await exportMidi(); } catch (err) { $('exp-msg').textContent = `Export failed: ${err.message}`; }
    return;
  }
  btn.disabled = true;
  prog.hidden = false;
  prog.value = 0;
  $('exp-msg').textContent = 'Playing the song…';
  try {
    const onProgress = (v) => { prog.value = v; };
    const audioData = await renderSong(app.song.data, {
      hz: app.hz, loops: +$('exp-loops').value, fade: $('exp-fade').checked,
      // the mixer as you hear it: muted (or not soloed) voices are silent
      mix: $('exp-mixer').checked ? { gain: app.mixer.gain.map((g, v) => (app.mute[v] ? 0 : g)), pan: app.mixer.pan } : null,
      onProgress,
    });
    let blob;
    if (fmt === 'mp3') {
      $('exp-msg').textContent = 'Encoding MP3…';
      blob = await toMp3(audioData, { kbps: +$('exp-rate').value, onProgress });
    } else blob = toWav(audioData);
    prog.value = 1;
    const secs = audioData.left.length / 44100;
    if (!await download(blob, `${fileBase()}.${fmt}`)) { $('exp-msg').textContent = 'Not saved.'; return; }
    const rs = Math.round(secs);
    $('exp-msg').textContent = `Done: ${Math.floor(rs / 60)}:${String(rs % 60).padStart(2, '0')}, ${audioData.right ? 'stereo' : 'mono'}, ${(blob.size / 1024).toFixed(0)} KB.`
      + (audioData.cut ? ` The song is longer than ${MAX_SECONDS / 60} minutes: it was cut there, with a fade.` : '');
  } catch (err) {
    $('exp-msg').textContent = `Export failed: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

$('btn-help').onclick = () => $('dlg-help').showModal();
$('help-fx').innerHTML = `<tr><th colspan="2">Effects (tracker)</th></tr>${FX.map(([c, n, d]) => `<tr><th>${c}</th><td><b>${n}</b> – ${d}${c === '8xx' ? '. On the SCC voices D–G: waveform xx (H always uses G\'s waveform)' : ''}</td></tr>`).join('')}`;

window.addEventListener('beforeunload', () => { saveUI(); saveNow(); });

// ---- the desktop app's menu, files opened from outside, and closing ----
if (desk) {
  document.documentElement.classList.add('desktop');
  const MENU = {
    new: () => $('btn-new').click(),
    open: openDialog,
    save: () => saveMTK(),
    saveAs: () => saveMTK(true),
    export: () => $('btn-export').click(),
    // in a text field: the field's own undo
    undo: () => (isTyping(document.activeElement) ? document.execCommand('undo') : undoRedo(false)),
    redo: () => (isTyping(document.activeElement) ? document.execCommand('redo') : undoRedo(true)),
    help: () => $('btn-help').click(),
  };
  desk.onMenu((cmd) => MENU[cmd]?.());
  // a song double-clicked in the file manager, or dropped on the app's icon
  desk.onOpenPath(async (path) => {
    if (!confirmDiscard()) return;
    try { const f = await desk.readFile(path); openBytes(f.data, f.name, f.path); } catch (err) { showStatus(err.message); }
  });
  // closing the window: offer to save first
  desk.onCloseRequest(async () => {
    saveUI(); saveNow();
    if (!app.saved) {
      const r = await desk.askSave(app.filePath ? app.filePath.split(/[\\/]/).pop() : (app.song.name.trim() || 'the song'));
      if (r === 'cancel') return;
      if (r === 'save' && !await saveMTK()) return;
    }
    desk.close();
  });
}

// ---------------------------------------------------------------------------
// start: the song and windows from last time, or the demo
// ---------------------------------------------------------------------------
(async () => {
  buildPiano();
  const ui = restoreUI();
  if (ui?.mixer) {                     // older saves have 3 voices
    app.mixer.gain = app.mixer.gain.map((g, v) => ui.mixer.gain?.[v] ?? g);
    app.mixer.pan = app.mixer.pan.map((p, v) => ui.mixer.pan?.[v] ?? p);
  }
  app.scc = !!ui?.scc;
  if (ui?.hz === 50 || ui?.hz === 60) { app.hz = ui.hz; $('hz').value = String(ui.hz); }
  if (ui?.mode) app.mode = ui.mode;
  if (ui?.rollVoice != null) app.rollVoice = ui.rollVoice;
  const restored = restoreSong();
  let song, saved = true, rack = null;
  if (restored) { song = restored.song; saved = restored.saved; rack = ui?.rack?.length ? ui.rack : null; } else {
    try { song = await fetchSong('demo.mtk'); } catch { song = new Song(); }
  }
  loadSong(song, null, rack, restored ? { scc: app.scc, path: restored.path } : {});
  app.saved = saved;
  updateTitle();
  desk?.ready();                        // now it can take files opened from outside
  setMode(app.mode);
  setView(ui?.view && ['rack', 'roll', 'tracker'].includes(ui.view) ? ui.view : 'rack');
  setInsUi(ui?.insUi);
  // the audio can only start after a click or key press
  const unlock = () => { audio.ensure().then(() => audio.ctx.resume()); };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
})();

// for tests
window.msxtrack = { app, audio, midi: midiMessage };
