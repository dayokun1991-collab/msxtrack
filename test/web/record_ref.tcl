# Records the PSG registers the Z80 tracker writes while playing a song, one
# line per frame (driven by test/web/record_ref.sh).
source [file join [file dirname [info script]] .. lib.tcl]
source [file join [file dirname [info script]] .. fakedos.tcl]
set ::log [open $::env(OUT) w]
set ::n 0
proc logit {} {
  if {$::n < $::env(FRAMES)} {
    set s ""
    for {set i 0} {$i < 14} {incr i} { append s [debug read "PSG regs" $i] " " }
    puts $::log $s
  }
  incr ::n
}
proc start_log {} { debug set_bp $::sym(isr) {} logit; type "\r" }
proc finish_when_done {} { if {$::n >= $::env(FRAMES)} { close $::log; exit }; after time 1 finish_when_done }
if {$::env(SONG) eq "demo"} {
  at 0 { start_log }
} else {
  # load the song from an emulated disk under the tracker's default name
  set f [open $::env(SONG) rb]; binary scan [read $f] cu* bytes; close $f
  set "::files(SONG    MTK)" $bytes
  at 0 { install_fakedos; key 7 0 }
  at 0.5 { type "l" }
  at 0.5 { type "\r" }
  at 1.0 { key 6 5 }
  at 0.6 { start_log }
}
at 1 { finish_when_done }
