// Checks that the web engine's sound effects (Engine.sfx) write the same PSG
// registers as the game replayer's mtk_sfx, frame by frame. Builds a test
// cartridge with replayer/mtkplay.asm that plays the demo song and fires the
// effects in schedule.mjs, records it in openMSX and compares.
// usage: node test/sfx/sfx_equiv.mjs [machine]   (needs pasmo, openmsx, xvfb-run)
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Song } from '../../web/js/mtk.js';
import { Engine } from '../../web/js/engine.js';
import { SCHEDULE, FRAMES } from './schedule.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const machine = process.argv[2] || 'C-BIOS_MSX1';
const dir = mkdtempSync(path.join(tmpdir(), 'sfx-'));
copyFileSync(path.join(root, 'replayer/mtkplay.asm'), path.join(dir, 'mtkplay.asm'));
copyFileSync(path.join(root, 'replayer/example/demo.mtk'), path.join(dir, 'demo.mtk'));
const table = SCHEDULE.map(([f, i, n, c]) => `        dw ${f}\n        db ${i},${n},${c}`).join('\n');
writeFileSync(path.join(dir, 'sfxtest.asm'), `
H_TIMI  equ 0FD9Fh
MTK_RAM equ 0E000h
frame   equ 0E100h
next    equ 0E102h
        org 4000h
        db "AB"
        dw start
        dw 0,0,0
        ds 6,0
start:  ld hl,song
        call mtk_init
        ld hl,0
        ld (frame),hl
        ld hl,table
        ld (next),hl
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
logpt:  ld hl,(next)        ; effects due after this frame
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        push hl
        ld hl,(frame)
        or a
        sbc hl,de
        pop hl
        ret nz
        ld a,(hl)
        inc hl
        ld b,(hl)
        inc hl
        ld c,(hl)
        inc hl
        ld (next),hl
        or a
        jr z,stop
        call mtk_sfx
        di
        jr logpt
stop:   call mtk_sfx_stop
        jr logpt
table:
${table}
        dw 0FFFFh
        include "mtkplay.asm"
song:   incbin "demo.mtk"
        ds 0C000h-$,0FFh
`);
execFileSync('pasmo', ['--bin', 'sfxtest.asm', 'sfxtest.rom', 'sfxtest.sym'], { cwd: dir });
const syms = readFileSync(path.join(dir, 'sfxtest.sym'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 3)
  .map(([n, , v]) => `set ::sym(${n}) 0x${v.replace(/H$/, '')}`).join('\n');
writeFileSync(path.join(dir, 'syms.tcl'), syms);
writeFileSync(path.join(dir, 'rec.tcl'), `
set renderer none
set throttle off
source ${dir}/syms.tcl
set ::log [open ${dir}/z80.log w]
proc logit {} {
  set n [peek16 0xE100]
  set s "$n "
  for {set i 0} {$i < 14} {incr i} { append s [debug read "PSG regs" $i] " " }
  puts $::log $s
  if {$n >= ${FRAMES}} { close $::log; exit }
}
debug set_bp $::sym(logpt) {} logit
`);
try {
  execFileSync('timeout', ['300', 'xvfb-run', '-a', 'openmsx', '-machine', machine, '-carta', path.join(dir, 'sfxtest.rom'), '-script', path.join(dir, 'rec.tcl')], { stdio: 'ignore' });
} catch { /* openMSX exits through the script */ }
if (!existsSync(path.join(dir, 'z80.log'))) { console.log('FAIL no log from openMSX'); process.exit(1); }
const ref = new Map(readFileSync(path.join(dir, 'z80.log'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)).map((r) => [r[0], r.slice(1)]));

// the same in the web engine
const song = Song.fromMTK(readFileSync(path.join(root, 'replayer/example/demo.mtk')));
const e = new Engine(song.data);
e.playStart(1, 0, 0);
let k = 0, r13 = 0, compared = 0, sfxFrames = 0;
const bad = [];
for (let n = 1; n <= FRAMES; n++) {
  if (e.frame()) r13 = e.reg[13];
  if (e.sfxOn) sfxFrames++;
  const a = ref.get(n), b = Array.from(e.reg);
  b[13] = r13;
  if (a) {
    compared++;
    const regs = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10];
    if ((a[7] & 0x38) !== 0x38) regs.push(6);
    if (a[8] === 16 || a[9] === 16 || a[10] === 16) regs.push(11, 12);
    const d = regs.find((r) => a[r] !== b[r]);
    if (d !== undefined) bad.push(`frame ${n} R${d}: z80=${a[d]} js=${b[d]}`);
  }
  while (k < SCHEDULE.length && SCHEDULE[k][0] === n) {
    const [, i, note, c] = SCHEDULE[k++];
    if (i) e.sfx(i, note, c); else e.sfxStop();
  }
}
console.log(`${bad.length ? 'FAIL' : 'PASS'} sound effects over the music on ${machine}: ${compared} frames compared, ${bad.length} differ, effects sounding in ${sfxFrames} frames`);
bad.slice(0, 8).forEach((s) => console.log('  ' + s));
console.log(`RESULT fails=${bad.length && compared ? 1 : compared < FRAMES - 5 ? 1 : 0}`);
process.exit(bad.length || compared < FRAMES - 5 ? 1 : 0);
