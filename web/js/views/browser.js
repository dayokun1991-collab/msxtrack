// Browser: song settings, instruments, patterns and example songs.
import { MAXPAT } from '../mtk.js';
import {
  app, $, hex, edit, registerView, renderAll, setVal, insColor, patColor, jam, jamOff,
  loadSong, fetchSong, confirmDiscard, showStatus, songChanged, pushUndo,
} from '../core.js';
import { setIns } from './instrument.js';
import { setChannelIns, addChannel } from './rack.js';

function render() {
  const s = app.song;
  setVal('song-name', s.name);
  setVal('song-speed', s.speed);
  setVal('song-rows', s.patlen);
  const secs = (s.length * s.patlen * s.speed) / (app.hz === 50 ? 50.159 : 59.923);
  $('song-info').textContent = `${s.length} positions · ${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')} long`;
  renderInsList();
  renderPatList();
}

function renderInsList() {
  let h = '';
  for (let i = 1; i < 16; i++) {
    h += `<button role="option" aria-selected="${i === app.ins}" class="${i === app.ins ? 'sel' : ''}" data-i="${i}" style="--c:${insColor(i)}"><b>${hex(i, 1)}</b>${app.song.insName(i) || '&nbsp;'}</button>`;
  }
  $('ins-list').innerHTML = h;
}

function renderPatList() {
  const s = app.song;
  const uses = new Array(MAXPAT).fill(0);
  for (let i = 0; i < s.length; i++) uses[s.order(i)]++;
  // the patterns that hold something or are used, plus the next free one
  let h = '';
  for (let p = 0; p < MAXPAT; p++) {
    const empty = s.patternEmpty(p);
    if (empty && !uses[p] && p !== app.pat) continue;
    h += `<button role="option" aria-selected="${p === app.pat}" class="${p === app.pat ? 'sel' : ''}" data-p="${p}" style="--c:${patColor(p)}" title="${uses[p] ? `used ${uses[p]}× in the playlist` : 'not in the playlist'}${empty ? ', empty' : ''}">Pattern ${hex(p)}<small>${uses[p] ? `×${uses[p]}` : '–'}</small></button>`;
  }
  $('pat-list').innerHTML = h;
}

let dragged = false;
$('ins-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || dragged) return;
  setIns(+b.dataset.i);
});

// Press an instrument to hear it. Drag it onto a channel rack line to give
// that line this instrument, or onto the rack's empty space to add a line.
$('ins-list').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button');
  if (!b || e.button !== 0) return;
  const i = +b.dataset.i, x0 = e.clientX, y0 = e.clientY;
  dragged = false;
  jam((app.octave) * 12 + 1, 0, 0xff, i);   // a short preview, like clicking a sample in FL
  let ghost = null, target = null;
  const mark = (el, cls) => {
    document.querySelectorAll('.drop-line, .drop-add').forEach((x) => x.classList.remove('drop-line', 'drop-add'));
    if (el) el.classList.add(cls);
  };
  const find = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    if (el.closest('#tab-rack') && app.view !== 'rack') { $('tab-rack').click(); return null; }
    const row = el.closest('.rk-row');
    if (row) return { row: +row.dataset.i, el: row, cls: 'drop-line' };
    const rack = el.closest('#view-rack');
    if (rack && !rack.hidden) return { row: -1, el: $('rk-rows'), cls: 'drop-add' };
    return null;
  };
  const move = (ev) => {
    if (!dragged && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    if (!dragged) {
      dragged = true;
      jamOff(0);
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = `♪ ${app.song.insName(i) || `Instrument ${hex(i, 1)}`}`;
      ghost.style.setProperty('--c', insColor(i));
      document.body.appendChild(ghost);
      document.body.classList.add('dragging-ins');
    }
    ghost.style.left = `${ev.clientX + 12}px`;
    ghost.style.top = `${ev.clientY + 10}px`;
    target = find(ev.clientX, ev.clientY);
    mark(target?.el, target?.cls);
    if (target) ghost.dataset.hint = target.row >= 0 ? (ev.shiftKey ? 'swap-all' : 'swap') : 'add';
    else delete ghost.dataset.hint;
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    jamOff(0);
    if (!dragged) return;
    ghost.remove();
    document.body.classList.remove('dragging-ins');
    mark(null);
    if (target?.row >= 0) setChannelIns(target.row, i, ev.shiftKey);   // Shift: in every pattern
    else if (target) addChannel(i);
    setTimeout(() => { dragged = false; }, 0);   // ignore the click that ends the drag
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
});

$('pat-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  app.pat = +b.dataset.p;
  renderAll();
});

document.querySelector('.songs-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !confirmDiscard()) return;
  try { loadSong(await fetchSong(b.dataset.song), `${b.textContent} loaded`); } catch (err) { showStatus(err.message); }
});

// a number field: one undo step per real change, and it shows the value kept
function numInput(id, key) {
  const el = $(id);
  el.addEventListener('change', () => {
    const v = parseInt(el.value, 10);
    if (!Number.isNaN(v)) edit(() => { const old = app.song[key]; app.song[key] = v; return app.song[key] !== old; }, false);
    el.value = app.song[key];
    renderAll();
  });
}
numInput('song-speed', 'speed');
numInput('song-rows', 'patlen');

// the song name: typing it is one undo step, not one per letter
let nameBefore = null;
$('song-name').addEventListener('focus', () => { nameBefore = app.song.data.slice(); });
$('song-name').addEventListener('input', (e) => { app.song.name = e.target.value; songChanged(); });
$('song-name').addEventListener('blur', () => {
  if (nameBefore && nameBefore.some((b, i) => b !== app.song.data[i])) { pushUndo(nameBefore); renderAll(); }
  nameBefore = null;
});

registerView({ render, onInsChanged: renderInsList });
