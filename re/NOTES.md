# megademo - reverse-engineering log
## Layout (phase 1, done)
- DEMO.EXE = MZ stub + PMODE/W **1.20** (entry 0x59). `unpack_clean.py` (= unpack_pmodew.py + a hook that dumps RAM the moment the program entry is reached, so the dump is *clean*, i.e. before the CRT/MIDAS touched any variable):
  `ENTRY=0x59 python3 unpack_clean.py 80 ../DEMO.EXE 0x261b 0x340 mem.bin` (user-site unicorn, no `python -I`). `gunzip -k mem.bin.gz` gives the 64 MB dump `mem.bin` used by `emucore.py` (not kept unzipped).
- **The live program is the flat object at linear 0x1b000..0x62000** (`low.bin` = linear 0x10000.., `low.dis` = objdump -M intel, VMA 0x10000; code uses absolute linear addresses, DS base 0, selector 0x858 in PM). The 0x100000 copy (`image.bin`) is the *unrelocated* load image (offsets relative to the object): do not disassemble it for addresses. (An old `image.dis` of it was deleted.)
- Entry `_cstart` = 0x27d20 (Watcom, `jmp 0x27d98`). `main` = 0x1bff0. Libs: Watcom CRT, MIDAS-like sound lib (0x23xxx-0x26xxx, S3M loader reads via int21), and a small **retrace-locked timer lib at 0x27936-0x27ca1** (PIT calibration against port 0x3da, ISR 0x27682 on int 8 calls callback 1 at start of vertical retrace, callback 2 after it). Only callback used: `0x1be10 = inc dword [0x52888]` => **one tick per vsync (70.086 Hz in mode 13h)**.
- Video: **VGA mode 13h, 320x200, linear 0xA0000, DAC palette via ports 0x3c8/0x3c9** (mode-X registers never touched). Pixels are not square: display at 4:3.
- Init (main 0x1bff0): 0x21dc6 allocs 0x3d3263 bytes (DPMI 0501) and reads **DATA.DAT whole** (open 0x1e168, read 0x1e172) -> so "TITANICS-cruncher decrunches while loading" (string in the CRT area) is a leftover, DATA.DAT is stored raw. Then MIDAS loads MUSTAKS.S3M (0x2673c, handle at 0x562e0), mode 13h, timer start (0x27ba3).
## Main loop pattern (0x1c087..0x1c75c)
Straight-line list of ~17 stages. Each stage: `init(); do { snap=[0x52888]; i=0; while([0x52888]-[0x5288c] > i){ 0x1be68(); update(); i++ } [0x5288c]=snap; render() } while([0x4ab11] < N)`; `end()`.
- `0x1be68` = poll the player: `MIDASgetPlayStatus` (0x24194) fills a struct whose [0]=**order (position)** -> `[0x4ab11]`, [8]=row -> `[0x4ab15]`. Every stage ends on a S3M **order** threshold (pos < N). So scenes are exactly tied to S3M orders; update = fixed 70 Hz logic step, render = once per loop (so rendering speed does not change the animation, only smoothness).
- Stage table (update / render fn, ends at order N; `hook` = address of `mov [0x5288c],eax`, used by the harness as frame boundary). Times from the golden run (K=7, 10 fps virtual):
| hook | update | render | until | time (s) | what is seen |
|---|---|---|---|---|---|
| 1c0fa | 20401 | 2032b | order 3 | 0 - 21.6 | grey helicopter flying over snow mountains (precalc data, DATA.DAT blob #4 2.8 MB?) |
| 1c166 | 1e752 | 1e535 | flag [0x4ab19]==1 (set by update; ~order 5) | 21.6 - 33.5 | radial light streaks / god-rays around a bright object |
| 1c1cc | 1de0a | 1d770 | order 9 | 33.5 - 54.5 | green/teal moire-plasma over the brain image, insets (brain close-up, face) |
| 1c232 | 1df1e | 1d378 | order 0x0b | 54.5 - 65.5 | same family, "ACCEPT NO LIMITATIONS" logo |
| 1c298 | 20c7a | 20a13 | order 0x0e | 65.5 - 82 | grey light-ray lines (wireframe-ish) |
| 1c2fd | 2143a | 2111b | order 0x10 | 82 - 92.9 | red/orange rotating cube-grid |
| 1c33a (no update loop) | - | 23288 | order 0x14 | 92.9 - 114.8 | grey swirl/vortex texture-warp (PLASTI3D.PCX loaded via 0x231c4) |
| 1c3af | 21c3b | 21840 | order 0x16 | 114.8 - 125.9 | green 3D voronoi/dodecahedron wire |
| 1c414 | 1df98 | 1dade | order 0x18 | 125.9 - 136.8 | star logo in circle over moire |
| 1c47a | 1ffba | 1e8fc | order 0x1c | 136.8 - 158.7 | white "flower" blob (blurred 3D object) |
| 1c4e0 | 1df98 | 1d574 | order 0x20 | 158.7 - 180.7 | megablast logo + crosshair over moire |
| 1c546 | 2243d | 2217d | order 0x24 | 180.7 - 202.7 | blue glowing deformed ring/blob |
| 1c5ac | 206c1 | 20659 | order 0x26 | 202.7 - 213.6 | black/white checkerboard tunnel (asset 01/checker PCX) |
| 1c612 | 203c4 | 201ea | order 0x2a | 213.6 - 235.5 | crowd photo morphing to a Dali face |
| 1c678 | 22b1c | 227ea | order 0x2e | 235.5 - 257.5 | bar photo + megablast logo, glitch/blend |
| 1c6de | 224e9 | 2217d | order 0x30 | 257.5 - 268.5 | blue sphere of points |
| 1c744 | 2243d | 2217d | order 0x34 | 268.5 - ~285 | green deformed blob; then `0x1bf94` (text mode, prints "pertti"), demo exits at ~285 s |
(The 2217d/2243d family is shared by 4 stages = one engine, different params; 1df98 update is shared by 2 stages.)
- S3M timeline: `s3mtime.py` walks MUSTAKS.S3M (A speed, T tempo, B/C jumps, SBx loop, SEx delay) -> `s3mtime.json` (rows [order,pattern,row,t]); 56 orders, 3435 rows, 326 s (the demo stops at order 0x34 = 285 s). Own parser, NOT cross-checked with libopenmpt yet: the stage times above come from the *hook hits* (order read through the stub), which agree with the S3M table to < 1 s (order 3 at 21.5, 9 at 54.4, 0x34 at 285).
## DATA.DAT (done)
Not an archive: one blob; 24 offsets in a table at 0x4ab1d (relocated by the load address in the init loop at 0x21dd6) index into it. `extract_data.py` cuts them into `assets/NN_offset_size.bin` (+PNG previews): 0 and 6 RIX3 256x256 (ColoRIX) images; 16 RIX3 320x200 (people at a bar, with palette); 3, 10-15, 22 = 320x200 PCX (brain/face/logo/"orange1996 c est la fin voila"); 1, 7, 19 = 128x128 raw 8-bit (textures/light maps); 2, 8, 9, 18, 20, 23 = 64000 raw 8-bit 320x200 (megablast logo etc.); 5 (128000), 21 (112000), 17 (69020) = unknown tables/LUTs; **4 = 2.8 MB unknown stream (probably the helicopter sequence)**. PLASTI3D.PCX = 512x512 8-bit PCX (cracked-stone texture, used by the vortex stage via 0x231c4).
## Emulation harness (done, runs the whole demo)
- `emucore.py` (from b-hyper: flat GDT, LDT, int21/int31 DPMI, bump arena, file I/O for DATA.DAT/S3M/PCX by name; GDT now 512 entries so selector 0x858 works). `harness.py` `Golden`: stubs 0x27936 (calibration), 0x27ba3 (timer start), 0x24194 (getPlayStatus -> order/pattern/row from s3mtime.json at the virtual time), VGA ports (0x3da pattern, palette 0x3c8/9). Virtual clock: at every stage's `[0x5288c]=snap` (16 hooks + the PCX stage loop 0x1c33a) the frame is captured and `[0x52888]` += K (K=7 default = 10 fps virtual, K=1 would be 70 fps) and the music position is advanced by K ticks. No music is played/emulated; MIDAS hardware init is not reached (calibration stubbed, sound device never probed in this path).
- `golden.py OUT T0 T1 STEP [K]` -> `golden/tNNNN.NN.png` (320x200) + `stages.txt` (time, hook, order). `sheet.py` makes contact sheets. `golden/` = full demo every 2 s (144 frames, K=7). Speed ~1.1-2 s wall per demo second. `s3mtime.py`, `extract_data.py` as above.
## Caveats / not done
- K=7 gives 10 fps captures; the logic runs at 70 Hz inside (7 updates per render) so frames are right for the grid but intermediate renders are not captured. No bit-exact claim yet (no reference other than the emulator itself; PIT/retrace values are fake, 17030 counts/frame).
- The tick rate 70.086 Hz is assumed (retrace-locked callback); stage lengths are determined by S3M order anyway.
- Effects only identified visually, no per-effect analysis yet; none of the update/render functions are decompiled.
## Next
1. Per-effect RE in order of visual interest (shared 2217d engine; 1d770/1d378/1dade/1d574 moire family; 1e535 rays; 2111b cube; 21840 voronoi), find the primitives (DATA offsets, LUTs, palette fades).
2. Decode blob #4 (helicopter) and 17/5/21 tables.
3. Add `tools/cmp.py`-style comparison (copy from b-hyper/tools) and a K=1/2 golden at chosen times; port to `web/` with libopenmpt from b-hyper/web/vendor (seek = set order/row then re-simulate: effects are likely stateful, check accumulation per effect like in h7).

---
# Session 2 (port started): oracle, timeline, first bit-exact effect
## Timeline cross-check (done)
`tools/mk_timeline_openmpt.py`: libopenmpt (ctypes, `set_position_order_row` + `get_position_seconds`) vs the own S3M walker `s3mtime.json` (kept as `s3mtime.model.json`, it drove the Unicorn clock): **all 3435 rows reachable exactly, max difference 0.338 s (0.1 %), last row 326.13 s model vs 325.79 s libopenmpt**. The web player uses libopenmpt times (`re/s3mtime.openmpt.json`, `web/fx/timeline.js`); demo end = order 0x34 row 0 = 284.90 s. The model-vs-openmpt gap means the S3M position the original saw in the golden run (model) can be up to 0.3 s off the audio the web player plays; effects are keyed to (order,row), so they stay locked to the music, only the within-stage tick count is re-derived from the openmpt row time.
## Stage list with start (order,row) (from the golden run hook hits, `web/timetable.js`)
Stages 1..17 = fx00..fx16: all start on row 0 of the order in the table above, except fx02 (light rays ends on a flag set by its update at ~order 5, so fx03 starts at (5,12) only as read on the 10 fps golden grid: +-0.1 s, **not derived**).
## Per-frame oracle `fx_oracle.py` (done)
Generic: `STAGE=<frame hook> NEXT=<next stage hook> UPD=<update fn> REND=<render fn> RET=<ret of render> K1ORDER=<order from which K=1> STATE=addr:size,.. OUT=x.npz python3 fx_oracle.py`. K=7 (fast) until K1ORDER, then K=1 (one tick = one update + one render, 70 fps). Stores per render: `n` = updates run since the beginning of the stage (hook at the update fn entry), virtual `ticks`, order, row, STATE words (read at render entry), `idx` (VRAM 0xA0000 right after the render's last `ret`, i.e. after the VRAM copy) and `pal` (DAC, 6-bit). `tools/oracle2bin.py` converts for node. Run time: ~400 s to reach order 38 + stage. NB: the clock is only advanced at the frame hooks, so frames are exact functions of `n`; the real original's `n` at a given music time depends on timing (loop `updates = tick - last`), the port uses n = floor((t - t_stage_start) * 70.086) + 1 (oracle: first render has n=1).
## fx13 = stage 14 "crowd - Dali" (update 0x203c4, render 0x201ea, init 0x200de): DONE, see status below
- Data: asset 17 (69020 B) = 7 RLE frames of 160x100 (RLE: byte&0xc0==0xc0 -> run of (b&63) x next byte, else literal; per frame until exactly 16000 bytes, 0x20163), asset 21 (112000 B) = 320x350 picture ([0x4ab71]), palette = static .data 0x469ec (6-bit, set once at init, no fades), sine table = static dwords at 0x3705e (4096 entries, -1023..1023). `tools/export_fx13.py` -> `web/assets/fx13.bin` (190 KB).
- Update (per tick): `[47200]=min(n,0x4b0)` (picture scroll, >>3 = rows, so 0..150 rows over 350), `[46610]=n%14` (anim frame, >>1), `[46cec]=(n*0x20)&0xfff`. All three verified against the oracle STATE for 1538 frames.
- Render: `A=(sine[[46cec]]+0x400)>>3, B=0x100-A`, LUT_A[i]=(i*A>>8)&255, LUT_B[i]=(i*B>>11)&255; 0x20454 builds a 320x200 buffer from the 160x100 frame (rows 6..193 only, 2x horizontally and vertically with word ops incl. the cross-byte carry of `add ax,bx`, `and 0x3f3f`); pixel = LUT_A[buf] + LUT_B[pic[scroll+p]] (8-bit wrap).
- Seek class: **pure function of n** (all three counters are closed forms), so seek = compute n from the music time: exact by construction, no replay, no checkpoints.
### fx13 status: NOT fully bit-exact, honestly
`node tools/fx13check.mjs oracle.bin` (oracle = 1538 frames, order 38 row 0 .. order 42, n=1..1538): **palette 0 differing bytes; 161 differing pixels in 161 frames (of 1538 x 64000 = 98.4 M px), always the same pixel (x=314,y=193)**, only in frames where the anim frame is 6 (n%14 in {12,13}). Cause: 0x20454's last output row reads `[esi+0xa0]` one row (160 B) past the end of the 7 decoded frames, i.e. past the original's own 112000-byte buffer (the DPMI block `0x2af90` is even 112 B + the page slack shorter than 64000+112000). My port reads 0 there. At the first render the oracle's memory past the buffer is also all zeros (dump `OOB=512`), yet the value the original needs at that pixel is not constant over time (implied BUF byte 12/13 at n=12, 9 at n=26, 8 at n=40, 6 at n=54, 5 at n=68), so something writes into that memory later (not identified: not found in the time left). Not guessed: left as the 1-pixel difference. Next: watch writes to 0x20627f80+0..0x200 (UC_HOOK_MEM_WRITE) during the stage.

## fx12 = stage 13 "checker tunnel" (update 0x206c1, render 0x20659 -> 0x20526, init 0x205a1): DONE, bit-exact
- Assets: 5 = 320x200 words (per-pixel texture offsets, [0x4ab31]), 6 = RIX 256x256 texture + palette, 7 = shade table 16 KB (`tools/export_fx12.py` -> `web/assets/fx12.bin`); motion table static dwords at 0x47506.
- Update per tick: fade 47bc6 += 4 (to 0x100); shade level 47bf6 += 2 (to 0xb0, only after the first render: flag 47bf2); camera 47bda/47bde += (t[2o+2]*ce + t[2o]*d2)>>8 resp. (t[2o+3]*ce + t[2o+1]*d2)>>8 (o = order, ce 0.. up, d2 256.. down, reset on an order change); si = (da>>4) + ((de>>4)<<8) as a word.
- Render: screen = tex[(OFF + si) & 0xffff]; for the first 200 columns shade[(47bf6>>3)<<8 | c] is written to the second 256x256 buffer (stride 256), then the buffers swap (feedback). Palette = base * 47bc6 >> 8.
- Oracle: `STAGE=1c5ac NEXT=1c612 UPD=206c1 REND=20659 RET=206c0 K1ORDER=24 STATE=47bc6:4,47bf6:1,47bda:4,47bde:4,47bce:4,47bd2:4,47bd6:4,47204:2,47be2:4,47be6:4 OUT=re/oracle_fx12.npz python3 fx_oracle.py` (5 min), then `tools/oracle2bin.py`.
- Seek class: ACCUMULATING (feedback). `render` replays from the stage start (<= ~800 ticks) and caches the last frame (render() itself advances the buffers, so it must run once per tick).

## fx14 = stage 15 "bar photo + megablast logo" (update 0x22b1c, render 0x227ea, init 0x22602; ends order 0x2e): DONE, bit-exact
- Assets (`tools/export_fx14.py` -> `web/assets/fx14.bin`): 19 = shade LUT 16 KB, 20 = bar photo 320x200, 16 = logo/warp source + palette (set once), sine table static at 0x3705e; particle tables (2048 x pos/speed) come from the generator at 0x22736 (ported in `Sim`).
- Per tick (all & 0xfff): a += 13, b += 32, c += 13, d += 15; order -> [4f3bc]. Per render: shade table SH, from order 0x2b 2048 particles add 4 dwords into the current buffer, blur (4 neighbours, 16-bit wrapped addresses), 4 wobble offsets, warp of the logo by the gradient of the blurred buffer, buffer swap, screen = LUT[SH[clamp(photo terms)] << 8 | warp]. Details in the header of `web/fx/fx14.js`.
- The stage writes VRAM rows 8..191 only (0xe600 bytes from 0xa0000+0xa00). Rows 0-7 and 192-199 keep fx13's last frame: in the oracle all 5120 px equal fx13's render at n=1533 (its last render before the order change; K=7 batches => 1533, not 1538). The player uses the ideal last tick of fx13 instead (`render` in fx14.js).
- Oracle: `STAGE=1c678 NEXT=1c6de UPD=22b1c REND=227ea RET=22b0f K1ORDER=2a STATE=4f3b4:4,4f3c0:4,4b040:4,4b044:4,4f3bc:4,... (the npz also holds 4f364..4f3c4 buffer/pointer state; this command line is reconstructed from the field names, not copied) OUT=re/oracle_fx14.npz python3 fx_oracle.py` (15 min), then `python3 tools/oracle2bin.py re/oracle_fx14.npz /tmp/fx14.bin; node tools/fx14check.mjs /tmp/fx14.bin`: **1538 frames, 0 differing pixels, 0 differing palette bytes**. The check replays the oracle's per-render orders (an order change inside a 1-tick render batch is not modelled).
- Seek class: ACCUMULATING (blur/particle feedback): `render` replays from the stage start (<= ~1550 ticks) with a cache. UNRESOLVED (machine dependent, as for the other stages): the real tick count at each render (model: floor((t-T0)*70.086)+1) and the exact n of fx13's last render.

## fx11 / fx15 / fx16 = stages 12, 16, 17 (shared engine 0x2217d; updates 0x2243d (12, 17) / 0x224e9 (16); inits 0x2207b (12, 16: clear both planes), 0x220d7 (17: palette G/B swap in place, reset steps, keeps planes/phases)): DONE, bit-exact
- Model in `web/fx/engine2217.js` (header comment): 128x128 grid displaced by two 4-sine sums, 2 rotations, paraboloid projection, 12-byte splat with a SIGNED byte < 0x3c saturation test, 4-neighbour dword blur x0.75 into VRAM and the other plane, swap. Assets: sine table static 0x3705e (5121 dwords), palette static 0x4ad24 (`tools/export_fx11.py`).
- Oracles (`fx_oracle.py`, state = phases 4ac94..4acd0, 4b028 amp, 4ad20): fx11 `STAGE=1c546 NEXT=1c5ac UPD=2243d REND=2217d RET=22430 K1ORDER=20`, fx15 `STAGE=1c6de NEXT=1c744 UPD=224e9 ... K1ORDER=2e`, fx16 `STAGE=1c744 UPD=2243d ... K1ORDER=30` (command lines reconstructed from the logs, not copied). Check: `node tools/fx11check.mjs <bin> <variant 0|1> [x]`.
- Found while checking: wave phases (4ac94..) and amp are NOT reset between stages. Stage 16 begins with stage 12's phases (oracle n=1 phase 2635 = 15*1540+15 mod 4096) -> the sim ticks stage 12 1540 times first (1536 renders + 4 in the last K=7 batch). The fx16 oracle's counter n continues the shared 0x2243d counter (first n = 1541). The fx16 oracle ran stage 16 under K=7 until order 0x30 (770 ticks, render every 7th), so replaying the K=1 fx15 oracle in front of it gave small, blur-decaying diffs (+-1, +-2 over 22 frames): not a plane bug, a different run history.
- Seek class: ACCUMULATING (feedback): replay from the stage start (<= ~1540 ticks; stage 17 additionally replays stage 12's phases + stage 16 once, cached).

---
# Session 3: fx00, fx01, fx04 ported (all bit-exact, one oracle each, first-try diffs 0)
Picked the stages with integer-only code (the vortex 0x23288 and the 0x22dfc warp use x87 fsin/fmul: bit-exactness vs 80-bit x87 would need the h7 runtime, skipped).
## fx00 = stage 1 "helicopter" (update 0x20401, render 0x2032b, init 0x201b1, blit 0x204a9): DONE, 1505 frames, 0 diffs
- Asset 4 (2.8 MB, previously "unknown stream") = 240 RLE frames of 160x80 (same RLE as fx13, `0x2018a`, 12800 B per frame); palette static 0x46624 (6-bit). Statics: [46604]=1, [46608]=2, [4660c]=1 (flag), [46620]=0 (fade).
- Update: fade += 2 (to 0x100); [46604] += 2, on >= 13: -= 13, frame counter++, flag = 1. Render: if counter < 240 and flag: decode the next frame, then 2x blit with vertical/horizontal blend at screen rows 20..177 (word ops, `and 0x3f3f`), palette = base*fade>>8. Frame index = min(floor((1+2n)/13), 237) (pure function of n; the oracle's first render has n=0).
- Oracle: `STAGE=1c0fa NEXT=1c166 UPD=20401 REND=2032b RET=203c3 K1ORDER=0 STATE=46620:4,46608:4,46604:4,46610:4,4660c:4 OUT=re/oracle_fx00.npz python3 fx_oracle.py` (1 min). `node tools/fx00check.mjs /tmp/x.bin`.
## fx04 = stage 5 "light lines" (update 0x20c7a, render 0x20a13, line 0x207fe, init 0x209d7): DONE, 1149 frames, 0 diffs
- 256 rays: P0/P1 from the sine table (angles p10>>7, p14>>7, steps +0x9d/+0x1c9 and +0x1d7/+0x303, wobble by sine[a18], sine[a1c] << 3), line walked to the screen edge (the endpoint check is on the stored endpoints, the walk on x>>8, y>>8), 12-byte pattern with saturation < 0x3e into buffer A (margins 0x1400 B zeroed by init), palette 3 sine gradients, blur with dword adds (carries between bytes are real: 4*0x40 can overflow a byte) x0.75 into B + background (asset 9, dword add) -> VRAM, swap. Asset: `tools/export_fx04.py`.
- Oracle: `STAGE=1c298 NEXT=1c2fd UPD=20c7a REND=20a13 RET=20c78 K1ORDER=0b STATE=47c10:4,47c14:4,47c18:4,47c1c:4,47c28:4,47c2c:4,47f30:4,47f34:4,47f38:4 OUT=re/oracle_fx04.npz` (5.5 min). Check `node tools/fx04check.mjs`.
## fx01 = stage 2 "light rays" (update 0x1e752, render 0x1e535, line 0x1e1b1, init 0x1e498): DONE, 832 frames, 0 diffs
- Rays from a moving centre; ray count N = ((sine[s2c]+0xc00)*fade>>11)+1; radius edx evolves as rol(edx+0x9d, 11)^0x9d; line walks a budget s30 (+4/tick to 0x400, reset at order 4) while skipping pixels where the mask (asset 2) is non-zero, then (if the last masked-test pixel was 0) on to the screen edge unrestricted; saturation < 0xf0; byte blur x0.75; palette 3 sine gradients * fade >> 8; fade -= 4 per tick from order 5 on and the stage ends when it hits 0 (flag [4ab19], this is what fixes fx02's start).
- Oracle: `STAGE=1c166 NEXT=1c1cc UPD=1e752 REND=1e535 RET=1e750 K1ORDER=03 STATE=4619e:4,44928:4,... OUT=re/oracle_fx01.npz` (5 min). 832 frames, order 3 row 0 .. order 5 row 10; the stage = 833 ticks = 11.89 s (tabulated fx03 start (5,12) = 11.99 s: agrees to 0.1 s).
## Not done / left
- fx13's 1-pixel diff (314,193) NOT resolved (not cheap: the byte comes from memory past the original's buffer that changes over time; the next step would be a UC_HOOK_MEM_WRITE on that address). The stage code 0x20454 is the same shape as fx00's blit, but fx00 has no out-of-bounds read.
- Unported (fx05, fx09 since done): fx02/03/08/10 (moire family, large shared helpers), fx05 cube grid (254-instr render), fx06 vortex + fx07 voronoi (x87), fx09 flower (1200-instr render).

---
# Session 4: fx05 ported (bit-exact, first try)
## fx05 = stage 6 "cube grid" (update 0x2143a, render 0x2111b, line 0x20d46, init 0x210bc, ends order 0x10): DONE, 762 frames, 0 diffs
- Statics: sine 0x3705e (cos = +1025 entries), 64 vertices (4x4x4 grid, dwords x,y,z at 0x48560 stride 16), palette 0x47f60, background = asset 8 (64000 B) at [47f48]; `tools/export_fx05.py` -> `web/assets/fx05.bin`.
- Update: fade [47f4c] (0x100 at rest) -= 2 unless 0x100; set 0x140 when the S3M ROW (not order; [48b71] = [4ab15]) is 0,6,0x12,0x1c,0x2a,0x32,0x3e (the "compare with previous row" code stores the old value back, so [48b75]=-232 never changes and every tick on such a row re-arms); angles [48b69] += 4, [48b65] += 3, [48b61] += 5 (& 0x1fff, sine index >> 1); y offset [47f40] += 4 from -0x700; z offset 0x300.
- Render: rotations in the order (48b65 on y,z), (48b69 on x,z), (48b61 on x,y), each `(a*c - b*s) >> 10`, then >> 8, +offsets, z <= 0x80 -> point -1, else x*128/z+0xa0, y*128/z+0x64. Edges: three families (+1, +4, +16 in grid index; 3 x 4 x 4 each, order as in the asm) through the line walker 0x20d46 (fx04-like: steps (d<<8)/(max|d|+1), reject on shared outside, fast path when both ends inside else per-pixel bounds 0..0x137 / 0..0xbf, 12-px pattern saturation < 0x38). Blur dwords at +-4 B / +-0x500 B, x7/8, + background dword add -> VRAM, swap.
- Oracle: `STAGE=1c2fd NEXT=1c33a UPD=2143a REND=2111b RET=2142a K1ORDER=0e STATE=47f40:4,47f4c:4,48b61:4,48b65:4,48b69:4,48b75:4 OUT=re/oracle_fx05.npz python3 fx_oracle.py` (2.5 min). `python3 tools/oracle2bin.py re/oracle_fx05.npz x.bin; node tools/fx05check.mjs x.bin`.
- Seek class: ACCUMULATING (replay from the stage start).

## fx09 = stage 10 "flower blob" (update 0x1ffba, render 0x1e8fc, init 0x1e89e, ends order 0x1c): DONE, 1533 frames, 0 diffs
- Statics: sine 0x3705e, 16x16 splat pattern 0x464ac (init shifts every byte >> 2), background = asset 18 ([4ab65]); `tools/export_fx09.py` -> `web/assets/fx09.bin`. Initial counters: [465ac]=2048, all others 0.
- Update: [465ac] += 5 (& 0x1fff), spin [465f4] += 1, 8 phases [465b4..465d0] += 11,-14,15,7,-13,-16,-8,12, palette phases [465f8/fc/600] += 0x39,0x32,-0x33 (all & 0xfff). No dependence on order/row.
- Render: copies of the 8 phases advance +0x14,0x14,0x10,0x400,0x100,0x4a0,0x200,0x300 per point (1024 points, spin += 4 per point, local), r = sum sin + (sin[[465ac]>>1]+0x200)*8, point (sin*r>>16+0xa0, cos*r>>16+0x64), splat if x<0x130, y<0xb8 (16 rows x 16 B at stride 0x140, add only where byte < 0x3c); blur (dwords +-3 B, +-0x3c0 B, sum>>2, minus >>2 per byte), VRAM = blur + asset 18, swap; palette (sin+0x4400)*i>>13 clamp 0x3f.
- Oracle: `STAGE=1c47a NEXT=1c4e0 UPD=1ffba REND=1e8fc RET=1ffaa K1ORDER=18 STATE=465ac:4,465f4:4,465b4:4,465d0:4,465f8:4,46600:4 OUT=re/oracle_fx09.npz python3 fx_oracle.py` (6 min).
- Left: fx02/03/08/10 (moire family), fx06 vortex, fx07 voronoi (x87) not started.

---
# Session 5: moire family + fx07 ported (bit-exact vs oracle)
- Oracles (from re/): fx02 `STAGE=1c1cc NEXT=1c232 UPD=1de0a REND=1d770 RET=1dadd K1ORDER=05`; fx03 `STAGE=1c232 NEXT=1c298 UPD=1df1e REND=1d378 RET=1d573 K1ORDER=09`; fx08 `STAGE=1c414 NEXT=1c47a UPD=1df98 REND=1dade RET=1ddfd K1ORDER=16`; fx10 `STAGE=1c4e0 NEXT=1c546 UPD=1df98 REND=1d574 RET=1d76f K1ORDER=1c`; fx07 `STAGE=1c3af NEXT=1c414 UPD=21c3b REND=21840 RET=21c2e K1ORDER=14`. `tools/oracle2bin.py` now writes a .json sidecar of STATE fields.
- Moire: shared tail at 0x1dfe2; mesh generators 0x1d770 (fx02), 0x1c7c9 (fx03), 0x1dade (fx08), 0x1ca71 (fx10); inits 0x1ceb6/0x1d26f/0x1d166/0x1d023; row-fade table 0x447de (fx08/10). fx08's render has no palette fade (DAC keeps init palette). Cross-stage state persists: `END` tick counts in moire.js come from the oracle run (timing dependent).
- fx07: 20 vertices, 30 edges via line routine 0x2157c; its `cdq; xor` abs idiom yields |d|-1 for negative d (step count fix). Rows 0/199 not compared.
- Left: fx06 vortex (x87 init 0x231c4, render 0x23288). Idea: dump the init-generated tables from emulator memory instead of recomputing them. player.js placeholder code kept until fx06 is done.

---
# Session 6: fx06 vortex ported (bit-exact vs oracle) - all 17 stages done
## fx06 = stage 7 (render 0x23288, init 0x231c4 = PCX load + palette >>2 only, tables 0x22b80, warp 0x22dfc, matrix 0x28190 (Rx*Ry*Rz) / product 0x28318): DONE, 1536 frames, 0 diffs
- Nothing needs dumping from emulator memory: the init generates no tables (the object fields start at 0); everything is recomputed per render in JS with float32 stores. Layout of the object O (ecx): [0]=PCX object, matrix at O+4 (12 floats, [11]=O+0x30 = z shift g), a3c/a40/a44 = next angles, a48, a4c, a50, a5c = previous A, screen ptr 0x34, buffer 0x38.
- Per render: A = f32(30*tick); matrix from the PREVIOUS render's angles; angles' = (sin(.000244A)*pi*.3, sin(.00021A)*pi*.3, 2*sin(.0002A)*sin(.0002513A)); w3 = (sin(.0001A)+1)/2; z shift g = f32(.0992 A). 41x26 lattice, bit-trick sqrt (halve exponent+mantissa bits) twice, fpatan -> U (int, 2^17 per turn), V = 128*(rho+g); wave table = 64-step float32 triangle (0..30) x 4. Cells 8x8 px, j stride 8 rows (0xa00: the +0x8c0 in the asm comes after the +320 of the i loop).
- Pitfalls found: fdivrp/fsubrp (objdump Intel names) = ST(i) = ST(0) op ST(i); the bit trick is applied to E12 (not Pz). Tables matched the emulator on the first try; the only bug was the j stride.
- Oracle `STAGE=1c33a NEXT=1c3af UPD=1c33a REND=23288 RET=233ee K1ORDER=10 STATE=52888:4 OUT=re/oracle_fx06.npz` (6 min): ticks 6505..8040, one render per tick. Check `python3 tools/oracle2bin.py re/oracle_fx06.npz x.bin; node tools/fx06check.mjs x.bin`.
- fx07 K0 re-check: stage 7 = 1536 ticks at K=1 = the model K0 (1536); fx07's oracle ran K=7 for stage 7 (first n 1540 = 7*220), not comparable.

## Music where the picture is (2026-12-27)
- Before: module sent with set_position_seconds (lands on the next row), the player only corrected more than 250 ms. Old/new, music minus picture in ms: start +73.4 / +2.6, 9 jumps +0.6 to +87.0 / -0.7 to +4.2, after a pause +2.2 / +0.4, after 20 s +8.8 / +1.3 (`node tools/musictest.mjs`).
- Now `web/playclock.js`: the audio clock smoothed (Firefox moves it in 10.7/21.3 ms steps; the first readings are averaged, a new context's clock is waited for), module placed by `setPosAt {pos, at}`, placed again if it is ever more than 30 ms off.
- In an uninterrupted render the module's rows stay within one 2.7 ms block of libopenmpt's row table, so there is no drift to correct.

x87 control word (audit of 2026-12-27): right. The program's own start-up sets 0x127f (53 bits, to nearest) and the reference has it, because re's harness boots from the entry point and its snapshots keep the word. Seen on every x87 instruction after start-up in a run of 0-160 s.

## Timetable against libopenmpt (2026-12-27)
- The shipped table is libopenmpt's at 48 kHz: every row within 0.7 ms of a rendering. At 44.1 kHz the end is 0.33 s off, so the player now asks for a 48 kHz AudioContext.
