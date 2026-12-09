// Piano roll for one MSX voice of the selected pattern. A voice plays one
// note at a time: a note lasts until the next note or a note-off, so the
// editor writes note-offs to give notes their length.
import { noteName, NOTE_OFF, clamp } from '../mtk.js';
import {
  app, $, registerView, songChanged, pushUndo, insColor, jam, jamOff, voiceInstruments, saveUI, showStatus,
} from '../core.js';

const CW = 22, RH = 12, KW = 52, NOTES = 96;
const scroller = $('pr-scroll'), gridCv = $('pr-grid'), keysCv = $('pr-keys');
const velScroll = $('pr-vel-scroll'), velCv = $('pr-vel');
const EMPTY = { note: 0, ins: 0, vol: null, fx: null, param: 0 };
// the selected note is remembered by its start row, so it survives edits elsewhere
let lastLen = 4, selRow = -1, didScroll = false, lastKey = '';

const isBlack = (n) => [1, 3, 6, 8, 10].includes((n - 1) % 12);
const yOf = (n) => (NOTES - n) * RH;
const noteAt = (y) => clamp(NOTES - Math.floor(y / RH), 1, NOTES);

// the notes of a voice: [{ row, len, note, ins, vol }]
export function voiceNotes(p, v) {
  const s = app.song, len = s.patlen, insOf = voiceInstruments(p, v), out = [];
  for (let r = 0; r < len; r++) {
    const c = s.getCell(p, r, v);
    if (!c.note || c.note >= NOTE_OFF) continue;
    let end = r + 1;
    while (end < len && !s.getCell(p, end, v).note) end++;
    out.push({ row: r, len: end - r, note: c.note, ins: insOf[r], vol: c.vol });
  }
  return out;
}

// ---- note editing (mono: one note at a time per voice) ----
function prevEventIsNote(p, v, row) {
  for (let r = row - 1; r >= 0; r--) {
    const n = app.song.getCell(p, r, v).note;
    if (n) return n < NOTE_OFF;
  }
  return false;
}

// take a note out; the note before it keeps its length
function lift(p, v, n) {
  const s = app.song, cell = s.getCell(p, n.row, v);
  const end = n.row + n.len;
  if (end < s.patlen) {
    const e = s.getCell(p, end, v);
    if (e.note === NOTE_OFF && !e.ins && e.vol == null && e.fx == null) s.setCell(p, end, v, EMPTY);
  }
  s.setCell(p, n.row, v, prevEventIsNote(p, v, n.row) ? { ...EMPTY, note: NOTE_OFF } : EMPTY);
  return cell;
}

// put a note in [row, row+len): what was there is replaced
function place(p, v, row, len, cell) {
  const s = app.song, plen = s.patlen;
  len = clamp(len, 1, plen - row);
  for (let r = row; r < row + len; r++) s.setCell(p, r, v, EMPTY);
  s.setCell(p, row, v, cell);
  const end = row + len;
  if (end < plen) {                    // a note-off ends it; a volume or effect there stays
    const e = s.getCell(p, end, v);
    if (!e.note) s.setCell(p, end, v, { ...e, note: NOTE_OFF });
  }
}

// rows free after `row` before the next note starts
function room(p, v, row, ignoreRow = -1) {
  const s = app.song;
  for (let r = row + 1; r < s.patlen; r++) {
    const n = s.getCell(p, r, v).note;
    if (n && n < NOTE_OFF && r !== ignoreRow) return r - row;
  }
  return s.patlen - row;
}

