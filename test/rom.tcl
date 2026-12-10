# Test of a song cartridge made by the .ROM export - run through run_tests.sh.
# Logs the PSG registers once per frame (like test/web/record_ref.tcl) to
# $OUT for comparison with the web engine, and checks the screen and keys.
source [file join [file dirname [info script]] lib.tcl]
set ::log [open $::env(OUT) w]
set ::n 0
proc logit {} {
  if {$::n < $::env(FRAMES)} {
    set s ""
    for {set i 0} {$i < 14} {incr i} { append s [debug read "PSG regs" $i] " " }
    puts $::log $s
  }
  # with an SCC cartridge (SCC=1): remember whether its voices were switched on
  if {[info exists ::env(SCC)] && ![catch {debug read "SCC SCC" 0xAF} en] && $en} { set ::sccon 1 }
  incr ::n
}
set ::sccon 0
proc vol {} { expr {[psgreg 8] + [psgreg 9] + [psgreg 10]} }
# log from the first frame the hook runs
debug set_bp $::sym(hook) {} logit
set ::t 0
at 6 {
  check "title on screen" {[string match "*MSXTRACK song cartridge*" [row 0]]}
  check "song name on screen: $::env(NAME)" {[string match "*$::env(NAME)*" [row 2]]}
  check "music playing" {[peek $::sym(mtk_PL_PLAYING)] == 1}
  check "music audible" {[vol] > 0}
  check "position shown" {[string match "*Position*Row*" [row 5]]}
  check "level bars shown" {[string match "*A *" [row 7]] && [string match "*C *" [row 9]]}
  # a song with SCC voices: bars for D-H with an SCC, else a note that they are silent
  if {[info exists ::env(SCC)]} {
    check "level bars for the SCC voices D-H" {[string match "*D *" [row 10]] && [string match "*H *" [row 14]] && [string first "No SCC" [screen_text]] < 0}
  }
  if {[info exists ::env(NOSCC)]} {
    check "without an SCC the screen says D-H are silent" {[string match "*No SCC found*" [row 16]] && ![string match "*D *" [row 10]]}
  }
}
proc wait_log {} {
  if {$::n >= $::env(FRAMES)} {
    close $::log
    if {[info exists ::env(SCC)]} { check "the SCC voices play" {$::sccon} }
    type " "
    after time 0.4 {
      check "SPACE stops the music" {[peek $::sym(mtk_PL_PLAYING)] == 0 && [vol] == 0}
      type " "
      after time 0.4 {
        check "SPACE plays it again" {[peek $::sym(mtk_PL_PLAYING)] == 1}
        puts stderr "RESULT fails=$::fails"
        exit
      }
    }
  } else { after time 1 wait_log }
}
after time 7 wait_log
