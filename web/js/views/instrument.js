// Channel settings: the instrument / sound-effect editor.
import { NSMP, SMPMAX, STEPS, clamp, I_LEN, I_LOOP, I_SPEED, I_SHAPE, I_EMODE, I_EPERL, I_EPERH, I_NEXT, INSSZ } from '../mtk.js';
import { SHAPES } from '../hints.js';
import {
  app, $, hex, edit, registerView, renderAll, emit, songChanged, pushUndo, showStatus, setVal, jam, jamOff, insColor, saveUI,
} from '../core.js';
import { renderKnobs } from './insknobs.js';
import { KIT, kitSample, toLevels, resample, levelToAudio, SMP_RATE } from '../samples.js';

const STEP_ROWS = [
  { key: 1, label: 'ARP', min: -96, max: 96, signed: true, title: 'Semitones added to the note' },
  { key: 2, label: 'SWP', min: -128, max: 127, signed: true, title: 'Pitch sweep added every tick (minus = up)' },
  { key: 3, label: 'NOI', min: 0, max: 31, title: 'Noise period 0-31 (needs N on)' },
];
const FLAGS = [{ bit: 1, label: 'T', title: 'Tone on' }, { bit: 2, label: 'N', title: 'Noise on' }, { bit: 4, label: 'E', title: 'Hardware envelope' },
  { bit: 8, label: 'F', title: 'Fine pitch: SWP is a fixed offset on this step, not added up every tick' }];

export function setIns(i) {
  app.ins = clamp(i, 1, 15);
  renderAll();
}

// two editor styles for the same instrument: classic (numbers) or knobs
export function setInsUi(ui) {
  app.insUi = ui === 'knobs' ? 'knobs' : 'classic';
  document.querySelectorAll('.ins-ui [data-ui]').forEach((b) => b.setAttribute('aria-checked', b.dataset.ui === app.insUi));
  $('ins-classic').hidden = app.insUi !== 'classic';
  $('ins-knobs').hidden = app.insUi !== 'knobs';
  render();
}
document.querySelector('.ins-ui').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ui]');
  if (!b) return;
  setInsUi(b.dataset.ui);
  saveUI();
});

function render() {
  const s = app.song, i = app.ins;
  $('ins-title').textContent = `${hex(i, 1)} ${s.insName(i)}`;
  $('ins-title').style.color = insColor(i);
  setVal('ins-name', s.insName(i));
  renderNext();
  renderSample();
  if (app.insUi === 'knobs') { renderKnobs(); markStep(app.shownStep); return; }
  setVal('ins-len', s.insByte(i, I_LEN));
  setVal('ins-speed', s.insByte(i, I_SPEED));
  setVal('ins-eper', s.insByte(i, I_EPERL) | (s.insByte(i, I_EPERH) << 8));
  const loopSel = $('ins-loop');
  if (!loopSel.options.length) {
    loopSel.add(new Option('none (hold)', 255));
    for (let k = 0; k < STEPS; k++) loopSel.add(new Option(`to step ${k}`, k));
  }
  loopSel.value = s.insByte(i, I_LOOP) < 16 ? s.insByte(i, I_LOOP) : 255;
  const shape = $('ins-shape');
  if (!shape.options.length) SHAPES.forEach((t, k) => shape.add(new Option(t, k)));
  shape.value = s.insByte(i, I_SHAPE) & 15;
  $('ins-emode').value = Math.min(4, s.insByte(i, I_EMODE));
  renderSteps();
}

