// Konami SCC (K051649) emulation: 5 wavetable voices of 32 signed 8-bit
// samples. Voice 5 shares voice 4's waveform, as on the real chip.
export const SCC_CLOCK = 3579545;

export class SCC {
  constructor(sampleRate) {
    this.clocksPerSample = SCC_CLOCK / sampleRate;
    this.wave = Array.from({ length: 4 }, () => new Int8Array(32));
    this.freq = new Uint16Array(5);
    this.vol = new Uint8Array(5);
    this.enable = 0;
    this.pos = new Float64Array(5);       // position in the wave, in samples (0-32)
    this.mix = [1, 1, 1, 1, 1];
    this.pan = [0, 0, 0, 0, 0];
    this.mixL = [1, 1, 1, 1, 1];
    this.mixR = [1, 1, 1, 1, 1];
    this.dc = new Float64Array(5);
    this.dcOut = new Float64Array(5);
    this.gain = 0.8;
  }

  setWave(ch, bytes) { const w = this.wave[Math.min(ch, 3)]; for (let i = 0; i < 32; i++) w[i] = bytes[i]; }

  setMix(gain, pan) {
    for (let c = 0; c < 5; c++) {
      const g = gain[c] ?? 1, a = ((pan[c] ?? 0) + 1) * Math.PI / 4;
      this.mixL[c] = g * Math.SQRT2 * Math.cos(a);
      this.mixR[c] = g * Math.SQRT2 * Math.sin(a);
      this.mix[c] = g;
    }
  }

  // add into outL (and outR) [offset .. offset+n): each sample is the
  // average of the wave over the time it covers, which avoids aliasing
  render(outL, outR, offset, n) {
    const g = this.gain / 3 / 128 / 15;
    for (let c = 0; c < 5; c++) {
      if (!((this.enable >> c) & 1) || !this.vol[c] || this.freq[c] < 9) continue;
      const w = this.wave[Math.min(c, 3)], step = this.clocksPerSample / (this.freq[c] + 1);   // wave samples per output sample
      const v = this.vol[c] * g;
      let pos = this.pos[c], dcIn = this.dc[c], dcOut = this.dcOut[c];
      for (let i = 0; i < n; i++) {
        let x;
        if (step < 1) x = w[Math.floor(pos) & 31];
        else {                                // average over the covered samples
          let acc = 0, p = pos, left = step;
          while (left > 0) { const k = Math.floor(p), part = Math.min(left, k + 1 - p); acc += w[k & 31] * part; p += part; left -= part; }
          x = acc / step;
        }
        pos += step;
        if (pos >= 32) pos -= 32 * Math.floor(pos / 32);
        const y = x - dcIn + 0.9995 * dcOut;  // AC coupled like the MSX output
        dcIn = x; dcOut = y;
        if (outR) { outL[offset + i] += y * v * this.mixL[c]; outR[offset + i] += y * v * this.mixR[c]; } else outL[offset + i] += y * v * this.mix[c];
      }
      this.pos[c] = pos; this.dc[c] = dcIn; this.dcOut[c] = dcOut;
    }
  }
}
