// Runs every example in PROGRAMMING.md through the emulator and reports errors.
// Examples are fenced blocks tagged with a language and a machine: ```basic c1520 or ```text a1020.
//   node tools/check-guide.mjs            check them all
//   node tools/check-guide.mjs out/       also save each one as a PNG in out/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
const require = createRequire(import.meta.url);
const A = require('../alpsplot.js');

const md = readFileSync(new URL('../PROGRAMMING.md', import.meta.url), 'utf8');
const outDir = process.argv[2];
if (outDir) mkdirSync(outDir, { recursive: true });
const re = /```(basic|text) (\w+)\n([\s\S]*?)```/g;
let m, n = 0, bad = 0;
while ((m = re.exec(md))) {
  n++;
  const [, , machine, source] = m;
  const line = md.slice(0, m.index).split('\n').length;
  if (!A.MACHINES[machine]) { console.log(`line ${line}: unknown machine ${machine}`); bad++; continue; }
  const r = A.plot({ kind: 'program', source, machine });
  const moves = r.events.filter(e => e.op === 'mv'), drawn = moves.filter(e => e.down).length;
  const problems = r.log.filter(l => !l.startsWith('Screen:'));
  if (problems.length || !drawn) bad++;
  console.log(`line ${line} (${machine}): ${drawn} pen-down moves${problems.length ? '  ✗ ' + problems.join('; ') : drawn ? '' : '  ✗ nothing drawn'}`);
  if (outDir) {
    const res = await A.render({ kind: 'program', source }, { machine, ppi: 150 }, null);
    writeFileSync(`${outDir}/example-${String(n).padStart(2, '0')}-line${line}.png`, png(res));
  }
}
console.log(`${n} examples, ${bad} with problems`);
process.exit(bad ? 1 : 0);

function png({ W, H, data }) {
  const crcT = new Int32Array(256);
  for (let k = 0; k < 256; k++) { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c; }
  const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'ascii'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * W + x) * 4, d = y * (W * 3 + 1) + 1 + x * 3; raw[d] = data[s]; raw[d + 1] = data[s + 1]; raw[d + 2] = data[s + 2]; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