// ---- drawing ----
function size() {
  const dpr = window.devicePixelRatio || 1, len = app.song.patlen;
  const w = len * CW, h = NOTES * RH;
  for (const [cv, cw, ch] of [[gridCv, w, h], [keysCv, KW, h], [velCv, w, 64]]) {
    cv.width = cw * dpr; cv.height = ch * dpr;
    cv.style.width = `${cw}px`; cv.style.height = `${ch}px`;
    cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function render() {
  if (app.view !== 'roll') return;
  document.querySelectorAll('.pr-bar [data-voice]').forEach((b) => b.setAttribute('aria-checked', +b.dataset.voice === app.rollVoice));
  const pi = $('pr-ins');
  pi.textContent = app.song.insName(app.ins) || `instrument ${app.ins}`;
  pi.style.color = insColor(app.ins);
  size();
  draw();
  drawKeys();
  const key = `${app.pat}:${app.rollVoice}`;
  if (key !== lastKey) { lastKey = key; didScroll = false; selRow = -1; }
  if (!didScroll) {           // start where the notes are
    const ns = voiceNotes(app.pat, app.rollVoice);
    const mid = ns.length ? ns.reduce((a, n) => a + n.note, 0) / ns.length : 49;
    scroller.scrollTop = yOf(Math.round(mid)) - scroller.clientHeight / 2;
    didScroll = true;
  }
}

function draw() {
  const ctx = gridCv.getContext('2d'), s = app.song, len = s.patlen, w = len * CW, h = NOTES * RH;
  const cs = getComputedStyle(document.body);
  ctx.fillStyle = cs.getPropertyValue('--pr-bg');
  ctx.fillRect(0, 0, w, h);
  for (let n = 1; n <= NOTES; n++) {
    if (isBlack(n)) { ctx.fillStyle = cs.getPropertyValue('--pr-black'); ctx.fillRect(0, yOf(n), w, RH); }
    if ((n - 1) % 12 === 0) { ctx.fillStyle = cs.getPropertyValue('--pr-line2'); ctx.fillRect(0, yOf(n) + RH - 1, w, 1); }
  }
  for (let r = 0; r <= len; r++) {
    ctx.fillStyle = cs.getPropertyValue(r % 16 === 0 ? '--pr-line2' : r % 4 === 0 ? '--pr-line1' : '--pr-line0');
    ctx.fillRect(r * CW, 0, 1, h);
  }
  // ghost notes of the other voices
  for (let v = 0; v < 3; v++) {
    if (v === app.rollVoice) continue;
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    for (const n of voiceNotes(app.pat, v)) ctx.fillRect(n.row * CW + 1, yOf(n.note) + 1, n.len * CW - 2, RH - 2);
  }
  const notes = voiceNotes(app.pat, app.rollVoice);
  notes.forEach((n) => {
    const x = n.row * CW, y = yOf(n.note), nw = n.len * CW;
    ctx.fillStyle = insColor(n.ins || app.ins, 58);
    ctx.globalAlpha = n.vol == null ? 1 : 0.45 + 0.55 * (n.vol / 15);
    ctx.fillRect(x + 1, y + 1, nw - 2, RH - 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(x + nw - 4, y + 2, 2, RH - 4);           // resize handle
    if (n.row === selRow) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, nw - 2, RH - 2); }
    if (nw > 34) {
      ctx.fillStyle = 'rgba(0,0,0,.75)';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(noteName(n.note), x + 4, y + RH - 3);
    }
  });
  drawVel(notes);
  drawHead();
}

function drawVel(notes) {
  const ctx = velCv.getContext('2d'), len = app.song.patlen;
  const cs = getComputedStyle(document.body);
  ctx.fillStyle = cs.getPropertyValue('--pr-bg');
  ctx.fillRect(0, 0, len * CW, 64);
  for (let r = 0; r <= len; r += 4) { ctx.fillStyle = cs.getPropertyValue('--pr-line1'); ctx.fillRect(r * CW, 0, 1, 64); }
  for (const n of notes) {
    const v = n.vol ?? 15, hgt = 4 + (v / 15) * 56;
    ctx.fillStyle = insColor(n.ins || app.ins, n.vol == null ? 40 : 58);
    ctx.fillRect(n.row * CW + 4, 64 - hgt, CW - 8, hgt);
  }
}

function drawKeys() {
  const ctx = keysCv.getContext('2d');
  for (let n = 1; n <= NOTES; n++) {
    const y = yOf(n), black = isBlack(n);
    ctx.fillStyle = black ? '#1d2024' : '#e9e9ec';
    ctx.fillRect(0, y, KW, RH);
    ctx.fillStyle = '#7d848c';
    ctx.fillRect(0, y + RH - 1, KW, 1);
    if ((n - 1) % 12 === 0) {
      ctx.fillStyle = '#222';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(noteName(n), 4, y + RH - 3);
    }
  }
}

function drawHead() {
  if (app.playing && app.playPat === app.pat) {
    const ctx = gridCv.getContext('2d');
    ctx.fillStyle = 'rgba(143,209,79,.85)';
    ctx.fillRect(app.playRow * CW, 0, 2, NOTES * RH);
  }
}

// other windows (playlist previews, rack) show the change too
function emitChange() { for (const f of afterEdit) f(); }
const afterEdit = [];
export function onRollEdit(f) { afterEdit.push(f); }

function onPos() {
  if (app.view !== 'roll') return;
  draw();
}

// ---- mouse ----
function hit(e) {
  const rect = gridCv.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const row = clamp(Math.floor(x / CW), 0, app.song.patlen - 1), note = noteAt(y);
  const notes = voiceNotes(app.pat, app.rollVoice);
  const idx = notes.findIndex((n) => n.note === note && row >= n.row && row < n.row + n.len);
  const edge = idx >= 0 && x >= (notes[idx].row + notes[idx].len) * CW - 6;
  return { x, y, row, note, notes, idx, edge };
}

gridCv.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  gridCv.focus();
  const p = app.pat, v = app.rollVoice, h = hit(e);
  const before = app.song.data.slice();
  let mode, n0;
  if (h.idx >= 0) {
    n0 = h.notes[h.idx];
    selRow = n0.row;
    mode = h.edge ? 'resize' : 'move';
    if (n0.ins) app.ins = n0.ins;
    jam(n0.note, v, 10, n0.ins || app.ins);
  } else {
    mode = 'draw';
    const len = Math.min(lastLen, room(p, v, h.row));
    n0 = { row: h.row, len, note: h.note };
    place(p, v, h.row, len, { note: h.note, ins: app.ins, vol: null, fx: null, param: 0 });
    jam(h.note, v, 10);
    songChanged();
    selRow = h.row;
  }
  const startCol = h.row, startNote = h.note;
  const drawCell = { note: h.note, ins: app.ins, vol: null, fx: null, param: 0 };
  draw();
  const moveFn = (ev) => {
    const m = hit(ev), s = app.song;
    s.data.set(before);                 // start again from the song as it was
    if (mode === 'draw') {
      const len = clamp(m.row - n0.row + 1, 1, room(p, v, n0.row));
      place(p, v, n0.row, len, drawCell);
      lastLen = len;
    } else if (mode === 'resize') {
      const len = clamp(m.row - n0.row + 1, 1, room(p, v, n0.row));
      const cell = s.getCell(p, n0.row, v);
      lift(p, v, n0);
      place(p, v, n0.row, len, cell);
      lastLen = len;
    } else {                            // move
      const cell = lift(p, v, n0);
      const row = clamp(n0.row + m.row - startCol, 0, s.patlen - 1);
      const note = clamp(n0.note + m.note - startNote, 1, NOTES);
      // write the instrument out, so the note keeps its sound wherever it lands
      const ins = cell.ins || n0.ins || app.ins;
      place(p, v, row, n0.len, { ...cell, ins, note });
      if (note !== n0.last) { n0.last = note; jam(note, v, 6, ins); }
      selRow = row;
    }
    songChanged();
    draw();
  };
  const upFn = () => {
    window.removeEventListener('pointermove', moveFn);
    window.removeEventListener('pointerup', upFn);
    if (app.song.data.some((b, i) => b !== before[i])) pushUndo(before);
    emitChange();
  };
  window.addEventListener('pointermove', moveFn);
  window.addEventListener('pointerup', upFn);
});

