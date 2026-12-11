// AudioWorklet: plays the song live and reports the position to the page.
import { Synth } from './synth.js';
import { TOTAL, SMPBASE, SMPDATA, S_INSTR, SCCIBASE, INSSZ } from './mtk.js';

class MsxTrackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.synth = new Synth(sampleRate, new Uint8Array(TOTAL));
    this.volume = 0.8;
    this.frames = 0;
    this.synth.onFrame = (e) => {
      if (e.rowFlag) {
        e.rowFlag = 0;
        this.port.postMessage({ type: 'pos', ord: e.playing === 2 ? -1 : e.dispOrd, pat: e.playing === 2 ? this.loopPat : -1, row: e.dispRow, playing: e.playing });
      }
      if (++this.frames % 2 === 0) {
        this.port.postMessage({
          type: 'levels',
          playing: e.playing,
          ch: [...e.ch, ...e.scc].map((c, v) => ({
            vol: c.active ? c.ovol : 0, ins: c.ins, step: c.step, active: c.active,
            // the instrument whose step it is (along a chain: not the first one)
            cur: Math.round((c.insOff - (v < 3 ? S_INSTR : SCCIBASE)) / INSSZ),
          })),
          sfx: e.sfxOn ? { ch: e.sfxChan, vol: e.sfxCh.ovol, left: e.sfxTime } : null,
        });
      }
    };
    this.port.onmessage = (ev) => this.command(ev.data);
  }

  command(m) {
    const e = this.synth.engine;
    switch (m.type) {
      case 'song': this.synth.setSong(m.data); break;
      case 'play': e.previewSmp = 0; e.playStart(m.mode, m.ord, m.row); this.port.postMessage({ type: 'pos', ord: m.ord, row: m.row, playing: m.mode }); break;
      case 'playpat': e.previewSmp = 0; this.loopPat = m.pat; e.playPattern(m.pat, m.row); this.port.postMessage({ type: 'pos', ord: -1, pat: m.pat, row: m.row, playing: 2 }); break;
      case 'mix': this.synth.setMix(m.gain, m.pan); break;
      case 'stop': e.playStop(); this.port.postMessage({ type: 'pos', ord: e.ordpos, row: e.row, playing: 0 }); break;
      case 'jam': e.jam(m.ch, m.note, m.iv, m.fl, m.par, m.cut); break;
      case 'jamdata': // preview an instrument that is not in the song: it uses the spare slot 0
        e.data.set(m.bytes, 160);
        e.previewSmp = m.sample ? 1 : 0;      // its own sample drum: in the spare sample slot 0
        if (m.sample) { e.data[SMPBASE] = m.slen & 255; e.data[SMPBASE + 1] = m.slen >> 8; e.data.set(m.sample, SMPDATA); }
        {
          const c = e.ch[m.ch];
          if (!c.preview) { c.pvIns = c.ins; c.pvOff = c.insOff; }   // the song's instrument, for later
          c.preview = 0;
          e.setInstr(c, 0); e.jam(m.ch, m.note, 0, 0, 0, m.cut);
          c.preview = 1;
        }
        break;
      case 'sfx': e.sfx(m.ins, m.note, m.ch); break;          // like the game replayer's mtk_sfx
      case 'sfxstop': e.sfxStop(); break;
      case 'jamoff': if (!e.playing) e.voice(m.ch).active = 0; break;
      case 'mute': [...e.ch, ...e.scc].forEach((c, i) => { c.mute = m.mute[i] ? 1 : 0; }); break;
      case 'hz': this.synth.setHz(m.hz); break;
      case 'volume': this.volume = m.volume; break;
    }
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const left = out[0], right = out[1] || null;
    this.synth.process(left, left.length, right);
    for (let i = 0; i < left.length; i++) left[i] *= this.volume;
    if (right) for (let i = 0; i < right.length; i++) right[i] *= this.volume;
    return true;
  }
}

registerProcessor('msxtrack', MsxTrackProcessor);
