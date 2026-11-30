/* AlpsPlot — emulates the Alps four-pen plotter mechanism (Commodore 1520, Atari 1020, Tandy CGP-115,
 * Oric MCP-40 …): a small BASIC interpreter feeds the plotter's own command language, the plotter turns
 * it into pen moves, and the renderer draws ballpoint ink on roll paper with the mechanism's quirks.
 * Load alpsplot-font.js first. Works in browsers and in Node. See PLOTTER-RESEARCH.md for sources. */
(function (root) {
  'use strict';
  const FONT = (typeof module === 'object' && module.exports) ? require('./alpsplot-font.js') : root.AlpsFont;

  // ---------------------------------------------------------------- constants
  const STEP_MM = 0.2, PAPER_MM = 114;
  const STEP_S = 0.0038, PEN_S = 0.016;           // seconds per motor step; pen solenoid + settle

  const PENS = [
    { name: 'black', ink: [52, 47, 46] },
    { name: 'blue', ink: [50, 56, 160] },
    { name: 'green', ink: [30, 104, 76] },
    { name: 'red', ink: [218, 44, 76] },
  ];
  const PAPERS = {
    roll: { name: 'Plotter roll paper', color: [248, 245, 236], tooth: 0.35 },
    white: { name: 'Bright white bond', color: [253, 253, 250], tooth: 0.2 },
    cheap: { name: 'Adding-machine roll', color: [244, 239, 224], tooth: 0.7 },
    aged: { name: 'Forty years in a drawer', color: [238, 226, 196], tooth: 0.45 },
  };
  const MACHINES = {
    c1520: { name: 'Commodore 1520 (C64 / VIC-20)', basic: 'cbm', textScale: 2, lineUnits: 10, dash: 'nn', plotW: 480, paperMm: 114 },
    a1020: { name: 'Atari 1020 (Atari 8-bit)', basic: 'atari', textScale: 2, lineUnits: 12, dash: 'n1n', plotW: 480, paperMm: 114 },
    cgp115: { name: 'Tandy CGP-115 / Oric MCP-40', basic: 'trs', textScale: 2, lineUnits: 12, dash: 'n1n', plotW: 480, paperMm: 114 },
    mz700: { name: 'Sharp MZ-700 (MZ-731 built-in)', basic: 'mz', textScale: 2, lineUnits: 10, dash: 'n1n', plotW: 480, paperMm: 114 },
    // the pocket-computer plotter is a narrower Alps mechanism: 216 steps on 58 mm paper
    ce150: { name: 'Sharp CE-150 / Tandy PC-2 (58 mm)', basic: 'sharp', textScale: 2, lineUnits: 10, dash: 'ce', plotW: 216, paperMm: 58 },
  };

  // ---------------------------------------------------------------- plotter device
  /* The device keeps the pen position in plotter steps (x across 0..480, y up the paper) and emits
   * events: {op:'mv', x, y, down} and {op:'pen', pen} (one drum advance each). */
  class Plotter {
    constructor(machine, o = {}) {
      this.m = MACHINES[machine] || MACHINES.c1520;
      this.machine = machine;
      this.events = [];
      this.x = 0; this.y = 0; this.pen = 0;
      this.maxEvents = o.maxEvents || 400000;
      this.reset();
      this.graphics = false;
      this.buf = {}; this.esc = 0;
    }
    reset() {
      this.scale = this.m.textScale; this.rot = 0; this.ltype = 0; this.caseSwap = false;
      this.hx = 0; this.hy = this.y; this.ox = 0; this.oy = this.y;
      this.dashCount = 0;
    }
    enterGraphics() { this.graphics = true; this.inLine = false; this.ox = this.hx = this.x; this.oy = this.hy = this.y; this.buf.g = ''; }
    get full() { return this.events.length >= this.maxEvents; }
    // ---- low-level motion
    emit(x, y, down) {
      if (this.full) return;
      const e = this.events[this.events.length - 1];
      if (x === this.x && y === this.y && !(down && (!e || !e.down))) return;
      this.events.push({ op: 'mv', x, y, down });
      this.x = x; this.y = y;
    }
    clipMove(tx, ty, down) {
      // the carriage cannot leave 0..480; the 1520 lifts the pen outside the plot area
      const x0 = this.x, y0 = this.y;
      const PW = this.m.plotW, inside = x => x >= 0 && x <= PW;
      if (inside(tx)) {
        if (!down || inside(x0)) return this.emit(tx, ty, down);
        const ex = x0 < 0 ? 0 : PW, t = (ex - x0) / (tx - x0);
        this.emit(ex, Math.round(y0 + (ty - y0) * t), false); return this.emit(tx, ty, down);
      }
      const cx = tx < 0 ? 0 : PW;
      if (down && inside(x0) && x0 !== cx) {
        const t = (cx - x0) / (tx - x0);
        this.emit(cx, Math.round(y0 + (ty - y0) * t), true);
      }
      this.emit(cx, ty, false);
    }
    moveTo(x, y) { this.clipMove(Math.round(x), Math.round(y), false); }
    drawTo(x, y, dashed = true) {
      x = Math.round(x); y = Math.round(y);
      if (!dashed || this.ltype === 0) return this.clipMove(x, y, true);
      const n = this.ltype, on = this.m.dash === 'nn' ? n : n + 1, off = this.m.dash === 'ce' ? n + 1 : n;
      const x0 = this.x, y0 = this.y, steps = Math.max(Math.abs(x - x0), Math.abs(y - y0));
      if (!steps) return;
      let k = 0;
      while (k < steps) {
        const per = on + off, ph = this.dashCount % per;
        const isOn = ph < on, left = isOn ? on - ph : per - ph;
        const k2 = Math.min(steps, k + left);
        const px = Math.round(x0 + (x - x0) * k2 / steps), py = Math.round(y0 + (y - y0) * k2 / steps);
        this.clipMove(px, py, isOn);
        this.dashCount += k2 - k; k = k2;
      }
    }
    setPen(p) {
      p = ((p % 4) + 4) % 4;
      while (this.pen !== p && !this.full) { this.pen = (this.pen + 1) % 4; this.events.push({ op: 'pen', pen: this.pen }); }
    }
    // ---- text
    dir() { return [[1, 0], [0, -1], [-1, 0], [0, 1]][this.rot]; }
    xf(gx, gy) {
      const s = this.scale;
      switch (this.rot) {
        case 1: return [gy * s, -gx * s];
        case 2: return [-gx * s, -gy * s];
        case 3: return [-gy * s, gx * s];
        default: return [gx * s, gy * s];
      }
    }
    glyph(ch) {
      let c = ch;
      if (this.caseSwap && /[a-z]/i.test(c)) c = c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase();
      return FONT.GLYPHS[c] || FONT.GLYPHS[c.toUpperCase()] || FONT.GLYPHS['?'];
    }
    putChar(ch, wrap) {
      const p = FONT.PITCH * this.scale, [dx, dy] = this.dir();
      if (wrap && this.rot === 0 && this.x + p > this.m.plotW + 1) this.newline();
      // a text line hangs from the pen's line position, so a bigger size drops lower instead of running
      // into the line above; plotted text (P) sits on the pen position
      if (wrap && this.rot === 0 && !this.inLine) {
        this.inLine = true; this.lineTop = this.y; this.lineScale = this.scale;
        this.moveTo(this.x, this.y - 8 * this.scale);
      }
      const bx = this.x, by = this.y;
      for (const st of this.glyph(ch)) {
        const [ax, ay] = this.xf(st[0][0], st[0][1]);
        this.moveTo(bx + ax, by + ay);
        if (st.length === 1) this.emit(this.x, this.y, true);
        for (let i = 1; i < st.length; i++) { const [qx, qy] = this.xf(st[i][0], st[i][1]); this.drawTo(bx + qx, by + qy, false); }
      }
      this.moveTo(bx + dx * p, by + dy * p);
    }
    newline() {
      const L = this.m.lineUnits * this.scale;
      if (this.inLine) { this.inLine = false; this.moveTo(0, this.lineTop - this.m.lineUnits * this.lineScale); }
      else if (this.rot === 0) { this.moveTo(0, this.y - L); }
      else { const [dx, dy] = this.dir(); this.moveTo(this.x + dy * L, this.y - dx * L); }
      this.hx = 0; this.hy = this.y; this.ox = this.x; this.oy = this.y;
    }
    text(str, wrap = true) { for (const ch of str) { if (this.full) return; this.putChar(ch, wrap); } }
    powerOn() {
      // four squares, the drum's own self-test: blue, green, red, then black
      const keep = this.scale; this.scale = 4;
      const sq = FONT.GLYPHS['□'];
      for (let i = 1; i <= 4; i++) {
        this.setPen(i % 4);
        const bx = this.x, by = this.y;
        sq.forEach(st => { this.moveTo(bx + st[0][0] * 4, by + st[0][1] * 4); for (let k = 1; k < st.length; k++) this.drawTo(bx + st[k][0] * 4, by + st[k][1] * 4, false); });
        this.moveTo(bx + 24, by);
      }
      this.scale = keep;
      this.moveTo(0, this.y - 40);
      this.hy = this.oy = this.y; this.hx = this.ox = 0;
    }

    // ---- unified plot-command language (Atari/CGP letters, also used for the 1520's own SA1 commands)
    nums(s) { return (s.match(/[-+]?\d*\.?\d+(?:E[-+]?\d+)?/gi) || []).map(v => Math.trunc(+v)).map(v => (Number.isFinite(v) ? v : 0)); }
    command(cmdline, dialect) {
      const s = cmdline.replace(/^\s+/, ''); if (!s) return;
      const c = s[0].toUpperCase(), rest = s.slice(1);
      const n = this.nums(rest);
      const pairs = []; for (let i = 0; i + 1 < n.length; i += 2) pairs.push([n[i], n[i + 1]]);
      this.dashCount = 0;   // the dash pattern restarts with every command
      this.inLine = false;
      const rel = dialect === 'cbm';   // 1520: R/J are relative to the I origin, not incremental
      const ax = rel ? this.hx : this.ox, ay = rel ? this.hy : this.oy;   // 1520: M/D are relative to the text line's home
      switch (c) {
        case 'H': this.moveTo(this.ox, this.oy); break;
        case 'I': this.ox = this.x; this.oy = this.y; break;
        case 'M': for (const [x, y] of pairs) this.moveTo(ax + x, ay + y); break;
        case 'D': for (const [x, y] of pairs) this.drawTo(ax + x, ay + y); break;
        case 'R': for (const [x, y] of pairs) rel ? this.moveTo(this.ox + x, this.oy + y) : this.moveTo(this.x + x, this.y + y); break;
        case 'J': for (const [x, y] of pairs) rel ? this.drawTo(this.ox + x, this.oy + y) : this.drawTo(this.x + x, this.y + y); break;
        case 'C': if (n.length) this.setPen(n[0]); break;
        case 'L': if (n.length) this.ltype = ((n[0] % 16) + 16) % 16; break;
        case 'S': if (n.length) this.scale = dialect === 'cbm' ? 1 << (n[0] & 3) : Math.max(0, Math.min(63, n[0])) + 1; break;
        case 'Q': if (n.length) this.rot = ((n[0] % 4) + 4) % 4; break;
        case 'P': this.text(rest, false); break;
        case 'X': {
          // axis with ticks: X p,step,count (p=0 Y axis, else X axis)
          const [p, q, k] = [n[0] || 0, n[1] || 0, Math.min(255, n[2] || 0)];
          const tick = 3 * (dialect === 'cbm' ? 1 : 1);
          for (let i = 0; i < k; i++) {
            if (p === 0) { this.drawTo(this.x, this.y + q); this.drawTo(this.x - tick, this.y, false); this.drawTo(this.x + 2 * tick, this.y, false); this.drawTo(this.x - tick, this.y, false); }
            else { this.drawTo(this.x + q, this.y); this.drawTo(this.x, this.y - tick, false); this.drawTo(this.x, this.y + 2 * tick, false); this.drawTo(this.x, this.y - tick, false); }
          }
          break;
        }
        case 'A': this.graphics = false; this.moveTo(0, this.y - this.m.lineUnits * this.scale); this.scale = this.m.textScale; this.rot = 0; this.hy = this.oy = this.y; this.ox = this.hx = 0; break;
        default: break;
      }
    }

    // ---- byte streams as each machine receives them
    // Commodore 1520: one channel per secondary address
    writeSA(sa, str) {
      sa &= 7;
      for (const ch of str) {
        if (this.full) return;
        const code = ch.charCodeAt(0);
        const eol = code === 13 || code === 10;
        if (sa === 0) {
          if (eol) { if (code === 13) this.newline(); continue; }
          if (code < 32) continue;
          this.putChar(ch, true);
          continue;
        }
        if (!eol) { this.buf[sa] = (this.buf[sa] || '') + ch; continue; }
        const line = this.buf[sa] || ''; this.buf[sa] = '';
        const v = this.nums(line)[0] || 0;
        switch (sa) {
          case 1: this.command(line, 'cbm'); break;
          case 2: this.setPen(v); break;
          case 3: this.scale = 1 << (v & 3); break;
          case 4: this.rot = (v & 1) ? 1 : 0; break;
          case 5: this.ltype = v & 15; break;
          case 6: this.caseSwap = !!(v & 1); break;
          case 7: this.reset(); break;
        }
      }
    }
    // Atari 1020 and CGP-115: one stream, text and graphics modes
    write(str) {
      const atari = this.m.basic === 'atari', mz = this.m.basic === 'mz', sharp = this.m.basic === 'sharp';
      for (const ch of str) {
        if (this.full) return;
        const code = ch.charCodeAt(0);
        if (sharp && this.graphics) {
          // CE-150 GRAPH mode: LPRINT writes text at the pen, in the ROTATE direction
          if (code >= 32) this.putChar(ch, false);
          continue;
        }
        if (mz) {
          // MZ-700 printer codes ($01 text, $02 graphics, $03 line up, $04 pen test, $1D next colour …)
          if (code === 1) { if (this.graphics) { this.buf.g = ''; this.command('A', 'alps'); } continue; }
          if (code === 2) { this.enterGraphics(); continue; }
          if (code === 3) { this.moveTo(this.x, this.y + this.m.lineUnits * this.scale); continue; }
          if (code === 4) { this.powerOn(); continue; }
          if (code === 0x1d) { this.setPen(this.pen + 1); continue; }
          if (code === 0x0e) { this.moveTo(this.x - FONT.PITCH * this.scale, this.y); continue; }
          if (code === 0x0f) { for (let k = 0; k < 5; k++) this.newline(); continue; }
          if (this.graphics) {
            if (code !== 13 && code !== 10) { this.buf.g = (this.buf.g || '') + ch; continue; }
            const line = this.buf.g || ''; this.buf.g = '';
            for (const c of splitMz(line)) { this.command(c, 'alps'); if (!this.graphics) break; }
            continue;
          }
        }
        if (atari) {
          if (this.esc === 1) { this.esc = code === 27 ? 2 : 0; if (this.esc) continue; }
          else if (this.esc === 2) {
            this.esc = 0;
            if (code === 7) { this.graphics = true; this.ox = this.x; this.oy = this.y; this.buf.g = ''; }
            else if (code === 16) this.scale = 4; else if (code === 14) this.scale = 2; else if (code === 19) this.scale = 1;
            continue;
          }
          if (code === 27) { this.esc = 1; continue; }
        }
        const eol = code === 13 || code === 155 || code === 10;
        if (this.graphics) {
          if (!eol) { this.buf.g = (this.buf.g || '') + ch; continue; }
          if (code === 10 && !atari) continue;
          const line = this.buf.g || ''; this.buf.g = '';
          if (!atari && /^\s*\x11/.test(line)) { this.command('A', 'alps'); continue; }
          // Atari chains commands with '*' (P text runs to the end of the line)
          const parts = atari ? splitStar(line) : [line];
          for (const p of parts) { this.command(p, 'alps'); if (!this.graphics) break; }
          continue;
        }
        if (!atari) {
          if (code === 18) { this.graphics = true; this.ox = this.x; this.oy = this.y; this.buf.g = ''; continue; }
          if (code === 17) continue;
          if (code === 29) { this.setPen(this.pen + 1); continue; }
          if (code === 8) { this.moveTo(this.x - FONT.PITCH * this.scale, this.y); continue; }
          if (code === 11) { this.moveTo(this.x, this.y + this.m.lineUnits * this.scale); continue; }
          if (code === 10) continue;
        }
        if (eol) { this.newline(); continue; }
        if (code < 32) continue;
        this.putChar(ch, true);
      }
    }
    flush() {
      if (this.buf.g) { const l = this.buf.g; this.buf.g = ''; (this.m.basic === 'atari' ? splitStar(l) : [l]).forEach(p => this.command(p, 'alps')); }
      for (const sa of [1, 2, 3, 4, 5, 6]) if (this.buf[sa]) this.writeSA(sa, '\r');
    }
  }
  // MZ-700 graphics lines chain commands: "HD100,200" or "L0,S1,Q0,C1,D100,200" (P takes the rest)
  function splitMz(line) {
    const out = []; let cur = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (/[A-Za-z]/.test(c) && !/^\s*P/i.test(cur)) { if (cur.trim()) out.push(cur.replace(/,\s*$/, '')); cur = c; } else cur += c;
    }
    if (cur.trim()) out.push(cur.replace(/,\s*$/, ''));
    return out;
  }
  function splitStar(line) {
    const out = []; let cur = '';
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '*' && !/^\s*P/i.test(cur)) { out.push(cur); cur = ''; } else cur += line[i];
    }
    out.push(cur); return out;
  }

  // ---------------------------------------------------------------- string escapes in source text
  const NAMED = { ESC: 27, EOL: 155, CR: 13, LF: 10, PI: 960, CLR: 147, GRAPHICS: -1, TEXT: -2 };
  function unescape(s) {
    return s.replace(/\{([A-Z]+)(?:-([A-Z@\[\]^_]))?\}|<ESC>|<CTRL-([A-Z])>/gi, (m, name, ctl, ctl2) => {
      if (ctl2) return String.fromCharCode(ctl2.toUpperCase().charCodeAt(0) & 31);
      if (!name) return '\x1b';
      name = name.toUpperCase();
      if (name === 'CTRL' && ctl) return String.fromCharCode(ctl.toUpperCase().charCodeAt(0) & 31);
      if (name === 'PI') return 'π';
      if (name in NAMED && NAMED[name] > 0) return String.fromCharCode(NAMED[name]);
      return m;
    });
  }

  // ---------------------------------------------------------------- a small BASIC
  const KEYWORDS = ['PRINT', 'LPRINT', 'OPEN', 'CLOSE', 'FOR', 'TO', 'STEP', 'NEXT', 'GOTO', 'GOSUB', 'RETURN', 'IF',
    'THEN', 'ELSE', 'END', 'STOP', 'REM', 'LET', 'DIM', 'DATA', 'READ', 'RESTORE', 'ON', 'AND', 'OR', 'NOT', 'SIN',
    'COS', 'TAN', 'ATN', 'SQR', 'INT', 'ABS', 'SGN', 'RND', 'LOG', 'EXP', 'CHR$', 'STR$', 'LEFT$', 'RIGHT$', 'MID$',
    'LEN', 'ASC', 'VAL', 'POKE', 'PEEK', 'CLR', 'CLS', 'GRAPHICS', 'SETCOLOR', 'POSITION', 'FIX', 'TAB', 'SPC',
    'CONT', 'NEW', 'RUN', 'LIST', 'INPUT', 'GET', 'WAIT', 'SYS', 'TRAP', 'SOUND', 'COLOR', 'PLOT', 'DRAWTO', 'DEG', 'RAD']
    .sort((a, b) => b.length - a.length);
  const GLUE = ['GOSUB', 'GOTO', 'THEN', 'STEP', 'AND', 'TO', 'OR'];
  const FUNCS = { SIN: Math.sin, COS: Math.cos, TAN: Math.tan, ATN: Math.atan, SQR: Math.sqrt, INT: Math.floor, ABS: Math.abs,
    SGN: Math.sign, LOG: Math.log, EXP: Math.exp, FIX: Math.trunc };

  class BasicError extends Error {}

  const DIALECT_KW = {
    sharp: ['GRAPH', 'TEXT', 'CSIZE', 'ROTATE', 'GLCURSOR', 'SORGN', 'RLINE', 'LINE', 'LF', 'LCURSOR', 'LLIST', 'TEST'],
    mz: ['MODE', 'PCOLOR', 'SKIP', 'RLINE', 'LINE', 'RMOVE', 'MOVE', 'PHOME', 'HSET', 'GPRINT', 'AXIS', 'CIRCLE', 'TEST', 'PAGE'],
  };
  function tokenize(src, dialect) {
    const KW = DIALECT_KW[dialect] ? KEYWORDS.concat(DIALECT_KW[dialect]).sort((a, b) => b.length - a.length) : KEYWORDS;
    const t = []; let i = 0; const up = src.toUpperCase();
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '"') {
        let j = i + 1; while (j < src.length && src[j] !== '"') j++;
        t.push({ k: 'str', v: unescape(src.slice(i + 1, j)) }); i = j + 1; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        const m = /^(\d+\.?\d*|\.\d+)(E[-+]?\d+)?/i.exec(src.slice(i));
        if (m) { t.push({ k: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      }
      if (c === 'π') { t.push({ k: 'num', v: Math.PI }); i++; continue; }
      if (c === '?') { t.push({ k: 'kw', v: 'PRINT' }); i++; continue; }
      if (c === "'") { t.push({ k: 'kw', v: 'REM' }); break; }
      if (/[A-Z]/i.test(c)) {
        const kw = KW.find(k => up.startsWith(k, i));
        if (kw) {
          t.push({ k: 'kw', v: kw }); i += kw.length;
          if (kw === 'REM') break;
          if (kw === 'DATA') { const j = dataEnd(src, i); t.push({ k: 'raw', v: src.slice(i, j) }); i = j; }
          continue;
        }
        let j = i + 1;
        while (j < src.length && /[A-Z0-9_]/i.test(src[j]) && !GLUE.some(g => up.startsWith(g, j))) j++;
        if (src[j] === '$' || src[j] === '%') j++;
        t.push({ k: 'id', v: up.slice(i, j) }); i = j; continue;
      }
      const two = src.slice(i, i + 2);
      if (['<=', '>=', '<>', '=<', '=>', '><'].includes(two)) { t.push({ k: 'op', v: two === '=<' ? '<=' : two === '=>' ? '>=' : two === '><' ? '<>' : two }); i += 2; continue; }
      t.push({ k: 'op', v: c }); i++;
    }
    return t;
  }
  function dataEnd(s, i) { let q = false; for (; i < s.length; i++) { if (s[i] === '"') q = !q; else if (s[i] === ':' && !q) break; } return i; }

  function fmtNum(v, dialect) {
    let s;
    if (!Number.isFinite(v)) s = '0';
    else if (Number.isInteger(v) && Math.abs(v) < 1e9) s = String(Math.abs(v));
    else {
      const a = Math.abs(v);
      s = (a >= 1e9 || a < 0.01) ? a.toExponential(8).replace(/\.?0+e/, 'E').replace('E+', 'E+') : String(+a.toPrecision(9));
      if (dialect !== 'atari') s = s.replace(/^0\./, '.');
    }
    if (dialect === 'atari' || dialect === 'sharp') return (v < 0 ? '-' : '') + s;
    return (v < 0 ? '-' : ' ') + s + ' ';
  }

  /* Runs a BASIC program. The printer gets everything sent by LPRINT, PRINT# to an opened printer
   * channel, or PRINT#-2 (TRS-80). Returns { screen } text from plain PRINT. */
  function runBasic(src, dev, o = {}) {
    const dialect = dev.m.basic;
    const EOLCH = dialect === 'atari' ? '\x9b' : '\r';
    const lines = [];
    let auto = 0;
    for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
      if (!raw.trim()) continue;
      const m = /^\s*(\d+)\s*(.*)$/.exec(raw);
      let num, body;
      if (m) { num = +m[1]; body = m[2]; } else { num = (auto += 1) + 1e6; body = raw.trim(); }
      lines.push({ num, toks: tokenize(body, dialect), src: raw });
    }
    lines.sort((a, b) => a.num - b.num);
    const index = new Map(lines.map((l, i) => [l.num, i]));
    const vars = new Map(), arrays = new Map(), files = new Map(), forStack = [], gosub = [];
    const data = []; for (const l of lines) l.toks.forEach((t, i) => { if (t.k === 'kw' && t.v === 'DATA' && l.toks[i + 1]) splitData(l.toks[i + 1].v).forEach(d => data.push(d)); });
    let dataPtr = 0, screen = '';
    const col = new Map();
    let li = 0, ti = 0, toks = null, count = 0;
    const limit = o.maxStatements || 3e6;

    const err = msg => { throw new BasicError(`${msg} in ${lines[li] ? lines[li].num < 1e6 ? lines[li].num : 'line ' + (lines[li].num - 1e6) : 'program'}`); };
    const peek = () => toks[ti];
    const next = () => toks[ti++];
    const isOp = (v) => { const t = toks[ti]; return t && t.k === 'op' && t.v === v; };
    const isKw = (v) => { const t = toks[ti]; return t && t.k === 'kw' && t.v === v; };
    const expect = (k, v) => { const t = next(); if (!t || t.k !== k || (v && t.v !== v)) err(`?SYNTAX ERROR (expected ${v || k})`); return t; };
    const atEnd = () => ti >= toks.length || isOp(':');

    // ---- expressions
    function expr() { return orE(); }
    function orE() { let a = andE(); while (isKw('OR')) { next(); const b = andE(); a = (toInt(a) | toInt(b)); } return a; }
    function andE() { let a = notE(); while (isKw('AND')) { next(); const b = notE(); a = (toInt(a) & toInt(b)); } return a; }
    function notE() { if (isKw('NOT')) { next(); return ~toInt(notE()); } return cmp(); }
    function toInt(v) { if (typeof v === 'string') err('?TYPE MISMATCH'); return Math.trunc(v); }
    function cmp() {
      let a = add();
      for (;;) {
        const t = peek(); if (!t || t.k !== 'op' || !['=', '<', '>', '<=', '>=', '<>'].includes(t.v)) return a;
        next(); const b = add(); const T = dialect === 'atari' ? 1 : -1;
        const r = { '=': a === b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b, '<>': a !== b }[t.v];
        a = r ? T : 0;
      }
    }
    function add() {
      let a = mul();
      for (;;) {
        if (isOp('+')) { next(); const b = mul(); a = (typeof a === 'string' || typeof b === 'string') ? String(a) + String(b) : a + b; }
        else if (isOp('-')) { next(); a = a - mul(); }
        else return a;
      }
    }
    function mul() {
      let a = pow();
      for (;;) {
        if (isOp('*')) { next(); a = a * pow(); }
        else if (isOp('/')) { next(); const b = pow(); if (b === 0) err('?DIVISION BY ZERO ERROR'); a = a / b; }
        else return a;
      }
    }
    function pow() { let a = unary(); while (isOp('^') || isOp('↑')) { next(); a = Math.pow(a, unary()); } return a; }
    function unary() { if (isOp('-')) { next(); return -unary(); } if (isOp('+')) { next(); return unary(); } return atom(); }
    function args() { expect('op', '('); const a = [expr()]; while (isOp(',')) { next(); a.push(expr()); } expect('op', ')'); return a; }
    function atom() {
      const t = next(); if (!t) err('?SYNTAX ERROR');
      if (t.k === 'num' || t.k === 'str') return t.v;
      if (t.k === 'op' && t.v === '(') { const v = expr(); expect('op', ')'); return v; }
      if (t.k === 'kw') {
        if (FUNCS[t.v]) { const [v] = args(); return FUNCS[t.v](v); }
        switch (t.v) {
          case 'RND': { args(); return Math.random(); }
          case 'CHR$': { const [v] = args(); return v === 960 ? 'π' : String.fromCharCode(v & 255); }
          case 'STR$': { const [v] = args(); return fmtNum(v, dialect).replace(/ $/, ''); }
          case 'LEFT$': { const [s, n] = args(); return String(s).slice(0, n); }
          case 'RIGHT$': { const [s, n] = args(); return n <= 0 ? '' : String(s).slice(-n); }
          case 'MID$': { const [s, a, n] = args(); return String(s).substr(a - 1, n === undefined ? undefined : n); }
          case 'LEN': { const [s] = args(); return String(s).length; }
          case 'ASC': { const [s] = args(); return String(s).charCodeAt(0) || 0; }
          case 'VAL': { const [s] = args(); return parseFloat(String(s).trim()) || 0; }
          case 'PEEK': { args(); return 0; }
          case 'TAB': case 'SPC': { const [n] = args(); return ' '.repeat(Math.max(0, n)); }
        }
        err('?SYNTAX ERROR (' + t.v + ')');
      }
      if (t.k === 'id') {
        if (t.v === 'PAI' && isOp('(')) { const [v] = args(); return Math.PI * v; }
        if (isOp('(')) { const ix = args(); return arrGet(t.v, ix); }
        return getVar(t.v);
      }
      err('?SYNTAX ERROR');
    }
    function key(name) { const suf = /[$%]$/.test(name) ? name.slice(-1) : ''; return name.replace(/[$%]$/, '') + suf; }
    function getVar(n) { const k = key(n); if (vars.has(k)) return vars.get(k); return n.endsWith('$') ? '' : 0; }
    function setVar(n, v) { if (n.endsWith('$') !== (typeof v === 'string')) err('?TYPE MISMATCH'); vars.set(key(n), n.endsWith('%') ? Math.trunc(v) : v); }
    function arr(n, dims) { const k = key(n); if (!arrays.has(k)) { const d = dims || [10]; arrays.set(k, { d, a: new Array(d.reduce((p, x) => p * (x + 1), 1)).fill(n.endsWith('$') ? '' : 0) }); } return arrays.get(k); }
    function arrIx(A, ix) { let o = 0; for (let i = 0; i < ix.length; i++) { const v = Math.trunc(ix[i]); if (v < 0 || v > A.d[i]) err('?BAD SUBSCRIPT'); o = o * (A.d[i] + 1) + v; } return o; }
    function arrGet(n, ix) { const A = arr(n); return A.a[arrIx(A, ix)]; }
    function lvalue() {
      const t = expect('id'); if (isOp('(')) { const ix = args(); return { set: v => { const A = arr(t.v); A.a[arrIx(A, ix)] = v; }, name: t.v }; }
      return { set: v => setVar(t.v, v), name: t.v };
    }

    // ---- output
    function sendTo(ch, text) {
      if (ch === 'printer') {
        if (dialect === 'cbm') dev.writeSA(0, text); else dev.write(text);
        return;
      }
      if (ch === 'screen') { screen += text; return; }
      if (ch && ch.sa !== undefined) dev.writeSA(ch.sa, text);
      else if (ch && ch.printer) dev.write(text);
    }
    function channel(n) {
      if (n === -2 && dialect === 'trs') return 'printer';
      const f = files.get(n);
      if (!f) err('?FILE NOT OPEN');
      return f;
    }
    function doPrint(ch) {
      let line = '', newline = true;
      const k = typeof ch === 'object' ? ch : ch;
      let c = col.get(k) || 0;
      const out = s => { line += s; const nl = s.lastIndexOf('\r'); c = nl >= 0 ? s.length - nl - 1 : c + s.length; };
      while (!atEnd() && !isKw('ELSE')) {
        if (isOp(';')) { next(); newline = false; continue; }
        if (isOp(',')) { next(); newline = false; const z = 10 - (c % 10); out(' '.repeat(z)); continue; }
        newline = true;
        const v = expr();
        out(typeof v === 'number' ? fmtNum(v, dialect) : v);
      }
      if (newline) { line += EOLCH; c = 0; }
      col.set(k, c);
      sendTo(ch, line);
    }

    // ---- statements
    function gotoLine(n) { const i = index.get(Math.trunc(n)); if (i === undefined) err('?UNDEF\'D STATEMENT ERROR'); li = i; toks = lines[li].toks; ti = 0; }
    function skipLine() { ti = toks.length; }
    function statement() {
      const t = peek();
      if (!t) return;
      if (t.k === 'id') { const lv = lvalue(); expect('op', '='); lv.set(expr()); return; }
      if (t.k !== 'kw') { if (isOp(':')) return; err('?SYNTAX ERROR'); }
      next();
      if ((dialect === 'sharp' || dialect === 'mz') && sharpStatement(t.v)) return;
      switch (t.v) {
        case 'REM': skipLine(); return;
        case 'DATA': next(); return;
        case 'LET': { const lv = lvalue(); expect('op', '='); lv.set(expr()); return; }
        case 'PRINT': {
          if (dialect === 'mz' && isOp('/')) { next(); const d = next(); if (isOp(',') || isOp(';')) next(); return doPrint(d && d.v === 'P' ? 'printer' : 'screen'); }
          if (isOp('#')) { next(); const n = expr(); if (isOp(',') || isOp(';')) next(); return doPrint(channel(n)); }
          return doPrint('screen');
        }
        case 'LPRINT': return doPrint('printer');
        case 'OPEN': {
          if (isOp('#')) next();
          const a = [expr()]; while (isOp(',')) { next(); a.push(expr()); }
          const [lf, d, sa] = a;
          if (dialect === 'cbm') { if (d >= 4 && d <= 7) files.set(lf, { sa: sa === undefined ? 0 : Math.trunc(sa) & 7 }); else files.set(lf, 'screen'); }
          else { const name = String(a[a.length - 1]); files.set(lf, /^P/i.test(name) || d === 8 ? { printer: true } : 'screen'); }
          return;
        }
        case 'CLOSE': { if (isOp('#')) next(); if (!atEnd()) { const n = expr(); files.delete(n); } dev.flush(); return; }
        case 'FOR': {
          const name = expect('id').v; expect('op', '='); setVar(name, expr());
          expect('kw', 'TO'); const lim = expr(); let step = 1;
          if (isKw('STEP')) { next(); step = expr(); }
          for (let i = forStack.length - 1; i >= 0; i--) if (forStack[i].name === name) { forStack.length = i; break; }
          forStack.push({ name, lim, step, li, ti });
          return;
        }
        case 'NEXT': {
          const names = []; if (!atEnd() && peek().k === 'id') { names.push(next().v); while (isOp(',')) { next(); names.push(expect('id').v); } }
          if (!names.length) names.push(null);
          for (const nm of names) {
            let f;
            if (nm === null) f = forStack[forStack.length - 1];
            else { let i = forStack.length - 1; while (i >= 0 && forStack[i].name !== nm) i--; if (i < 0) err('?NEXT WITHOUT FOR'); forStack.length = i + 1; f = forStack[i]; }
            if (!f) err('?NEXT WITHOUT FOR');
            const v = getVar(f.name) + f.step; setVar(f.name, v);
            if (f.step >= 0 ? v <= f.lim + 1e-9 : v >= f.lim - 1e-9) { li = f.li; toks = lines[li].toks; ti = f.ti; return; }
            forStack.pop();
          }
          return;
        }
        case 'GOTO': return gotoLine(expr());
        case 'GOSUB': { const n = expr(); gosub.push({ li, ti }); return gotoLine(n); }
        case 'RETURN': { const r = gosub.pop(); if (!r) err('?RETURN WITHOUT GOSUB'); li = r.li; toks = lines[li].toks; ti = r.ti; return; }
        case 'ON': {
          const v = Math.trunc(expr()); const kw = next(); const targets = [expr()]; while (isOp(',')) { next(); targets.push(expr()); }
          if (v >= 1 && v <= targets.length) { if (kw.v === 'GOSUB') gosub.push({ li, ti }); return gotoLine(targets[v - 1]); }
          return;
        }
        case 'IF': {
          const c = expr();
          if (c && c !== '') {
            if (isKw('THEN')) next();
            if (peek() && peek().k === 'num') return gotoLine(next().v);
            if (isKw('GOTO')) { next(); return gotoLine(expr()); }
            return statement();   // carry on with the rest of the line
          }
          // skip to ELSE on this line, if any
          while (ti < toks.length && !isKw('ELSE')) ti++;
          if (isKw('ELSE')) { next(); if (peek() && peek().k === 'num') return gotoLine(next().v); }
          return;
        }
        case 'ELSE': skipLine(); return;
        case 'END': case 'STOP': throw 'END';
        case 'DIM': {
          do { const n = expect('id').v; const d = args().map(Math.trunc); arrays.delete(key(n)); arr(n, d); } while (isOp(',') && next());
          return;
        }
        case 'READ': {
          do { const lv = lvalue(); if (dataPtr >= data.length) err('?OUT OF DATA'); const d = data[dataPtr++]; lv.set(lv.name.endsWith('$') ? d : parseFloat(d) || 0); } while (isOp(',') && next());
          return;
        }
        case 'RESTORE': dataPtr = 0; if (!atEnd()) expr(); return;
        case 'CLR': vars.clear(); arrays.clear(); return;
        // harmless on a plotter: screen and sound
        case 'POKE': case 'CLS': case 'GRAPHICS': case 'SETCOLOR': case 'POSITION': case 'SOUND': case 'COLOR':
        case 'PLOT': case 'DRAWTO': case 'SYS': case 'WAIT': case 'TRAP': case 'DEG': case 'RAD': case 'NEW': case 'RUN': case 'LIST':
          while (!atEnd()) next(); return;
        case 'INPUT': case 'GET': err('?INPUT not available in the plotter emulator');
      }
      err('?SYNTAX ERROR (' + t.v + ')');
    }

    // ---- Sharp CE-150 / PC-2 and MZ-700 graphics statements
    function point() { expect('op', '('); const x = expr(); expect('op', ','); const y = expr(); expect('op', ')'); return [x, y]; }
    function list() { const a = [expr()]; while (isOp(',')) { next(); a.push(expr()); } return a; }
    const isId = v => { const t = peek(); return t && t.k === 'id' && t.v === v; };
    function feed(n) { if (n >= 0) for (let k = 0; k < n; k++) dev.newline(); else dev.moveTo(0, dev.y - n * dev.m.lineUnits * dev.scale); }
    function textMode(scale) { if (dev.graphics) dev.command('A', 'alps'); if (scale) dev.scale = scale; }
    function sharpStatement(kw) {
      if (dialect === 'sharp') switch (kw) {
        case 'GRAPH': if (!dev.graphics) dev.enterGraphics(); return true;
        case 'TEXT': { const s = dev.scale; textMode(); dev.scale = s; return true; }
        case 'COLOR': dev.setPen(Math.trunc(expr())); return true;
        case 'CSIZE': dev.scale = Math.max(1, Math.min(9, Math.trunc(expr()))); return true;
        case 'ROTATE': dev.rot = Math.trunc(expr()) & 3; return true;
        case 'GLCURSOR': { const [x, y] = point(); dev.moveTo(dev.ox + x, dev.oy + y); return true; }
        case 'SORGN': dev.ox = dev.x; dev.oy = dev.y; return true;
        case 'LF': feed(atEnd() ? 1 : Math.trunc(expr())); return true;
        case 'LCURSOR': dev.moveTo(Math.trunc(expr()) * FONT.PITCH * dev.scale, dev.y); return true;
        case 'TEST': dev.powerOn(); return true;
        case 'LLIST': while (!atEnd()) next(); return true;
        case 'LINE': case 'RLINE': {
          // LINE [-](x,y)-(x,y)…[,style[,colour[,B]]]   a leading '-' starts from the pen
          const rel = kw === 'RLINE'; let fromPen = false;
          if (isOp('-')) { next(); fromPen = true; }
          const pts = [point()];
          while (isOp('-')) { next(); pts.push(point()); }
          let style = 0, box = false;
          if (isOp(',')) { next(); if (!isOp(',') && !isId('B')) style = Math.trunc(expr()); }
          if (isOp(',')) { next(); if (!isOp(',') && !isId('B')) dev.setPen(Math.trunc(expr())); }
          if (isOp(',')) next();
          if (isId('B')) { next(); box = true; }
          dev.dashCount = 0; dev.inLine = false;
          dev.ltype = style >= 1 && style <= 8 ? style : 0;
          let cx = dev.x, cy = dev.y;
          const abs = pts.map(([x, y]) => rel ? [cx += x, cy += y] : [dev.ox + x, dev.oy + y]);
          if (!fromPen) dev.moveTo(...abs.shift());
          const go = (x, y) => (style === 9 ? dev.moveTo(x, y) : dev.drawTo(x, y));
          if (box) {
            const [x0, y0] = [dev.x, dev.y], [x1, y1] = abs[abs.length - 1] || [x0, y0];
            go(x1, y0); go(x1, y1); go(x0, y1); go(x0, y0);
          } else for (const p of abs) go(p[0], p[1]);
          dev.ltype = 0;
          return true;
        }
      }
      if (dialect === 'mz') switch (kw) {
        case 'MODE': {
          const m = (next() || {}).v || '';
          if (m === 'GR') { if (!dev.graphics) dev.enterGraphics(); }
          else textMode({ TN: 2, TL: 3, TS: 1 }[m] || 2);
          return true;
        }
        case 'PCOLOR': dev.setPen(Math.trunc(expr())); return true;
        case 'SKIP': feed(Math.trunc(expr())); return true;
        case 'TEST': dev.powerOn(); return true;
        case 'PAGE': while (!atEnd()) next(); return true;
        case 'HSET': dev.ox = dev.x; dev.oy = dev.y; return true;
        case 'PHOME': dev.moveTo(dev.ox, dev.oy); return true;
        case 'MOVE': { const [x, y] = list(); dev.moveTo(dev.ox + x, dev.oy + y); return true; }
        case 'RMOVE': { const [x, y] = list(); dev.moveTo(dev.x + x, dev.y + y); return true; }
        case 'LINE': case 'RLINE': {
          // LINE [%n,] x1,y1,x2,y2…  from the pen through each point; %1 is solid, %2-%16 dashed
          if (isOp('%')) { next(); dev.ltype = Math.max(0, Math.min(15, Math.trunc(expr()) - 1)); if (isOp(',')) next(); }
          const a = list(); dev.dashCount = 0; dev.inLine = false;
          for (let i = 0; i + 1 < a.length; i += 2) kw === 'LINE' ? dev.drawTo(dev.ox + a[i], dev.oy + a[i + 1]) : dev.drawTo(dev.x + a[i], dev.y + a[i + 1]);
          return true;
        }
        case 'AXIS': { const [w, p, n] = list(); dev.command(`X${w === 0 ? 1 : 0},${Math.trunc(p)},${Math.trunc(n)}`, 'alps'); return true; }
        case 'CIRCLE': {
          const [x, y, r, s0 = 0, s1 = 360, st = 2] = list();
          const step = Math.abs(st) || 1, dir = s1 >= s0 ? 1 : -1;
          dev.inLine = false;
          for (let a = s0, first = true; dir > 0 ? a <= s1 + 1e-9 : a >= s1 - 1e-9; a += dir * step, first = false) {
            const px = dev.ox + x + r * Math.cos(a * Math.PI / 180), py = dev.oy + y + r * Math.sin(a * Math.PI / 180);
            first ? dev.moveTo(px, py) : dev.drawTo(px, py);
          }
          return true;
        }
        case 'GPRINT': {
          if (isOp('[')) { next(); dev.scale = Math.max(0, Math.min(63, Math.trunc(expr()))) + 1; if (isOp(',')) { next(); dev.rot = Math.trunc(expr()) & 3; } expect('op', ']'); if (isOp(',')) next(); }
          let str = '';
          while (!atEnd()) { if (isOp(';') || isOp(',')) { next(); continue; } const v = expr(); str += typeof v === 'number' ? fmtNum(v, dialect).trim() : v; }
          dev.inLine = false; dev.text(str, false);
          return true;
        }
      }
      return false;
    }

    try {
      li = 0; toks = lines.length ? lines[0].toks : []; ti = 0;
      while (li < lines.length) {
        if (ti >= toks.length) { li++; if (li >= lines.length) break; toks = lines[li].toks; ti = 0; continue; }
        if (isOp(':')) { ti++; continue; }
        if (++count > limit) return { screen, stopped: `Stopped after ${limit.toLocaleString()} statements (endless loop?)` };
        if (dev.full) return { screen, stopped: 'Stopped: the plot is too long' };
        const before = li;
        statement();
        if (li === before && ti < toks.length && !isOp(':') && !isKw('ELSE')) {
          const t = peek(); if (t && !(t.k === 'kw' && t.v === 'ELSE')) err('?SYNTAX ERROR');
        }
      }
    } catch (e) {
      if (e !== 'END') { dev.flush(); if (e instanceof BasicError) return { screen, error: e.message }; throw e; }
    }
    dev.flush();
    return { screen };
  }
  function splitData(s) {
    const out = []; let cur = '', q = false;
    for (const ch of s) { if (ch === '"') { q = !q; continue; } if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    out.push(q ? cur : cur.trim()); return out;
  }

  /* Plot commands typed directly (no line numbers): one command per line in the Atari/CGP letter language,
   * plus T text lines. Works for every machine. */
  function runCommands(src, dev) {
    for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.replace(/^\s+/, '');
      if (!line || line[0] === '#' || line[0] === ';') continue;
      if (/^T\b/i.test(line)) { dev.text(unescape(line.replace(/^T\s?/i, '')), true); dev.newline(); continue; }
      for (const p of splitStar(line)) dev.command(unescape(p), 'alps');
    }
  }

  /* Text mode: plain text, colour and size tags. */
  const TEXT_TAGS = { black: 0, blue: 1, green: 2, red: 3 };
  function runText(src, dev) {
    const parts = unescape(src).split(/(\{[a-z0-9 =]+\})/i);
    for (const part of parts) {
      const m = /^\{([a-z]+)\s*=?\s*(\d*)\}$/i.exec(part);
      if (m) {
        const tag = m[1].toLowerCase(), n = +m[2];
        if (tag in TEXT_TAGS) dev.setPen(TEXT_TAGS[tag]);
        else if ((tag === 'size' || tag === 'cols') && m[2]) {
          const ns = tag === 'size' ? Math.max(1, Math.min(16, n)) : Math.max(1, Math.round(80 / Math.max(1, n)));
          dev.scale = ns;
        }
        else if (tag === 'dash' && m[2] !== '') dev.ltype = n & 15;
        continue;
      }
      for (const ch of part) {
        if (dev.full) return;
        if (ch === '\n') dev.newline(); else dev.putChar(ch, true);
      }
    }
  }

  function detectKind(src) {
    if (/^\s*\d+\s*\S/m.test(src) && src.split('\n').filter(l => l.trim()).every(l => /^\s*\d+/.test(l))) return 'basic';
    if (/\b(OPEN|LPRINT|PRINT\s*#)/i.test(src)) return 'basic';
    return 'commands';
  }

  /* Run a job. job = { kind: 'text'|'program', source, machine, powerOn } → { events, log } */
  function plot(job) {
    const dev = new Plotter(job.machine || 'c1520');
    const log = [];
    if (job.powerOn) dev.powerOn();
    if (job.kind === 'text') runText(job.source || '', dev);
    else if (job.kind === 'commands') runCommands(job.source || '', dev);
    else {
      const kind = detectKind(job.source || '');
      if (kind === 'basic') {
        const r = runBasic(job.source || '', dev, job);
        if (r.error) log.push(r.error);
        if (r.stopped) log.push(r.stopped);
        if (r.screen && r.screen.trim()) log.push('Screen: ' + r.screen.replace(/[\r\x9b]/g, ' ').trim().slice(0, 200));
      } else runCommands(job.source || '', dev);
    }
    if (dev.full) log.push('Plot cut short: too many pen moves');
    // feed a little paper past the last line so it can be torn off
    dev.moveTo(dev.x, dev.y - 10);
    return { events: dev.events, log, kind: job.kind === 'text' ? 'text' : detectKind(job.source || '') };
  }

  // ---------------------------------------------------------------- noise helpers
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function noise1(seed) {
    const r = rng(seed), tab = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) tab[i] = r();
    return t => { const i = Math.floor(t), f = t - i, a = tab[i & 1023], b = tab[(i + 1) & 1023];
      const s = f * f * (3 - 2 * f); return a + (b - a) * s; };
  }
  function hash2(x, y, s) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653);
    h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise2(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  // ---------------------------------------------------------------- mechanics
  /* Turns ideal events into what the mechanism actually does: every move becomes the motors' step
   * sequence (in mm on the paper), with backlash on direction changes, paper creep, per-pen offsets and
   * the colour-change shuffle. Each output element has a duration for the animation. */
  function mechanics(events, o) {
    const r = rng(o.seed * 7 + 1);
    const penOff = [0, 1, 2, 3].map(() => [(r() - 0.5) * 2 * o.penOffset, (r() - 0.5) * 2 * o.penOffset]);
    const bias = (r() < 0.5 ? -1 : 1);
    let cx = 0, cy = 0, pen = 0, down = false;
    let dirX = 1, dirY = 1, bx = 0, by = 0, slip = 0;
    const path = [];
    const margin = (o.paperMm - o.plotW * STEP_MM) / 2;
    const toMm = (x, y) => [margin + (x + bx + penOff[pen][0]) * STEP_MM, (y + by + slip + penOff[pen][1]) * STEP_MM];
    const wobble = noise1(o.seed + 77);
    let travel = 0;

    function move(tx, ty, pd) {
      const dx = tx - cx, dy = ty - cy, n = Math.max(Math.abs(dx), Math.abs(dy));
      let t = 0;
      if (pd !== down) t += PEN_S;
      if (!n) {
        if (pd && !down) path.push({ op: 'mv', down: true, start: true, pts: [toMm(cx, cy)], pen, t });
        down = pd; return;
      }
      if (dx && Math.sign(dx) !== dirX) { dirX = Math.sign(dx); bx = dirX > 0 ? 0 : -o.backlash; }
      if (dy && Math.sign(dy) !== dirY) { dirY = Math.sign(dy); by = dirY > 0 ? 0 : -o.backlash; }
      const start = pd && !down;
      const pts = [toMm(cx, cy)];
      // both motors step on each tick; the longer axis sets the pace
      let px = cx, py = cy;
      for (let k = 1; k <= n; k++) {
        const ix = cx + dx * k / n, iy = cy + dy * k / n;
        const sx = Math.round(ix), sy = Math.round(iy);
        if (dy) slip += (sy - py) * o.slip * 0.004 * (dy > 0 ? 1 + bias * 0.6 : 1 - bias * 0.6);
        travel += 1;
        if (pd && (sx !== px || sy !== py || k === n)) {
          // blend the true motor position with the ideal line; add a little carriage wobble
          const w = (wobble(travel * 0.05) - 0.5) * o.wobble;
          const qx = ix + (sx - ix) * o.stairs, qy = iy + (sy - iy) * o.stairs;
          const p = toMm(qx, qy); p[1] += w * STEP_MM; pts.push(p);
        }
        px = sx; py = sy;
      }
      if (!pd) pts.push(toMm(tx, ty));
      cx = tx; cy = ty; down = pd;
      path.push({ op: 'mv', down: pd, start, pts, pen, t: t + n * STEP_S });
    }

    for (const e of events) {
      if (e.op === 'mv') move(e.x, e.y, e.down);
      else if (e.op === 'pen') {
        // the carriage runs into the bay left of x=0 and shuffles to ratchet the drum round
        const keepX = cx, keepY = cy;
        move(cx, cy, false);
        for (const x of [0, -65, -30, -65, -30, -65, 0]) move(x, cy, false);
        pen = e.pen; path.push({ op: 'pen', pen, t: 0.05 });
        move(keepX, keepY, false);
      }
    }
    return path;
  }

  function bounds(path) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of path) if (p.op === 'mv' && p.down) for (const q of p.pts) { if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1]; }
    if (!Number.isFinite(minY)) { minY = -10; maxY = 0; }
    return { minY, maxY };
  }

  // ---------------------------------------------------------------- raster
  function makeTarget(o, b) {
    let ppi = o.ppi;
    const top = b.maxY + o.marginTop, bot = b.minY - o.marginBottom;
    const lenMm = Math.max(30, top - bot);
    const maxPx = 40e6;
    const px = (o.paperMm * lenMm) * (ppi / 25.4) ** 2;
    if (px > maxPx) ppi = Math.max(60, Math.floor(ppi * Math.sqrt(maxPx / px)));
    const pxmm = ppi / 25.4;
    const W = Math.round(o.paperMm * pxmm), H = Math.round(lenMm * pxmm);
    const layers = PENS.map(() => new Uint8ClampedArray(W * H));
    return { W, H, ppi, pxmm, top, layers, lenMm };
  }

  function penStates(o) {
    const r = rng(o.seed * 13 + 5);
    return PENS.map((p, i) => ({
      noise: noise1(o.seed * 31 + i * 1009),
      dist: r() * 500,
      // each pen has its own state of health; red tends to be the faintest
      dry: Math.max(0.15, 1 - o.penWear * (0.25 + 0.5 * r()) * (i === 3 ? 1.25 : 1)),
    }));
  }

  function rasterMove(T, el, o, ps, from, to, dirty) {
    const L = T.layers[el.pen], W = T.W, H = T.H, pxmm = T.pxmm, seed = o.seed;
    const rad = Math.max(0.6, o.lineWidth * pxmm / 2);
    const st = ps[el.pen];
    const tooth = (PAPERS[o.paper] || PAPERS.roll).tooth * o.roughness;
    const deposit = (px, py, amt, rr) => {
      const x0 = Math.max(0, Math.floor(px - rr - 1)), x1 = Math.min(W - 1, Math.ceil(px + rr + 1));
      const y0 = Math.max(0, Math.floor(py - rr - 1)), y1 = Math.min(H - 1, Math.ceil(py + rr + 1));
      if (x0 > x1 || y0 > y1) return;
      if (x0 < dirty[0]) dirty[0] = x0; if (y0 < dirty[1]) dirty[1] = y0;
      if (x1 > dirty[2]) dirty[2] = x1; if (y1 > dirty[3]) dirty[3] = y1;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
        let c = rr + 0.5 - d; if (c <= 0) continue; if (c > 1) c = 1;
        // the ball rides the paper's high spots; thin ink leaves the low ones bare
        const hgt = 0.6 * vnoise2(x / pxmm * 7, y / pxmm * 7, seed) + 0.4 * vnoise2(x / pxmm * 1.8, y / pxmm * 1.8, seed + 9);
        const edge = 1 - Math.min(1, d / rr);
        let a = amt * c * (1 - tooth * Math.max(0, 0.75 - hgt - edge * 0.35) * (1.6 - amt * 0.6));
        if (a <= 0) continue; if (a > 1) a = 1;
        const i = y * W + x, v = a * 255;
        // ballpoint ink builds up a little where a line crosses itself or another stroke
        const old = L[i];
        L[i] = old > v ? Math.min(255, old + v * 0.18) : Math.min(255, v + old * 0.18);
      }
    };
    const P = el.pts.map(p => [p[0] * pxmm, (T.top - p[1]) * pxmm]);
    if (from === 0 && el.start) {
      // pen-down: the ball sits for a moment and leaves a heavier dot
      deposit(P[0][0], P[0][1], Math.min(1, (o.flow + o.blob * 0.5) * st.dry + o.blob * 0.2), rad * (1 + o.blob * 0.35));
    }
    const stepPx = Math.max(0.3, rad * 0.4);
    for (let i = Math.max(1, from); i <= to && i < P.length; i++) {
      const [bx, by] = P[i - 1], [ax, ay] = P[i];
      const len = Math.hypot(ax - bx, ay - by), n = Math.max(1, Math.ceil(len / stepPx));
      for (let k = 1; k <= n; k++) {
        const px = bx + (ax - bx) * k / n, py = by + (ay - by) * k / n;
        st.dist += len / n / pxmm;
        // flow: slow pressure variation, plus skips where the ball stops turning
        const f = st.noise(st.dist * 0.7), sk = st.noise(st.dist * 4.1 + 300);
        let amt = o.flow * (1 - o.inkVariation * 0.55 + o.inkVariation * 0.55 * f * 1.6);
        const skipT = o.skip * 0.42 * (1.6 - st.dry);
        if (sk < skipT) amt *= Math.max(0, sk / skipT * 1.4 - 0.4);
        amt *= st.dry;
        if (amt > 0.03) deposit(px, py, Math.min(1, amt), rad);
      }
    }
  }

  function composite(T, o, rect) {
    const paper = PAPERS[o.paper] || PAPERS.roll;
    const W = T.W, [x0, y0, x1, y1] = rect || [0, 0, T.W - 1, T.H - 1];
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const img = new Uint8ClampedArray(w * h * 4);
    const inks = PENS.map(p => p.ink.map(c => c / 255));
    const age = o.age;
    const base = paper.color.map((c, k) => c * (1 - age * [0.03, 0.07, 0.17][k]));
    const pxmm = T.pxmm, seed = o.seed;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      const g = 1 - o.paperShade * (vnoise2(x / pxmm * 2.5, y / pxmm * 2.5, seed + 3) * 0.02 + hash2(x, y, seed) * 0.018
        + age * 0.08 * Math.max(0, vnoise2(x / pxmm * 0.08, y / pxmm * 0.08, seed + 5) - 0.6));
      let r = base[0] * g, gg = base[1] * g, b = base[2] * g;
      for (let p = 0; p < 4; p++) {
        const c = T.layers[p][i]; if (!c) continue;
        const a = (c / 255) * (1 - age * 0.3);
        r *= 1 - a * (1 - inks[p][0]); gg *= 1 - a * (1 - inks[p][1]); b *= 1 - a * (1 - inks[p][2]);
      }
      const j = ((y - y0) * w + (x - x0)) * 4;
      img[j] = r; img[j + 1] = gg; img[j + 2] = b; img[j + 3] = 255;
    }
    return { x: x0, y: y0, w, h, data: img };
  }

  // ---------------------------------------------------------------- render
  const DEFAULTS = {
    machine: 'c1520', powerOn: false, paper: 'roll', ppi: 300,
    lineWidth: 0.25, flow: 0.85, inkVariation: 0.5, skip: 0.15, blob: 0.5, penWear: 0.15,
    stairs: 1, wobble: 0.6, backlash: 0.6, slip: 0.5, penOffset: 0.6,
    roughness: 1, age: 0, paperShade: 1, seed: 1982, marginTop: 8, marginBottom: 12,
  };

  function totalTime(path) { return path.reduce((s, p) => s + p.t, 0); }

  /**
   * job: { kind: 'text'|'program', source, machine, powerOn }
   * hooks: { progress(msg), animate: { speed }, signal: {cancelled}, onPen(state) }
   * Returns { W, H, ppi, data, log, seconds } (data only when there is no canvas).
   */
  async function render(job, opt, canvas, hooks = {}) {
    const o = Object.assign({}, DEFAULTS, opt);
    const mach = MACHINES[o.machine] || MACHINES.c1520;
    o.plotW = mach.plotW; o.paperMm = mach.paperMm;
    const { events, log } = plot(Object.assign({}, job, { machine: o.machine, powerOn: o.powerOn }));
    const path = mechanics(events, o);
    const T = makeTarget(o, bounds(path));
    const ps = penStates(o);
    const seconds = totalTime(path);
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas) { canvas.width = T.W; canvas.height = T.H; }
    const put = rect => { const c = composite(T, o, rect); ctx.putImageData(new ImageData(c.data, c.w, c.h), c.x, c.y); };
    const info = { W: T.W, H: T.H, ppi: T.ppi, log, seconds, lenMm: T.lenMm, moves: events.length, top: T.top };
    const toPx = p => [p[0] * T.pxmm, (T.top - p[1]) * T.pxmm];

    if (ctx && hooks.animate) {
      put();
      let i = 0, k = 1, sim = 0, elStart = 0, last = performance.now(), pen = 0;
      const speed = hooks.animate.speed || 1;
      await new Promise(resolve => {
        const frame = now => {
          if (hooks.signal && hooks.signal.cancelled) return resolve();
          sim += Math.min(0.25, (now - last) / 1000) * speed; last = now;
          const dirty = [Infinity, Infinity, -Infinity, -Infinity];
          let pos = null, budget = 0;
          while (i < path.length && budget < 200000) {
            const el = path[i];
            if (el.op === 'pen') { pen = el.pen; elStart += el.t; i++; k = 1; continue; }
            const frac = el.t > 0 ? Math.min(1, (sim - elStart) / el.t) : 1;
            const upto = Math.floor(frac * (el.pts.length - 1));
            if (el.down) { if (k === 1 || upto >= k) rasterMove(T, el, o, ps, k === 1 ? 0 : k, upto, dirty); budget += upto - k + 1; }
            k = Math.max(k, upto + 1);
            const fp = frac * (el.pts.length - 1), a = Math.floor(fp), b = Math.min(el.pts.length - 1, a + 1);
            const pa = el.pts[a], pb = el.pts[b], f = fp - a;
            pos = { x: pa[0] + (pb[0] - pa[0]) * f, y: pa[1] + (pb[1] - pa[1]) * f, down: el.down, pen: el.pen };
            if (frac < 1) break;
            elStart += el.t; i++; k = 1;
          }
          if (dirty[0] <= dirty[2]) put(dirty);
          if (hooks.onPen && pos) { const [px, py] = toPx([pos.x, pos.y]); hooks.onPen({ x: px, y: py, down: pos.down, pen: pos.pen, pxmm: T.pxmm, done: false }); }
          if (hooks.progress) hooks.progress(`Plotting… ${fmtTime(Math.min(sim, seconds))} of ${fmtTime(seconds)}`);
          if (i >= path.length) { if (hooks.onPen) hooks.onPen({ done: true }); return resolve(); }
          tick(frame);
        };
        tick(frame);
      });
    } else {
      const dirty = [Infinity, Infinity, -Infinity, -Infinity];
      for (const el of path) if (el.op === 'mv' && el.down) rasterMove(T, el, o, ps, 0, el.pts.length - 1, dirty);
      if (ctx) put();
      else info.data = composite(T, o).data;
    }
    return info;
  }
  // animation frames stop when the page isn't shown; race each one against a timer so a plot keeps going
  const tick = cb => { let done = false; const f = () => { if (!done) { done = true; cb(performance.now()); } }; requestAnimationFrame(f); setTimeout(f, 100); };
  function fmtTime(s) { const m = Math.floor(s / 60), r = Math.round(s % 60); return m ? `${m}:${String(r).padStart(2, '0')}` : `${r} s`; }

  const api = { render, plot, mechanics, runBasic, Plotter, MACHINES, PENS, PAPERS, DEFAULTS, STEP_MM, PAPER_MM, fmtTime };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AlpsPlot = api;
})(typeof self !== 'undefined' ? self : this);
