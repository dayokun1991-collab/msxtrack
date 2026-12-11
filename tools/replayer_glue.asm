; ---------------------------------------------------------------------------
; RAM used by the replayer (MTK_RAM must be defined before including)
; ---------------------------------------------------------------------------
mtk_CHAN0       equ MTK_RAM
mtk_RAMV        equ MTK_RAM+4*mtk_CHSIZE-128    ; after the 4 channels
mtk_RAMW        equ mtk_RAMV+5*mtk_CHSIZE-160   ; after the SCC channels
mtk_CHAN1       equ MTK_RAM+1*mtk_CHSIZE
mtk_CHAN2       equ MTK_RAM+2*mtk_CHSIZE
mtk_SFXCH       equ MTK_RAM+3*mtk_CHSIZE
mtk_PSGREG      equ mtk_RAMV+128         ; 14 bytes
mtk_PL_PLAYING  equ mtk_RAMV+142
mtk_PL_TICK     equ mtk_RAMV+143
mtk_PL_SPEED    equ mtk_RAMV+144
mtk_PL_ORDPOS   equ mtk_RAMV+145
mtk_PL_ROW      equ mtk_RAMV+146
mtk_PL_PATPTR   equ mtk_RAMV+147         ; 2 bytes
mtk_PL_JUMP     equ mtk_RAMV+149
mtk_PL_BREAK    equ mtk_RAMV+150
mtk_PL_FIRST    equ mtk_RAMV+151
mtk_PL_ENVTRIG  equ mtk_RAMV+152
mtk_PL_ENVMAN   equ mtk_RAMV+153
mtk_PL_ROWFLAG  equ mtk_RAMV+154
mtk_PL_DISPROW  equ mtk_RAMV+155
mtk_PL_DISPORD  equ mtk_RAMV+156
mtk_PU_BIT      equ mtk_RAMV+157
mtk_SNG_SPEED   equ mtk_RAMV+158         ; these four stay in file order
mtk_SNG_PATLEN  equ mtk_RAMV+159
mtk_SNG_LEN     equ mtk_RAMV+160
mtk_SNG_LOOP    equ mtk_RAMV+161
mtk_PL_ORDERS   equ mtk_RAMV+162         ; 2 bytes
mtk_PL_INSTR    equ mtk_RAMV+164         ; 2 bytes
mtk_PATBASE     equ mtk_RAMV+166         ; 2 bytes
mtk_NUMPAT      equ mtk_RAMV+168
mtk_SFX_ON      equ mtk_RAMV+169
mtk_SFX_CHAN    equ mtk_RAMV+170
mtk_SFX_TIME    equ mtk_RAMV+171         ; 2 bytes, 0 = until stopped
mtk_SFX_INSTR   equ mtk_RAMV+173         ; 2 bytes
mtk_PL_GRVPOS   equ mtk_RAMV+175
mtk_PL_GRVOFF   equ mtk_RAMV+176
mtk_EXT_PTRS    equ mtk_RAMV+177         ; extension data in the song (0 = none):
mtk_PL_FX2BASE  equ mtk_RAMV+177         ;   second effect columns
mtk_SCC_INSTR   equ mtk_RAMV+179         ;   SCC instruments
mtk_SCC_WAVES   equ mtk_RAMV+181         ;   SCC waveforms
mtk_SCC_PATS    equ mtk_RAMV+183         ;   SCC patterns
mtk_SMP_TAB     equ mtk_RAMV+185         ;   sample drums
mtk_PL_FX2PTR   equ mtk_RAMV+187         ; 2 bytes
mtk_SNG_GROOVE  equ mtk_RAMV+189         ; 9 bytes, copied from the song
mtk_SMP_ON      equ mtk_RAMV+198         ; a sample drum is playing
mtk_SMP_CH      equ mtk_RAMV+199
mtk_SMP_PTR     equ mtk_RAMV+200         ; 2 bytes
mtk_SMP_LEFT    equ mtk_RAMV+202         ; 2 bytes (bytes = 2 samples each)
mtk_SMP_LEVEL   equ mtk_RAMV+204
mtk_SCC_SLOT    equ mtk_RAMV+205         ; slot of the SCC (FF = none)
mtk_SCC_HOME    equ mtk_RAMV+206         ; page 2 slot to switch back to
mtk_PL_CURPAT   equ mtk_RAMV+207
mtk_SCC_REGS    equ mtk_RAMV+208         ; 16: periods 5x2, volumes 5, enable
mtk_SCC_WLAST   equ mtk_RAMV+224         ; 4: waveform last sent to voices 1-4
mtk_SCC_WDIRTY  equ mtk_RAMV+228         ; bits 0-3: send these waveforms
mtk_SCC_WBUF    equ mtk_RAMV+229         ; 4 x 32: the waveforms to send
mtk_SCC_CH      equ mtk_RAMV+357         ; 5 channels (like CHAN0-2)
mtk_SCC_TMP     equ mtk_RAMW+517
mtk_SCC_HOLD    equ mtk_RAMW+518         ; 2: PL_INSTR while the SCC voices run
mtk_SCC_CODE    equ mtk_RAMW+520         ; the code that switches page 2 runs here
MTK_RAMSIZE     equ mtk_SCC_CODE-MTK_RAM+mtk_scc_code_end-mtk_scc_code
MTK_ENASLT          equ 0024h
MTK_EXPTBL          equ 0FCC1h
MTK_SLTTBL          equ 0FCC5h
mtk_SMP_BYTES   equ 64                  ; 128 samples a frame