// "then play": a chained instrument continues after the last step (more than 16 steps)
function renderNext() {
  const s = app.song, i = app.ins, sel = $('ins-next');
  let h = '<option value="0">nothing (loop or hold)</option>';
  for (let k = 1; k < 16; k++) h += `<option value="${k}">${hex(k, 1)} ${s.insName(k) || ''}${k === i ? ' (itself)' : ''}</option>`;
  sel.innerHTML = h;
  sel.value = s.insByte(i, I_NEXT) & 15;
  // the whole chain, as the player will follow it
  const seen = [i];
  let n = s.insByte(i, I_NEXT) & 15, total = s.insByte(i, I_LEN);
  while (n && !seen.includes(n)) { seen.push(n); total += s.insByte(n, I_LEN); n = s.insByte(n, I_NEXT) & 15; }
  $('ins-chain').textContent = seen.length > 1
    ? `${seen.map((k) => hex(k, 1)).join(' → ')}${n ? ` → ${hex(n, 1)} …` : ''}: ${total} steps${n ? ', then round again' : ''}`
    : '';
}

// sample drums: the instrument's shape byte holds the sample number (high nibble)
function renderSample() {
  const s = app.song, k = s.insByte(app.ins, I_SHAPE) >> 4, sel = $('ins-smp');
  let h = '<option value="0">none</option>';
  for (let j = 1; j < NSMP; j++) {
    const L = s.sampleLength(j);
    h += `<option value="${j}">${j}${L ? ` · ${(L / SMP_RATE).toFixed(2)} s` : ' · empty'}</option>`;
  }
  sel.innerHTML = h;
  sel.value = k;
  $('smp-edit').hidden = !k;
  const kit = $('smp-kit');
  if (kit.options.length < 2) KIT.forEach((d, j) => kit.add(new Option(d.name, j)));
  kit.value = '';
  let used = 0;
  for (let j = 1; j < NSMP; j++) used += (s.sampleLength(j) + 1) >> 1;
  $('smp-info').textContent = !k ? (used ? `samples use ${used} bytes of the song` : '')
    : !s.sampleLength(k) ? 'Empty: pick a drum or a sound file below'
      : `Replaces the voice's tone while it plays; samples use ${used} bytes. The MSX spends ¾ of its time on a playing sample.`;
  drawSample(k);
}

