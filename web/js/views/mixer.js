// Mixer: volume, panning, mute and solo for the 3 MSX voices, plus master.
import { app, $, audio, registerView, setMixer, setMute } from '../core.js';

const strips = $('mx-strips');
const NAMES = ['Voice A', 'Voice B', 'Voice C'];

function build() {
  let h = '';
  for (let v = 0; v < 3; v++) {
    h += `<div class="mx-strip" data-v="${v}">
      <div class="mx-name">${NAMES[v]}</div>
      <div class="mx-mid">
        <div class="mx-meter" aria-hidden="true"><i></i></div>
        <input class="mx-fader" type="range" min="0" max="150" aria-label="${NAMES[v]} volume" title="Volume">
      </div>
      <output class="mx-db"></output>
      <input class="mx-pan" type="range" min="-100" max="100" aria-label="${NAMES[v]} panning" title="Pan (double-click: centre)">
      <div class="mx-btns"><button class="mx-mute" aria-pressed="false" title="Mute">M</button><button class="mx-solo" aria-pressed="false" title="Solo">S</button></div>
    </div>`;
  }
  h += `<div class="mx-strip master">
    <div class="mx-name">Master</div>
    <div class="mx-mid"><div class="mx-meter" aria-hidden="true"><i></i></div>
    <input class="mx-fader" id="mx-master" type="range" min="0" max="100" aria-label="Master volume" title="Master volume"></div>
    <output class="mx-db" id="mx-master-val"></output>
  </div>`;
  strips.innerHTML = h;
}

function render() {
  strips.querySelectorAll('.mx-strip[data-v]').forEach((el) => {
    const v = +el.dataset.v;
    el.querySelector('.mx-fader').value = Math.round(app.mixer.gain[v] * 100);
    el.querySelector('.mx-pan').value = Math.round(app.mixer.pan[v] * 100);
    el.querySelector('.mx-db').textContent = `${Math.round(app.mixer.gain[v] * 100)}% ${panText(app.mixer.pan[v])}`;
  });
  $('mx-master').value = Math.round(audio.volume * 100);
  $('mx-master-val').textContent = `${Math.round(audio.volume * 100)}%`;
  onMute();
}

function panText(p) { return Math.abs(p) < 0.02 ? 'C' : p < 0 ? `L${Math.round(-p * 100)}` : `R${Math.round(p * 100)}`; }

function onMute() {
  const solo = soloVoice();
  strips.querySelectorAll('.mx-strip[data-v]').forEach((el) => {
    const v = +el.dataset.v;
    el.querySelector('.mx-mute').setAttribute('aria-pressed', app.mute[v] && solo < 0);
    el.querySelector('.mx-solo').setAttribute('aria-pressed', solo === v);
    el.classList.toggle('muted', app.mute[v]);
  });
}

// solo = every other voice muted
function soloVoice() {
  const on = app.mute.map((m) => !m);
  return on.filter(Boolean).length === 1 && app.mute.filter(Boolean).length === 2 ? on.indexOf(true) : -1;
}

function onLevels(m) {
  const meters = strips.querySelectorAll('.mx-meter i');
  let master = 0;
  m.ch.forEach((c, v) => {
    const lvl = app.mute[v] ? 0 : Math.min(1, (c.vol / 15) * app.mixer.gain[v]);
    master = Math.max(master, lvl);
    if (meters[v]) meters[v].style.height = `${lvl * 100}%`;
  });
  if (meters[3]) meters[3].style.height = `${master * audio.volume * 100}%`;
}

strips.addEventListener('input', (e) => {
  const t = e.target, strip = t.closest('.mx-strip');
  if (t.id === 'mx-master') {
    audio.volume = t.value / 100;
    audio.send({ type: 'volume', volume: audio.volume });
    $('volume').value = t.value;
    render();
    return;
  }
  if (!strip?.dataset.v) return;
  const v = +strip.dataset.v;
  if (t.classList.contains('mx-fader')) app.mixer.gain[v] = t.value / 100;
  if (t.classList.contains('mx-pan')) app.mixer.pan[v] = t.value / 100;
  setMixer();
  render();
});
strips.addEventListener('dblclick', (e) => {
  const t = e.target;
  const v = +t.closest('.mx-strip')?.dataset.v;
  if (Number.isNaN(v)) return;
  if (t.classList.contains('mx-pan')) app.mixer.pan[v] = 0;
  else if (t.classList.contains('mx-fader')) app.mixer.gain[v] = 1;
  else return;
  setMixer();
  render();
});
strips.addEventListener('click', (e) => {
  const strip = e.target.closest('.mx-strip[data-v]');
  if (!strip) return;
  const v = +strip.dataset.v;
  if (e.target.closest('.mx-mute')) {
    const m = soloVoice() >= 0 ? [false, false, false] : [...app.mute];
    m[v] = !m[v];
    setMute(m);
  } else if (e.target.closest('.mx-solo')) {
    setMute(soloVoice() === v ? [false, false, false] : [0, 1, 2].map((i) => i !== v));
  }
});

$('mx-reset').onclick = () => {
  app.mixer = { gain: [1, 1, 1], pan: [0, 0, 0] };
  setMixer();
  setMute([false, false, false]);
  render();
};

build();
registerView({ render, onLevels, onMute });
