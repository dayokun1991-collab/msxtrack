// Checks three things the web engine and the Z80 replayer must do alike:
//  - the hardware envelope restarts with the right shape on a chain ("then
//    play") into an instrument with E on step 0, and on a first E step that
//    comes after steps without E
//  - a sample drum started on one voice cuts the sample playing on another:
//    the voice it was taken from goes silent (not its instrument's tone)
//  - an effect from a sound-effect bank (mtk_sfx_bank) follows its chain
//    into the bank's instruments, not the music's
// usage: node test/replayer/features_equiv.mjs [machine]
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Song, I_LEN, I_LOOP, I_SPEED, I_SHAPE, I_EMODE, I_NEXT } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';
import { kitSample } from '../../web/js/samples.js';
import { runReplayer, diffFrame, root } from './harness.mjs';

const machine = process.argv[2] || 'C-BIOS_MSX1';
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) fails++; };
const blank = () => {
  const s = Song.fromMTK(readFileSync(path.join(root, 'web/songs/new.mtk')));
  s.speed = 6; s.patlen = 16; s.length = 1; s.setOrder(0, 0);
  return s;
};
const ins = (s, i, { shape = 0, next = 0, speed = 4, steps }) => {
  s.setInsByte(i, I_LEN, steps.length); s.setInsByte(i, I_LOOP, 255); s.setInsByte(i, I_SPEED, speed);
  s.setInsByte(i, I_SHAPE, shape); s.setInsByte(i, I_EMODE, 0); s.setInsByte(i, 5, 0); s.setInsByte(i, 6, 2); s.setInsByte(i, I_NEXT, next);
  steps.forEach((st, k) => st.forEach((v, f) => s.setStepByte(i, k, f, v)));
};
const note = (s, r, v, n, i) => s.setCell(0, r, v, { note: n, ins: i, vol: null, fx: null, param: 0 });

// JS and Z80 frame by frame (R13: the shape last written)
function compare(mtk, frames, onFrame = () => {}) {
  const z = runReplayer(mtk, { frames, machine });
  const e = new Engine(Song.fromMTK(mtk).data);
  e.playStart(1, 0, 0);
  const bad = [], js = [];
  let r13 = -1;
  for (let n = 1; n <= frames; n++) {
    if (e.frame()) r13 = e.reg[13];
    const a = z.get(n), b = Array.from(e.reg);
    js[n] = { reg: b, r13 };
    onFrame(n, e);
    if (!a) continue;
    const d = diffFrame(a, b);
    if (d !== undefined) bad.push(`frame ${n} R${d}: z80=${a[d]} js=${b[d]}`);
    else if (r13 >= 0 && a[13] !== r13) bad.push(`frame ${n} R13: z80=${a[13]} js=${r13}`);
  }
  return { z, js, bad };
}

// ---- 1. the envelope shape along a chain, and a late E ----
{
  const s = blank();
  ins(s, 1, { shape: 8, next: 2, steps: [[15, 0, 0, 0, 5], [15, 0, 0, 0, 5]] });   // saw, then 2
  ins(s, 2, { shape: 14, steps: [[15, 0, 0, 0, 5], [15, 0, 0, 0, 5]] });           // triangle
  ins(s, 3, { shape: 13, steps: [[15, 0, 0, 0, 1], [15, 0, 0, 0, 5]] });           // E from step 1
  note(s, 0, 0, 37, 1); note(s, 8, 0, 37, 3);
  const { js, bad } = compare(s.toMTK(), 80);
  check(`envelope restarts: JS and Z80 alike (${bad.length} frames differ)`, !bad.length);
  bad.slice(0, 6).forEach((l) => console.log('  ' + l));
  check('a note on instrument 1 starts its own shape (8)', js[2].r13 === 8, js[2].r13);
  check('the chain into instrument 2 restarts with its shape (14)', js[12].r13 === 14, js[12].r13);
  check('instrument 3 with E from step 1 restarts with its shape (13) there', js[48 + 6].r13 === 13, js[54].r13);
}

// ---- 2. a sample taken by another voice ----
{
  const s = blank();
  s.speed = 4;
  s.setSample(1, kitSample(0)); s.setSample(2, kitSample(1));
  // a long sample, and steps that end on a held noise step
  ins(s, 4, { shape: 1 << 4, speed: 2, steps: [[15, 0, 0, 0, 1], [12, 0, 0, 8, 2]] });
  ins(s, 5, { shape: 2 << 4, speed: 2, steps: [[15, 0, 0, 0, 1]] });
  note(s, 0, 0, 25, 4);                 // A: alone, the sample ends by itself
  note(s, 8, 0, 25, 4);                 // A again, and 1 row later a sample on B
  note(s, 9, 1, 37, 5);
  note(s, 12, 1, 97, 0);
  let stolenAt = -1, loud = 0;
  const { bad } = compare(s.toMTK(), 64, (n, e) => {
    if (stolenAt < 0 && n > 32 && e.smpOn && e.smpCh === 1) stolenAt = n;
    if (stolenAt > 0 && n > stolenAt + 1 && e.dispRow < 15 && e.reg[8]) loud++;
  });
  check(`sample steal: JS and Z80 alike (${bad.length} frames differ)`, !bad.length);
  bad.slice(0, 6).forEach((l) => console.log('  ' + l));
  check('the voice whose sample was taken goes silent', stolenAt > 0 && loud === 0, `taken at frame ${stolenAt}, ${loud} frames still sounding`);
}

