/* AlpsPlot image tracer: reduces a picture to a pen drawing in the plotter's four colours, the way
 * plotter owners did it by hand — each area is matched to the nearest pen (or left as bare paper),
 * shaded with hatching that gets closer and then crosses as the area gets darker, and outlined.
 * Output is plot commands in the 1020/CGP letter language (C, M, D), which every machine here accepts.
 * Works in browsers and in Node; input is any { width, height, data } RGBA buffer. */
(function (root) {
  'use strict';

  const DEFAULTS = {
    width: 440,          // drawing width in plotter steps (0.2 mm); clamped to the machine's plot width
    cell: 2,             // analysis grid, in steps per cell (smaller = more detail)
    pens: [true, true, true, true],   // black, blue, green, red
    levels: 3,           // shades per pen: 1 = single hatch only … 3 = single, double, crossed
    spacing: 6,          // hatch spacing for the lightest shade, in steps
    outline: 'own',      // 'own' (each area in its pen), 'black', or 'none'
    fill: true,          // hatch the areas
    smooth: 2,           // passes of a majority filter that cleans up speckle
    colorWeight: 1,      // how readily a muted colour gets a coloured pen rather than black
    paperBias: 8,        // lightness units; higher leaves more pale areas as bare paper
    brightness: 0, contrast: 1, saturation: 1.3,
    minRun: 2,           // shortest hatch stroke worth drawing, in steps
    mode: 'areas',       // 'areas' (hatched and outlined) or 'lines' (follow the middle of each line)
    // line-art mode
    threshold: 30,       // how dark or colourful a cell must be to count as ink (lightness units)
    solid: 6,            // strokes wider than this many steps are filled solid instead of traced; 0 = never
    prune: 3,            // side branches shorter than this many steps are dropped
    speck: 3,            // ink specks smaller than this many cells are dropped
  };
  // Ink and paper colours as the renderer draws them (sRGB)
  const INKS = [[52, 47, 46], [50, 56, 160], [30, 104, 76], [218, 44, 76]];
  const PAPER = [248, 245, 236];
  const ANGLES = [45, 135, 0, 90];   // each pen hatches in its own direction so overlaps don't moiré

  // ---- colour
  const s2l = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  function lab(rgb) {
    const [r, g, b] = rgb.map(s2l);
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }

  // Area-average the image onto the analysis grid, with tone adjustments.
  function resample(img, gw, gh, o) {
    const { width: W, height: H, data } = img;
    const out = new Float32Array(gw * gh * 3), px = [], darkest = o.mode === 'lines';
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor(gx * W / gw), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * W / gw));
      const y0 = Math.floor(gy * H / gh), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * H / gh));
      let r = 0, g = 0, b = 0, n = 0;
      px.length = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4, a = data[i + 3] / 255;
        // transparent pixels read as paper
        const pr = data[i] * a + PAPER[0] * (1 - a), pg = data[i + 1] * a + PAPER[1] * (1 - a), pb = data[i + 2] * a + PAPER[2] * (1 - a);
        if (darkest) px.push([pr + pg + pb, pr, pg, pb]);
        else { r += pr; g += pg; b += pb; n++; }
      }
      if (darkest) {
        // line art: average only the darkest quarter, so a hairline much thinner than a cell survives
        px.sort((p, q) => p[0] - q[0]);
        // (only when a cell spans many pixels; at about a pixel per cell nothing is lost by averaging)
        const k = px.length < 9 ? px.length : Math.ceil(px.length / 4);
        for (let m = 0; m < k; m++) { r += px[m][1]; g += px[m][2]; b += px[m][3]; }
        n = k;
      }
      r /= n; g /= n; b /= n;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const adj = v => Math.max(0, Math.min(255, ((l + (v - l) * o.saturation) - 128) * o.contrast + 128 + o.brightness * 255));
      const j = (gy * gw + gx) * 3; out[j] = adj(r); out[j + 1] = adj(g); out[j + 2] = adj(b);
    }
    return out;
  }

  /* Label every cell: 0 = paper, otherwise pen*8 + level (level 1..levels). Candidates are the paper and
   * each enabled pen at each hatch density, as the eye would see the mix of ink and paper. */
  /* Label every cell: 0 = paper, otherwise pen*8 + level (level 1..levels). Two stages, as a person
   * would do it: the hue picks the pen (greys and very dark colours go to black), then the lightness
   * picks how dense the hatching is, against what that pen's hatching really looks like on paper. */
  function classify(rgb, gw, gh, o) {
    const L = Math.max(1, Math.min(3, o.levels));
    // how much of the paper the hatching really covers: a 0.25 mm line every `spacing` steps,
    // then twice as many lines, then crossed
    const lw = 1.25, c1 = Math.min(1, lw / o.spacing), c2 = Math.min(1, 2 * lw / o.spacing);
    const cover = L === 1 ? [c1] : L === 2 ? [c1, 1 - (1 - c1) ** 2] : [c1, c2, 1 - (1 - c2) ** 2];
    const paperL = lab(PAPER)[0];
    // lightness of each pen's hatching at each density (ink and paper mixed as the eye sees them)
    const tones = INKS.map(ink => cover.map(a => lab(PAPER.map((c, i) => 255 * Math.pow((Math.pow(c / 255, 2.2) * (1 - a) + Math.pow(c / 255 * ink[i] / 255, 2.2) * a), 1 / 2.2)))[0]));
    const hues = INKS.map(ink => { const [, A, B] = lab(ink); return Math.atan2(B, A); });
    const colourPens = [1, 2, 3].filter(p => o.pens[p]);
    const black = o.pens[0];
    const grey = 22 / Math.max(0.1, o.colorWeight);
    const labels = new Uint8Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) {
      const [Lp, A, B] = lab([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
      const C = Math.hypot(A, B), h = Math.atan2(B, A);
      let pen = -1;
      if (black && (C < grey || Lp < 22 || !colourPens.length)) pen = 0;
      else {
        let bd = Infinity;
        for (const p of colourPens) { let d = Math.abs(h - hues[p]); if (d > Math.PI) d = 2 * Math.PI - d; if (d < bd) { bd = d; pen = p; } }
        if (pen < 0) pen = 0;
      }
      if (!o.pens[pen]) { labels[i] = 0; continue; }
      // nearest tone; the paper wins near-ties so pale areas stay clean
      let best = 0, bd = Math.abs(Lp - paperL) - o.paperBias;
      tones[pen].forEach((t, k) => { const d = Math.abs(Lp - t); if (d < bd) { bd = d; best = pen * 8 + k + 1; } });
      // past the darkest hatching, stay at the darkest
      if (Lp < tones[pen][tones[pen].length - 1]) best = pen * 8 + tones[pen].length;
      labels[i] = best;
    }
    return labels;
  }

  // Pen for a colour: the nearest hue, or black for greys and very dark colours. -1 if that pen is off.
  function penPicker(o) {
    const hues = INKS.map(ink => { const [, A, B] = lab(ink); return Math.atan2(B, A); });
    const colourPens = [1, 2, 3].filter(p => o.pens[p]);
    const grey = 22 / Math.max(0.1, o.colorWeight);
    return (Lp, A, B) => {
      const C = Math.hypot(A, B), h = Math.atan2(B, A);
      if (o.pens[0] && (C < grey || Lp < 22 || !colourPens.length)) return 0;
      let pen = -1, bd = Infinity;
      for (const p of colourPens) { let d = Math.abs(h - hues[p]); if (d > Math.PI) d = 2 * Math.PI - d; if (d < bd) { bd = d; pen = p; } }
      return pen;
    };
  }

  /* Line art: label each cell with pen+1 where there is ink, 0 for paper. Ink is anything darker or
   * more colourful than the paper by `threshold`, so pale anti-aliased edges and thin grey lines count. */
  function inkLabels(rgb, gw, gh, o) {
    const pick = penPicker(o), paperL = lab(PAPER)[0], labels = new Uint8Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) {
      const [Lp, A, B] = lab([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
      if (Math.max(paperL - Lp, Math.hypot(A, B) * 0.6) < o.threshold) continue;
      const pen = pick(Lp, A, B);
      if (pen >= 0) labels[i] = pen + 1;
    }
    return labels;
  }

  // Drop 8-connected components of a mask smaller than n cells.
  function despeckle(mask, gw, gh, n) {
    if (n <= 1) return mask;
    const seen = new Uint8Array(mask.length), stack = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || seen[i]) continue;
      const comp = []; stack.push(i); seen[i] = 1;
      while (stack.length) {
        const j = stack.pop(); comp.push(j); const x = j % gw, y = (j / gw) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy, k = yy * gw + xx;
          if (xx >= 0 && yy >= 0 && xx < gw && yy < gh && mask[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
        }
      }
      if (comp.length < n) for (const j of comp) mask[j] = 0;
    }
    return mask;
  }

  // Chessboard distance from each ink cell to the nearest paper cell.
  function distance(mask, gw, gh) {
    const d = new Float32Array(mask.length), BIG = 1e6;
    for (let i = 0; i < mask.length; i++) d[i] = mask[i] ? BIG : 0;
    const g = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : d[y * gw + x]);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; if (d[i]) d[i] = Math.min(d[i], g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1, g(x + 1, y - 1) + 1); }
    for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) { const i = y * gw + x; if (d[i]) d[i] = Math.min(d[i], g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1, g(x - 1, y + 1) + 1); }
    return d;
  }

  // Zhang–Suen thinning: peels a mask down to one-cell-wide centrelines.
  function thin(mask, gw, gh) {
    const m = Uint8Array.from(mask), at = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : m[y * gw + x]);
    let changed = true; const del = [];
    while (changed) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
          if (!m[y * gw + x]) continue;
          const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
          const b = p.reduce((s, v) => s + v, 0); if (b < 2 || b > 6) continue;
          let a = 0; for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) & 7]) a++;
          if (a !== 1) continue;
          if (pass === 0 ? (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6]) : (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6])) continue;
          del.push(y * gw + x);
        }
        for (const i of del) m[i] = 0;
        if (del.length) changed = true;
      }
    }
    // Zhang–Suen leaves the corner cell of every stair step; those read as junctions, so remove a cell
    // whose two arms meet at a right angle with nothing on the far side (its arms still touch diagonally)
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      if (!m[y * gw + x]) continue;
      const n = at(x, y - 1), e = at(x + 1, y), s = at(x, y + 1), w = at(x - 1, y);
      if ((n && e && !s && !w && !at(x - 1, y + 1)) || (e && s && !n && !w && !at(x - 1, y - 1)) ||
          (s && w && !n && !e && !at(x + 1, y - 1)) || (w && n && !s && !e && !at(x + 1, y + 1))) m[y * gw + x] = 0;
    }
    return m;
  }

  /* Walk a one-cell skeleton into polylines (cell coordinates): from every end and junction along the
   * chain of ordinary cells to the next end or junction, then round any closed loops left over.
   * Side branches shorter than `prune` cells that end in nothing are dropped. */
  function skeletonPaths(sk, gw, gh, prune) {
    const N = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];   // 4-neighbours first
    const on = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && sk[y * gw + x];
    const nb = i => { const x = i % gw, y = (i / gw) | 0, r = []; for (const [dx, dy] of N) if (on(x + dx, y + dy)) r.push((y + dy) * gw + x + dx); return r; };
    const deg = new Uint8Array(sk.length);
    for (let i = 0; i < sk.length; i++) if (sk[i]) deg[i] = nb(i).length;
    const node = i => deg[i] !== 2;
    const visited = new Uint8Array(sk.length), edges = new Set(), paths = [];
    const walk = (start, first) => {
      const path = [start, first]; let prev = start, cur = first;
      while (!node(cur)) {
        visited[cur] = 1;
        const next = nb(cur).find(j => j !== prev && (node(j) ? !(j === start && path.length < 3) : !visited[j]));
        if (next === undefined) break;
        path.push(next); prev = cur; cur = next;
      }
      return path;
    };
    for (let i = 0; i < sk.length; i++) {
      if (!sk[i] || !node(i)) continue;
      if (deg[i] === 0) { paths.push({ p: [i], ends: 2 }); continue; }   // a dot
      for (const j of nb(i)) {
        if (!node(j) && visited[j]) continue;
        if (node(j)) { const k = Math.min(i, j) + ',' + Math.max(i, j); if (edges.has(k)) continue; edges.add(k); }
        const p = walk(i, j);
        const a = p[0], b = p[p.length - 1];
        paths.push({ p, ends: (deg[a] === 1) + (deg[b] === 1) });
      }
    }
    // closed loops with no ends or junctions
    for (let i = 0; i < sk.length; i++) {
      if (!sk[i] || visited[i] || node(i)) continue;
      visited[i] = 1;
      const p = walk(i, nb(i)[0]); p.push(i);
      paths.push({ p, ends: 0 });
    }
    // drop short spurs (one free end on a junction); keep short isolated strokes
    const len = p => { let s = 0; for (let k = 1; k < p.length; k++) s += Math.hypot(p[k] % gw - p[k - 1] % gw, ((p[k] / gw) | 0) - ((p[k - 1] / gw) | 0)); return s; };
    return paths.filter(({ p, ends }) => !(ends === 1 && len(p) < prune)).map(({ p }) => p.map(i => [i % gw, (i / gw) | 0]));
  }

  /* Join strokes that meet end to end at a junction and carry on in nearly the same direction, so
   * a line crossing another is drawn in one go rather than as two strokes. */
  function joinPaths(lines) {
    const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    let merged = true;
    while (merged) {
      merged = false;
      const ends = new Map();
      lines.forEach((l, i) => { for (const e of [0, 1]) { const p = e ? l[l.length - 1] : l[0]; const k = p[0] + ',' + p[1]; if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); } });
      for (const list of ends.values()) {
        if (list.length < 2) continue;
        let best = null, bs = 0.5;
        for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
          const [i, ei] = list[a], [j, ej] = list[b]; if (i === j) continue;
          const li = lines[i], lj = lines[j];
          const pi = ei ? li[Math.max(0, li.length - 4)] : li[Math.min(li.length - 1, 3)], qi = ei ? li[li.length - 1] : li[0];
          const pj = ej ? lj[Math.max(0, lj.length - 4)] : lj[Math.min(lj.length - 1, 3)];
          const d1 = dir(pi, qi), d2 = dir(qi, pj), s = d1[0] * d2[0] + d1[1] * d2[1];   // straight on = 1
          if (s > bs) { bs = s; best = [i, ei, j, ej]; }
        }
        if (!best) continue;
        const [i, ei, j, ej] = best;
        const a = ei ? lines[i] : lines[i].slice().reverse(), b = ej ? lines[j].slice().reverse() : lines[j];
        lines[i] = a.concat(b.slice(1)); lines.splice(j, 1); merged = true; break;
      }
    }
    return lines;
  }

  function traceLines(img, o, plotW, Wst, cell, gw, gh) {
    const labels = inkLabels(resample(img, gw, gh, o), gw, gh, o);
    const x0 = Math.round((plotW - gw * cell) / 2), y0 = -4;
    const P = ([x, y]) => `${Math.round(x0 + x)},${Math.round(y0 - y)}`;
    const out = [`# Traced line art: ${gw}×${gh} cells of ${cell * 0.2} mm, ${(gw * cell * 0.2).toFixed(0)} × ${(gh * cell * 0.2).toFixed(0)} mm`];
    let pos = [0, 0], strokes = 0, pathSteps = 0;
    for (let p = 0; p < 4; p++) {
      if (!o.pens[p]) continue;
      const mask = new Uint8Array(gw * gh);
      for (let i = 0; i < mask.length; i++) mask[i] = labels[i] === p + 1 ? 1 : 0;
      despeckle(mask, gw, gh, o.speck);
      if (!mask.some(v => v)) continue;
      // wide strokes and blobs: fill them solid and outline them, and trace only what's left
      const lines = [], fills = [];
      let thinMask = mask;
      if (o.solid > 0) {
        const d = distance(mask, gw, gh), r = (o.solid / cell + 1) / 2;   // a stroke d cells from its edge is about 2d-1 cells wide
        const core = new Uint8Array(mask.length); let any = false;
        for (let i = 0; i < mask.length; i++) if (d[i] > r) { core[i] = 1; any = true; }
        if (any) {
          // grow the core back out to the blob's edge
          const reach = distance(core.map(v => 1 - v), gw, gh);
          const blob = new Uint8Array(mask.length);
          for (let i = 0; i < mask.length; i++) if (mask[i] && reach[i] <= Math.ceil(r) + 1) blob[i] = 1;
          thinMask = mask.map((v, i) => (v && !blob[i] ? 1 : 0));
          despeckle(thinMask, gw, gh, o.speck);
          for (const s of hatch(blob, gw, gh, cell, ANGLES[p], 1.5, 0, 1)) fills.push([[s[0], s[1]], [s[2], s[3]]]);
          lines.push(...contours(blob, gw, gh, cell, 0.6));
        }
      }
      const sk = thin(thinMask, gw, gh);
      for (const l of joinPaths(skeletonPaths(sk, gw, gh, o.prune / cell))) {
        const pts = l.map(([x, y]) => [(x + 0.5) * cell, (y + 0.5) * cell]);
        lines.push(simplifyPath(pts, 0.7 * cell));
      }
      out.push('C' + p);
      for (const l of fills) { out.push('M' + P(l[0])); out.push('D' + P(l[1])); strokes++; pathSteps += pathLen(l); pos = l[1]; }
      for (const l of order(lines, pos)) {
        out.push('M' + P(l[0]));
        if (l.length === 1) out.push('D' + P(l[0]));   // a dot
        for (let i = 1; i < l.length; i += 8) out.push('D' + l.slice(i, i + 8).map(P).join(';'));
        strokes++; pathSteps += pathLen(l); pos = l[l.length - 1];
      }
    }
    out.push('C0');
    out.push('M0,' + Math.round(y0 - gh * cell - 20));
    return { commands: out.join('\n'), labels: labels.map(v => (v ? (v - 1) * 8 + 3 : 0)), gw, gh, cell, stats: { strokes, mm: Math.round(pathSteps * 0.2) } };
  }

  // Majority filter: each cell takes the most common label among its 3×3 neighbours.
  function smooth(labels, gw, gh, passes) {
    let a = labels;
    for (let p = 0; p < passes; p++) {
      const b = new Uint8Array(a.length), count = new Map();
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        count.clear();
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          const v = a[yy * gw + xx]; count.set(v, (count.get(v) || 0) + (dx === 0 && dy === 0 ? 1.5 : 1));
        }
        let best = a[y * gw + x], bn = -1;
        for (const [v, n] of count) if (n > bn) { bn = n; best = v; }
        b[y * gw + x] = best;
      }
      a = b;
    }
    return a;
  }

  /* Hatch lines across a mask at an angle, spacing in steps. Returns segments [x0,y0,x1,y1] in steps
   * (y down), ordered back and forth so the pen doesn't fly back for every line. */
  function hatch(mask, gw, gh, cell, angleDeg, spacing, offset, minRun) {
    const a = angleDeg * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
    const Wst = gw * cell, Hst = gh * cell;
    const corners = [[0, 0], [Wst, 0], [0, Hst], [Wst, Hst]];
    const proj = corners.map(([x, y]) => x * nx + y * ny), along = corners.map(([x, y]) => x * dx + y * dy);
    const pmin = Math.min(...proj), pmax = Math.max(...proj), tmin = Math.min(...along), tmax = Math.max(...along);
    const inside = (x, y) => { const gx = Math.floor(x / cell), gy = Math.floor(y / cell); return gx >= 0 && gy >= 0 && gx < gw && gy < gh && mask[gy * gw + gx]; };
    const segs = []; let flip = false;
    const step = Math.min(0.5, cell / 2);
    for (let p = Math.ceil((pmin - offset) / spacing) * spacing + offset; p <= pmax; p += spacing) {
      const runs = []; let start = null, last = null;
      for (let t = tmin; t <= tmax + step; t += step) {
        const x = p * nx + t * dx, y = p * ny + t * dy, on = t <= tmax && inside(x, y);
        if (on && start === null) start = [x, y];
        if (on) last = [x, y];
        if (!on && start !== null) { if (Math.hypot(last[0] - start[0], last[1] - start[1]) >= minRun) runs.push([start[0], start[1], last[0], last[1]]); start = null; }
      }
      if (!runs.length) continue;
      if (flip) { runs.reverse(); runs.forEach(r => { [r[0], r[1], r[2], r[3]] = [r[2], r[3], r[0], r[1]]; }); }
      flip = !flip;
      segs.push(...runs);
    }
    return segs;
  }

  /* Outlines of a binary mask by marching squares, joined into polylines (in steps, y down) and
   * simplified, so the plotter draws long strokes rather than a stair of cell edges. */
  function contours(mask, gw, gh, cell, tol) {
    const at = (x, y) => (x >= 0 && y >= 0 && x < gw && y < gh ? mask[y * gw + x] : 0);
    const segs = [];
    // corners are cell centres; edge midpoints sit between them
    for (let y = -1; y < gh; y++) for (let x = -1; x < gw; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const code = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = [x + 0.5, y], R = [x + 1, y + 0.5], B = [x + 0.5, y + 1], L = [x, y + 0.5];
      const add = (p, q) => segs.push([p, q]);
      switch (code) {
        case 1: case 14: add(L, B); break;
        case 2: case 13: add(B, R); break;
        case 3: case 12: add(L, R); break;
        case 4: case 11: add(T, R); break;
        case 5: add(L, T); add(B, R); break;
        case 6: case 9: add(T, B); break;
        case 7: case 8: add(L, T); break;
        case 10: add(T, R); add(L, B); break;
      }
    }
    // join segments end to end
    const key = p => p[0] * 2 + ',' + p[1] * 2;
    const ends = new Map();
    segs.forEach((s, i) => { for (const p of s) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
    const used = new Uint8Array(segs.length), lines = [];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const line = [segs[i][0], segs[i][1]];
      for (const dir of [1, 0]) {
        for (;;) {
          const tip = dir ? line[line.length - 1] : line[0];
          const nxt = (ends.get(key(tip)) || []).find(j => !used[j]);
          if (nxt === undefined) break;
          used[nxt] = 1;
          const s = segs[nxt], other = key(s[0]) === key(tip) ? s[1] : s[0];
          dir ? line.push(other) : line.unshift(other);
        }
      }
      // cell grid → steps: cell centres sit at (i + 0.5) * cell
      const pts = line.map(([x, y]) => [(x + 0.5) * cell, (y + 0.5) * cell]);
      const simp = simplifyPath(pts, tol * cell);
      if (simp.length >= 2 && pathLen(simp) >= cell * 2) lines.push(simp);
    }
    return lines;
  }
  // Simplify a polyline; a closed loop is split at the point farthest from its start and each half
  // simplified, since both ends being the same point would collapse it.
  function simplifyPath(pts, tol) {
    const last = pts.length - 1;
    if (last > 2 && pts[0][0] === pts[last][0] && pts[0][1] === pts[last][1]) {
      let far = 1, fd = -1;
      for (let k = 1; k < last; k++) { const d = Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]); if (d > fd) { fd = d; far = k; } }
      return simplify(pts.slice(0, far + 1), tol).concat(simplify(pts.slice(far), tol).slice(1));
    }
    return simplify(pts, tol);
  }
  const pathLen = p => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let md = 0, mi = -1;
      const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay) || 1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  // Greedy nearest-neighbour order for polylines, so the pen travels less between them.
  function order(lines, start) {
    const out = [], left = lines.slice(); let cur = start;
    while (left.length) {
      let bi = 0, bd = Infinity, rev = false;
      for (let i = 0; i < left.length; i++) {
        const l = left[i], d0 = Math.hypot(l[0][0] - cur[0], l[0][1] - cur[1]), d1 = Math.hypot(l[l.length - 1][0] - cur[0], l[l.length - 1][1] - cur[1]);
        if (d0 < bd) { bd = d0; bi = i; rev = false; }
        if (d1 < bd) { bd = d1; bi = i; rev = true; }
      }
      const l = left.splice(bi, 1)[0]; if (rev) l.reverse();
      out.push(l); cur = l[l.length - 1];
    }
    return out;
  }

  /**
   * Trace an image. img: { width, height, data } RGBA. opt: see DEFAULTS, plus plotW (machine width).
   * Returns { commands, labels, gw, gh, stats } — commands are plot-command lines.
   */
  function trace(img, opt = {}) {
    const o = Object.assign({}, DEFAULTS, opt);
    const plotW = o.plotW || 480;
    const Wst = Math.max(20, Math.min(plotW, Math.round(o.width)));
    const cell = Math.max(1, o.cell);
    const gw = Math.max(4, Math.round(Wst / cell)), gh = Math.max(4, Math.round(gw * img.height / img.width));
    if (o.mode === 'lines') return traceLines(img, o, plotW, Wst, cell, gw, gh);
    let labels = classify(resample(img, gw, gh, o), gw, gh, o);
    labels = smooth(labels, gw, gh, o.smooth);
    const x0 = Math.round((plotW - gw * cell) / 2), y0 = -4;
    const P = ([x, y]) => `${Math.round(x0 + x)},${Math.round(y0 - y)}`;
    const out = [`# Traced from an image: ${gw}×${gh} cells of ${cell * 0.2} mm, ${(gw * cell * 0.2).toFixed(0)} × ${(gh * cell * 0.2).toFixed(0)} mm`];
    let pos = [0, 0], strokes = 0, pathSteps = 0;
    const emitLines = lines => {
      for (const l of order(lines, pos)) {
        out.push('M' + P(l[0]));
        // several points per D line keeps the listing readable
        for (let i = 1; i < l.length; i += 8) out.push('D' + l.slice(i, i + 8).map(P).join(';'));
        strokes++; pathSteps += pathLen(l); pos = l[l.length - 1];
      }
    };
    const L = Math.max(1, Math.min(3, o.levels));
    const outlinesFor = p => {
      const mask = new Uint8Array(gw * gh);
      for (let i = 0; i < mask.length; i++) mask[i] = labels[i] && (labels[i] >> 3) === p ? 1 : 0;
      return contours(mask, gw, gh, cell, 0.6);
    };
    const blackOutlines = [];
    // drum order from black: black, blue, green, red — one trip round the drum
    for (let p = 0; p < 4; p++) {
      if (!o.pens[p]) continue;
      const lines = [];
      if (o.fill) {
        const sp = Math.max(1, o.spacing);
        for (let lev = 1; lev <= L; lev++) {
          const mask = new Uint8Array(gw * gh);
          for (let i = 0; i < mask.length; i++) mask[i] = labels[i] && (labels[i] >> 3) === p && (labels[i] & 7) >= lev ? 1 : 0;
          if (!mask.some(v => v)) continue;
          // shade 1: lines at the pen's angle; 2: the same angle, in between; 3: crossed
          const segs = lev === 1 ? hatch(mask, gw, gh, cell, ANGLES[p], sp, 0, o.minRun)
            : lev === 2 && L === 3 ? hatch(mask, gw, gh, cell, ANGLES[p], sp, sp / 2, o.minRun)
              : hatch(mask, gw, gh, cell, ANGLES[p] + 90, lev === 3 ? sp / 2 : sp, 0, o.minRun);
          // keep each hatch segment in sweep order (already boustrophedon)
          for (const s of segs) lines.push([[s[0], s[1]], [s[2], s[3]]]);
        }
      }
      const hatchLines = lines.slice();
      let outl = [];
      if (o.outline === 'own') outl = outlinesFor(p);
      else if (o.outline === 'black') blackOutlines.push(...outlinesFor(p));
      if (!hatchLines.length && !outl.length && !(p === 0 && o.outline === 'black')) continue;
      out.push('C' + p);
      // hatching in sweep order (fast), then outlines on top
      for (const l of hatchLines) { out.push('M' + P(l[0])); out.push('D' + P(l[1])); strokes++; pathSteps += pathLen(l); pos = l[1]; }
      if (outl.length) emitLines(outl);
    }
    if (blackOutlines.length) { out.push('C0'); emitLines(blackOutlines); }
    out.push('C0');
    out.push('M0,' + Math.round(y0 - gh * cell - 20));
    return { commands: out.join('\n'), labels, gw, gh, cell, stats: { strokes, mm: Math.round(pathSteps * 0.2) } };
  }

  const api = { trace, DEFAULTS, INKS, PAPER, contours, hatch, thin, skeletonPaths };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AlpsImage = api;
})(typeof self !== 'undefined' ? self : this);
