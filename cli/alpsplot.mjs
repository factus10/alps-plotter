#!/usr/bin/env node
// Command-line AlpsPlot: renders a BASIC program, plot commands, text or a traced image to a PNG.
//   node cli/alpsplot.mjs demos/c1520-circles.bas -o circles.png --machine c1520
//   node cli/alpsplot.mjs --text "HELLO {red}WORLD" -o hello.png
//   node cli/alpsplot.mjs --image cat.png --style lines -o cat-plot.png --save-commands cat.txt
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const require = createRequire(import.meta.url);
const A = require('../alpsplot.js');
const IM = require('../alpsplot-image.js');
import { readImage } from './decode.mjs';
const PEN_NAMES = ['black', 'blue', 'green', 'red'];

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
  console.log(`Usage: alpsplot <program.bas | commands.txt> [-o out.png] [options]
       alpsplot --text "TEXT {red}MORE" [-o out.png] [options]
       alpsplot --text-file notes.txt [-o out.png]
       alpsplot --image picture.png [-o out.png] [--save-commands drawing.txt] [image options]

Options (the web page's settings in kebab-case; key=value also works):
  --machine ${Object.keys(A.MACHINES).join("|")}   --paper ${Object.keys(A.PAPERS).join('|')}   --ppi 300
  --power-on   --line-width 0.25   --pen-wear 0.15   --skip 0.15   --blob 0.5
  --stairs 1   --wobble 0.6   --backlash 0.6   --slip 0.5   --pen-offset 0.6   --age 0   --seed 1982
Defaults: ${JSON.stringify(A.DEFAULTS)}

Image options (PNG and PPM are read directly; JPEG, GIF, WebP and others go through sips, ImageMagick or ffmpeg):
  --style areas|lines   areas: hatched and outlined; lines: follow the middle of each line
  --width ${Math.round(IM.DEFAULTS.width * A.STEP_MM)} (mm)   --cell 1|2|3|4 (detail, 0.2 mm each)   --pens black,blue,green,red
  --color-weight 1   --brightness 0   --contrast 1   --saturation 1.3
  areas: --levels 1|2|3   --spacing 6 (steps)   --outline own|black|none   --no-fill   --smooth 2   --paper-bias 8
  lines: --threshold 30   --solid 6 (steps, 0 = never)   --prune 3 (steps)   --speck 3 (cells)
  --save-commands file.txt writes the traced drawing as plot commands`);
  process.exit(0);
}
const camel = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const opts = {}, img = {}; let input = null, out = 'plot.png', job = { kind: 'program' }, imagePath = null, saveCommands = null;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '-o' || a === '--out') { out = argv[++i]; continue; }
  if (a === '--text') { job = { kind: 'text', source: argv[++i] }; continue; }
  if (a === '--text-file') { job = { kind: 'text', source: readFileSync(argv[++i], 'utf8') }; continue; }
  if (a === '--image') { imagePath = argv[++i]; continue; }
  if (a === '--save-commands') { saveCommands = argv[++i]; continue; }
  let m = /^--(no-)?([\w-]+)(?:=(.*))?$/.exec(a) || (/^([\w-]+)=(.*)$/.test(a) && [null, null, a.split('=')[0], a.split('=').slice(1).join('=')]);
  if (m) {
    let k = camel(m[2]); let v = m[3];
    if (k === 'style') k = 'mode';
    if (k in IM.DEFAULTS) {
      const def = IM.DEFAULTS[k];
      if (v === undefined) v = m[1] ? false : typeof def === 'boolean' ? true : argv[++i];
      if (k === 'pens') v = PEN_NAMES.map(n => String(v).toLowerCase().split(/[\s,]+/).includes(n));
      else if (k === 'width') v = +v / A.STEP_MM;   // mm on the command line, steps in the tracer
      else if (typeof def === 'number') v = +v;
      else if (typeof def === 'boolean' && typeof v === 'string') v = v !== 'false';
      img[k] = v; continue;
    }
    if (v === undefined) {
      if (m[1]) v = false;
      else if (typeof A.DEFAULTS[k] === 'boolean') v = true;
      else v = argv[++i];
    }
    if (typeof A.DEFAULTS[k] === 'number') v = +v;
    if (typeof A.DEFAULTS[k] === 'boolean' && typeof v === 'string') v = v !== 'false';
    opts[k] = v; continue;
  }
  input = a;
}
if (imagePath) {
  const picture = readImage(imagePath);
  const machine = opts.machine || A.DEFAULTS.machine;
  if (!A.MACHINES[machine]) { console.error(`Unknown machine ${machine}.`); process.exit(1); }
  const t = IM.trace(picture, Object.assign({}, img, { plotW: A.MACHINES[machine].plotW }));
  job = { kind: 'commands', source: t.commands };
  console.error(`${imagePath}: ${picture.width}×${picture.height} px traced to ${t.stats.strokes} strokes, ${(t.stats.mm / 1000).toFixed(1)} m of ink line`);
  if (saveCommands) { writeFileSync(saveCommands, t.commands + '\n'); console.error(`${saveCommands}: plot commands`); }
} else if (job.kind === 'program') {
  if (!input) { console.error('No input file.'); process.exit(1); }
  job.source = readFileSync(input, 'utf8');
}
const r = await A.render(job, opts, null);
for (const l of r.log) console.error(l);

// ---- PNG with a pHYs chunk so the file knows its print size
const crcT = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c; }
const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii');
  data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b;
}
const { W, H, data, ppi } = r;
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 3 + 1)] = 0;
  for (let x = 0; x < W; x++) { const s = (y * W + x) * 4, d = y * (W * 3 + 1) + 1 + x * 3; raw[d] = data[s]; raw[d + 1] = data[s + 1]; raw[d + 2] = data[s + 2]; }
}
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
const phys = Buffer.alloc(9); const ppm = Math.round(ppi / 0.0254); phys.writeUInt32BE(ppm, 0); phys.writeUInt32BE(ppm, 4); phys[8] = 1;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('pHYs', phys),
  chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.error(`${out}: ${W}×${H} px at ${ppi} ppi (${Math.round(r.lenMm)} mm of paper, about ${A.fmtTime(r.seconds)} to plot)`);
