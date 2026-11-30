// Image decoding for the CLI, with no dependencies. PNG (every colour type and bit depth, interlaced
// or not) and PPM/PGM are read directly. Other formats (JPEG, GIF, WebP, BMP, TIFF, HEIC…) are converted
// to PNG first with whatever converter is installed: sips (built into macOS), ImageMagick or ffmpeg.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Read an image file into { width, height, data } with RGBA bytes, as a browser ImageData has. */
export function readImage(path) {
  const buf = readFileSync(path);
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return decodePNG(buf);
  if (buf[0] === 0x50 && (buf[1] === 0x35 || buf[1] === 0x36)) return decodePNM(buf);
  return decodePNG(convert(path));
}

function convert(path) {
  const dir = mkdtempSync(join(tmpdir(), 'alpsplot-')), out = join(dir, 'image.png');
  const tries = [
    ['sips', ['-s', 'format', 'png', path, '--out', out]],
    ['magick', [path + '[0]', out]],
    ['convert', [path + '[0]', out]],
    ['ffmpeg', ['-loglevel', 'error', '-y', '-i', path, '-frames:v', '1', out]],
  ];
  try {
    for (const [cmd, args] of tries) {
      try { execFileSync(cmd, args, { stdio: 'ignore' }); return readFileSync(out); } catch (e) { /* try the next one */ }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  throw new Error(`Can't read ${path}: only PNG and PPM can be read directly, and no converter (sips, ImageMagick or ffmpeg) could convert it. Save it as PNG and try again.`);
}

function decodePNM(buf) {
  // P5 (grey) or P6 (RGB), 8-bit
  const tok = []; let i = 2;
  while (tok.length < 3) {
    while (/\s/.test(String.fromCharCode(buf[i]))) i++;
    if (buf[i] === 0x23) { while (buf[i] !== 10) i++; continue; }
    let s = ''; while (!/\s/.test(String.fromCharCode(buf[i]))) s += String.fromCharCode(buf[i++]);
    tok.push(+s);
  }
  i++;
  const [width, height, max] = tok, ch = buf[1] === 0x36 ? 3 : 1, wide = max > 255;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) for (let c = 0; c < 3; c++) {
    const k = p * ch + (ch === 3 ? c : 0), v = wide ? buf.readUInt16BE(i + k * 2) : buf[i + k];
    data[p * 4 + c] = Math.round(v * 255 / max); data[p * 4 + 3] = 255;
  }
  return { width, height, data };
}

function decodePNG(buf) {
  let pos = 8, width, height, depth, type, interlace, palette = null, trns = null; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), name = buf.toString('ascii', pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') { width = d.readUInt32BE(0); height = d.readUInt32BE(4); depth = d[8]; type = d[9]; interlace = d[12]; }
    else if (name === 'PLTE') palette = d;
    else if (name === 'tRNS') trns = d;
    else if (name === 'IDAT') idat.push(d);
    else if (name === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const bpp = Math.max(1, (ch * depth) >> 3);   // bytes per pixel for the filters
  const data = new Uint8ClampedArray(width * height * 4);
  const max = (1 << depth) - 1;
  let off = 0;
  // Unfilter one (sub)image and write its pixels at the given grid positions
  const pass = (pw, ph, place) => {
    if (!pw || !ph) return;
    const stride = Math.ceil(pw * ch * depth / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[off++], line = Uint8Array.from(raw.subarray(off, off + stride)); off += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        let v = line[i];
        if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        line[i] = v;
      }
      prev = line;
      const sample = (x, k) => {
        const n = x * ch + k;
        if (depth === 16) return line[n * 2];   // the high byte is enough
        if (depth === 8) return line[n];
        const bit = n * depth, v = (line[bit >> 3] >> (8 - depth - (bit & 7))) & max;
        return type === 3 ? v : Math.round(v * 255 / max);
      };
      const sample16 = (x, k) => (line[(x * ch + k) * 2] << 8) | line[(x * ch + k) * 2 + 1];
      for (let x = 0; x < pw; x++) {
        const o = place(x, y) * 4; let r, g, bl, al = 255;
        if (type === 3) {
          const ix = sample(x, 0); r = palette[ix * 3]; g = palette[ix * 3 + 1]; bl = palette[ix * 3 + 2];
          if (trns && ix < trns.length) al = trns[ix];
        } else if (type === 0 || type === 4) {
          r = g = bl = sample(x, 0);
          if (type === 4) al = sample(x, 1);
          else if (trns && (depth === 16 ? sample16(x, 0) : sample(x, 0) * max / 255) === trns.readUInt16BE(0)) al = 0;
        } else {
          r = sample(x, 0); g = sample(x, 1); bl = sample(x, 2);
          if (type === 6) al = sample(x, 3);
          else if (trns && depth === 8 && r === trns.readUInt16BE(0) && g === trns.readUInt16BE(2) && bl === trns.readUInt16BE(4)) al = 0;
        }
        data[o] = r; data[o + 1] = g; data[o + 2] = bl; data[o + 3] = al;
      }
    }
  };
  if (!interlace) pass(width, height, (x, y) => y * width + x);
  else {
    // Adam7: seven passes over an 8×8 grid
    for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) {
      pass(Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy), (x, y) => (y0 + y * dy) * width + x0 + x * dx);
    }
  }
  return { width, height, data };
}