mtk_NOTE_OFF    equ 97
mtk_PSG_ADR     equ 0A0h
mtk_PSG_WR      equ 0A1h

; ---------------------------------------------------------------------------
; Public API
; ---------------------------------------------------------------------------

; mtk_init - prepare a song. HL = start of the .MTK file in memory (ROM or
; RAM). Returns Z if it is a valid song, NZ if not. Music is stopped.
; Sound effects use this song's instruments until mtk_sfx_bank is called.
mtk_init:
        push hl
        ld de,mtk_magic
        ld b,6
mtk_in_cmp:
        ld a,(de)
        cp (hl)
        jr nz,mtk_in_bad
        inc hl
        inc de
        djnz mtk_in_cmp
        ld a,(hl)               ; format version
        cp 1
        jr nz,mtk_in_bad
        inc hl
        ld a,(hl)               ; pattern count
        or a
        jr z,mtk_in_bad
        cp 65
        jr nc,mtk_in_bad
        di
        push hl                 ; clear all replayer RAM
        push af
        ld hl,MTK_RAM
        ld (hl),0
        ld de,MTK_RAM+1
        ld bc,MTK_RAMSIZE-1
        ldir
        pop af
        pop hl
        ld (mtk_NUMPAT),a
        inc hl
        ld de,mtk_SNG_SPEED     ; speed, rows, length, restart
        ld bc,4
        ldir
        pop hl
        ld de,8+32
        add hl,de
        ld (mtk_PL_ORDERS),hl
        ld de,128
        add hl,de
        ld (mtk_PL_INSTR),hl
        ld (mtk_SFX_INSTR),hl
        ld de,16*96
        add hl,de
        ld (mtk_PATBASE),hl
        ld a,(mtk_NUMPAT)       ; the extensions follow the patterns
        ld b,a
        ld de,768
mtk_in_pats:
        add hl,de
        djnz mtk_in_pats
        call mtk_ext_scan
        call mtk_scc_init
        ld hl,(mtk_PL_ORDERS)   ; the groove is in the song block's reserved bytes
        ld de,20-32
        add hl,de
        ld de,mtk_SNG_GROOVE
        ld bc,9
        ldir
        call mtk_reset_chans
        ei
        xor a
        ret
mtk_in_bad:
        pop hl
        or 1
        ret

mtk_magic:
        db "MSXTRK"

; HL = end of the patterns: read the "MTKX" extension chunks, if any
mtk_ext_scan:
        ld de,mtk_ext_ids+24    ; "MTKX"
        ld b,4
mtk_ex_mag:
        ld a,(de)
        cp (hl)
        ret nz
        inc hl
        inc de
        djnz mtk_ex_mag
        ld b,16                 ; at most 16 chunks
