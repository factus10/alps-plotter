# AlpsPlot

AlpsPlot emulates the little **Alps four-pen plotter mechanism**: the one inside the Commodore 1520, Atari 1020, Tandy/Radio Shack CGP-115, Oric MCP-40 and Sharp MZ-700, plus the narrower version in the Sharp CE-150 / Tandy PC-2. You run a BASIC program, type text or drop in a picture, and AlpsPlot draws what the plotter would draw: ballpoint ink on a 4½″ roll, one pen stroke at a time. Turn on **Watch it plot** to see it work as the real mechanism does. The pens only travel across, on a fixed rail, while the rollers move the paper up and down past them; to change pens, the carriage shuffles off to the left.

**Try it online: [factus10.github.io/alps-plotter](https://factus10.github.io/alps-plotter/)**

Or open `index.html` from a local copy (no build step). It is a sibling of [Okifake](https://github.com/factus10/okifake) and works the same way: settings on the left, Save PNG at the real printed size, and a command-line version.

## What it emulates

| Real plotter | In AlpsPlot |
|---|---|
| 0.2 mm steps; 480 steps (96 mm) across 114 mm paper (216 steps on 58 mm paper for the CE-150 / PC-2); Y runs both ways | The plotter works in whole steps, on the right paper width for each machine. Moves outside the plot area lift the pen, as the 1520 does. |
| Both stepper motors step together, and the longer axis sets the pace | Lines are drawn as the actual motor steps, so shallow lines show the stair-step wobble seen in real prints (**Motor steps**, **Carriage wobble**). |
| 260 steps/s, about 16 ms pen up/down, and about 1 s per colour change; the drum only turns forward | The plot time is real-machine time. A colour change runs the carriage into the bay left of x = 0 and shuffles it there; going from red to black is one advance, black to red is three. |
| Ballpoint pens, 0.25 mm line; pens dry out and skip; a dot where the pen comes down | **Line width**, **Pen wear** (each pen ages differently; red is usually faintest), **Skipping**, **Ink variation**, **Pen-down blob**. Ink colours are sampled from real printouts. |
| Backlash, paper creep and pen offsets mean shapes don't quite close | **Backlash**, **Paper slip**, **Pen offset**. **New quirks** rerolls them. |
| Single-stroke vector font with octagonal rounds and a slashed zero, scaled ×1/×2/×4/×8 | The font was redrawn by hand from the plotted charts in the 1520 and 1020 manuals (not from a ROM). It includes lower case, £ ↑ ← π, and the accented 1020 set. |
| Dashed line types 0–15 | 1520 scribe *n* is *n* steps on and *n* off, with the pattern restarting at every command. The 1020/CGP use about *n*+1 on and *n* off (measured, unconfirmed). |
| Four power-on squares: blue, green, red, black | **Power-on test squares** |

## Programs

**[PROGRAMMING.md](PROGRAMMING.md) is a guide to programming the plotter.** It covers the coordinates, the pens, the plot commands, each machine's BASIC, and recipes, with examples that run in AlpsPlot. `node tools/check-guide.mjs` runs every example in it through the emulator. The summary below is a quick reference.

**BASIC with line numbers** runs much as it would on the machine. The interpreter is small but covers what the manual programs use: FOR/NEXT, GOSUB, IF/THEN, DATA, arrays, SIN/COS/…, string functions, and C64-style crunched lines such as `FORI=0TO360`.

- **Commodore 1520:** `OPEN lf,6,sa` and `PRINT#lf,…` to the secondary addresses:
  - 0 text
  - 1 plot (`H I M D R J`)
  - 2 colour
  - 3 size
  - 4 rotate
  - 5 scribe
  - 6 case
  - 7 reset
- **Atari 1020:** `OPEN #2,8,0,"P:"` and `PRINT #2;…` or `LPRINT`.
  - `ESC ESC CTRL-G` switches to graphics mode.
  - Commands chain with `*`.
  - `A` returns to text.
- **CGP-115 / MCP-40:**
  - `LPRINT CHR$(18)` switches to graphics, `CHR$(17)` back to text.
  - `CHR$(29)` selects the next colour.
- **Sharp MZ-700:**
  - `MODE GR` / `MODE TN` (also `TL` 26 columns, `TS` 80 columns).
  - `MOVE`, `RMOVE`, `LINE [%n,] x,y,…`, `RLINE`, `HSET`, `PHOME`, `PCOLOR`, `AXIS`, `CIRCLE`, `GPRINT [size,dir],"text"`, `SKIP`, `TEST`.
  - `PRINT/P` sends text, or raw printer codes (`$01` text, `$02` graphics, `$1D` next colour…) with chained commands such as `HD100,200`. `PAI(1)` is pi.
- **Sharp CE-150 / Tandy PC-2:**
  - `GRAPH` / `TEXT`, `COLOR`, `CSIZE 1–9`, `ROTATE 0–3`, `GLCURSOR (x,y)`, `SORGN`, `LF n`, `LCURSOR`, `TEST`.
  - `LINE [-](x,y)-(x,y)…[,style[,colour[,B]]]` and `RLINE`: style 1–8 dashed, 9 pen up; `B` draws a box.
  - In `GRAPH` mode `LPRINT` writes at the pen in the `ROTATE` direction.
- In strings, write control codes as `{ESC}` or `{CTRL-G}`, and pi as `π` or `{PI}`.

**Without line numbers**, each line is a plot command in the 1020/CGP letter language (`M D R J I H C L S Q P X A`), or `T text` for a line of text. **Text** mode takes plain text with `{red}`, `{size=4}`, `{cols=20}` and `{dash=3}` tags.

The demos in `demos/` include the 1520 manual's circles, rotating triangle and spiral, the CGP-115 manual's axes, the MZ-700 manual's spokes, and the PC-2 manual's text directions and character sizes. After editing them, run `node tools/build-demos.mjs` so that `demos.js` (which the page loads) picks up the change.

## Images

The **Image** tab reduces a picture to a pen drawing in the four colours, roughly the way plotter owners did it by hand ([alpsplot-image.js](alpsplot-image.js)):

1. The picture is averaged onto a grid of 0.2–0.8 mm cells.
2. For each cell, the hue picks the pen. Greys and very dark colours take black. Colours with no pen of their own, such as yellow and orange, take the nearest pen.
3. The lightness picks a shade, matched against what that pen's hatching really looks like on the paper: hatching, then closer hatching, then crossed. Pale areas stay as bare paper.
4. A majority filter cleans up speckle. Each pen hatches at its own angle, so overlapping areas don't make moiré.
5. Each area is outlined with marching squares, simplified into long strokes, and drawn in its own pen or in black.

The drawing comes out as ordinary plot commands, so every machine can plot it. **Edit as commands** puts them in the Program tab, where you can edit them or save them for the command line.

The **Areas** style works best on pictures with large areas of flat colour. Thin lines and small text break up in it, because it traces areas.

For drawings, cartoons and diagrams, choose the **Line art** style instead. It draws each line once, along its middle, the way you'd trace it with a pen:

1. Any cell darker or more colourful than the paper by the ink threshold counts as ink, in the pen nearest its colour. When a cell covers many pixels, as with a large scan, only its darkest quarter counts, so hairlines much thinner than a cell survive. Tiny specks are dropped.
2. Strokes wider than the fill width, such as filled eyes or heavy lettering, are hatched solid and outlined.
3. The rest is thinned to one-cell-wide centrelines (Zhang–Suen thinning, with the stair-step corners it leaves removed).
4. The centrelines are walked into strokes from end to junction. Short side branches are dropped, and strokes that meet at a junction and carry straight on are joined, so a line crossing another is drawn in one go.
5. The strokes are simplified and put in nearest-neighbour order to cut the pen's travel.

## Command line

```bash
node cli/alpsplot.mjs demos/c1520-circles.bas -o circles.png --power-on
node cli/alpsplot.mjs demos/a1020-sine.bas -o sine.png --machine a1020 --pen-wear 0.6
node cli/alpsplot.mjs --text "HELLO {red}WORLD" -o hello.png
node cli/alpsplot.mjs --image cat.png --style lines -o cat-plot.png --save-commands cat.txt
```

The options are the page's settings in kebab-case. **Command line** on the page writes the current ones out for you, including the image settings.

`--image` traces a picture as the Image tab does. The image options are:
- `--style areas|lines`
- `--width` in mm
- `--cell 1–4` for detail
- `--pens black,red`
- the other Image tab settings in kebab-case, such as `--threshold 40` or `--outline black`

`--save-commands` writes the traced drawing as plot commands, which the CLI can plot again later or you can edit.

The CLI reads PNG (any kind) and PPM itself, with no dependencies. For JPEG, GIF, WebP and other formats it converts the file first with whichever of `sips` (built into macOS), ImageMagick or ffmpeg it finds.

## The corpus

- `PLOTTER-RESEARCH.md`: mechanism constants, speeds, the pen-change sequence, command sets for the 1520, 1020, CGP-115, CE-150/PC-2, MZ-700 and Aquarius, the font format, line types, how VICE, MAME and FujiNet emulate it, demo listings, and open questions. Sources are cited inline.
- `samples/` and `samples/SAMPLES.md`: 51 images (48 of real plotter output, 3 of hardware), covering the 1520, 1020, CGP-115, PC-2, MZ-700 and Aquarius. Each has its source and notes on what it shows, followed by a summary of the visual characteristics.
- `reference/`: character charts, line-type tables and power-on patterns cut from the manuals. The font was traced from these.
- `manuals/`: 13 scanned manuals (git-ignored; third-party).

Best references: `samples/atari1020-wikipedia-print-example.jpg` (a full-colour flatbed scan of a real strip), `samples/c1520-1982-announcement-flower-squares-listing-color.jpg`, and `samples/mz700-manual-preface-4color-string-art.jpg`.

## Not yet emulated

- The Mattel Aquarius dialect: its manual scan is too poor to trust (see the research notes).
- MZ-700 `LINE %n` and CE-150 style dash lengths are assumed (n+1 steps); neither has been checked against a real print.
- Whether the 1020/CGP glyphs differ in detail from the 1520's: the same font is used for all.
- 1520 quote-mode underlining of control characters.

## See also

- [Okifake](https://github.com/factus10/okifake) ([try it online](https://factus10.github.io/okifake/)): the sibling project. It makes images and text look like printouts from the Okimate 10 and 20 thermal-transfer color printers.