// ---- 3. an effect from a sound-effect bank follows the bank's chain ----
{
  const base = blank();
  for (let r = 0; r < 16; r += 4) note(base, r, 0, 37, 1);
  const def = (s, i, arp) => ins(s, i, { speed: 3, steps: Array.from({ length: 4 }, () => [15, arp & 255, 0, 0, 1]) });
  def(base, 2, 0); base.setInsByte(2, I_NEXT, 3);
  const A = base.clone(); def(A, 3, -24);           // the music's instrument 3: two octaves down
  const B = base.clone(); def(B, 3, 24);            // the bank's instrument 3: two octaves up
  const a = A.toMTK(), b = B.toMTK();
  const dir = mkdtempSync(path.join(tmpdir(), 'mtkbank-'));
  copyFileSync(path.join(root, 'replayer/mtkplay.asm'), path.join(dir, 'mtkplay.asm'));
  writeFileSync(path.join(dir, 'a.mtk'), a); writeFileSync(path.join(dir, 'b.mtk'), b);
  writeFileSync(path.join(dir, 't.asm'), `
H_TIMI equ 0FD9Fh
MTK_RAM equ 0E000h
frame equ 0DF00h
        org 4000h
        db "AB"
        dw start
        dw 0,0,0
        ds 6,0
start:  ld hl,songa
        call mtk_init
        jr nz,$
        ld hl,songb
        call mtk_sfx_bank
        ld hl,0
        ld (frame),hl
        xor a
        call mtk_start
        di
        ld a,0C3h
        ld (H_TIMI),a
        ld hl,hook
        ld (H_TIMI+1),hl
        ei
loop:   halt
        jr loop
hook:   ld hl,(frame)
        inc hl
        ld (frame),hl
        call mtk_frame
logpt:  ld hl,(frame)
        ld de,10
        or a
        sbc hl,de
        ret nz
        ld a,2
        ld b,49
        ld c,1
        jp mtk_sfx
        include "mtkplay.asm"
songa:  incbin "a.mtk"
songb:  incbin "b.mtk"
        ds 0C000h-$,0FFh
`);
  execFileSync('pasmo', ['--bin', 't.asm', 't.rom', 't.sym'], { cwd: dir });
  const sym = readFileSync(path.join(dir, 't.sym'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).find((p) => p[0] === 'logpt')[2].replace(/H$/, '');
  writeFileSync(path.join(dir, 'r.tcl'), `set renderer none
set throttle off
set ::log [open ${dir}/z.log w]
proc logit {} { set n [peek16 0xDF00]; set s "$n "; for {set i 0} {$i < 14} {incr i} { append s [debug read "PSG regs" $i] " " }; puts $::log $s; if {$n >= 60} { close $::log; exit } }
debug set_bp 0x${sym} {} logit
after time 60 { exit }`);
  try { execFileSync('timeout', ['120', 'xvfb-run', '-a', 'openmsx', '-machine', machine, '-carta', path.join(dir, 't.rom'), '-script', path.join(dir, 'r.tcl')], { stdio: 'ignore' }); } catch {}
  let z = new Map();
  try { z = new Map(readFileSync(path.join(dir, 'z.log'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)).map((r) => [r[0], r.slice(1)])); } catch {}
  rmSync(dir, { recursive: true, force: true });
  // the web player plays effects from the bank's instruments: an engine on B
  const e = new Engine(Song.fromMTK(b).data); e.playStart(1, 0, 0);
  const per = (r) => r[2] | (r[3] << 8);
  let diff = 0, compared = 0, ended = -1;
  for (let n = 1; n <= 60; n++) {
    e.frame();
    if (n === 10) e.sfx(2, 49, 1);
    const r = z.get(n);
    if (!r || n <= 10) continue;
    compared++;
    if (per(r) !== per(e.reg) || r[9] !== e.reg[9]) diff++;
    if (ended < 0 && !e.reg[9]) ended = n;
  }
  check(`effect from a bank: the chain plays the bank's instruments, as in the web player (${compared} frames, ${diff} differ)`, compared >= 45 && !diff);
  check('the chained effect ends after both instruments', ended > 30 && ended < 40, `voice B silent from frame ${ended}`);
}

console.log(`RESULT fails=${fails}`);
process.exit(fails ? 1 : 0);
