// Browser: song settings, instruments, patterns and example songs.
import { MAXPAT } from '../mtk.js';
import {
  app, $, hex, edit, registerView, renderAll, setVal, insColor, patColor, jam, jamOff,
  loadSong, fetchSong, confirmDiscard, showStatus,
} from '../core.js';
import { setIns } from './instrument.js';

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

$('ins-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  setIns(+b.dataset.i);
});
$('ins-list').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const i = +b.dataset.i;
  jam((app.octave) * 12 + 1, 0, 0xff, i);   // a short preview, like clicking a sample in FL
  const up = () => { jamOff(0); window.removeEventListener('pointerup', up); };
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

function numInput(id, fn) {
  $(id).addEventListener('change', (e) => {
    const v = parseInt(e.target.value, 10);
    if (Number.isNaN(v)) { renderAll(); return; }
    edit(() => fn(v));
  });
}
$('song-name').addEventListener('input', (e) => edit(() => { app.song.name = e.target.value; }, false));
numInput('song-speed', (v) => { app.song.speed = v; });
numInput('song-rows', (v) => { app.song.patlen = v; });

registerView({ render, onInsChanged: renderInsList });