mtk_ex_chunk:
        push bc
        push hl                 ; chunk: id (4 bytes), length (4 bytes), data
        ld de,4
        add hl,de
        ld c,(hl)
        inc hl
        ld b,(hl)
        inc hl
        ld a,(hl)
        inc hl
        or (hl)
        inc hl
        ex (sp),hl              ; HL = id, (SP) = data
        jr nz,mtk_ex_stop       ; longer than 64KB: not for us
        push bc
        ld de,mtk_ext_ids       ; which chunk is it?
        ld c,0
mtk_ex_find:
        push hl
        ld b,4
mtk_ex_cmp:
        ld a,(de)
        cp (hl)
        jr nz,mtk_ex_ne
        inc hl
        inc de
        djnz mtk_ex_cmp
        pop hl
        jr mtk_ex_found
mtk_ex_ne:
        inc de                  ; skip the rest of this id
        djnz mtk_ex_ne
        pop hl
        inc c
        ld a,c
        cp 6
        jr c,mtk_ex_find
mtk_ex_found:                   ; C = 0-4 known, 5 = END, 6 = unknown
        pop de                  ; DE = length
        pop hl                  ; HL = data
        ld a,c
        cp 5
        jr z,mtk_ex_end
        jr nc,mtk_ex_next
        push hl
        push de
        add a,a
        ld e,a
        ld d,0
        ld hl,mtk_EXT_PTRS
        add hl,de
        pop de
        pop bc                  ; BC = data
        ld (hl),c
        inc hl
        ld (hl),b
        ld l,c
        ld h,b
mtk_ex_next:
        add hl,de
        pop bc
        djnz mtk_ex_chunk
        ret
mtk_ex_stop:
        pop hl
mtk_ex_end:
        pop bc
        ret

mtk_ext_ids:
        db "FX2 SCCISCCWSCCPSMPLEND MTKX"

; mtk_start - play the song from order position A (0 = beginning).
; It loops to the song's restart position at the end.
mtk_start:
        ld hl,mtk_SNG_LEN
        cp (hl)
        jr c,mtk_st_ok
        xor a
mtk_st_ok:
        ld b,a
        ld c,0
        ld a,1
        jp mtk_play_start

; mtk_stop - stop the music (sound effects keep playing).
mtk_stop:
        jp mtk_play_stop

; mtk_frame - call once per video frame, from the interrupt (H.TIMI).
; Advances music and sound effects and writes the PSG.
mtk_frame:
        call mtk_player_tick
        call mtk_smp_hold
        call mtk_sfx_tick
        call mtk_psg_update
        call mtk_scc_out
        jp mtk_smp_burst

; ---- Konami SCC: voices 4-8 (D-H) when the song has SCC patterns ----
; They run through the same engine as the PSG voices, with their own
; instruments; the noise byte of a step picks the waveform (0-31).
mtk_scc_init:
        ld a,0FFh
        ld (mtk_SCC_SLOT),a
        ld hl,mtk_SCC_WLAST
        ld b,4
mtk_si_w:
        ld (hl),a
        inc hl
        djnz mtk_si_w
        call mtk_ext_reset
        ld hl,(mtk_SCC_PATS)
        ld a,h
        or l
        ret z
        ld hl,mtk_scc_code      ; the slot code must run from RAM: it
        ld de,mtk_SCC_CODE      ; switches page 2, where this code may be
        ld bc,mtk_scc_code_end-mtk_scc_code
        ldir
        call mtk_slot_p2
        ld (mtk_SCC_HOME),a
        di
        call mtk_SCC_CODE+mtk_scc_find-mtk_scc_code
        ei
        ld (mtk_SCC_SLOT),a
        ret

; the SCC voices start like the PSG ones (from reset_chans)
mtk_ext_reset:
        ld ix,mtk_SCC_CH
        ld b,5
mtk_xr_ch:
        push bc
        push ix
        pop hl
        ld c,(ix+mtk_C_MUTE)
        ld b,mtk_CHSIZE
mtk_xr_clr:
        ld (hl),0
        inc hl
        djnz mtk_xr_clr
        ld (ix+mtk_C_MUTE),c
        ld (ix+mtk_C_VOL),15
        ld (ix+mtk_C_FX),0FFh
        ld (ix+mtk_C_FX2),0FFh
        ld (ix+mtk_C_CUT),0FFh
        ld (ix+mtk_C_NOVR),0FFh
        ld (ix+mtk_C_OPL),1
        call mtk_scc_ins
        ld a,1
        call mtk_set_instr
        call mtk_psg_ins
        ld de,mtk_CHSIZE
        add ix,de
        pop bc
        djnz mtk_xr_ch
        ret