function drawSample(k) {
  const cv = $('smp-wave');
  if (!k || !cv.getContext) return;
  const g = cv.getContext('2d'), w = cv.width, h = cv.height;
  g.clearRect(0, 0, w, h);
  const v = app.song.getSample(k);
  g.strokeStyle = insColor(app.ins);
  g.beginPath();
  const n = SMPMAX;                            // the same scale for every sample: 0.53 s
  for (let x = 0; x < w; x++) {
    const a = Math.floor(x * n / w), b = Math.max(a + 1, Math.floor((x + 1) * n / w));
    if (a >= v.length) break;
    let lo = 1, hi = -1;
    for (let i = a; i < b && i < v.length; i++) { const y = levelToAudio(v[i]); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    g.moveTo(x + 0.5, (1 - hi) * h / 2); g.lineTo(x + 0.5, (1 - lo) * h / 2 + 1);
  }
  g.stroke();
}

function setSample(values, label) {
  const k = app.song.insByte(app.ins, I_SHAPE) >> 4;
  if (!k) return;
  edit(() => { app.song.setSample(k, values); });
  emit('onInsChanged');
  if (label) showStatus(`Sample ${k}: ${label}`);
}

function renderSteps() {
  const s = app.song, i = app.ins, len = s.insByte(i, I_LEN), loop = s.insByte(i, I_LOOP);
  let h = '<span class="lab"></span>';
  for (let k = 0; k < STEPS; k++) h += `<span class="hd${k === loop && loop < len ? ' loop' : ''}${k >= len ? ' off' : ''}" data-hd="${k}" title="${k === loop ? 'loops back here' : ''}">${hex(k, 1)}</span>`;
  h += '<span class="lab">VOL</span>';
  for (let k = 0; k < STEPS; k++) {
    const v = s.stepByte(i, k, 0) & 15;
    h += `<div class="bar${k >= len ? ' off' : ''}" data-step="${k}" title="Volume ${v}"><i style="height:${(v / 15) * 100}%"></i><span>${hex(v, 1)}</span></div>`;
  }
  for (const r of STEP_ROWS) {
    h += `<span class="lab" title="${r.title}">${r.label}</span>`;
    for (let k = 0; k < STEPS; k++) {
      let v = s.stepByte(i, k, r.key);
      if (r.signed && v > 127) v -= 256;
      if (r.key === 3) v &= 31;
      h += `<input type="text" inputmode="numeric" class="${k >= len ? 'off' : ''}" data-step="${k}" data-key="${r.key}" value="${v}" aria-label="${r.label} step ${k}" title="${r.title}, step ${k} (${r.min}…${r.max}, wheel to change)">`;
    }
  }
  for (const f of FLAGS) {
    h += `<span class="lab" title="${f.title}">${f.label}</span>`;
    for (let k = 0; k < STEPS; k++) {
      const on = !!(s.stepByte(i, k, 4) & f.bit);
      h += `<button class="tg${k >= len ? ' off' : ''}" data-step="${k}" data-bit="${f.bit}" aria-pressed="${on}" title="${f.title}, step ${k}">${on ? f.label : '·'}</button>`;
    }
  }
  $('steps').innerHTML = h;
  $('steps').style.setProperty('--ins', insColor(i));
  markStep(app.shownStep);
}

function markStep(step) {
  document.querySelectorAll('.ins-edit .hd').forEach((el) => el.classList.toggle('now', +el.dataset.hd === step));
}

function onLevels(m) {
  const st = m.ch.findIndex((c) => c.active && c.ins === app.ins);
  const step = st >= 0 ? m.ch[st].step : -1;
  if (step !== app.shownStep) { app.shownStep = step; markStep(step); }
}

// instrument edits redraw this window and the names elsewhere
// (a change that changes nothing makes no undo step)
function insEdit(fn, steps = true) {
  const o = app.song.insOffset(app.ins), before = app.song.data.slice(o, o + INSSZ);
  edit(() => { fn(); return app.song.data.subarray(o, o + INSSZ).some((b, i) => b !== before[i]); }, false);
  if (steps) render();   // shows the value kept (clamped)
  emit('onInsChanged');
}

// the name: typing it is one undo step, not one per letter
let nameBefore = null;
$('ins-name').addEventListener('focus', () => { nameBefore = app.song.data.slice(); });
$('ins-name').addEventListener('input', (e) => { app.song.setInsName(app.ins, e.target.value); songChanged(); emit('onInsChanged'); });
$('ins-name').addEventListener('blur', () => {
  if (nameBefore && nameBefore.some((b, i) => b !== app.song.data[i])) pushUndo(nameBefore);
  nameBefore = null;
});
$('ins-len').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_LEN, clamp(+e.target.value, 1, 16)); }));
$('ins-speed').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_SPEED, clamp(+e.target.value, 1, 63)); }));
$('ins-loop').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_LOOP, +e.target.value); }));
$('ins-shape').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_SHAPE, (app.song.insByte(app.ins, I_SHAPE) & 0xf0) | +e.target.value); }));
$('ins-smp').addEventListener('change', (e) => insEdit(() => {
  app.song.setInsByte(app.ins, I_SHAPE, (app.song.insByte(app.ins, I_SHAPE) & 15) | (+e.target.value << 4));
}));
$('smp-kit').addEventListener('change', (e) => {
  if (e.target.value === '') return;
  const d = KIT[+e.target.value];
  setSample(kitSample(+e.target.value), d.name);
});
$('smp-clear').addEventListener('click', () => setSample(new Uint8Array(0), 'cleared'));
$('smp-wav').addEventListener('click', () => $('smp-file').click());
$('smp-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await loadSampleFile(await f.arrayBuffer(), f.name);
});
// any sound file the browser can decode -> mono at the sample rate -> 4-bit levels
export async function loadSampleFile(buf, name) {
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const a = await ctx.decodeAudioData(buf);
    const mono = new Float32Array(a.length);
    for (let c = 0; c < a.numberOfChannels; c++) { const d = a.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / a.numberOfChannels; }
    const x = resample(mono, a.sampleRate), cut = mono.length * SMP_RATE / a.sampleRate > x.length;
    setSample(toLevels(x), `${name}${cut ? ' (cut to 0.53 s)' : ''}`);
  } catch {
    showStatus(`${name}: not a sound file this browser can read`);
  }
}
$('ins-next').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_NEXT, +e.target.value); }));
$('ins-emode').addEventListener('change', (e) => insEdit(() => { app.song.setInsByte(app.ins, I_EMODE, +e.target.value); }));
$('ins-eper').addEventListener('change', (e) => insEdit(() => {
  const v = clamp(+e.target.value, 0, 65535);
  app.song.setInsByte(app.ins, I_EPERL, v & 255);
  app.song.setInsByte(app.ins, I_EPERH, v >> 8);
}));

