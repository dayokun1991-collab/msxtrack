// Runs the MTKPLAY replayer in openMSX on a song and records what it writes,
// once per frame, for comparing with the web engine.
// Needs pasmo, openmsx (with C-BIOS) and xvfb-run.
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// mtk: the .MTK file bytes. schedule: [frame, instrument (0 = stop), note,
// channel] sound effects. Returns Map(frame -> [14 PSG registers]).
// With writes: true, also every write to a volume register (R8-R10):
// result.writes = [[frame, register, value, emulated time in seconds]].
// With scc: true (and exts ['scc']), each frame's list goes on with the SCC:
// its 4 waveforms (128 bytes), then 9880h-988Fh (16 bytes).
export function runReplayer(mtk, { frames, schedule = [], machine = 'C-BIOS_MSX1', exts = [], writes = false, scc = false }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mtkplay-'));
  copyFileSync(path.join(root, 'replayer/mtkplay.asm'), path.join(dir, 'mtkplay.asm'));
  writeFileSync(path.join(dir, 'song.mtk'), mtk);
  const table = schedule.map(([f, i, n, c]) => `        dw ${f}\n        db ${i},${n},${c}`).join('\n');
  writeFileSync(path.join(dir, 'test.asm'), `
H_TIMI  equ 0FD9Fh
MTK_RAM equ 0E000h
frame   equ 0DF00h
next    equ 0DF02h
        org 4000h
        db "AB"
        dw start
        dw 0,0,0
        ds 6,0
start:  call 0138h            ; RSLREG: page 2 from our slot too (big songs)
        rrca
        rrca
        and 3
        ld c,a
        ld b,0
        ld hl,0FCC1h
        add hl,bc
        ld a,(hl)
        and 80h
        or c
        ld c,a
        inc hl
        inc hl
        inc hl
        inc hl
        ld a,(hl)
        and 0Ch
        or c
        ld h,80h
        call 0024h
        ld hl,song
        call mtk_init
        jr nz,$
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
song:   incbin "song.mtk"
        ds 0C000h-$,0FFh
`);
  execFileSync('pasmo', ['--bin', 'test.asm', 'test.rom', 'test.sym'], { cwd: dir });
  const syms = readFileSync(path.join(dir, 'test.sym'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 3);
  const logpt = syms.find((p) => p[0] === 'logpt')[2].replace(/H$/, '');
  writeFileSync(path.join(dir, 'rec.tcl'), `
set renderer none
set throttle off
set ::log [open ${dir}/z80.log w]
proc logit {} {
  set n [peek16 0xDF00]
  set s "$n "
  for {set i 0} {$i < 14} {incr i} { append s [debug read "PSG regs" $i] " " }
${scc ? `  for {set i 0} {$i < 128} {incr i} { append s [debug read "SCC SCC" $i] " " }
  for {set i 0xA0} {$i < 0xB0} {incr i} { append s [debug read "SCC SCC" $i] " " }` : ''}
  puts $::log $s
  if {$n >= ${frames}} { close $::log; ${writes ? 'close $::wl; ' : ''}exit }
}
debug set_bp 0x${logpt} {} logit
${writes ? `set ::sel 0
set ::wl [open ${dir}/writes.log w]
debug set_watchpoint write_io 0xA0 {} { set ::sel $::wp_last_value }
debug set_watchpoint write_io 0xA1 {} { if {$::sel >= 8 && $::sel <= 10} { puts $::wl "[peek16 0xDF00] $::sel $::wp_last_value [machine_info time]" } }` : ''}
after time 120 { exit }
`);
  const args = ['300', 'xvfb-run', '-a', 'openmsx', '-machine', machine];
  args.push('-carta', path.join(dir, 'test.rom'));     // first: an extension takes the next free slot
  for (const e of exts) args.push('-ext', e);
  args.push('-script', path.join(dir, 'rec.tcl'));
  try { execFileSync('timeout', args, { stdio: 'ignore' }); } catch { /* openMSX exits through the script */ }
  if (!existsSync(path.join(dir, 'z80.log'))) throw new Error('no log from openMSX');
  const res = new Map(readFileSync(path.join(dir, 'z80.log'), 'utf8').trim().split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number)).map((r) => [r[0], r.slice(1)]));
  if (writes) res.writes = readFileSync(path.join(dir, 'writes.log'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  return res;
}

// compare one frame: R6 only when noise is on, R11/R12 only with the envelope
export function diffFrame(a, b) {
  const regs = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10];
  if ((a[7] & 0x38) !== 0x38) regs.push(6);
  if (a[8] === 16 || a[9] === 16 || a[10] === 16) regs.push(11, 12);
  return regs.find((r) => a[r] !== b[r]);
}