gridCv.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const h = hit(e);
  if (h.idx < 0) return;
  deleteNote(h.notes[h.idx]);
});

function deleteNote(n) {
  const before = app.song.data.slice();
  lift(app.pat, app.rollVoice, n);
  pushUndo(before);
  songChanged();
  selRow = -1;
  draw();
  emitChange();
}

gridCv.addEventListener('keydown', (e) => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && selRow >= 0) {
    e.preventDefault();
    e.stopPropagation();
    const n = voiceNotes(app.pat, app.rollVoice).find((x) => x.row === selRow);
    if (n) deleteNote(n);
  }
});

// velocity lane: drag to set the volume of the notes under the pointer
velCv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const before = app.song.data.slice();
  const setVel = (ev) => {
    const rect = velCv.getBoundingClientRect();
    const row = Math.floor((ev.clientX - rect.left) / CW);
    const vol = clamp(Math.round(((64 - (ev.clientY - rect.top)) - 4) / 56 * 15), 0, 15);
    const n = voiceNotes(app.pat, app.rollVoice).find((x) => row >= x.row && row < x.row + x.len);
    if (!n) return;
    const c = app.song.getCell(app.pat, n.row, app.rollVoice);
    if (c.vol === vol) return;
    c.vol = vol;
    app.song.setCell(app.pat, n.row, app.rollVoice, c);
    songChanged();
    draw();
  };
  setVel(e);
  const up = () => {
    window.removeEventListener('pointermove', setVel);
    window.removeEventListener('pointerup', up);
    if (app.song.data.some((b, i) => b !== before[i])) { pushUndo(before); emitChange(); }
  };
  window.addEventListener('pointermove', setVel);
  window.addEventListener('pointerup', up);
});

// the keyboard on the left plays notes
keysCv.addEventListener('pointerdown', (e) => {
  const rect = keysCv.getBoundingClientRect();
  const n = noteAt(e.clientY - rect.top), v = app.rollVoice;
  jam(n, v);
  const up = () => { jamOff(v); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointerup', up);
});

scroller.addEventListener('scroll', () => { velScroll.scrollLeft = scroller.scrollLeft; });
velScroll.addEventListener('scroll', () => { scroller.scrollLeft = velScroll.scrollLeft; });

document.querySelector('.pr-bar .voices').addEventListener('click', (e) => {
  const b = e.target.closest('[data-voice]');
  if (!b) return;
  app.rollVoice = +b.dataset.voice;
  selRow = -1;
  saveUI();
  render();
  showStatus(`Piano roll: voice ${'ABC'[app.rollVoice]}`);
});

export function resetRollScroll() { didScroll = false; selRow = -1; }
registerView({ render, onPos, onInsChanged: render });