const steps = $('steps');
steps.addEventListener('change', (e) => {
  const t = e.target;
  if (t.tagName !== 'INPUT') return;
  const key = +t.dataset.key, r = STEP_ROWS.find((x) => x.key === key);
  const v = parseInt(t.value, 10);
  if (Number.isNaN(v)) { renderSteps(); return; }
  insEdit(() => { app.song.setStepByte(app.ins, +t.dataset.step, key, clamp(v, r.min, r.max)); });
});
steps.addEventListener('wheel', (e) => {
  const t = e.target;
  if (t.tagName !== 'INPUT') return;
  e.preventDefault();
  const key = +t.dataset.key, r = STEP_ROWS.find((x) => x.key === key);
  const v = clamp(+t.value + (e.deltaY < 0 ? 1 : -1), r.min, r.max);
  t.value = v;
  insEdit(() => { app.song.setStepByte(app.ins, +t.dataset.step, key, v); }, false);
}, { passive: false });
steps.addEventListener('click', (e) => {
  const b = e.target.closest('.tg');
  if (!b) return;
  insEdit(() => {
    const k = +b.dataset.step;
    app.song.setStepByte(app.ins, k, 4, app.song.stepByte(app.ins, k, 4) ^ +b.dataset.bit);
  });
});

// volume bars: drag up and down, across several steps (one undo step)
function barSet(e) {
  const bar = document.elementFromPoint(e.clientX, e.clientY)?.closest('#steps .bar');
  if (!bar) return;
  const rect = bar.getBoundingClientRect();
  const v = clamp(Math.round(((rect.bottom - e.clientY) / rect.height) * 15), 0, 15);
  const k = +bar.dataset.step;
  if (app.song.stepByte(app.ins, k, 0) === v) return;
  app.song.setStepByte(app.ins, k, 0, v);
  bar.querySelector('i').style.height = `${(v / 15) * 100}%`;
  bar.querySelector('span').textContent = hex(v, 1);
  bar.title = `Volume ${v}`;
  songChanged();
}
steps.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.bar')) return;
  e.preventDefault();
  const before = app.song.data.slice();
  barSet(e);
  const move = (ev) => barSet(ev);
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    pushUndo(before);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
});

$('ins-test').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  jam((app.octave - 1) * 12 + 1, 0);
  const up = () => { jamOff(0); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointerup', up);
});
$('ins-copy').onclick = () => {
  const o = app.song.insOffset(app.ins);
  app.clipIns = app.song.data.slice(o, o + 96);
  showStatus(`Instrument ${hex(app.ins, 1)} copied`);
};
$('ins-paste').onclick = () => {
  if (!app.clipIns) { showStatus('Copy an instrument first'); return; }
  edit(() => { app.song.data.set(app.clipIns, app.song.insOffset(app.ins)); });
  showStatus('Pasted');
};

registerView({ render, onLevels });