; A = the slot in page 2 now (MTK_ENASLT format)
mtk_slot_p2:
        in a,(0A8h)
        rrca
        rrca
        rrca
        rrca
        and 3
        ld c,a
        ld b,0
        ld hl,MTK_EXPTBL
        add hl,bc
        ld a,(hl)
        and 80h
        or c
        ret p
        ld c,a
        inc hl
        inc hl
        inc hl
        inc hl
        ld a,(hl)               ; MTK_SLTTBL: secondary slot register
        rrca
        rrca
        and 0Ch
        or c
        ret

; process the SCC cells of the row (called from process_row)
mtk_ext_row:
        ld hl,(mtk_SCC_PATS)
        ld a,h
        or l
        ret z
        ld a,(mtk_PL_CURPAT)    ; + pattern * 1280
        ld d,a
        ld e,0
        add hl,de
        sla d
        sla d
        add hl,de
        ld a,(mtk_PL_DISPROW)   ; + row * 20
        add a,a
        add a,a
        ld e,a
        ld d,0
        add hl,de
        add hl,de
        add hl,de
        add hl,de
        add hl,de
        call mtk_scc_ins
        ld ix,mtk_SCC_CH
        ld b,5
mtk_er_ch:
        push bc
        call mtk_process_cell
        ld de,mtk_CHSIZE
        add ix,de
        pop bc
        djnz mtk_er_ch
        jr mtk_psg_ins

; PL_INSTR points at the SCC instruments while the SCC voices are handled
mtk_scc_ins:
        push hl
        ld hl,(mtk_PL_INSTR)
        ld (mtk_SCC_HOLD),hl
        ld hl,(mtk_SCC_INSTR)
        ld (mtk_PL_INSTR),hl
        pop hl
        ret
mtk_psg_ins:
        ld hl,(mtk_SCC_HOLD)
        ld (mtk_PL_INSTR),hl
        ret

; tick the SCC voices and build the register image (from player_tick)
mtk_ext_ticks:
        ld hl,(mtk_SCC_PATS)
        ld a,h
        or l
        ret z
        call mtk_scc_ins
        xor a
        ld (mtk_SCC_REGS+15),a  ; enable bits
        ld (mtk_SCC_TMP),a      ; voice 0-4
        ld ix,mtk_SCC_CH
mtk_et_ch:
        call mtk_chan_tick
        ld a,(mtk_SCC_TMP)      ; period = PSG period - 1
        add a,a
        ld e,a
        ld d,0
        ld hl,mtk_SCC_REGS
        add hl,de
        ld e,(ix+mtk_C_OPL)
        ld d,(ix+mtk_C_OPH)
        dec de
        ld (hl),e
        inc hl
        ld (hl),d
        ld a,(mtk_SCC_TMP)      ; volume, if the tone flag is on
        ld e,a
        ld d,0
        ld hl,mtk_SCC_REGS+10
        add hl,de
        xor a
        bit 0,(ix+mtk_C_OMIX)
        jr z,mtk_et_v
        ld a,(ix+mtk_C_MUTE)
        or a
        ld a,0
        jr nz,mtk_et_v
        ld a,(mtk_SCC_TMP)      ; enable bit 1 << voice
        ld b,a
        inc b
        xor a
        scf
mtk_et_bit:
        rla
        djnz mtk_et_bit
        push hl
        ld hl,mtk_SCC_REGS+15
        or (hl)
        ld (hl),a
        pop hl
        ld a,(ix+mtk_C_OVOL)
        and 0Fh
mtk_et_v:
        ld (hl),a
        ld a,(mtk_SCC_TMP)      ; voices 1-4 have their own waveform
        cp 4
        call c,mtk_scc_wave
        ld de,mtk_CHSIZE
        add ix,de
        ld a,(mtk_SCC_TMP)
        inc a
        ld (mtk_SCC_TMP),a
        cp 5
        jr c,mtk_et_ch
        jp mtk_psg_ins

