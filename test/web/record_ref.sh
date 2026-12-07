#!/bin/sh
# Re-records test/web/ref/*.log.gz from the Z80 tracker running in openMSX
# with C-BIOS. Run it after changing src/player_core.asm.
# Needs: pasmo, openmsx, cbios, xvfb-run.
set -e
cd "$(dirname "$0")/../.."
./build.sh >/dev/null
SYMS=$(mktemp)
awk '{v=$3; sub(/H$/,"",v); printf "set ::sym(%s) 0x%s\n",$1,v}' build/msxtrack.sym > "$SYMS"
for s in demo:demo neon_run:songs/neon_run.mtk pixel_sunrise:songs/pixel_sunrise.mtk; do
  name=${s%%:*}; song=${s#*:}
  [ "$song" = demo ] || song="$PWD/$song"
  out=$(mktemp)
  MSXT_SYMS="$SYMS" SONG="$song" OUT="$out" FRAMES=5000 timeout 300 xvfb-run -a \
    openmsx -machine C-BIOS_MSX1 -carta build/msxtrack.rom -script test/web/record_ref.tcl >/dev/null 2>&1 || true
  echo "$name: $(wc -l < "$out") frames"
  gzip -9 -c "$out" > "test/web/ref/$name.log.gz"
  rm -f "$out"
done
rm -f "$SYMS"
