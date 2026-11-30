# Alps 4-Colour Pen Plotter: Technical Research

These are technical notes for a web emulator of the Alps DPG1302-family 4-colour ballpoint plotter mechanism. That mechanism is used in:

- the Commodore 1520 / VC-1520;
- the Atari 1020;
- the Tandy/Radio Shack CGP-115;
- the Mattel Aquarius 4-colour printer;
- the Oric MCP-40;
- the Sharp MZ-1P01 (built into the MZ-731);
- the TI HX-1000;
- the Sega SP-400;
- the Canon X-710.

Sharp's CE-150 (PC-1500 / Radio Shack PC-2) uses the narrower **DPG1301** variant.

Confidence markers:
- **[confirmed]** means a primary source (a manual or the ROM disassembly) states it.
- **[derived]** means I measured or calculated it from a primary source.
- **[uncertain]** means it is inferred, comes from OCR of a bad scan, or the sources conflict.

Local copies of the manuals are in `manuals/` and character-chart and figure images are in `reference/` (see the [file index](#8-file-index)). Archive.org item IDs are given in the form `https://archive.org/details/<id>`.

---

## 1. Mechanism

### 1.1 Geometry

| Constant | Value | Source |
|---|---|---|
| Step size (X and Y) | **0.2 mm** | 1520 manual A, spec page (https://archive.org/details/1520PrinterPlotterUsersManualStyleA); Atari 1020 Owner's Guide (https://archive.org/details/atari-1020-color-printer); CGP-115 Operation Manual (https://archive.org/details/cgp-115_operation_manual) [confirmed] |
| X plot width | **480 steps = 96 mm** | 1520: "480 positions" (0–479). Atari, CGP-115 and MZ-700 manuals give X as 0–480. [confirmed; whether the last value is 479 or 480 varies by firmware] |
| Paper width | **114 mm** (CGP-115 service manual: 114.5 ±0.2 mm), roll diameter 70 mm max | CGP-115 Service Manual (https://archive.org/details/cgp-115-service-manual); 1520 manual [confirmed] |
| Side border | about 9 mm each side ((114 − 96)/2) | [derived] |
| Y range per command | 1520: **±998**. Atari, CGP-115 and MZ: **−999 … +999**. CE-150: −2048 … +2047 | Respective manuals [confirmed] |
| Physical Y limit | none: Y is relative to the current origin, and the paper roll is effectively unbounded | [confirmed; behaviour of I/H/origin] |
| CE-150 (DPG1301) | 216 steps = 43.2 mm on 58 mm paper; 36/18/12/9 columns | Sharp CE-150 Service Manual (https://archive.org/details/manualzilla-id-6037728); PC-2 manual (https://archive.org/details/PC-2_Printer_Cassette_Interface_Manual_19xx_Tandy) [confirmed] |

**Y accuracy (paper slip).** The rollers move the paper by friction, so Y error builds up over a long plot.
- CGP-115 accuracy spec [confirmed]:
  - repetition 0.2 mm;
  - movement 0.3 mm;
  - distance error 0.5 % in X and 1 % in Y.
- CE-150 service manual: Y error up to ±3 mm [confirmed].
- The 1520 manual tells users to unroll a slack loop of paper behind the printer so the roll's drag does not cause slip.

An emulator could add an optional small random Y drift as a realism option.

### 1.2 Speed and timing

| Constant | Value | Source |
|---|---|---|
| Plot speed | **52 mm/s** along X or Y (260 steps/s); **73 mm/s** along a 45° diagonal (both motors stepping, ×√2) | 1520 and CGP-115 specs [confirmed] |
| Text speed | about 12 characters/s (40-column size) | 1520, Atari, CGP-115 specs [confirmed] |
| Step clock | about 4 ms/step | Atari 1020 Field Service Manual (https://archive.org/details/atari1020colorprinterfieldservicemanualrev.011983atari); CGP-115 service manual [confirmed] |
| 1520 ROM step delay | 3800 CPU cycles per step at 1 MHz, which is 3.8 ms/step, about 263 steps/s | 1520 ROM 03 disassembly by Soci/Singular (http://www.zimmers.net/anonftp/pub/cbm/firmware/printers/1520/1520-03.asm.html) [confirmed] |
| Diagonal moves | Both motors step together each tick, so a diagonal step takes the same time as an axial step. Lines are Bresenham-stepped. | [derived from the speed specs] |
| Motors | 2-phase steppers driven by an LB1257. X: 18° per pulse, gear reduction 1:9.01. Y: reduction 1:7.86. | CGP-115 / Atari service manuals [confirmed] |

### 1.3 Pen up/down

- A self-holding solenoid lifts and drops the pen, driven by a pulse of about 5 ms.
  - Atari FSM: 5.4 ms [confirmed].
  - 1520 ROM: `PEN.WAIT` is 4943 cycles, about 4.9 ms [confirmed].
  - The 1520 ROM also has a longer settle wait of 11382 cycles (about 11.4 ms) [confirmed].
- Out-of-range coordinates: the 1520 lifts the pen and does not draw while outside 0–479 or ±998 (manual and ROM) [confirmed]. Clipping behaviour on other models is not documented [uncertain].
- The pen leaves a dot when it drops; there is visible "dot then line" at stroke starts.

### 1.4 Pen carousel and colour change

- **Colour order:** 0 = black, 1 = blue, 2 = green, 3 = red. This is the same on all models [confirmed].
- **The drum only rotates forward.** Each advance moves one pen position, so going from colour 0 to colour 3 takes 3 advances, and going from 3 to 0 takes 1 [confirmed: MAME model, 1520 ROM].
- **Home detection:** a reed switch and a magnet on the drum mark the black position. At power-on the firmware rotates the drum until the switch closes [confirmed: service manuals, MAME]. All 4 pens must be loaded for correct detection; manuals warn to always keep 4 pens fitted.
- **How an advance works:** the carriage moves left past x=0 into a "bay". There, a lever on the carriage engages a 12-tooth ratchet on the drum. Each reversal of direction inside the bay advances the ratchet one tooth, and 3 teeth equal one pen (MAME `alpsdpg23.cpp`).
  - **1520 ROM 03 sequence for one colour advance** [confirmed, from the disassembly]:
    1. pen up;
    2. move to x=0;
    3. move 65 steps left (`PEN.STEPS` 35 + `MARGIN_STEPS` 30);
    4. move 35 steps right, then 35 steps left;
    5. move 35 steps right, then 35 steps left;
    6. move 65 steps right, back to x=0;
    7. return to the previous position.
  - **CE-150 service manual:** 45 pulses left of the origin, then repeated 30-pulse oscillations [confirmed].
  - Visually: the carriage moves to the far left, shuffles back and forth a few times, the drum clicks round, then it carries on. A colour change takes about 1 second (65+70+70+65 = 270 steps at 3.8 ms, about 1.03 s, plus the travel to x=0) [derived].

### 1.5 Power-on test pattern

| Machine | Pattern |
|---|---|
| **Commodore 1520** | Four small squares drawn left to right in **blue, green, red, black**. The ROM advances the colour before each square, so black comes last and the drum ends at home. The square is the font's "square" glyph, points (0,1)→(0,7)→(5,7)→(5,1)→(0,1), drawn at size code 2 (×4 scale). So each square is 20 × 24 steps (4.0 × 4.8 mm) on a 24-step pitch, with 0.8 mm gaps. After the squares come a CR and LF, and the character size is reset to the default (40 columns). [confirmed: ROM disassembly; manual A shows the printout, see `reference/c1520-power-on-test-p9-14.png`] VICE draws 4 mm squares with 1 mm gaps (an approximation). |
| **Atari 1020** | Four colour squares (see `reference/atari1020-power-on-test-fig3-3-34.png`). Holding PAPER FEED at power-on prints a character self-test. Holding the PEN (colour change) button for more than 3 s redraws the squares. Pressing PAPER and COLOR together resets the printer. [confirmed: FSM] |
| **CGP-115** | Four colour boxes (Fig. 11, `reference/cgp115-power-on-boxes-fig11-19.png`). Holding PAPER FEED at power-on prints the self-test of 96 ASCII characters including `{ \| } ~` (Fig. 12). If the cover is open at power-on, the test runs with the pens lifted. [confirmed] |
| **Sharp CE-150** | The `TEST` command draws 5 × 5 mm squares in each colour. [confirmed] |
| **MZ-700** | `TEST` (raw code $04) runs the pen test. [confirmed; I have not seen the pattern shape] |
| **Mattel Aquarius** | Draws four **circles** (black, blue, green, red) instead of squares. [uncertain: manual OCR] |

### 1.6 Paper movement and reverse feed

- Y moves in both directions, so plots go up as well as down the page. "Negative Y" is downward on all models (moving forward, towards the user). The standard idiom is `M 240,-240` then `I` to centre an origin.
- How far the paper can reverse: there is no firmware limit beyond the per-command Y range. The physical limit is how much paper has already passed the rollers; the paper is pushed back towards the roll.
  - The PC-2 manual says about 10 cm of paper is held for reverse feed [confirmed].
  - Aquarius: form feed pushes several inches.
  - Large reverse moves risk slipping and paper jams.
- Reverse line feed is available on the CGP-115 (`CHR$(11)`), the MZ ($03 "line up"), the Aquarius, and the CE-150 (`LF -n`).
- VICE flushes ("ejects") paper once the origin moves below −998.

### 1.7 Mechanical quirks worth emulating

- The ink is water-based ballpoint, with about 250 m of line per pen. Pens dry out quickly if uncapped, which gives faint or skipping lines.
- Line width is about 0.2–0.3 mm. The 1520 spec gives 0.25 mm.
- Overlapping colours: real ink layers on top. VICE simplifies by turning any overlap of two different colours black.
- Y slip and backlash accumulate. Closed shapes often fail to close exactly on real hardware.
- The colour-change shuffle is noisy and slow. Text in 80-column mode is tiny and often illegible.
- 1520: wide characters wrap when x reaches 480 or more.

---

## 2. Command sets

### 2.1 Commodore 1520 (device 6)

Source: 1520 User's Manuals A and B (https://archive.org/details/1520PrinterPlotterUsersManualStyleA, https://archive.org/details/1520PrinterPlotterusersManualStyleB); the 1520 technical manual (https://archive.org/details/1520-CommodoreColorPlotterTechnicalManualPN990456); the ROM disassembly linked above. Usage is `OPEN lf,6,sa` followed by `PRINT#lf,...`. A logical file number of 128 or higher sends LF after CR, which gives double spacing.

| SA | Function | Argument |
|---|---|---|
| 0 | Print text | any string. Every CR also defines a new home/origin point at the start of the next line. |
| 1 | Plot command | `"H"`, `"I"`, `"M",x,y`, `"D",x,y`, `"R",x,y`, `"J",x,y`; each command ends with CR |
| 2 | Pen colour | value mod 4 (0 black, 1 blue, 2 green, 3 red) |
| 3 | Character size | value mod 4: **0 = 80 columns, 1 = 40 (default), 2 = 20, 3 = 10** |
| 4 | Text rotation | value mod 2: 0 = normal, 1 = rotated 90° (to the right) |
| 5 | Scribe (dash) line | 0–15 (mod 16); 0 = solid |
| 6 | Case set | value mod 2 (selects which case is the default for unshifted letters) |
| 7 | Reset | resets to power-on defaults (does not redraw the test squares) |

SA1 plot commands:
- `H`: move to home.
  - **[uncertain/discrepancy]** In ROM 03 `H` appears to move to the *relative origin*, which is set by `I` or implicitly at each text line. VICE implements it as an absolute move to (0,0). Since text CRs reset the origin, the two usually look similar.
- `I`: set the relative origin to the current position.
- `M x,y`: move (pen up) to absolute x,y.
- `D x,y`: draw (pen down) to absolute x,y.
- `R x,y`: move to (origin + x, origin + y). This is relative to the **`I` origin**, not incremental from the current position.
- `J x,y`: draw to origin + (x,y), also relative to the `I` origin.

Syntax: `PRINT#1,"M",50,0` or `PRINT#1,"M";50;0`. BASIC inserts a space or sign in front of numbers. Number parsing in the ROM:
- leading spaces are skipped;
- at most 3 digits are taken;
- a `.` truncates the number;
- `E` notation makes the value 0;
- a leading `-` is allowed.

Ranges: X 0–479 and Y ±998; out of range forces the pen up.

Quote mode on SA0: control characters inside quotes are printed as **underlined** printable characters (as in a LIST listing).

The power-on pattern is described in §1.5.

### 2.2 Atari 1020

Source: Atari 1020 Owner's Guide and the documents set (https://archive.org/details/atari-1020-color-printer, https://archive.org/details/Atari1020PrinterPlotterDocuments); Field Service Manual (https://archive.org/details/atari1020colorprinterfieldservicemanualrev.011983atari).

Usage: `OPEN #2,8,0,"P:"` then `PRINT #2;"..."` (or `LPRINT`). The SIO link runs at 19,200 baud.

**Text-mode escape sequences** (ESC = CHR$(27)):

| Sequence | Effect |
|---|---|
| ESC ESC CTRL-P | 20 columns |
| ESC ESC CTRL-N | 40 columns (default) |
| ESC ESC CTRL-S | 80 columns |
| ESC ESC CTRL-W | international character set on |
| ESC ESC CTRL-X | international character set off |
| ESC ESC CTRL-G | **enter graphics mode** |

**Graphics-mode commands.** Each line is a command letter followed by parameters and ends with EOL. Commands:

| Cmd | Parameters | Meaning |
|---|---|---|
| `A` | – | return to text mode (the pen moves to the left margin) |
| `H` | – | move pen up to home (the origin) |
| `C` | n 0–3 | select pen colour |
| `L` | n 0–15 | line type (0 solid) |
| `I` | – | set the origin to the current position |
| `D` | x,y[;x,y…] | draw to absolute x,y (X 0–480, Y −999…999) |
| `J` | x,y[;…] | draw **relative to the current position** (incremental) |
| `M` | x,y[;…] | move to absolute x,y |
| `R` | x,y[;…] | move relative to the current position |
| `X` | axis,distance,count | draw an axis with tick marks; axis 0 = Y axis, any other value = X axis |
| `Q` | n 0–3 | text direction (0 normal, then rotated in 90° steps; see the CGP-115 table) |
| `S` | n 0–63 | character scale: pitch = 6(n+1) steps [derived]; S63 is about 3" |
| `P` | text | print text at the pen position, using the current S and Q |

- Several coordinate pairs can follow one command, separated by `;`: `M480,0;0,0`.
- Different commands on one line are separated by `*`: `D240,240*M0,0*D50,280`.

### 2.3 Tandy/Radio Shack CGP-115 (26-1192)

Source: CGP-115 Operation Manual (https://archive.org/details/cgp-115_operation_manual) and Service Manual (https://archive.org/details/cgp-115-service-manual).

Interfaces:
- Parallel (Centronics) or serial, chosen by DIP switch. Serial is 600 bps, 7 data bits, 2 stop bits.
- The other DIP switches select 80 or 40 columns at power-on, and CR versus CR+LF.

Text-mode control codes:

| Code | Function |
|---|---|
| CHR$(18) | enter graphics mode |
| CHR$(17) | text mode |
| CHR$(29) | next colour |
| CHR$(8) | backspace |
| CHR$(11) | reverse line feed |
| CHR$(13) / CHR$(10) | CR / LF |

Graphics commands are single letters with parameters separated by `,`, one command per line:
- `A`: return to text.
- `C n`: colour 0–3.
- `D x,y,x,y…`: draw absolute; several points allowed.
- `H`: home (origin).
- `I`: set origin here.
- `J x,y…`: draw incremental.
- `L n`: line type 0–15 (see §4).
- `M x,y`: move absolute.
- `R x,y`: move incremental.
- `P text`: print.
- `Q n` (print direction, Fig. `reference/cgp115-print-direction-Q-28.png`): 0 = left to right; 1 = top to bottom; 2 = upside down (right to left); 3 = bottom to top.
- `S n` 0–63: characters per line = 80/(n+1). So S0 = 80, S1 = 40, S3 = 20 columns.
- `X axis,step,count`: axis 0 = Y, 1 = X; step 1–999 (negative draws left or down); count 1–255 intervals.

Coordinates run from −999 to 999.

Differences from the 1020:
- The CGP-115 uses control codes (18/17/29) instead of ESC ESC sequences.
- It uses commas (not `;`/`*`) between multiple points.
- `J` and `R` are incremental, as on the Atari, and unlike the 1520 where they are relative to the origin.
- Otherwise the letter set is the same.

### 2.4 Sharp CE-150 (PC-1500) / Radio Shack PC-2 (26-3605) — DPG1301

Source: the PC-2 Printer/Cassette Interface manual (https://archive.org/details/PC-2_Printer_Cassette_Interface_Manual_19xx_Tandy) and the CE-150 Service Manual (https://archive.org/details/manualzilla-id-6037728). These are BASIC keywords, not a byte protocol:
- `TEXT` / `GRAPH` switch between the text and graphics modes.
- `COLOR c`: colour 0–3.
- `CSIZE n` 1–9: character size 0.8n × 1.2n mm, giving 36/n columns.
- `ROTATE r`: text direction 0 right, 1 down, 2 left, 3 up.
- `GLCURSOR (x,y)`: move to absolute x,y.
- `SORGN`: set the origin.
- `LINE (x1,y1)-(x2,y2)-…, style, colour, B`: up to 7 points, absolute. `B` draws a box.
- `RLINE`: the same with relative points.
- `LF n`: line feed; negative n feeds in reverse.
- `LCURSOR n` and `TAB n`: horizontal text positioning.
- `TEST`: colour squares.
- `LPRINT` and `LLIST`.

Coordinates run from −2048 to 2047. Line style: 0 = solid; 1–8 = dashed with dash length 0.2(n+1) mm (0.4–1.8 mm); 9 = pen up (an invisible move).

### 2.5 Oric MCP-40

**[uncertain]** I could not find a full MCP-40 manual online during this research. Secondary sources say it uses the same control-code and letter set as the CGP-115: CHR$(18) for graphics, CHR$(17) for text, CHR$(29) for colour, and the letters A/C/D/H/I/J/L/M/P/Q/R/S/X, driven through `LPRINT` over the Oric's parallel port. Treat it as the CGP-115 dialect until a manual confirms this.

### 2.6 Sharp MZ-700 / MZ-1P01 (built into the MZ-731)

Source: Sharp MZ-700 Owner's Manual (https://archive.org/details/sharpmz700ownersmanual).

BASIC commands:
- `MODE TN` (40-column text), `MODE TL` (26 columns), `MODE TS` (80 columns), `MODE GR` (graphics).
- `PCOLOR 0–3`.
- `TEST` runs the pen test.
- `SKIP n` (−20…20) skips lines.
- `PAGE n` sets the page length.
- `LIST/P` and `PRINT/P` send output to the plotter.
- `LINE %n, x1,y1, x2,y2…` with n 1–16 (1 = solid); `RLINE` is the relative form.
- `MOVE x,y` and `RMOVE`.
- `PHOME` returns to the origin; `HSET` sets the origin.
- `GPRINT [size 0–63, direction 0–3], "text"`.
- `AXIS x, pitch, count`: x = 0 draws the X axis, which is the reverse of the raw `X` command.
- `CIRCLE x, y, r, start, end, step`.

Raw byte codes (`PRINT/P CHR$(n)`):

| Code | Function |
|---|---|
| $01 | text mode |
| $02 | graphics mode |
| $03 | line up (reverse feed) |
| $04 | pen test |
| $09$09$09 | reduce scale |
| $0A, $0B, $0C, $0D | line feed and related |
| $0E | backspace |
| $0F | form feed |
| $1D | next colour |

Graphics letters: `L A H I D J M R C S Q P X`. In the raw `X` command, p=1 draws the X axis, which is the reverse of BASIC `AXIS`.

Parameter rules [confirmed]:
- Leading blanks are ignored.
- Only the lower 3 digits count.
- A parameter ends at `,` or CR.
- Commands without parameters can be chained: `HD100,200`.
- Commands that take one parameter can be chained with commas: `L0,S1,Q0,C1,D100,200`.

Switching to text mode resets Y to 0, Q to 0 and the scale to 1; the line type is kept. The character set has 115 characters, including the MZ graphic symbols.

### 2.7 Mattel Aquarius 4615 4-colour printer

**[uncertain: from poor manual OCR]** Source: https://archive.org/details/aquarius-4-color-printer-manual-mattel.
- **Units:** the manual says "a tenth of a millimeter" and quotes about 960 units across. That is probably 0.1 mm logical units on the same 0.2 mm mechanism, or an OCR error; verify before relying on it.
- **Mode switch:** TEXT / MIXED / GRAPHICS (graphics mode handles screen copies).
- `LPRINT CHR$(18)` enters plotter mode; `Z` returns to text.
- **Commands:**
  - `A`, `H`, `I`, `C`, `P`;
  - `L` with a range of 0–255 per the body text, but 253 in the reference list;
  - `S0–9`;
  - `Q`: 1 = bottom to top, 3 = top to bottom (reversed relative to the CGP-115);
  - `D`, `M`, `J`, `R`, `Z`.
- **Separators:** commands are separated by commas, e.g. `LPRINT "M500,0,I"`.
- **Text-mode codes:** CHR$(29) selects the next colour; there are also codes for tab, form feed and reverse line feed.

### 2.8 Others

- **TI HX-1000** (TI-99/4A): **[uncertain]** expected to follow the CGP-115 dialect; no manual found.
- **Sega SP-400:** uses the DPG1302; emulated in MAME `sp400.cpp`.
- **Canon X-710** (X-07): also Alps. There is a JavaScript simulator at https://vfd.github.io/RPUFOS-Tools/X710.html.

---

## 3. Character set

### 3.1 Commodore 1520 font format (from the ROM disassembly; described here, not copied)

- **Encoding:** each glyph is a list of bytes, each one a single point: 3 bits of X, 3 bits of Y, a pen-down flag, and an end-of-glyph flag. The layout is `%EXXXYYYP`.
- **Coordinates:** absolute from the character-cell origin, on an **8 × 8 grid** (0–7).
- **Vertical metrics:**
  - baseline at y=1;
  - cap height runs from y=1 to y=7, which is 6 units;
  - descenders go down to y=0.
- **Width and pitch:** glyphs are about 4 units wide (x 0–4; some symbols use 5). The pitch (`FONT_WIDTH`) is **6 units**.
- **Scale:** coordinates are shifted left by the size code, so the factor is ×1, ×2, ×4 or ×8.
  - **[uncertain mapping]** VICE treats charsize as 1 << value. On that reading, SA3 value 1 (40 columns) is ×2, giving a 12-step pitch, and 480/12 = 40 ✓.
  - The same reading gives 80 columns ×1 = 6-step pitch (480/6 = 80 ✓), 20 columns ×4, and 10 columns ×8.
- **After each glyph:** an implicit pen-up move to (6, 0), which advances one character.
- **Line feed:** 10 units × scale. At 40 columns that is 20 steps (4 mm).
- **Rotation:** in rotated mode (SA4 = 1) a glyph point (x, y) maps to (y, 7 − x).
- **Underline** (quote-mode control characters): a stroke along y=0 from x=7 to x=0.
- **Coverage:** 96 printable characters, including upper and lower case, £, ↑, ←, π, and the triangle and square symbols (the square is the power-on test glyph).
- **Manual figures** (Alps spec, smallest size): character 1.05 × 1.45 mm at 0.25 mm line width; pitch 1.2 mm; line pitch 2.4 mm.
  - These match 6 × 0.2 = 1.2 mm pitch and 1.2 × 2 = 2.4 mm line pitch, i.e. the ×1 size.
  - The manual's "40 cpl" label for these numbers is misleading [derived].
- **Charts:**
  - `reference/c1520-ascii-code-table-appB-p41-46.png` (the full plotted chart in both case modes);
  - `reference/c1520-char-size-and-stroke-order-p31-36.png` (stroke order of A–E and the dimensions);
  - `reference/c1520-upper-lower-case-sample-p38-43.png`;
  - `reference/c1520-ascii-0-255-printout-p23-28.png`.
- **Lowercase:** supported, with true descenders. SA6 swaps which case unshifted PETSCII letters produce.

### 3.2 Atari 1020 / CGP-115 / others

- **Stroke style:** the 1020 and CGP-115 glyphs look like the same stroke style as the 1520 (6-unit pitch, 0.2 mm grid). **[uncertain]** Nobody has checked that the vectors are identical; their ROMs are different (Atari and Tandy firmware).
- **Atari text pitch:** measured from FSM Fig. 3-1, which is reproduced at 1:1 (3.15 px/step at 400 dpi) [derived]:
  - 40 columns: 12-step character pitch and about 24-step line pitch (4.8 mm);
  - 20 columns: exactly twice that;
  - 80 columns: 6 steps.
- **Atari international set:** ESC ESC CTRL-W adds accented characters (Á Ü Ñ É, etc.). Chart: `reference/atari1020-charset-20-40-80-fig3-1-32.png`.
- **CGP-115 self-test:** 96 ASCII characters including lowercase and `{ | } ~`. Chart: `reference/cgp115-self-test-charset-fig12-33.png`.
- **MZ-1P01:** 115 characters (ASCII plus MZ symbols).
- **CE-150:** characters are 0.8n × 1.2n mm, i.e. a 4 × 6 step cell at CSIZE 1, which is the same 6-unit pitch at a smaller base scale [derived].

### 3.3 Are the glyph vectors public?

- **1520:** yes, in effect. The vectors live in the 2 KB ROM (325340-01 / -03). That ROM is publicly disassembled (http://www.zimmers.net/anonftp/pub/cbm/firmware/printers/1520/1520-03.asm.html; also https://github.com/Project-64/reloaded under `1520/rom/`).
- **FifteenTwenty:** Stewart Russell rebuilt the glyphs as an outline font, "FifteenTwenty" (https://github.com/scruss/FifteenTwenty, WTFPL licence; write-up at http://scruss.com/blog/2016/04/23/fifteentwenty-commodore-1520-plotter-font/).
  - Its permissive licence makes it the cleanest legal starting point for glyph shapes.
  - Alternatively, re-digitise from the plotted chart images in `reference/`.
- **1020 / CGP-115 / MZ / Aquarius:** no public glyph dumps found [uncertain].

---

## 4. Line types (dash patterns)

| Machine | Rule |
|---|---|
| **1520** (SA5, 0–15) | Scribe n means n steps pen down, then n steps pen up, repeated. 0 = solid. The dash counter **resets at the start of every move command**, so short segments always start with ink. [confirmed: ROM] VICE: n × 5 px on and n × 5 px off (5 px = 1 step). |
| **Atari 1020** (`L` 0–15) | 0 = solid. FSM Fig. 3-2 (`reference/atari1020-linetypes-rotate-scale-fig3-2-33.png`) shows L1–L7 with dash about equal to gap. The measured periods are about 18.3, 30.3, 43.6, 56.7, 68, 78 and 89 px at 3.15 px/step, which is roughly **4n + 2 steps** per period. The dash fraction is about (n+1)/(2n+1), so the pattern is roughly n+1 steps on and n steps off. **[uncertain]** The figure is captioned "LINE TYPE 0 TO 17". It shows two groups of 9 lines, each starting and ending with a solid line. That suggests either a gap in the series, or that higher values repeat or clamp. Unresolved. |
| **CGP-115** (`L` 0–15) | 0 = solid; 1–15 dash lengths increase by line type, per the manual's table (`reference/cgp115-line-types-table-26.png` and `-cont-27.png`). Probably the same firmware rule as the Atari [uncertain]. |
| **MZ-700** (`LINE %n`, 1–16) | 1 = solid; 2–16 are probably equivalent to raw L0–L15 offset by one [uncertain]. |
| **CE-150** | style 0 = solid; 1–8: dash length 0.2(n+1) mm, i.e. n+1 steps [confirmed]; 9 = pen up. |
| **Aquarius** (`L` 0–255) | Patterns not documented in a readable form [uncertain]. |
| **FujiNet SVG** | Uses `stroke-dasharray: n,n` (in step units) for L n. This is the same as the 1520 rule. |

**Suggested emulator default:** for L n / scribe n, draw n steps with the pen down and then n steps with the pen up. On the 1520 the counter restarts with each new command; it is not known whether that is also true on the other machines [uncertain].

---

## 5. Existing emulators (behaviour only; no ROM data or GPL code reproduced)

### 5.1 VICE: `src/printerdrv/drv-1520.c`

Author Olaf Seibert; GPL. Repository: https://sourceforge.net/p/vice-emu/code/HEAD/tree/trunk/vice/src/printerdrv/drv-1520.c

- **Resolution:** 5 output pixels per plotter step. The page is 480 steps wide; Y covers ±998.
- **Line drawing:** thick Bresenham lines with a 5 px pen, so the pen is 1 step (0.2 mm) wide.
- **Palette** (`data/PRINTER/1520.vpl`): paper white; black; blue `#0000FF`; green `#00FF00`; red `#FF0000`. This is a pure RGB palette, not realistic ink.
- **Colour mixing:** a pixel takes the first colour drawn on it. If a *different* colour is drawn over it, the pixel becomes **black**.
- **Font:** VICE does not use the ROM. It has its own hand-written stroke font that encodes moves as direction digits (keypad style). Constants: letter width 4, step width 6, letter height 7, line height 10.
- **Charsize:** 1 << value.
- **Scribe:** value × 5 px on and off.
- **Output:** the paper is buffered and written out as an image when the origin goes below −998 or the printer is closed.
- **`H`:** implemented as an absolute move to (0,0). See the discrepancy in §2.1.

### 5.2 MAME: `src/devices/machine/alpsdpg23.cpp`

Author Curt Coder; BSD-3. Used by `src/mame/sega/sp400.cpp` (Sega SP-400, DPG1302). Repository: https://github.com/mamedev/mame

- **Resolution:** 127 dpi, so 1 pixel = 1 step (0.2 mm).
- **Paper bitmap:** 560 px wide, which includes the margins; the ring buffer is about 2100 rows tall.
- **Pen colours:** black `#000000`, blue `#0000CC`, green `#008800`, red `#CC0000`. These are more realistic, darker inks.
- **Mechanics:** models the stepper phases and the pen solenoid.
- **Colour change:** modelled as a **12-tooth ratchet**. Each direction reversal while the carriage is in the left bay advances one tooth, and 3 teeth equal one pen.
- **Reed switch:** reports the home (black) position.
- **Use for this project:** MAME is a good reference for a physical model in which the firmware drives the motors and the emulated mechanism decides what happens.

### 5.3 FujiNet: `lib/printer-emulator/svg_plotter.cpp`

GPL. Emulates the Atari 1020 and writes SVG. Repository: https://github.com/FujiNetWIFI/fujinet-firmware

- **Units:** SVG user units are steps.
- **Font:** uses the FifteenTwenty font for text.
- **Strokes:** `stroke-width` 1.5 (that is, 0.3 mm), with round line caps.
- **Line types:** L n is drawn as `stroke-dasharray n,n`.
- **Character width:** 6 + 6·S.
- **Colours and page:** colours are named Black/Blue/Green/Red; the page width is 114 mm.

### 5.4 Others

- **RespeQt** (Atari SIO emulator) includes 1020 output emulation: https://github.com/RespeQt/RespeQt
- **RPUFOS X-710 simulator** (JavaScript, Canon X-07 plotter): https://vfd.github.io/RPUFOS-Tools/X710.html
- **scruss FifteenTwenty** font (§3.3).
- **Project-64 reloaded:** 1520 ROM images and annotated `.s` disassembly. https://github.com/Project-64/reloaded
- **zimmers.net:** hosts the ROM `.bin` files (325340-01, -03) and the HTML disassembly.

### 5.5 Constants summary for an emulator

| Constant | Value |
|---|---|
| Step | 0.2 mm (127 steps/inch) |
| Plot width | 480 steps (0–479/480) |
| Paper width | 114 mm = 570 steps (MAME uses 560 px) |
| Left margin | about 45 steps (9 mm) |
| Y per command | ±998 (1520), ±999 (Atari, CGP, MZ) |
| Speed | 260 steps/s; diagonals take the same time per step |
| Pen solenoid | about 5 ms per pen up or down, plus about 11 ms settle (1520) |
| Colour advance | 1520: 65 L, 35 R, 35 L, 35 R, 35 L, 65 R (from x=0), about 1 s |
| Colour order | black, blue, green, red; forward rotation only |
| Ink colours | VICE pure RGB; MAME `#000000 #0000CC #008800 #CC0000` |
| Line width | 0.2–0.3 mm (1–1.5 steps) |
| 1520 glyph grid | 8 × 8; cap 6 units; pitch 6; line feed 10; scale ×1/2/4/8 |
| 40-column text | 12-step pitch, 20-step (1520) or about 24-step (Atari) line feed |
| Dash L n | n on and n off (1520); Atari about n+1 on and n off [uncertain] |
| Power-on (1520) | 4 squares of 20 × 24 steps at a 24-step pitch, coloured blue, green, red, black |

---

## 6. Demo programs

Programs are transcribed from the manuals. Line numbers and spacing follow the originals; `π` is the Commodore pi character.

### 6.1 Commodore 1520

The following three programs are from Manual A, Appendix E (https://archive.org/details/1520PrinterPlotterUsersManualStyleA).

**Concentric circles**
```basic
100 REM CIRCLE 1
110 OPEN4,6,0 :REM PRINT ASCII
120 OPEN1,6,1 :REM PLOT X,Y DATA
130 OPEN2,6,2:C=0 :REM PEN COLOR
135 PRINT#4:PRINT#4,"CONCENTRIC CIRCLES"
140 PRINT#1,"M";240,-240
150 PRINT#1,"I"
160 FOR L=30 TO 180 STEP 30
170 C=C+1:IF C>=4 THEN C=0
180 PRINT#2,C :REM SET COLOR
185 FOR Z=1 TO 15
190 FOR I=0 TO 360 STEP 10
200 X=(Z+L)*SIN(I*3.1416/180)
210 Y=(Z+L)*COS(I*3.1416/180)
220 IF I=0 THEN PRINT#1,"R";X,Y:GOTO 240
230 PRINT#1,"J";X,Y
240 NEXT I
245 NEXT Z
250 NEXT L
260 PRINT#1,"R";0,-240
270 PRINT#4:PRINT#4:PRINT#4
280 OPEN7,6,7 :REM RESET PLOTTER
290 PRINT#7
300 CLOSE4:CLOSE1:CLOSE2:CLOSE7
310 END
```

**Rotating triangle**
```basic
100 REM ROTATING TRIANGLE
110 OPEN4,6,0 :REM PRINT ASCII
120 OPEN1,6,1 :REM PLOT X,Y DATA
130 OPEN2,6,2:C=4 :REM PEN COLOR
135 PRINT#4:PRINT#4,"ROTATING TRIANGLE"
140 PRINT#1,"M";240,-200
150 PRINT#1,"I"
160 N=3:L=160
170 FOR A=0 TO 360/N STEP 10
180 C=C+1:IF C>=4 THEN C=0
190 PRINT#2,C
200 TH=A*π/180
210 FOR I=0 TO N
220 X=L*SIN(TH+I*2*π/N)
230 Y=L*COS(TH+I*2*π/N)
240 IF I=0 THEN PRINT#1,"R";X,Y:GOTO 260
250 PRINT#1,"J";X,Y
260 NEXT I
270 NEXT A
280 PRINT#1,"R";0,-200
290 PRINT#4:PRINT#4:PRINT#4
300 OPEN7,6,7
310 PRINT#7
320 CLOSE4:CLOSE1:CLOSE2:CLOSE7
330 END
```
Lines 110–135 and 290–330 follow the same pattern as the circles program; the OCR of those lines is slightly damaged.

**Archimedean spiral**
```basic
100 REM ARCHIMEDIAN SPIRAL
110 OPEN4,6,0 :REM PRINT ASCII DATA
120 OPEN1,6,1 :REM PLOT X,Y DATA
125 PRINT#4:PRINT#4:PRINT#4,"ARCHIMEDIAN SPIRAL"
130 OPEN2,6,2:PRINT#2,"0" :REM BLACK
140 PRINT#1,"M";240,-200
150 PRINT#1,"I"
160 P=9:A=4
170 FOR TH=0 TO A*2*π STEP π/24
180 X=P*TH*COS(TH)
190 Y=P*TH*SIN(TH)
200 IF TH=0 THEN PRINT#1,"R";X,Y:GOTO 220
210 PRINT#1,"J";X,Y
220 NEXT TH
230 PRINT#1,"R";0,-240
240 PRINT#4:PRINT#4:PRINT#4
250 OPEN7,6,7 :REM RESET PLOTTER
260 PRINT#7
270 CLOSE4:CLOSE1:CLOSE2:CLOSE7
280 END
```

**Box (absolute coordinates)**, from the manual's plot-command section:
```basic
OPEN1,6,1
PRINT#1,"M",50,0
PRINT#1,"D",50,150
PRINT#1,"D",200,150
PRINT#1,"D",200,0
PRINT#1,"D",50,0
PRINT#1,"H"
CLOSE1
```

### 6.2 Atari 1020

The Atari manuals contain only short fragments. These two are from the FSM (https://archive.org/details/atari1020colorprinterfieldservicemanualrev.011983atari).

**FSM carriage test**, an endless left–right sweep:
```basic
10 OPEN #1,8,0,"P"
20 ?#1;"<ESC><ESC><CTRL-G>"
30 ?#1;"M480,0;0,0"
40 GOTO 30
```
`<ESC><ESC><CTRL-G>` is typed as the literal characters. The paper-feed variant uses `"M0,999;0,-999"` in line 30.

**Owner's Guide fragments:**
- `"D240,240*M0,0*D50,280"` (chained commands);
- `"X0,50,10"` (Y axis, 10 ticks 50 steps apart);
- `"X2,11,53"`.

**Axis demo (adapted by me from the CGP-115 manual program to Atari syntax; not from an Atari manual):**
```basic
10 OPEN #2,8,0,"P:"
20 PRINT #2;CHR$(27);CHR$(27);CHR$(7)
30 PRINT #2;"M240,-240"
40 PRINT #2;"I"
50 PRINT #2;"X1,40,6*H*X1,-40,6*H"
60 PRINT #2;"X0,20,12*H*X0,-20,12"
70 PRINT #2;"A"
80 CLOSE #2
```

Longer published 1020 listings, for example ANTIC February 1986 (https://www.atarimagazines.com/v4n10/atari1020plotter.html), are copyrighted and their OCR is unusable, so they are not transcribed here.

### 6.3 Tandy CGP-115

From the Operation Manual (https://archive.org/details/cgp-115_operation_manual).

**X-Y axes**
```basic
10 REM X-Y AXIS TO BE DRAWN
20 LPRINT:LPRINT CHR$(18)
30 LPRINT "M240,-240"
40 LPRINT "I"
50 LPRINT "X1,40,6"
60 LPRINT "H"
70 LPRINT "X1,-40,6"
80 LPRINT "H"
90 LPRINT "X0,20,12"
100 LPRINT "H"
110 LPRINT "X0,-20,12"
120 LPRINT "A"
130 END
```

**Box**
```basic
LPRINT CHR$(18): LPRINT "D0,100,100,100,100,0,0,0": LPRINT "A"
```

**Relative triangle**
```basic
LPRINT CHR$(18)
LPRINT "R100,0"
LPRINT "R0,-100"
LPRINT "J-100,100"
LPRINT "A"
```

**Line-type sample** (PC cassette-port form; `PRINT#-2` is the Model I/III/PC printer channel):
```basic
PRINT#-2,CHR$(18): PRINT#-2,"L3": PRINT#-2,"J480,0": PRINT#-2,"A"
```

The manual also has a colour demo that prints "I LOVE YOU / JE T'AIME / YO TE AMO / ICH LIEBE DICH", one phrase per colour. It uses `C0`–`C3` in graphics mode with `P` text and switches with CHR$(18) and CHR$(17).

### 6.4 Sharp MZ-700 (MZ-731 built-in plotter)

From the Owner's Manual (https://archive.org/details/sharpmz700ownersmanual).

**Spokes from a centre (HSET/PHOME)**
```basic
10 MODE GR
20 MOVE 240,-240
30 HSET
40 FOR I=1 TO 360 STEP 30
50 LINE 240*COS(PAI(1)*I/180),240*SIN(PAI(1)*I/180)
60 PHOME
70 NEXT
80 MODE TN
```

**Square**
```basic
10 MODE GR
20 LINE 240,0,240,-240,0,-240,0,0
30 MODE TN
```

**Cross**
```basic
10 MODE GR
20 LINE 480,0
30 MOVE 240,240
40 LINE 240,-240
50 MODE TN
```

The manual's AXIS and CIRCLE examples are too OCR-damaged to transcribe reliably.

### 6.5 Sharp PC-1500 / Radio Shack PC-2 (CE-150)

From the PC-2 Printer/Cassette Interface manual.

**Text in four directions**
```basic
10 GRAPH
20 GLCURSOR (100,0)
30 FOR I=0 TO 3
40 ROTATE I
50 LPRINT "ABCDE"
60 NEXT I
```

**Diamond about a new origin**
```basic
10 GRAPH
20 GLCURSOR (100,0):SORGN
30 LINE (50,50)-(-50,50)-(-50,-50)-(50,50)
```

**Relative lines with style and colour**
```basic
10 GRAPH
20 LINE -(30,30)
30 RLINE -(60,60)-(60,-120)-(-60,-60),3,3
```

**Character sizes**
```basic
10 TEXT
20 COLOR 2
30 FOR I=1 TO 9
40 CSIZE I
50 LPRINT "A"
60 NEXT I
```

### 6.6 Mattel Aquarius [OCR: uncertain]

**Three crosses.** The program assumes the printer is already in plotter mode; the manual's setup is `LPRINT CHR$(18)` then `LPRINT "M500,0,I"`.
```basic
10 LPRINT "M200,200"
20 GOSUB 100
30 LPRINT "M-200,-200"
40 GOSUB 100
50 LPRINT "M200,-200"
60 GOSUB 100
70 LPRINT "H"
80 STOP
100 LPRINT "J100,100"
110 LPRINT "R-100,0"
120 LPRINT "J100,-100"
130 RETURN
```

---

## 7. Open questions

1. **1520 `H`:** does it go to absolute (0,0) or to the relative origin? ROM 03 suggests the origin; VICE does (0,0).
2. **Atari/CGP `L` patterns:** I measured roughly n+1 steps on and n steps off, but did not confirm it. The "0 TO 17" figure with solid lines in the middle is unexplained.
3. **Glyphs:** are the 1020, CGP-115 and MZ glyph vectors identical to the 1520's? They look alike but this has not been checked.
4. **Aquarius:** the units ("tenth of a millimeter", 960 across) and its Q direction numbering need a clean scan.
5. **Oric MCP-40 and TI HX-1000:** no primary manuals found; their command sets are assumed to match the CGP-115.
6. **Out-of-range behaviour** on the non-Commodore models: clip, pen-up or wrap? Not documented.

---

## 8. File index

### Manuals (`manuals/`)

| File | Source |
|---|---|
| commodore-1520-users-manual-A.pdf | https://archive.org/details/1520PrinterPlotterUsersManualStyleA |
| commodore-1520-users-manual-B.pdf | https://archive.org/details/1520PrinterPlotterusersManualStyleB (PDF page = printed page + 5) |
| commodore-1520-technical-manual.pdf | https://archive.org/details/1520-CommodoreColorPlotterTechnicalManualPN990456 |
| commodore-vc1520-handbuch-de.pdf | https://archive.org/details/vc-1520-plotter-printer-bedienungs-handbuch |
| atari-1020-owners-guide.pdf | https://archive.org/details/atari-1020-color-printer |
| atari-1020-documents.pdf | https://archive.org/details/Atari1020PrinterPlotterDocuments |
| atari-1020-field-service-manual.pdf | https://archive.org/details/atari1020colorprinterfieldservicemanualrev.011983atari |
| tandy-cgp-115-operation-manual.pdf | https://archive.org/details/cgp-115_operation_manual |
| tandy-cgp-115-service-manual.pdf | https://archive.org/details/cgp-115-service-manual |
| mattel-aquarius-4-color-printer-manual.pdf | https://archive.org/details/aquarius-4-color-printer-manual-mattel |
| sharp-ce-150-service-manual.pdf | https://archive.org/details/manualzilla-id-6037728 |
| tandy-pc2-printer-cassette-interface-26-3605.pdf | https://archive.org/details/PC-2_Printer_Cassette_Interface_Manual_19xx_Tandy |
| sharp-mz700-owners-manual.pdf | https://archive.org/details/sharpmz700ownersmanual |

### Reference images (`reference/`)

Rendered at 200 dpi; the number suffix is the PDF page.

**Commodore 1520**

| File | Content |
|---|---|
| c1520-ascii-code-table-appB-p41-46.png | full plotted character chart, both case modes |
| c1520-char-size-and-stroke-order-p31-36.png | stroke order and dimensions |
| c1520-upper-lower-case-sample-p38-43.png | upper- and lowercase sample |
| c1520-ascii-0-255-printout-p23-28.png | printout of codes 0–255 |
| c1520-power-on-test-p9-14.png | power-on test squares |

**Atari 1020**

| File | Content |
|---|---|
| atari1020-charset-20-40-80-fig3-1-32.png | 1:1 scale; includes the international set |
| atari1020-linetypes-rotate-scale-fig3-2-33.png | line types, rotation and scale |
| atari1020-power-on-test-fig3-3-34.png | power-on test |
| atari1020-operator-test-and-command-table-35.png, -37.png | operator test and command table |

**CGP-115**

| File | Content |
|---|---|
| cgp115-self-test-charset-fig12-33.png | self-test character set |
| cgp115-power-on-boxes-fig11-19.png | power-on boxes |
| cgp115-line-types-table-26.png, cgp115-line-types-table-cont-27.png | line-type table |
| cgp115-print-direction-Q-28.png | print directions for `Q` |
| cgp115-axis-example-31.png | axis example |