; A = voice 0-3, IX = channel: queue its waveform if it changed
mtk_scc_wave:
        push bc
        push de
        ld c,a
        ld b,0
        ld hl,mtk_SCC_WLAST
        add hl,bc
        ld a,(ix+mtk_C_ONOI)
        and 1Fh
        cp (hl)
        jr z,mtk_wv_done
        ld (hl),a
        ld l,a                  ; source: wave * 32
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld de,(mtk_SCC_WAVES)
        add hl,de
        push hl
        ld l,c                  ; destination: WBUF + voice * 32
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld de,mtk_SCC_WBUF
        add hl,de
        ex de,hl
        pop hl
        push bc
        ld bc,32
        ldir
        pop bc
        ld a,1                  ; mark it
        inc c
mtk_wv_bit:
        dec c
        jr z,mtk_wv_set
        add a,a
        jr mtk_wv_bit
mtk_wv_set:
        ld hl,mtk_SCC_WDIRTY
        or (hl)
        ld (hl),a
mtk_wv_done:
        pop de
        pop bc
        ret

; write the SCC (after the PSG update)
mtk_scc_out:
        ld a,(mtk_SCC_SLOT)
        inc a
        ret z
        jp mtk_SCC_CODE+mtk_scc_write-mtk_scc_code

; ---- copied to RAM (mtk_SCC_CODE): only relative jumps in here ----
mtk_scc_code:
mtk_scc_write:
        ld a,(mtk_SCC_SLOT)
        ld h,80h
        call MTK_ENASLT
        ld a,3Fh
        ld (9000h),a
        ld a,(mtk_SCC_WDIRTY)   ; changed waveforms
        ld c,a
        ld hl,mtk_SCC_WBUF
        ld de,9800h
        ld b,4
mtk_sw_w:
        rr c
        jr nc,mtk_sw_skip
        push bc
        ld bc,32
        ldir
        pop bc
        jr mtk_sw_nx
mtk_sw_skip:
        push bc
        ld bc,32
        add hl,bc
        ex de,hl
        add hl,bc
        ex de,hl
        pop bc
mtk_sw_nx:
        djnz mtk_sw_w
        xor a
        ld (mtk_SCC_WDIRTY),a
        ld hl,mtk_SCC_REGS      ; periods, volumes, enable bits
        ld de,9880h
        ld bc,16
        ldir
        ld a,(mtk_SCC_HOME)
        ld h,80h
        jp MTK_ENASLT

; -> A = slot of an SCC (FF = none). Tries every slot in page 2: an SCC
; has RAM at 9800h only while 3Fh is written to 9000h.
mtk_scc_find:
        ld c,0                  ; primary slot
mtk_sf_pri:
        ld hl,MTK_EXPTBL
        ld e,c
        ld d,0
        add hl,de
        ld a,(hl)
        and 80h
        or c                    ; secondary slot 0 if expanded
        ld b,1
        bit 7,a
        jr z,mtk_sf_try
        ld b,4
mtk_sf_try:
        push bc
        ld (mtk_SCC_TMP),a
        ld h,80h
        call MTK_ENASLT
        ld hl,9000h
        ld d,(hl)
        ld (hl),0               ; SCC off
        ld hl,9800h
        ld e,(hl)
        ld a,e
        cpl
        ld (hl),a
        cp (hl)
        ld (hl),e
        jr z,mtk_sf_no          ; writable with the SCC off: plain RAM
        ld a,3Fh                ; SCC on
        ld (9000h),a
        ld a,0A5h
        ld (hl),a
        cp (hl)
        jr nz,mtk_sf_no
        cpl
        ld (hl),a
        cp (hl)
        jr z,mtk_sf_yes
mtk_sf_no:
        ld a,d
        ld (9000h),a
        pop bc
        ld a,(mtk_SCC_TMP)
        add a,4                 ; next secondary slot
        djnz mtk_sf_try
        inc c
        ld a,c
        cp 4
        jr c,mtk_sf_pri
        ld a,(mtk_SCC_HOME)
        ld h,80h
        call MTK_ENASLT
        ld a,0FFh
        ret
mtk_sf_yes:
        pop bc
        ld a,(mtk_SCC_HOME)
        ld h,80h
        call MTK_ENASLT
        ld a,(mtk_SCC_TMP)
        ret
mtk_scc_code_end:

mtk_sfx_tick:
        ld a,(mtk_SFX_ON)
        or a
        ret z
        ld hl,(mtk_PL_INSTR)    ; a chain goes on in the effects' own
        push hl                 ; instruments (another file: mtk_sfx_bank)
        ld hl,(mtk_SFX_INSTR)
        ld (mtk_PL_INSTR),hl
        ld ix,mtk_SFXCH
        call mtk_chan_tick
        pop hl
        ld (mtk_PL_INSTR),hl
        ld a,(mtk_SFX_CHAN)     ; the effect replaces the music on its channel
        ld hl,mtk_CHAN0+mtk_C_OPL
        ld de,mtk_CHSIZE
        or a
        jr z,mtk_st_ch
mtk_st_ch1:
        add hl,de
        dec a
        jr nz,mtk_st_ch1
mtk_st_ch:
        ex de,hl
        ld hl,mtk_SFXCH+mtk_C_OPL
        ld bc,5                 ; period, volume, mixer, noise
        ldir
        ld hl,(mtk_SFX_TIME)
        ld a,h
        or l
        ret z
        dec hl
        ld (mtk_SFX_TIME),hl
        ld a,h
        or l
        ret nz
        ld (mtk_SFX_ON),a
        ret

; ---- sample drums ----
; While a sample plays, its channel has tone and noise off and its volume
; register is the sample: once a frame, after the PSG update, the next 128
; samples are written to it, one every 350 T-states on average (about 75%
; of an NTSC frame: samples cost a lot of CPU time).
mtk_smp_ix:                     ; IX = the sample's channel
        ld ix,mtk_CHAN0
        ld a,(mtk_SMP_CH)
        or a
        ret z
        ld de,mtk_CHSIZE        ; (keeps B)
mtk_smp_ix1:
        add ix,de
        dec a
        jr nz,mtk_smp_ix1
        ret

mtk_smp_hold:
        ld a,(mtk_SMP_ON)
        or a
        ret z
        call mtk_smp_ix
        ld a,(ix+mtk_C_ACTIVE)
        or a
        jr nz,mtk_sh_on
        ld (mtk_SMP_ON),a       ; a note-off or cut ended it
        ret
mtk_sh_on:
        ld (ix+mtk_C_OMIX),0
        ld a,(mtk_SMP_LEVEL)
        ld (ix+mtk_C_OVOL),a
        ret

mtk_smp_burst:
        ld a,(mtk_SMP_ON)
        or a
        ret z
        ld hl,(mtk_SMP_LEFT)
        ld de,mtk_SMP_BYTES
        or a
        sbc hl,de
        jr nc,mtk_sb_full
        add hl,de
        ld b,l                  ; the last bytes
        ld hl,0
        jr mtk_sb_go
mtk_sb_full:
        ld b,mtk_SMP_BYTES
mtk_sb_go:
        ld (mtk_SMP_LEFT),hl
        call mtk_smp_ix
        ld a,(ix+mtk_C_MUTE)    ; muted, or under a sound effect: silent
        or a
        jr nz,mtk_sb_quiet
        ld a,(mtk_SFX_ON)
        or a
        jr z,mtk_sb_play
        ld a,(mtk_SFX_CHAN)
        ld hl,mtk_SMP_CH
        cp (hl)
        jr nz,mtk_sb_play
mtk_sb_quiet:
        ld hl,(mtk_SMP_PTR)
        ld e,b
        ld d,0
        add hl,de
        dec hl
        ld a,(hl)
        inc hl
        and 0Fh
        jr mtk_sb_end
mtk_sb_play:
        ld a,(mtk_SMP_CH)
        add a,8
        out (mtk_PSG_ADR),a
        ld c,mtk_PSG_WR
        ld hl,(mtk_SMP_PTR)
mtk_sb_loop:                    ; 701 T-states for 2 samples (MSX: +1 per M1)
        ld a,(hl)
        rrca
        rrca
        rrca
        rrca
        and 0Fh
        out (c),a
        ld d,18
mtk_sb_d1:
        dec d
        jr nz,mtk_sb_d1
        ld a,(hl)
        and 0Fh
        out (c),a
        inc hl
        ld d,15
mtk_sb_d2:
        dec d
        jr nz,mtk_sb_d2
        djnz mtk_sb_loop
