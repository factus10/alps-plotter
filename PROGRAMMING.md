# Programming the Alps four-pen plotter

This guide explains how to draw with the four-pen plotter used in the Commodore 1520, Atari 1020, Tandy CGP-115, Oric MCP-40, Sharp MZ-700 (MZ-731) and Sharp CE-150 / Tandy PC-2. It applies to the real machines and to [AlpsPlot](https://factus10.github.io/alps-plotter/).

Every machine drives the same mechanism and sends much the same commands. The first part covers what they share: the paper, the coordinates, the pens and the plot-command letters. Each machine then gets its own section on how its BASIC talks to the plotter. At the end there are recipes and the common mistakes.

To try an example, paste it into the **Program** tab and pick the machine it names in **Plotter → Machine**. Programs with line numbers run as BASIC. Lines without numbers are sent to the plotter as plot commands.

Contents:
- [The paper and the pen](#the-paper-and-the-pen)
- [Text mode and graphics mode](#text-mode-and-graphics-mode)
- [The plot commands](#the-plot-commands)
- [Typing commands straight into AlpsPlot](#typing-commands-straight-into-alpsplot)
- [Commodore 1520](#commodore-1520)
- [Atari 1020](#atari-1020)
- [Tandy CGP-115 and Oric MCP-40](#tandy-cgp-115-and-oric-mcp-40)
- [Sharp MZ-700](#sharp-mz-700)
- [Sharp CE-150 and Tandy PC-2](#sharp-ce-150-and-tandy-pc-2)
- [Text in graphics mode](#text-in-graphics-mode)
- [Line types](#line-types)
- [Recipes](#recipes)
- [Common mistakes](#common-mistakes)
- [What AlpsPlot's BASIC supports](#what-alpsplots-basic-supports)

## The paper and the pen

The plotter draws on a roll of paper 114 mm (4½ in) wide; the CE-150 uses 58 mm paper. The pens move only across the paper. Up-and-down movement comes from the paper itself, which a drum rolls forwards and backwards under the pens.

- **Units.** Every distance is in **steps** of 0.2 mm, so 5 steps make a millimetre and 127 make an inch.
- **X runs across the paper**, from 0 at the left edge of the plotting area to **480** at the right (96 mm). On the CE-150 it runs from 0 to **216** (43 mm).
- **Y runs up the paper.** Increasing Y moves the pen towards the top of the page, which the plotter does by feeding the paper backwards. **To draw further down the page, use negative Y.** Most programs start by moving to something like `0,-200` and setting the origin there, so the drawing has room above and below.
- **Range.** Y can be about −999 to 999 steps from the origin. You can draw longer pictures by moving the origin down the page.
- **Leaving the paper.** If you ask for an X below 0 or above the width, the pen lifts and stops at the edge, then carries on when the line comes back.

There are four ballpoint pens on a rotating drum. They are numbered:

| Pen | Colour |
|---|---|
| 0 | black |
| 1 | blue |
| 2 | green |
| 3 | red |

The drum only turns one way. Changing from black to red takes three turns; changing from red back to black takes one. Each turn is a short shuffle of the carriage off the left edge of the paper. Changing pens costs time, so draw everything in one colour before moving to the next, and order your colours black, blue, green, red.

## Text mode and graphics mode

Every machine starts in **text mode**. Like a printer, it writes characters along the line and starts a new line on a carriage return.

To draw, you switch to **graphics mode**, and the plotter treats each line you send as a plot command. How you switch differs by machine:

| Machine | Enter graphics mode | Back to text mode |
|---|---|---|
| Commodore 1520 | Open secondary address 1 and print commands to it. Text and graphics have separate channels, so there is no switching. | – |
| Atari 1020 | `ESC ESC CTRL-G` | `A` |
| CGP-115 / MCP-40 | `CHR$(18)` | `A` (or `CHR$(17)`) |
| MZ-700 | `MODE GR` | `MODE TN` |
| CE-150 / PC-2 | `GRAPH` | `TEXT` |

When graphics mode starts, the origin (0,0) is wherever the pen is: at the left edge, on the current line.

## The plot commands

The Atari 1020, CGP-115, MCP-40 and MZ-700 all share one command language: a letter, sometimes followed by numbers. The Commodore 1520 uses six of the same letters. The CE-150 has BASIC statements instead, but they do the same things.

| Command | Meaning |
|---|---|
| `M x,y` | **Move** with the pen up to x,y, measured from the origin. |
| `D x,y` | **Draw** a line to x,y, measured from the origin. |
| `R x,y` | Move with the pen up by x,y from where the pen is now (**relative** move). |
| `J x,y` | Draw a line by x,y from where the pen is now (relative draw, "joined"). |
| `I` | Make the pen's present position the new origin (**initialise**). |
| `H` | Go **home**: move with the pen up to the origin. |
| `C n` | Pen **colour** 0–3. |
| `L n` | **Line type** 0–15: 0 is solid, 1–15 are dashed (see [Line types](#line-types)). |
| `S n` | Character **size** 0–63 for `P`. S0 is the smallest (80 per line); each step up adds one size. |
| `Q n` | Text **direction** for `P`: 0 left to right, 1 top to bottom, 2 upside down, 3 bottom to top. |
| `P text` | **Print** text at the pen, using the current size and direction. |
| `X a,d,n` | Draw an a**x**is with tick marks: `a` 0 for a Y axis, 1 for an X axis; `d` the distance between ticks (negative draws left or down); `n` the number of ticks. |
| `A` | Back to text mode (**alpha**). |

You can give `M`, `D`, `R` and `J` several points at once: `D100,0,100,-100,0,-100`, or on the Atari `D100,0;100,-100;0,-100`.

Here is a square with a cross in it:

```text a1020
M100,-50
I
D200,0
D200,-200
D0,-200
D0,0
C3
D200,-200
M0,-200
D200,0
```

`M100,-50` moves to a point 20 mm in and 10 mm down. `I` makes that the origin, and the square is drawn from there in black. `C3` changes to the red pen for the cross.

## Typing commands straight into AlpsPlot

In AlpsPlot, if the Program box has no line numbers, each line is sent straight to the plotter as a plot command, on whichever machine is chosen. A few extras make this handy for sketching:

- `T some text` prints a line of text in text mode.
- Lines starting with `#` are comments.
- Several commands can share a line with `*` between them, as on the Atari: `C1*M0,0*D100,100`.

AlpsPlot's own **Image** tab produces drawings in this form, and **Edit as commands** puts them in the Program box.

```text a1020
T PLOT COMMANDS
# a dashed triangle in blue, then a label
M240,-40*I
C1*L3
D100,-170;-100,-170;0,0
L0*C0
M-60,-200*S1*PTRIANGLE
```

## Commodore 1520

The 1520 is device 6 on the Commodore serial bus. You open a channel to it with a secondary address that says what the channel is for, then `PRINT#` to that channel:

```
OPEN lf,6,sa
PRINT#lf, …
```

| Secondary address | What you print to it |
|---|---|
| 0 | Text to plot, as on a printer. Each carriage return starts a new line. |
| 1 | Plot commands: `H`, `I`, `M x,y`, `D x,y`, `R x,y`, `J x,y` |
| 2 | Pen colour 0–3 |
| 3 | Character size: 0 = 80 per line, **1 = 40 (the default)**, 2 = 20, 3 = 10 |
| 4 | Text direction: 0 = normal, 1 = turned 90° to run down the page |
| 5 | Line type 0–15 (0 solid) |
| 6 | Letter case: 1 swaps which case unshifted letters print in |
| 7 | Reset to the power-on settings |

The usual approach is to open several channels at the start and keep them open. This program prints a title at double size, then draws a slanting stroke in each of the four pens:

```basic c1520
10 OPEN4,6,0:REM TEXT
20 OPEN1,6,1:REM PLOT
30 OPEN2,6,2:REM COLOUR
40 OPEN3,6,3:REM SIZE
50 PRINT#3,2:PRINT#4,"BIG TITLE":PRINT#3,1
60 PRINT#1,"M";240,-200
70 PRINT#1,"I"
80 FOR C=0 TO 3
90 PRINT#2,C
100 PRINT#1,"R";-100+C*50,0
110 PRINT#1,"J";-60+C*50,120
120 NEXT C
130 PRINT#2,0:PRINT#1,"M";0,-300
140 PRINT#4:CLOSE4:CLOSE1:CLOSE2:CLOSE3
```

You can write the numbers after a command letter as `PRINT#1,"M";240,-200`, `PRINT#1,"M",240,-200` or `PRINT#1,"M240,-200"`.

**The 1520 measures differently from the other machines.** This catches out anyone converting programs:
- `M` and `D` are measured from the **start of the current text line**. That point moves down every time you print a carriage return to channel 0.
- `R` and `J` are measured from the **origin set by `I`**. They are not relative to the pen, as they are on the Atari and Tandy.
- `H` returns to that origin.

In practice: move to the centre of your drawing with `M`, set `I`, and use `R` and `J` for everything after that. Then every point is measured from the centre, as in the program above and in the 1520 manual's circle programs.

Text on channel 0 is printed in the size from channel 3 and the direction from channel 4.

## Atari 1020

The 1020 is the `P:` device. Open it for output and print to it, or use `LPRINT`:

```
OPEN #2,8,0,"P:"
PRINT #2;"…"
```

In text mode, these sequences change the type size (ESC is `CHR$(27)`):

| Sequence | Effect |
|---|---|
| `ESC ESC CTRL-P` | 20 characters per line |
| `ESC ESC CTRL-N` | 40 characters per line (the default) |
| `ESC ESC CTRL-S` | 80 characters per line |
| `ESC ESC CTRL-G` | Enter graphics mode |

In graphics mode, every line you print is a plot command, with these extras:
- Separate several points with `;`: `D100,0;100,-100`.
- Put several commands on one line with `*`: `C1*M0,0*D100,100`.
- `A` returns to text mode.

R and J are relative to the pen.

```basic a1020
10 OPEN #2,8,0,"P:"
20 PRINT #2;"STAR"
30 PRINT #2;CHR$(27);CHR$(27);CHR$(7)
40 PRINT #2;"M240,-160*I*C3"
50 FOR K=0 TO 5
60 A=K*144*3.14159/180
70 X=INT(140*SIN(A)):Y=INT(140*COS(A))
80 IF K=0 THEN PRINT #2;"M";X;",";Y
90 IF K>0 THEN PRINT #2;"D";X;",";Y
100 NEXT K
110 PRINT #2;"C0*M0,-170*A"
120 CLOSE #2
```

Atari BASIC prints numbers without spaces, so `PRINT #2;"D";X;",";Y` sends `D120,-40`. You need the `","` between the numbers, or they run together.

AlpsPlot also accepts `{ESC}` and `{CTRL-G}` inside strings, so line 30 could be `PRINT #2;"{ESC}{ESC}{CTRL-G}"`.

## Tandy CGP-115 and Oric MCP-40

These plotters plug into a printer port, so you use `LPRINT`. Control codes switch modes and pens:

| Code | Effect |
|---|---|
| `CHR$(18)` | Enter graphics mode |
| `CHR$(17)` | Text mode |
| `CHR$(29)` | Next pen colour (in text mode) |
| `CHR$(8)` | Backspace |
| `CHR$(11)` | Reverse line feed (up one line) |

In graphics mode:
- Each `LPRINT` is one command.
- Several points are separated by commas: `D100,0,100,-100`.
- `A` returns to text mode.
- R and J are relative to the pen, as on the Atari.

Use `S n` and `Q n` before `P` for the size and direction of plotted text. `S` gives 80/(n+1) characters per line: S0 is 80, S1 is 40, S3 is 20.

```basic cgp115
10 LPRINT "GRAPH PAPER"
20 LPRINT CHR$(18)
30 LPRINT "M40,-20"
40 LPRINT "I"
50 LPRINT "C2"
60 FOR X=0 TO 400 STEP 40
70 LPRINT "M";X;",0"
80 LPRINT "D";X;",-200"
90 NEXT X
100 FOR Y=0 TO -200 STEP -40
110 LPRINT "M0,";Y
120 LPRINT "D400,";Y
130 NEXT Y
140 LPRINT "C0"
150 LPRINT "M0,-230"
160 LPRINT "A"
```

The TRS-80 prints a space before positive numbers, so `LPRINT "M";X;",0"` sends `M 40 ,0`. The plotter skips the spaces.

The Oric MCP-40 is believed to use the same codes and letters. I couldn't find its manual to confirm.

## Sharp MZ-700

The MZ-731 has the plotter built in, and its BASIC has statements for it. Coordinates for `MOVE`, `LINE` and `CIRCLE` are measured from the origin set by `HSET`. `LINE` draws from wherever the pen is, so `MOVE` to the start of a line first.

| Statement | Effect |
|---|---|
| `MODE GR` | Graphics mode |
| `MODE TN`, `MODE TL`, `MODE TS` | Text mode with 40, 26 or 80 characters per line |
| `PCOLOR n` | Pen 0–3 |
| `HSET` | Make the pen's present position the origin |
| `PHOME` | Move to the origin |
| `MOVE x,y` / `RMOVE x,y` | Move with the pen up, absolute or relative |
| `LINE [%n,] x1,y1, x2,y2, …` | Draw from the pen through each point. `%1` is solid, `%2`–`%16` are dashed. |
| `RLINE [%n,] x,y, …` | The same with relative points |
| `CIRCLE x,y,r [,start,end,step]` | A circle or arc, with angles in degrees |
| `AXIS a,d,n` | An axis: `a` 0 for the X axis, 1 for the Y axis. This is the opposite of the raw `X` command. |
| `GPRINT [s,d],"text"` | Text at the pen, at size `s` 0–63 and direction `d` 0–3 |
| `SKIP n` | Feed n lines (negative goes back) |
| `TEST` | Draw the four test squares |
| `PRINT/P` | Print to the plotter |

```basic mz700
10 MODE GR
20 MOVE 240,-200:HSET
30 FOR C=0 TO 3
40 PCOLOR C
50 CIRCLE 0,0,140-C*30,0,360,10
60 NEXT C
70 PCOLOR 0
80 MOVE -150,-150:LINE %1,150,-150
90 MOVE -60,-180:GPRINT [1,0],"TARGET"
100 MOVE 0,-260:MODE TN
```

`PRINT/P` can also send the raw printer codes and letter commands. For example, `PRINT/P CHR$(2)` enters graphics mode and `PRINT/P "HD100,200"` sends `H` and `D100,200`. Commands that take no numbers can run together; commands with numbers are separated by commas, as in `PRINT/P "L0,C1,D100,200"`.

## Sharp CE-150 and Tandy PC-2

The pocket computer's plotter is a narrower version of the same mechanism: 216 steps across on 58 mm paper. Its BASIC has plotter statements:

| Statement | Effect |
|---|---|
| `GRAPH` / `TEXT` | Graphics or text mode |
| `COLOR n` | Pen 0–3 |
| `CSIZE n` | Character size 1–9 (36/n characters per line) |
| `ROTATE n` | Text direction: 0 right, 1 down, 2 left, 3 up |
| `SORGN` | Make the pen's present position the origin |
| `GLCURSOR (x,y)` | Move with the pen up to x,y from the origin |
| `LINE (x1,y1)-(x2,y2)-…, style, colour, B` | Lines through up to seven points. `style` 0 is solid, 1–8 dashed, 9 pen up. `B` draws a box with the two points at opposite corners. |
| `LINE -(x,y)-…` | Starts from the pen instead of the first point |
| `RLINE` | The same with each point relative to the last |
| `LF n` | Feed n lines; negative goes back |
| `LCURSOR n` | Move to text column n |
| `TEST` | Draw the four test squares |
| `LPRINT` | Print text. In `GRAPH` mode the text is drawn at the pen in the `ROTATE` direction. |

```basic ce150
10 GRAPH
20 GLCURSOR (108,-80):SORGN
30 FOR I=0 TO 3
40 LINE (-20-I*15,-20-I*15)-(20+I*15,20+I*15),0,I,B
50 NEXT I
60 COLOR 3:CSIZE 2
70 GLCURSOR (-40,-100):LPRINT "BOXES"
80 GLCURSOR (-108,-130):TEXT
```

## Text in graphics mode

On the Atari, Tandy and MZ, `P` draws text from the pen's position, at the size set by `S` and in the direction set by `Q`. The pen ends up just past the last character, ready for more.

- **Size.** At `S n` each character takes 6(n+1) steps across, including the gap, and capitals are 6(n+1) steps tall. `S1` (40 per line) is 2.4 mm wide; `S3` (20 per line) is 4.8 mm.
- **Direction.**
  - `Q0` runs left to right.
  - `Q1` runs down the page, with the letters turned a quarter turn clockwise.
  - `Q2` is upside down, running right to left.
  - `Q3` runs up the page.
- **Where it sits.** The text sits on the pen's position as its baseline. To centre a label of k characters at x, start it at x − 3(n+1)k.

The 1520 has no `P` command. Instead, print text to channel 0. It appears on the current text line at the size from channel 3, and turned if channel 4 is set to 1.

The character set is the plotter's own stroke font: upper and lower case, digits, punctuation and a few symbols (£ π ↑ ← → ↓), drawn from the manuals' character charts.

## Line types

`L n` (or channel 5 on the 1520, `%n` on the MZ, and `style` on the CE-150) makes lines dashed. 0 is solid. Higher numbers give longer dashes:

| Machine | Line type n draws |
|---|---|
| Commodore 1520 | n steps on, n steps off |
| Atari 1020, CGP-115, MZ-700 | about n+1 steps on, n off (the manuals' charts; the exact rule is uncertain) |
| CE-150 | n+1 steps on, n+1 off; style 9 moves with the pen up |

The dash pattern starts again with every command, so a short line always starts with ink. Text is always drawn solid.

```text a1020
M20,-20*I
L1*D440,0
M0,-20*L3*D440,-20
M0,-40*L6*D440,-40
M0,-60*L10*D440,-60
M0,-80*L15*D440,-80
L0
```

## Recipes

**A circle.** Step round the angle and draw short straight lines. A step of 10° is smooth enough for circles up to about 30 mm across; use 5° for bigger ones.

```basic a1020
10 OPEN #2,8,0,"P:"
20 PRINT #2;"{ESC}{ESC}{CTRL-G}"
30 PRINT #2;"M240,-160*I*C1"
40 R=120
50 PRINT #2;"M";R;",0"
60 FOR A=10 TO 360 STEP 10
70 T=A*3.14159/180
80 PRINT #2;"D";INT(R*COS(T));",";INT(R*SIN(T))
90 NEXT A
100 PRINT #2;"C0*M0,-170*A"
```

On the 1520 the same circle comes out more naturally with `R` and `J`, because both are measured from the `I` origin:

```basic c1520
10 OPEN1,6,1:OPEN2,6,2
20 PRINT#1,"M";240,-160:PRINT#1,"I":PRINT#2,1
30 R=120
40 FOR A=0 TO 360 STEP 10
50 T=A*3.14159/180
60 IF A=0 THEN PRINT#1,"R";R,0:GOTO 80
70 PRINT#1,"J";R*COS(T),R*SIN(T)
80 NEXT A
90 PRINT#2,0:PRINT#1,"M";0,-300
```

**A graph with axes.** Use `X` to draw an axis with ticks, `H` to get back to the origin, and `P` for labels.

```basic cgp115
10 LPRINT CHR$(18)
20 LPRINT "M40,-220"
30 LPRINT "I"
40 LPRINT "X1,40,10"
50 LPRINT "H"
60 LPRINT "X0,40,5"
70 LPRINT "C3"
80 LPRINT "M0,0"
90 FOR X=0 TO 400 STEP 8
100 LPRINT "D";X;",";INT(100+90*SIN(X/400*6.283))
110 NEXT X
120 LPRINT "C0"
130 LPRINT "M150,210"
140 LPRINT "S1"
150 LPRINT "PSINE WAVE"
160 LPRINT "M0,-30"
170 LPRINT "A"
```

**A bar chart in four colours.** `C` changes pen. The plotter can't fill an area, so each bar is filled with lines drawn close together: 4 steps (0.8 mm) apart here.

```basic cgp115
10 DATA 120,180,90,150
20 LPRINT CHR$(18)
30 LPRINT "M60,-220"
40 LPRINT "I"
50 FOR B=0 TO 3
60 READ H
70 X=B*90
80 LPRINT "C";B
90 FOR F=0 TO 60 STEP 4
100 LPRINT "M";X+F;",0"
110 LPRINT "D";X+F;",";H
120 NEXT F
130 NEXT B
140 LPRINT "C0"
150 LPRINT "M-10,0"
160 LPRINT "D360,0"
170 LPRINT "M0,-30"
180 LPRINT "A"
```

**Writing up the page and down the side.** `Q` turns plotted text. This label runs up the left side of a box:

```text a1020
M60,-40*I
D360,0;360,-200;0,-200;0,0
M-10,-170*S1*Q3*PUP THE SIDE
Q0*M120,-110*S2*PLEVEL
Q0*S1
```

## Common mistakes

- **The drawing runs off the top.** Y increases up the page. Move down first with a negative Y (`M0,-200`) and set the origin with `I` before drawing upwards.
- **Converting between the 1520 and the others.** `R` and `J` mean different things: from the `I` origin on the 1520, from the pen on the Atari and Tandy. A 1520 program that uses `J` for every point of a circle has to use `D` on the Atari.
- **Numbers running together on the Atari.** `PRINT #2;"D";X;Y` sends `D120-40`. Put `","` between them.
- **Too many pen changes.** Each change shuffles the drum, and going "back" one pen takes three turns. Draw all the black, then all the blue, and so on.
- **Very short lines.** The plotter moves in whole steps of 0.2 mm, so lines much shorter than a millimetre look like dots. Diagonal lines are slightly stepped.
- **Forgetting to leave graphics mode.** Send `A` (or `MODE TN`, or `TEXT`) at the end, or the next text you print is read as commands.

## What AlpsPlot's BASIC supports

AlpsPlot runs a small BASIC interpreter. It covers what the plotter programs in the manuals use:

- **Statements:** `PRINT`, `PRINT#`, `LPRINT`, `OPEN`, `CLOSE`, `LET`, `IF … THEN … ELSE`, `FOR … TO … STEP` / `NEXT`, `GOTO`, `GOSUB` / `RETURN`, `ON … GOTO/GOSUB`, `DIM`, `READ`, `DATA`, `RESTORE`, `END`, `STOP`, `REM`, plus the machine statements listed above.
- **Functions:** `SIN`, `COS`, `TAN`, `ATN`, `SQR`, `INT`, `ABS`, `SGN`, `EXP`, `LOG`, `RND`, `LEN`, `ASC`, `VAL`, `CHR$`, `STR$`, `LEFT$`, `MID$`, `RIGHT$`.
- **Accepted and ignored:** screen and sound statements such as `POKE`, `SOUND`, `GRAPHICS` and `INPUT`, so that listings copied from magazines still run.
- **Crunched lines:** Commodore-style lines without spaces, such as `FORI=0TO360STEP10`, are understood.

Programs stop after a few million statements, in case of an endless loop. Each machine has its own number formatting: the Commodore and Tandy put a space before positive numbers; the Atari and Sharp don't.
