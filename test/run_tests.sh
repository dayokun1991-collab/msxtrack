#!/bin/sh
# Runs the MSXTRACK smoke test in openMSX with the free C-BIOS.
# Needs: openmsx, cbios, xvfb-run (Debian/Ubuntu: apt install openmsx cbios xvfb)
set -e
cd "$(dirname "$0")/.."
./build.sh >/dev/null
SYMS=$(mktemp)
awk '{v=$3; sub(/H$/,"",v); printf "set ::sym(%s) 0x%s\n",$1,v}' build/msxtrack.sym > "$SYMS"
status=0
for machine in C-BIOS_MSX1 C-BIOS_MSX1_JP C-BIOS_MSX2 C-BIOS_MSX2+; do
  echo "== $machine"
  out=$(MSXT_SYMS="$SYMS" MSXT_DEMO=replayer/example/demo.mtk timeout 300 xvfb-run -a openmsx -machine "$machine" \
        -carta build/msxtrack.rom -script test/smoke.tcl 2>&1 | grep -aE "^(PASS|FAIL|RESULT)") || true
  echo "$out"
  echo "$out" | grep -q "RESULT fails=0" || status=1
done
# standalone replayer example
EXSYMS=$(mktemp)
(cd replayer/example && pasmo --bin example.asm /dev/null "$EXSYMS.sym")
awk '{v=$3; sub(/H$/,"",v); printf "set ::sym(%s) 0x%s\n",$1,v}' "$EXSYMS.sym" > "$EXSYMS"
for machine in C-BIOS_MSX1 C-BIOS_MSX2; do
  echo "== replayer example on $machine"
  out=$(MSXT_SYMS="$EXSYMS" timeout 300 xvfb-run -a openmsx -machine "$machine" \
        -carta build/example.rom -script test/replayer.tcl 2>&1 | grep -aE "^(PASS|FAIL|RESULT)") || true
  echo "$out"
  echo "$out" | grep -q "RESULT fails=0" || status=1
done
# song cartridges made like the web version's .ROM export: they must play
# exactly like the web engine (also a song that runs past 8000h)
ROMDIR=$(mktemp -d)
RSYMS="$ROMDIR/syms"
awk '{v=$3; sub(/H$/,"",v); printf "set ::sym(%s) 0x%s\n",$1,v}' build/songrom.sym > "$RSYMS"
node test/make_test_roms.mjs "$ROMDIR" || status=1
for t in small:DEMO:C-BIOS_MSX1 big:BIG:C-BIOS_MSX1 big:BIG:C-BIOS_MSX2 small:DEMO:C-BIOS_MSX1_JP; do
  rom=${t%%:*}; rest=${t#*:}; name=${rest%%:*}; machine=${rest#*:}
  echo "== song cartridge ($rom) on $machine"
  out=$(MSXT_SYMS="$RSYMS" NAME="$name" OUT="$ROMDIR/$rom.log" FRAMES=3000 timeout 300 xvfb-run -a openmsx -machine "$machine" \
        -carta "$ROMDIR/$rom.rom" -script test/rom.tcl 2>&1 | grep -aE "^(PASS|FAIL|RESULT)") || true
  echo "$out"
  echo "$out" | grep -q "RESULT fails=0" || status=1
  node test/web/engine_equiv.mjs "$ROMDIR/$rom.mtk" "$ROMDIR/$rom.log" || status=1
done
# an SCC song's cartridge with an SCC cartridge in the other slot
for machine in C-BIOS_MSX1 C-BIOS_MSX2; do
  echo "== song cartridge with SCC voices on $machine + SCC"
  out=$(MSXT_SYMS="$RSYMS" NAME="SCC TEST SONG" SCC=1 OUT="$ROMDIR/scc.log" FRAMES=2000 timeout 300 xvfb-run -a openmsx -machine "$machine" \
        -carta "$ROMDIR/scc.rom" -ext scc -script test/rom.tcl 2>&1 | grep -aE "^(PASS|FAIL|RESULT)") || true
  echo "$out"
  echo "$out" | grep -q "RESULT fails=0" || status=1
  node test/web/engine_equiv.mjs "$ROMDIR/scc.mtk" "$ROMDIR/scc.log" || status=1
done
# the same cartridge without an SCC: the PSG voices play, the screen says D-H are silent
echo "== song cartridge with SCC voices on C-BIOS_MSX1, no SCC"
out=$(MSXT_SYMS="$RSYMS" NAME="SCC TEST SONG" NOSCC=1 OUT="$ROMDIR/noscc.log" FRAMES=600 timeout 300 xvfb-run -a openmsx -machine C-BIOS_MSX1 \
      -carta "$ROMDIR/scc.rom" -script test/rom.tcl 2>&1 | grep -aE "^(PASS|FAIL|RESULT)") || true
echo "$out"
echo "$out" | grep -q "RESULT fails=0" || status=1
node test/web/engine_equiv.mjs "$ROMDIR/scc.mtk" "$ROMDIR/noscc.log" || status=1
rm -rf "$ROMDIR"
# the web engine's sound effects against the replayer's mtk_sfx
echo "== sound effects over the music (replayer vs web engine)"
node test/replayer/sfx_equiv.mjs C-BIOS_MSX1 || status=1
# song extensions: the replayer plays all of them like the web engine; the
# cartridge tracker loads such a file and plays all but the 2nd effect column
echo "== song extensions (replayer vs web engine)"
node test/replayer/ext_equiv.mjs C-BIOS_MSX1 || status=1
echo "== sample drums (replayer vs web engine, every sample write and its timing)"
node test/replayer/smp_equiv.mjs C-BIOS_MSX1 || status=1
node test/replayer/features_equiv.mjs C-BIOS_MSX1 || status=1
echo "== Konami SCC voices (replayer with an SCC cartridge vs web engine)"
node test/replayer/scc_equiv.mjs C-BIOS_MSX1 || status=1
node test/replayer/scc_equiv.mjs C-BIOS_MSX2 expander || status=1
echo "== song extensions in the cartridge tracker"
EXTDIR=$(mktemp -d)
node test/replayer/make_ext_files.mjs "$EXTDIR"
MSXT_SYMS="$SYMS" SONG="$EXTDIR/ext.mtk" OUT="$EXTDIR/trk.log" FRAMES=3000 timeout 300 xvfb-run -a \
  openmsx -machine C-BIOS_MSX1 -carta build/msxtrack.rom -script test/web/record_ref.tcl >/dev/null 2>&1 || true
node test/web/engine_equiv.mjs "$EXTDIR/ext_nofx2.mtk" "$EXTDIR/trk.log" || status=1
rm -rf "$EXTDIR"
rm -f "$SYMS" "$EXSYMS" "$EXSYMS.sym"
[ $status -eq 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $status