mtk_sb_end:                     ; A = the level the channel stays at
        ld (mtk_SMP_LEVEL),a
        ld (mtk_SMP_PTR),hl
        ld hl,(mtk_SMP_LEFT)
        ld a,h
        or l
        ret nz
        ld (mtk_SMP_ON),a       ; the end: the channel goes quiet
        ld (ix+mtk_C_ACTIVE),a
        ret

; mtk_sfx - play instrument A (1-15) as a sound effect at note B (1-96,
; 49 = C-5) on channel C (0-2), over the music on that channel. A new
; effect replaces the previous one. A non-looping instrument ends after its
; last step; a looping one plays until mtk_sfx_stop.
mtk_sfx:
        di
        push bc
        ld l,a                  ; HL = instrument
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld e,l
        ld d,h
        add hl,hl
        add hl,de
        ld de,(mtk_SFX_INSTR)
        add hl,de
        push hl
        ld hl,mtk_SFXCH         ; fresh channel state
        ld b,mtk_CHSIZE
mtk_sx_clr:
        ld (hl),0
        inc hl
        djnz mtk_sx_clr
        ld ix,mtk_SFXCH
        ld (ix+mtk_C_VOL),15
        ld (ix+mtk_C_FX),0FFh
        ld (ix+mtk_C_FX2),0FFh
        ld (ix+mtk_C_CUT),0FFh
        ld (ix+mtk_C_NOVR),0FFh
        pop hl
        ld (ix+mtk_C_INSL),l
        ld (ix+mtk_C_INSH),h
        ; length in frames: steps * speed, added up along a chain of
        ; instruments; 0 (until stopped) if the last one loops, or the chain
        ; goes round (more than 16 instruments)
        ld de,(mtk_PL_INSTR)    ; the chain is in the effects' instruments
        push de
        ld de,(mtk_SFX_INSTR)
        ld (mtk_PL_INSTR),de
        ld bc,0
        ld a,17
mtk_sx_walk:
        dec a
        jr z,mtk_sx_endless
        push af                 ; instruments left to look at
        push hl                 ; this instrument
        ld e,(hl)               ; DE = steps
        ld d,0
        inc hl
        inc hl
        ld a,(hl)               ; speed (0 = 1)
        or a
        jr nz,mtk_sx_spd
        inc a
mtk_sx_spd:
        push bc
        pop hl                  ; HL = frames so far
mtk_sx_mul:
        add hl,de
        dec a
        jr nz,mtk_sx_mul
        ld b,h
        ld c,l
        pop hl
        push hl
        ld de,mtk_I_NEXT
        add hl,de
        ld a,(hl)
        pop hl
        and 0Fh
        jr z,mtk_sx_last
        call mtk_ins_addr       ; chained: its steps follow on
        pop af
        jr mtk_sx_walk
mtk_sx_last:
        pop af
        inc hl
        ld a,(hl)               ; loop step
        dec hl
        cp (hl)
        jr nc,mtk_sx_time       ; no loop: it ends
mtk_sx_endless:
        ld bc,0
mtk_sx_time:
        pop de
        ld (mtk_PL_INSTR),de
        ld (mtk_SFX_TIME),bc
        pop bc
        ld a,c
        ld (mtk_SFX_CHAN),a
        ld d,b
        call mtk_trigger_note
        ld a,1
        ld (mtk_SFX_ON),a
        ei
        ret

; mtk_sfx_stop - end the current sound effect.
mtk_sfx_stop:
        xor a
        ld (mtk_SFX_ON),a
        ret

; mtk_sfx_bank - take sound effect instruments from another .MTK file
; (HL = start of that file), e.g. a song that only holds effects.
mtk_sfx_bank:
        ld de,8+32+128
        add hl,de
        ld (mtk_SFX_INSTR),hl
        ret

; ---------------------------------------------------------------------------
; Internals
; ---------------------------------------------------------------------------

; A = pattern -> HL = address (preserves BC)
mtk_get_pat_addr:
        ld hl,mtk_NUMPAT
        cp (hl)
        jr c,mtk_gp_ok
        xor a
mtk_gp_ok:
        ld e,a                  ; DE = A * 768
        add a,a
        add a,e
        ld d,a
        ld e,0
        ld hl,(mtk_PATBASE)
        add hl,de
        ret
