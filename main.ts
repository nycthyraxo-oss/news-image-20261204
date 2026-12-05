// news-image-20261204 — "Friday 4 December 2026"
// A program that draws one editorial newspaper front page summing up
// Friday 4 December 2026 in 40 sourced stories (15 illustrated cards,
// a numbers bar, a world map with pins 1-15, 25 briefs, a date-check
// footer). Node 22, standard library only: no network, no clock, no
// randomness, no external fonts or images. Writes /output/entry.png
// (or $MAKEFUN_OUTPUT_DIR/entry.png), 1024x1024 PNG, deterministic.
//
// Layout follows the winning broadsheet structure: black masthead,
// red ticker, seven-box numbers strip, three lead cards, twelve small
// cards, map + briefs, date-check footer, tag legend.

import { deflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 1024;
const H = 1024;

// ---- palette ----
const PAPER = [250, 248, 245];
const CARD = [255, 255, 255];
const INK = [17, 24, 39];
const NAVY = [15, 30, 54];
const NAVY2 = [23, 42, 74];
const RED = [200, 30, 46];
const RED_DK = [185, 28, 28];
const GOLD = [217, 164, 65];
const GOLD_DK = [180, 83, 9];
const BLUE = [29, 78, 216];
const GREEN = [21, 128, 61];
const GRAY = [107, 114, 128];
const GRAY_LT = [75, 85, 99];
const RULE = [214, 209, 196];
const MAP_TAN = [216, 201, 163];
const MAP_BG = [243, 239, 230];
const SKY = [232, 163, 76];
const SEA = [46, 110, 142];

// ---- canvas ----
const buf = new Uint8Array(W * H * 3);
function fillAll(c: number[]): void {
  for (let i = 0; i < W * H; i++) {
    buf[i * 3] = c[0]!; buf[i * 3 + 1] = c[1]!; buf[i * 3 + 2] = c[2]!;
  }
}
function setPx(x: number, y: number, c: number[]): void {
  const xi = Math.round(x); const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
  const i = (yi * W + xi) * 3;
  buf[i] = c[0]!; buf[i + 1] = c[1]!; buf[i + 2] = c[2]!;
}
function fillRect(x: number, y: number, w: number, h: number, c: number[]): void {
  const x0 = Math.max(0, Math.floor(x)); const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w)); const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * W + xx) * 3;
      buf[i] = c[0]!; buf[i + 1] = c[1]!; buf[i + 2] = c[2]!;
    }
  }
}
function fillCircle(cx: number, cy: number, r: number, c: number[]): void {
  const x0 = Math.max(0, Math.floor(cx - r)); const y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r)); const y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const dx = xx - cx; const dy = yy - cy;
      if (dx * dx + dy * dy <= r * r) {
        const i = (yy * W + xx) * 3;
        buf[i] = c[0]!; buf[i + 1] = c[1]!; buf[i + 2] = c[2]!;
      }
    }
  }
}
// Thick segment: stamp discs along it (deterministic, no anti-aliasing).
function drawSeg(x1: number, y1: number, x2: number, y2: number, lw: number, c: number[]): void {
  const dx = x2 - x1; const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / 0.4));
  const r = lw / 2;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    fillCircle(x1 + dx * t, y1 + dy * t, r, c);
  }
}
function drawPolyline(pts: Array<[number, number]>, lw: number, c: number[]): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    drawSeg(pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], lw, c);
  }
}
// Even-odd scanline fill for flat shapes (map, scenes).
function fillPolygon(pts: Array<[number, number]>, c: number[]): void {
  let minY = Infinity; let maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const y0 = Math.max(0, Math.floor(minY)); const y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!; const b = pts[(i + 1) % pts.length]!;
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k]!)); const xb = Math.min(W - 1, Math.floor(xs[k + 1]!));
      for (let x = xa; x <= xb; x++) {
        const i = (y * W + x) * 3;
        buf[i] = c[0]!; buf[i + 1] = c[1]!; buf[i + 2] = c[2]!;
      }
    }
  }
}

// ---- PNG encoder (stdlib zlib; filter 0 per row; deterministic) ----
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcIn = new Uint8Array(4 + data.length);
  crcIn.set(out.subarray(4, 8), 0); crcIn.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcIn));
  return out;
}
function encodePNG(): Uint8Array {
  const raw = new Uint8Array(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(buf.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W); dv.setUint32(4, H);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---- stroke font ----
// One hand-built geometric sans on a 6-wide x 7-tall unit grid
// (cap top y=0, baseline y=7, descender y=9). Each glyph is a list of
// polylines, "x,y x,y ...". Fixed advance per glyph, ink never wider
// than its advance, so measure and render can never disagree (the
// filled-outline fonts of the 3 Dec v4/v5 builds collided here: their
// advance was narrower than their ink, so t and f tore free of words).
// Bold adds a second strike offset by 0.55 units AND widens the advance
// by 1 unit, so bold ink still fits its cell.
type Glyph = string[];
const GLYPHS: Record<string, Glyph> = {
  A: ['0,7 3,0 6,7', '1.6,4.2 4.4,4.2'],
  B: ['0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5', '0,3.5 4,3.5 5,4.5 5,6 4,7 0,7'],
  C: ['5,1 4,0 2,0 1,1 0,3 0,5 1,6 2,7 4,7 5,6'],
  D: ['0,7 0,0 4,0 5.5,1 6,2.5 6,4.5 5.5,6 4,7 0,7'],
  E: ['5,0 0,0 0,7 5,7', '0,3.5 4,3.5'],
  F: ['0,7 0,0 5,0', '0,3.5 4,3.5'],
  G: ['5,1 4,0 2,0 1,1 0,3 0,5 1,6 2,7 4,7 5,6 5,4 3,4'],
  H: ['0,0 0,7', '6,0 6,7', '0,3.5 6,3.5'],
  I: ['0,0 6,0', '3,0 3,7', '0,7 6,7'],
  J: ['0,0 6,0', '4,0 4,6 3,7 1,7 0,6'],
  K: ['0,0 0,7', '5.5,0 0,3.5', '1,3 6,7'],
  L: ['0,0 0,7 5,7'],
  M: ['0,7 0,0 3,4 6,0 6,7'],
  N: ['0,7 0,0 6,7 6,0'],
  O: ['2,0 4,0 6,2 6,5 4,7 2,7 0,5 0,2 2,0'],
  P: ['0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5'],
  Q: ['2,0 4,0 6,2 6,5 4,7 2,7 0,5 0,2 2,0', '4,5 6,7'],
  R: ['0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5', '2,3.5 6,7'],
  S: ['5,1 4,0 2,0 1,1 0,2 0,3 1,4 3,4 5,4.5 6,5.5 5,6.5 4,7 2,7 1,6'],
  T: ['0,0 6,0', '3,0 3,7'],
  U: ['0,0 0,6 1,7 5,7 6,6 6,0'],
  V: ['0,0 3,7 6,0'],
  W: ['0,0 1.5,7 3,3 4.5,7 6,0'],
  X: ['0,0 6,7', '6,0 0,7'],
  Y: ['0,0 3,3.5 6,0', '3,3.5 3,7'],
  Z: ['0,0 6,0 0,7 6,7'],
  a: ['6,3 5,2 3,2 2,3 2,6 3,7 5,7 6,6 6,3', '6,2 6,7'],
  b: ['0,0 0,7', '0,5 1,3 2,2 4,2 5,3 5,5 4,7 2,7 0,7'],
  c: ['5,3 4,2 2,2 1,3 1,6 2,7 4,7 5,6'],
  d: ['6,0 6,7', '6,5 5,3 4,2 2,2 1,3 1,6 2,7 4,7 6,7'],
  e: ['1,5 4,5 5,4 5,3 4,2 2,2 1,3 1,5 2,7 4,7 5,6'],
  f: ['3,7 3,1 4,0 5,0', '1,3 5,3'],
  g: ['6,3 5,2 3,2 2,3 2,6 3,7 5,7 6,6 6,3', '6,3 6,8 5,9 3,9 2,8'],
  h: ['0,0 0,7', '0,4 1,2 3,2 4,3 5,4 5,7'],
  i: ['3,2 3,7', '2.5,0.2 3.5,0.2'],
  j: ['3,2 3,8 2,9 1,9 0,8', '2.5,0.2 3.5,0.2'],
  k: ['0,0 0,7', '5,2 0,4.5', '1,4 6,7'],
  l: ['3,0 3,7'],
  m: ['0,7 0,2 1,2 2,3 3,2 3,7', '3,3 4,2 5,2 6,3 6,7'],
  n: ['0,7 0,2 1,2 3,2 4,3 5,4 5,7'],
  o: ['2,2 4,2 5,3 5,6 4,7 2,7 1,6 1,3 2,2'],
  p: ['0,2 0,9', '0,5 1,3 2,2 4,2 5,3 5,5 4,7 2,7 0,7'],
  q: ['6,2 6,9', '6,5 5,3 4,2 2,2 1,3 1,6 2,7 4,7 6,7'],
  r: ['0,7 0,2', '0,4 2,2 4,2 5,3'],
  s: ['5,3 4,2 2,2 1,3 1,4 2,5 4,5 5,6 4,7 2,7 1,6'],
  t: ['3,0 3,7', '1,3 5,3', '3,7 4,7 5,6'],
  u: ['0,2 0,6 1,7 5,7 6,6 6,2'],
  v: ['0,2 3,7 6,2'],
  w: ['0,2 1.5,7 3,3.5 4.5,7 6,2'],
  x: ['0,2 6,7', '6,2 0,7'],
  y: ['0,2 3,7 6,2', '3,7 3,9 2,9 1,8'],
  z: ['0,2 6,2 0,7 6,7'],
  '0': ['2,0 4,0 6,2 6,5 4,7 2,7 0,5 0,2 2,0'],
  '1': ['2,1 3,0 3,7', '1,7 5,7'],
  '2': ['1,1 2,0 4,0 5,1 5,3 4,5 0,7 6,7'],
  '3': ['1,1 2,0 4,0 5,1 5,2.5 4,3.5 2,3.5', '2,3.5 4,3.5 5,4.5 5,6 4,7 2,7 1,6'],
  '4': ['4,0 1,4 5,4', '4,0 4,7'],
  '5': ['5,0 0,0 0,3.5 4,3.5 5,4.5 5,6 4,7 2,7 1,6'],
  '6': ['5,1 4,0 2,0 1,1 0,3 0,6 1,7 3,7 5,6 5,4 4,3 2,3 1,4'],
  '7': ['0,0 6,0 3,7'],
  '8': ['2,0 4,0 5,1 5,2.5 4,3.5 2,3.5 1,2.5 1,1 2,0', '2,3.5 4,3.5 5,4.5 5,6 4,7 2,7 1,6 1,5 2,3.5'],
  '9': ['1,1 2,0 4,0 5,1 5,3 4,4 2,4 1,3 1,1', '5,1 5,7'],
  '.': ['2.6,6.4 3.4,6.4'],
  ',': ['3,6.4 3,7.4 2,8.4'],
  ':': ['2.6,2.4 3.4,2.4', '2.6,6.4 3.4,6.4'],
  ';': ['2.6,2.4 3.4,2.4', '3,6.4 3,7.4 2,8.4'],
  "'": ['3,0 2.6,2'],
  '-': ['1,4 5,4'],
  '–': ['0,4 6,4'],
  '→': ['0,3.5 4.5,3.5', '3,2 5.5,3.5 3,5'],
  '·': ['2.6,3.2 3.4,3.2'],
  '°': ['2,0 4,0 5,1 5,2 4,3 2,3 1,2 1,1 2,0'],
  '%': ['0,0 5,7', '0.5,0.5 1.5,0.5 2,1 2,2 1.5,2.5 0.5,2.5 0,2 0,1 0.5,0.5', '4,4.5 5,4.5 5.5,5 5.5,6 5,6.5 4,6.5 3.5,6 3.5,5 4,4.5'],
  '/': ['5,0 1,7'],
  '(': ['4,0 2,1 1,3 1,5 2,6 4,7'],
  ')': ['2,0 4,1 5,3 5,5 4,6 2,7'],
  '+': ['3,1 3,6', '1,3.5 5,3.5'],
  '=': ['1,2.5 5,2.5', '1,5 5,5'],
  '?': ['2,1 3,0 4,1 4,2 3,3 3,4', '2.6,6.4 3.4,6.4'],
  '!': ['3,0 3,5', '2.6,6.4 3.4,6.4'],
  '"': ['1.5,0 1.5,2', '4,0 4,2'],
  'á': ['6,3 5,2 3,2 2,3 2,6 3,7 5,7 6,6 6,3', '6,2 6,7', '3.5,-1.6 4.5,-0.6'],
  ' ': [],
};
const ADV: Record<string, number> = {
  M: 7, W: 8, m: 7, w: 7, '%': 7,
  i: 4, j: 4, l: 4, t: 4, f: 4,
  '.': 4, ',': 4, ':': 4, ';': 4, "'": 4, '!': 4, '·': 4, '°': 4, '/': 4,
  '(': 4, ')': 4, '"': 5, '-': 5, ' ': 4,
};
function advOf(ch: string, bold: boolean): number {
  const base = ADV[ch] ?? 6;
  return bold ? base + 1 : base;
}
function parseStroke(s: string): Array<[number, number]> {
  return s.split(' ').map((p) => {
    const [a, b] = p.split(',');
    return [parseFloat(a!), parseFloat(b!)] as [number, number];
  });
}
// Horizontal squeeze: real grotesque lowercase averages ~0.5em advance,
// while the unit grid is 6 units wide per 7 units of cap height. Drawing
// glyphs at 0.72x horizontal scale keeps word shapes honest without
// redrawing every glyph, and makes headlines fit their cards.
const XSQ = 0.72;
function drawGlyph(ch: string, x: number, yTop: number, size: number, lw: number, c: number[], bold: boolean): void {
  const strokes = GLYPHS[ch];
  if (!strokes) return;
  const scale = size / 7;
  const scaleX = scale * XSQ;
  const offsets = bold ? [0, 0.55] : [0];
  for (const off of offsets) {
    for (const s of strokes) {
      const pts = parseStroke(s).map(([gx, gy]) => [x + (gx + off) * scaleX, yTop + gy * scale] as [number, number]);
      drawPolyline(pts, lw, c);
    }
  }
}
function textWidth(s: string, size: number, bold = false, spacing = 0): number {
  const scale = (size / 7) * XSQ;
  let w = 0;
  for (const ch of s) w += advOf(ch, bold) * scale + spacing;
  return w - (s.length ? spacing : 0);
}
function drawText(s: string, x: number, yTop: number, size: number, c: number[], opts: { bold?: boolean; align?: 'left' | 'center' | 'right'; spacing?: number } = {}): void {
  const bold = opts.bold ?? false;
  const spacing = opts.spacing ?? 0;
  const scale = (size / 7) * XSQ;
  const lw = size * (bold ? 0.24 : 0.19);
  let sx = x;
  if (opts.align === 'center') sx = x - textWidth(s, size, bold, spacing) / 2;
  if (opts.align === 'right') sx = x - textWidth(s, size, bold, spacing);
  let cx = sx;
  for (const ch of s) {
    drawGlyph(ch, cx, yTop, size, lw, c, bold);
    cx += advOf(ch, bold) * scale + spacing;
  }
}
// Greedy word wrap on exact advances; splits a single over-long word by chars.
function wrapText(s: string, maxW: number, size: number, bold = false): { lines: string[]; overflow: boolean } {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  let overflow = false;
  const fits = (t: string): boolean => textWidth(t, size, bold) <= maxW;
  for (const w of words) {
    const cand = cur ? cur + ' ' + w : w;
    if (fits(cand)) { cur = cand; continue; }
    if (cur) lines.push(cur);
    if (fits(w)) { cur = w; continue; }
    // One word too wide: split by characters.
    overflow = true;
    let part = '';
    for (const ch of w) {
      if (fits(part + ch)) part += ch;
      else { if (part) lines.push(part); part = ch; }
    }
    cur = part;
  }
  if (cur) lines.push(cur);
  return { lines, overflow };
}
// Draw a wrapped block; returns lines used. Logs to stderr when text is
// clipped by maxLines so a bad fit is caught in the run log, never silent.
function drawBlock(s: string, x: number, yTop: number, maxW: number, size: number, c: number[], opts: { bold?: boolean; leading?: number; maxLines?: number } = {}): number {
  const leading = opts.leading ?? Math.round(size * 1.28);
  const maxLines = opts.maxLines ?? 99;
  const { lines, overflow } = wrapText(s, maxW, size, opts.bold ?? false);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines || overflow) {
    console.error(`OVERFLOW text clipped: "${s.slice(0, 60)}..." lines=${lines.length} max=${maxLines} overflowWord=${overflow}`);
  }
  shown.forEach((ln, i) => drawText(ln, x, yTop + i * leading, size, c, { bold: opts.bold }));
  return shown.length;
}
function fitText(s: string, maxW: number, size: number, bold = false): number {
  let sz = size;
  while (sz > 5 && textWidth(s, sz, bold) > maxW) sz -= 0.5;
  return sz;
}

// ---- shared card bits ----
function chip(x: number, y: number, s: string, size: number, bg: number[], fg: number[]): number {
  const pad = 4;
  const w = textWidth(s, size, true) + pad * 2;
  fillRect(x, y, w, size + 6, bg);
  drawText(s, x + pad, y + 3, size, fg, { bold: true });
  return w;
}
function badge(x: number, y: number, n: number, r = 10): void {
  fillCircle(x, y, r, RED);
  fillCircle(x, y, r - 1.5, [220, 40, 55]);
  const s = String(n);
  drawText(s, x, y - 5.5, 11, [255, 255, 255], { bold: true, align: 'center' });
}
const TAG_COLORS: Record<string, number[]> = {
  OFFICIAL: BLUE, CONFIRMED: GREEN, REPORTED: GOLD_DK, CLAIM: RED_DK,
};
function tagChip(xRight: number, y: number, tag: string, size = 8): void {
  const bg = TAG_COLORS[tag] ?? GRAY;
  const w = textWidth(tag, size, true) + 8;
  fillRect(xRight - w, y, w, size + 5, bg);
  drawText(tag, xRight - w + 4, y + 2.5, size, [255, 255, 255], { bold: true });
}

// ---- scenes: flat vector drawings, one per pictured card ----
function sceneF16(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h * 0.62, SKY);
  fillRect(x, y + h * 0.62, w, h * 0.38, SEA);
  fillCircle(x + w * 0.78, y + h * 0.3, 13, [242, 210, 150]);
  // Slim jet silhouette, nose right-down: fuselage line + swept wing + tail fin.
  drawSeg(x + w * 0.4, y + h * 0.42, x + w * 0.74, y + h * 0.54, 4, INK);
  fillPolygon([[x + w * 0.5, y + h * 0.46], [x + w * 0.62, y + h * 0.42], [x + w * 0.56, y + h * 0.64], [x + w * 0.48, y + h * 0.56]], INK);
  fillPolygon([[x + w * 0.42, y + h * 0.44], [x + w * 0.46, y + h * 0.34], [x + w * 0.5, y + h * 0.44]], INK);
  // Uncrewed drone boat on the sea.
  fillRect(x + w * 0.6, y + h * 0.74, w * 0.16, 5, [30, 30, 30]);
  drawSeg(x + w * 0.68, y + h * 0.74, x + w * 0.68, y + h * 0.62, 1.5, [30, 30, 30]);
  drawText('IRAN', x + 4, y + h - 12, 8, [255, 255, 255], { bold: true });
  drawText('OMAN', x + w - 34, y + h - 12, 8, [255, 255, 255], { bold: true });
}
function sceneKyiv(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [22, 35, 61]);
  // Ukrainian flag at half-mast on a pole.
  fillRect(x + w * 0.08, y + 6, 2, h - 14, [200, 200, 200]);
  fillRect(x + w * 0.08 + 2, y + 12, w * 0.2, 7, [0, 91, 187]);
  fillRect(x + w * 0.08 + 2, y + 19, w * 0.2, 7, [255, 213, 0]);
  // Row of candles.
  for (let i = 0; i < 13; i++) {
    const cx = x + w * 0.32 + i * ((w * 0.64) / 13);
    fillRect(cx, y + h * 0.52, 3, h * 0.34, [235, 235, 235]);
    fillCircle(cx + 1.5, y + h * 0.5, 2.2, GOLD);
  }
  drawText('13 candles · 13 lives', x + w * 0.32, y + h * 0.3, 8, [255, 255, 255]);
}
function scenePapua(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [186, 214, 170]);
  fillPolygon([[x, y + h], [x, y + h * 0.55], [x + w * 0.4, y + h * 0.3], [x + w * 0.7, y + h * 0.6], [x + w, y + h * 0.45], [x + w, y + h]], [74, 124, 72]);
  fillPolygon([[x, y + h], [x + w * 0.3, y + h * 0.7], [x + w * 0.6, y + h], [x + w, y + h * 0.8], [x + w, y + h]], [52, 96, 54]);
  for (let i = 0; i < 3; i++) {
    const hx = x + w * (0.14 + i * 0.3);
    fillRect(hx, y + h * 0.62, 16, 9, [240, 230, 210]);
    fillPolygon([[hx - 2, y + h * 0.62], [hx + 8, y + h * 0.5], [hx + 18, y + h * 0.62]], [178, 52, 44]);
  }
  fillCircle(x + w * 0.82, y + h * 0.3, 7, [140, 140, 140]);
  fillCircle(x + w * 0.86, y + h * 0.2, 9, [150, 150, 150]);
  drawText('Jayapura · Paniai', x + 4, y + h - 11, 8, [255, 255, 255], { bold: true });
}
function sceneMarkets(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [18, 24, 44]);
  drawSeg(x + 6, y + h * 0.25, x + w * 0.4, y + h * 0.3, 2, [120, 200, 120]);
  drawSeg(x + w * 0.4, y + h * 0.3, x + w * 0.62, y + h * 0.55, 2.5, RED);
  drawSeg(x + w * 0.62, y + h * 0.55, x + w - 6, y + h * 0.85, 2.5, RED);
  drawText('NASDAQ -2.4%', x + 6, y + h - 14, 9, [255, 200, 200], { bold: true });
}
function sceneJobs(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [238, 240, 244]);
  const base = y + h * 0.55;
  drawSeg(x + 4, base, x + w - 4, base, 1.5, INK);
  const bars: Array<[number, number, number[]]> = [[0.15, 22, BLUE], [0.4, 30, BLUE], [0.65, -10, RED]];
  for (const [fx, bh, c] of bars) {
    const bx = x + w * fx;
    if (bh > 0) fillRect(bx, base - bh, 14, bh, c);
    else fillRect(bx, base, 14, -bh, c);
  }
  drawText('monthly jobs change, Nov in red', x + 4, y + h - 11, 7, GRAY_LT);
}
function sceneRbi(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [232, 228, 218]);
  fillPolygon([[x + w * 0.2, y + h * 0.28], [x + w * 0.5, y + h * 0.12], [x + w * 0.8, y + h * 0.28]], [120, 100, 70]);
  for (let i = 0; i < 3; i++) fillRect(x + w * (0.24 + i * 0.22), y + h * 0.3, 6, h * 0.42, [150, 132, 100]);
  fillRect(x + w * 0.16, y + h * 0.74, w * 0.68, 5, [120, 100, 70]);
  drawSeg(x + w * 0.78, y + h * 0.55, x + w * 0.86, y + h * 0.3, 2.5, RED);
  drawSeg(x + w * 0.86, y + h * 0.3, x + w * 0.8, y + h * 0.32, 2, RED);
  drawSeg(x + w * 0.86, y + h * 0.3, x + w * 0.86, y + h * 0.38, 2, RED);
}
function sceneSarov(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [210, 212, 216]);
  fillRect(x + w * 0.12, y + h * 0.35, w * 0.6, h * 0.5, [120, 124, 130]);
  fillRect(x + w * 0.2, y + h * 0.15, 8, h * 0.25, [100, 104, 110]);
  fillRect(x + w * 0.45, y + h * 0.2, 8, h * 0.2, [100, 104, 110]);
  fillPolygon([[x + w * 0.85, y + h * 0.2], [x + w * 0.92, y + h * 0.45], [x + w * 0.78, y + h * 0.45]], [245, 190, 40]);
  drawText('!', x + w * 0.85, y + h * 0.26, 10, INK, { bold: true, align: 'center' });
  drawText('SAROV', x + 4, y + h - 11, 8, [255, 255, 255], { bold: true });
}
function sceneShiveluch(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [196, 216, 230]);
  fillPolygon([[x + w * 0.2, y + h], [x + w * 0.42, y + h * 0.3], [x + w * 0.58, y + h * 0.3], [x + w * 0.8, y + h]], [96, 88, 84]);
  fillPolygon([[x + w * 0.42, y + h * 0.3], [x + w * 0.58, y + h * 0.3], [x + w * 0.52, y + h * 0.42], [x + w * 0.46, y + h * 0.42]], [240, 240, 240]);
  fillCircle(x + w * 0.5, y + h * 0.16, 8, [150, 150, 150]);
  fillCircle(x + w * 0.46, y + h * 0.08, 6, [160, 160, 160]);
  fillCircle(x + w * 0.55, y + h * 0.07, 5, [165, 165, 165]);
}
function sceneYoon(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [232, 230, 224]);
  drawSeg(x + w * 0.5, y + h * 0.12, x + w * 0.5, y + h * 0.72, 2, INK);
  drawSeg(x + w * 0.2, y + h * 0.2, x + w * 0.8, y + h * 0.2, 2, INK);
  drawSeg(x + w * 0.2, y + h * 0.2, x + w * 0.14, y + h * 0.42, 1.5, INK);
  drawSeg(x + w * 0.2, y + h * 0.2, x + w * 0.26, y + h * 0.42, 1.5, INK);
  drawSeg(x + w * 0.8, y + h * 0.2, x + w * 0.74, y + h * 0.42, 1.5, INK);
  drawSeg(x + w * 0.8, y + h * 0.2, x + w * 0.86, y + h * 0.42, 1.5, INK);
  fillPolygon([[x + w * 0.1, y + h * 0.42], [x + w * 0.3, y + h * 0.42], [x + w * 0.2, y + h * 0.55]], GOLD_DK);
  fillPolygon([[x + w * 0.7, y + h * 0.42], [x + w * 0.9, y + h * 0.42], [x + w * 0.8, y + h * 0.55]], GOLD_DK);
  drawText('30 → 23', x + w * 0.5, y + h * 0.68, 13, RED_DK, { bold: true, align: 'center' });
}
function sceneBolton(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [200, 202, 206]);
  for (let i = 0; i < 7; i++) fillRect(x + 8 + i * 22, y, 7, h, [40, 40, 44]);
  fillRect(x, y + h * 0.3, w, 3, [40, 40, 44]);
  drawText('CLASSIFIED', x + w * 0.5, y + h * 0.62, 10, [255, 255, 255], { bold: true, align: 'center' });
}
function sceneTunisia(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [58, 118, 158]);
  drawSeg(x + 6, y + h * 0.6, x + w * 0.4, y + h * 0.55, 1.5, [200, 220, 235]);
  drawSeg(x + w * 0.55, y + h * 0.68, x + w - 6, y + h * 0.62, 1.5, [200, 220, 235]);
  fillPolygon([[x + w * 0.3, y + h * 0.45], [x + w * 0.7, y + h * 0.45], [x + w * 0.64, y + h * 0.62], [x + w * 0.36, y + h * 0.62]], [30, 34, 40]);
  drawSeg(x + w * 0.5, y + h * 0.45, x + w * 0.5, y + h * 0.2, 1.5, [30, 34, 40]);
  fillPolygon([[x + w * 0.5, y + h * 0.2], [x + w * 0.68, y + h * 0.36], [x + w * 0.5, y + h * 0.36]], [240, 240, 235]);
}
function sceneHavana(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [186, 214, 228]);
  fillPolygon([[x + w * 0.1, y + h], [x + w * 0.1, y + h * 0.72], [x + w * 0.2, y + h * 0.6], [x + w * 0.3, y + h * 0.72], [x + w * 0.3, y + h]], [210, 200, 180]);
  fillCircle(x + w * 0.2, y + h * 0.58, 9, [210, 200, 180]);
  // Slim plane silhouette, nose right: fuselage line + swept wing + tail fin.
  drawSeg(x + w * 0.55, y + h * 0.3, x + w * 0.85, y + h * 0.38, 3, INK);
  fillPolygon([[x + w * 0.62, y + h * 0.33], [x + w * 0.72, y + h * 0.3], [x + w * 0.68, y + h * 0.44], [x + w * 0.62, y + h * 0.4]], INK);
  fillPolygon([[x + w * 0.57, y + h * 0.31], [x + w * 0.6, y + h * 0.24], [x + w * 0.63, y + h * 0.31]], INK);
  for (let i = 0; i < 5; i++) fillRect(x + w * (0.55 + i * 0.07), y + h * (0.5 + i * 0.07), 5, 7, [255, 255, 255]);
}
function sceneAustria(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [226, 232, 238]);
  fillPolygon([[x, y + h], [x + w * 0.3, y + h * 0.62], [x + w * 0.55, y + h], [x + w, y + h * 0.68], [x + w, y + h]], [110, 130, 150]);
  drawText('6 → 9', x + w * 0.5, y + h * 0.08, 16, RED_DK, { bold: true, align: 'center' });
  drawText('MONTHS', x + w * 0.5, y + h * 0.38, 11, INK, { bold: true, align: 'center' });
}
function sceneUzbekistan(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [240, 238, 232]);
  fillRect(x + w * 0.15, y + h * 0.2, w * 0.7, h * 0.16, [0, 102, 179]);
  fillRect(x + w * 0.15, y + h * 0.36, w * 0.7, h * 0.16, [240, 240, 240]);
  fillRect(x + w * 0.15, y + h * 0.52, w * 0.7, h * 0.16, [30, 138, 90]);
  fillCircle(x + w * 0.3, y + h * 0.28, 4, [255, 255, 255]);
  drawText('NEW UZBEKISTAN PARTY', x + w * 0.5, y + h * 0.78, 8, INK, { bold: true, align: 'center' });
}
function sceneSydney(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [250, 196, 90]);
  fillCircle(x + w * 0.5, y + h * 0.38, 14, [255, 120, 30]);
  drawSeg(x + w * 0.15, y + h * 0.7, x + w * 0.35, y + h * 0.62, 1.5, [200, 90, 20]);
  drawSeg(x + w * 0.65, y + h * 0.62, x + w * 0.85, y + h * 0.7, 1.5, [200, 90, 20]);
  drawText('41.7°C', x + w * 0.5, y + h * 0.66, 13, RED_DK, { bold: true, align: 'center' });
}
const SCENES: Record<string, (x: number, y: number, w: number, h: number) => void> = {
  f16: sceneF16, kyiv: sceneKyiv, papua: scenePapua, markets: sceneMarkets,
  jobs: sceneJobs, rbi: sceneRbi, sarov: sceneSarov, shiveluch: sceneShiveluch,
  yoon: sceneYoon, bolton: sceneBolton, tunisia: sceneTunisia, havana: sceneHavana,
  austria: sceneAustria, uzbekistan: sceneUzbekistan, sydney: sceneSydney,
};

// ---- world map: rough equirectangular continents, pins 1-15 ----
type LonLat = [number, number];
const CONTINENTS: LonLat[][] = [
  // North America
  [[-168, 66], [-140, 70], [-120, 72], [-95, 80], [-80, 73], [-65, 60], [-55, 47], [-70, 42], [-75, 35], [-80, 26], [-90, 21], [-97, 16], [-105, 20], [-117, 33], [-125, 40], [-125, 49], [-145, 60], [-165, 58], [-168, 66]],
  // Greenland
  [[-58, 64], [-40, 70], [-25, 70], [-20, 76], [-45, 80], [-60, 76], [-58, 64]],
  // South America
  [[-79, 9], [-62, 10], [-52, 5], [-50, -5], [-35, -8], [-40, -20], [-48, -28], [-58, -35], [-65, -45], [-70, -52], [-73, -40], [-72, -20], [-80, -5], [-79, 9]],
  // Africa
  [[-17, 15], [-10, 30], [0, 36], [10, 37], [20, 32], [32, 31], [43, 12], [51, 11], [48, -2], [40, -15], [35, -25], [28, -33], [18, -35], [12, -18], [9, 0], [-8, 4], [-17, 15]],
  // Eurasia
  [[-10, 36], [-9, 43], [-2, 48], [0, 51], [8, 57], [18, 56], [21, 55], [28, 60], [30, 70], [45, 68], [60, 69], [75, 72], [90, 75], [110, 74], [130, 72], [150, 70], [170, 66], [178, 65], [170, 60], [162, 56], [155, 52], [142, 50], [140, 40], [130, 33], [122, 30], [120, 22], [109, 18], [104, 9], [100, 6], [97, 10], [92, 16], [88, 22], [80, 8], [76, 10], [72, 20], [66, 25], [60, 25], [52, 26], [48, 30], [44, 29], [38, 20], [35, 28], [30, 36], [22, 36], [18, 40], [12, 44], [3, 43], [-2, 37], [-10, 36]],
  // Australia
  [[114, -22], [122, -14], [132, -12], [142, -11], [146, -19], [150, -23], [153, -27], [150, -37], [140, -38], [132, -32], [124, -33], [115, -35], [114, -22]],
  // UK
  [[-5, 50], [-3, 53], [-5, 56], [-2, 58], [0, 53], [1, 51], [-5, 50]],
  // Japan
  [[130, 31], [133, 34], [137, 35], [140, 38], [141, 41], [143, 43], [140, 39], [136, 34], [131, 33], [130, 31]],
  // Indonesia
  [[95, 5], [105, -6], [114, -8], [120, -10], [125, -9], [131, -1], [136, -2], [141, -8], [131, -8], [120, -3], [110, -7], [100, 0], [95, 5]],
  // New Zealand
  [[167, -45], [170, -42], [174, -39], [178, -38], [175, -40], [170, -44], [167, -45]],
];
const PINS: Array<{ n: number; lon: number; lat: number; red: boolean; dx?: number; dy?: number }> = [
  { n: 1, lon: 56.5, lat: 26.5, red: true },
  { n: 2, lon: 30.5, lat: 50.5, red: true },
  { n: 3, lon: 140.7, lat: -2.5, red: true },
  { n: 4, lon: 126.9, lat: 37.6, red: false },
  { n: 5, lon: -77.5, lat: 39.3, red: false },
  { n: 6, lon: 77.2, lat: 28.6, red: false },
  { n: 7, lon: 43.3, lat: 54.9, red: false },
  { n: 8, lon: 161.4, lat: 56.7, red: false },
  // 9 shares Seoul with 4 and 10 shares Washington with 5; at ~1 px per
  // degree the pairs land on top of each other, so the second pin of each
  // pair is offset with a leader line back to its true spot.
  { n: 9, lon: 127.6, lat: 36.8, red: false, dx: 15, dy: 12 },
  { n: 10, lon: -76.4, lat: 38.8, red: false, dx: 15, dy: -12 },
  { n: 11, lon: 10.5, lat: 35.0, red: false },
  { n: 12, lon: -82.4, lat: 23.1, red: false },
  { n: 13, lon: 16.4, lat: 48.2, red: false },
  { n: 14, lon: 69.2, lat: 41.3, red: false },
  { n: 15, lon: 151.2, lat: -33.9, red: false },
];
function drawMap(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, MAP_BG);
  const lonToX = (lon: number): number => x + ((lon + 170) / 360) * w;
  const latToY = (lat: number): number => y + ((80 - lat) / 140) * h;
  for (const poly of CONTINENTS) {
    fillPolygon(poly.map(([lo, la]) => [lonToX(lo), latToY(la)] as [number, number]), MAP_TAN);
  }
  for (const p of PINS) {
    const px = lonToX(p.lon); const py = latToY(p.lat);
    const mx = px + (p.dx ?? 0); const my = py + (p.dy ?? 0);
    if (p.dx !== undefined || p.dy !== undefined) {
      drawSeg(px, py, mx, my, 1.5, INK);
      fillCircle(px, py, 2.5, INK);
    }
    fillCircle(mx, my, 7.5, p.red ? RED : INK);
    fillCircle(mx, my, 6, p.red ? [220, 40, 55] : [40, 40, 44]);
    const s = String(p.n);
    drawText(s, mx, my - 4.5, 9, [255, 255, 255], { bold: true, align: 'center' });
  }
}

// ---- data ----
interface Card { n: number; kicker: string; headline: string; summary: string; source: string; tag: string; scene: string; chip: string }
interface Brief { n: number; text: string; tag?: string }
interface Data {
  masthead: { kicker: string; title: string; rightBig: string; rightMid: string; rightSmall: string };
  ticker: string;
  numbers: Array<{ value: string; label: string; lead?: boolean }>;
  leads: Card[];
  cards: Card[];
  briefs: Brief[];
  datecheck: string;
  legend: Array<{ tag: string; def: string }>;
  footnote: string;
}
const DATA: Data = JSON.parse(readFileSync(new URL('./stories.json', import.meta.url), 'utf8'));

function cardBorder(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, CARD);
  fillRect(x, y, w, 1, RULE); fillRect(x, y + h - 1, w, 1, RULE);
  fillRect(x, y, 1, h, RULE); fillRect(x + w - 1, y, 1, h, RULE);
}
function drawLead(c: Card, x: number, y: number, w: number, h: number): void {
  cardBorder(x, y, w, h);
  const scene = SCENES[c.scene]!;
  scene(x + 1, y + 1, w - 2, 92);
  badge(x + 15, y + 15, c.n, 10);
  const cw = textWidth(c.chip, 8, true) + 8;
  chip(x + w - 6 - cw, y + 8, c.chip, 8, [17, 24, 39], [255, 255, 255]);
  drawText(c.kicker, x + 6, y + 98, 9.5, RED_DK, { bold: true });
  drawBlock(c.headline, x + 6, y + 112, w - 12, 14.5, INK, { bold: true, leading: 18, maxLines: 2 });
  drawBlock(c.summary, x + 6, y + 150, w - 12, 9, [31, 41, 55], { leading: 11, maxLines: 3 });
  drawText(c.source, x + 6, y + 190, 8, GRAY, {});
  tagChip(x + w - 6, y + 188, c.tag, 8);
}
function drawSmall(c: Card, x: number, y: number, w: number, h: number): void {
  cardBorder(x, y, w, h);
  const scene = SCENES[c.scene]!;
  scene(x + 1, y + 1, w - 2, 50);
  badge(x + 12, y + 12, c.n, 9);
  const cw = textWidth(c.chip, 7, true) + 8;
  chip(x + w - 5 - cw, y + 6, c.chip, 7, [17, 24, 39], [255, 255, 255]);
  drawText(c.kicker, x + 6, y + 54, 8, RED_DK, { bold: true });
  drawBlock(c.headline, x + 6, y + 66, w - 12, 10.5, INK, { bold: true, leading: 13, maxLines: 2 });
  drawBlock(c.summary, x + 6, y + 94, w - 12, 8, [31, 41, 55], { leading: 9.5, maxLines: 3 });
  drawText(c.source, x + 6, y + 128, 7.5, GRAY, {});
  tagChip(x + w - 6, y + 126, c.tag, 7);
}
function drawMasthead(): void {
  fillRect(0, 0, W, 80, NAVY);
  drawText(DATA.masthead.kicker, 16, 10, 9.5, GOLD, { spacing: 0.3 });
  const tSize = fitText(DATA.masthead.title, 680, 40, false);
  drawText(DATA.masthead.title, 16, 26, tSize, [255, 255, 255], {});
  drawText(DATA.masthead.rightBig, 1008, 10, 19, GOLD, { bold: true, align: 'right' });
  drawText(DATA.masthead.rightMid, 1008, 34, 9, [255, 255, 255], { align: 'right' });
  drawText(DATA.masthead.rightSmall, 1008, 48, 9, [200, 210, 225], { align: 'right' });
}
function drawTicker(): void {
  fillRect(0, 80, W, 26, RED);
  const size = fitText(DATA.ticker, 1000, 13, true);
  drawText(DATA.ticker, 512, 86, size, [255, 255, 255], { bold: true, align: 'center' });
  fillRect(0, 80, W, 2, GOLD);
}
function drawStrip(): void {
  const y = 106; const h = 46; const bw = 1008 / 7;
  fillRect(8, y, 1008, h, CARD);
  fillRect(8, y, 1008, 1, RULE); fillRect(8, y + h - 1, 1008, 1, RULE);
  fillRect(8, y, 1, h, RULE); fillRect(8 + 1008 - 1, y, 1, h, RULE);
  DATA.numbers.forEach((n, i) => {
    const bx = 8 + i * bw;
    if (n.lead) fillRect(bx + 1, y + 1, bw - 2, h - 2, RED);
    if (i > 0) fillRect(bx, y + 1, 1, h - 2, RULE);
    const vc = n.lead ? [255, 255, 255] : INK;
    const lc = n.lead ? [255, 220, 220] : GRAY_LT;
    const vs = fitText(n.value, bw - 14, 15, true);
    drawText(n.value, bx + bw / 2, y + 5, vs, vc, { bold: true, align: 'center' });
    const { lines } = wrapText(n.label, bw - 24, 7);
    lines.slice(0, 2).forEach((ln, li) => {
      drawText(ln, bx + bw / 2, y + 25 + li * 9.5, 7, lc, { align: 'center' });
    });
  });
}
function drawMapPanel(): void {
  const x = 8; const y = 654; const w = 384; const h = 274;
  fillRect(x, y, w, h, CARD);
  fillRect(x, y, w, 1, RULE); fillRect(x, y + h - 1, w, 1, RULE);
  fillRect(x, y, 1, h, RULE); fillRect(x + w - 1, y, 1, h, RULE);
  drawText('WHERE IT HAPPENED · PINS 1-15', x + 8, y + 8, 10, INK, { bold: true });
  drawMap(x + 6, y + 28, w - 12, h - 52);
  drawText('red = the three lead stories', x + 8, y + h - 16, 7.5, GRAY);
}
function drawBriefsPanel(): void {
  const x = 398; const y = 654; const w = 618; const h = 274;
  fillRect(x, y, w, h, [12, 16, 26]);
  drawText('ALSO ON FRIDAY 4 DECEMBER · 16-40', x + 10, y + 8, 10, [255, 255, 255], { bold: true });
  const colW = (w - 20 - 12) / 2;
  const cols: Brief[][] = [DATA.briefs.slice(0, 13), DATA.briefs.slice(13)];
  cols.forEach((col, ci) => {
    let cy = y + 28;
    const cx = x + 10 + ci * (colW + 12);
    for (const b of col) {
      const num = String(b.n) + ' ';
      const numW = textWidth(num, 8.5, true);
      const { lines } = wrapText(b.text, colW - numW - 4, 8.5);
      lines.forEach((ln, li) => {
        drawText(ln, cx + numW + 4, cy + li * 11, 8.5, [235, 238, 242]);
      });
      drawText(num, cx, cy, 8.5, GOLD, { bold: true });
      const lastLn = lines[lines.length - 1]!;
      const lastY = cy + (lines.length - 1) * 11;
      if (b.tag) {
        const tagX = cx + numW + 4 + textWidth(lastLn, 8.5) + 5;
        if (tagX + textWidth(b.tag, 7.5, true) < cx + colW) {
          drawText(b.tag, tagX, lastY + 0.5, 7.5, TAG_COLORS[b.tag] === RED_DK ? [255, 120, 120] : GOLD, { bold: true });
        } else {
          drawText(b.tag, cx + numW + 4, lastY + 11, 7.5, GOLD, { bold: true });
          cy += 11;
        }
      }
      cy += lines.length * 11 + 1.5;
    }
    if (cy > y + h - 18) console.error(`OVERFLOW briefs column ${ci} ends at y=${Math.round(cy)} panel bottom=${y + h - 18}`);
  });
  drawText(DATA.footnote, x + 10, y + h - 12, 7.5, [150, 160, 175]);
}
function drawFooter(): void {
  const x = 8; const y = 934; const w = 1008; const h = 38;
  fillRect(x, y, w, h, RED);
  fillRect(x + 2, y + 2, w - 4, h - 4, CARD);
  drawText('DATE CHECK', x + 8, y + 5, 9.5, RED_DK, { bold: true });
  const body = DATA.datecheck.replace(/^DATE CHECK · /, '');
  const { lines } = wrapText(body, w - 16, 8.5);
  lines.slice(0, 2).forEach((ln, i) => drawText(ln, x + 8, y + 17 + i * 11, 8.5, INK));
  if (lines.length > 2) console.error(`OVERFLOW datecheck lines=${lines.length}`);
  // Legend row.
  let total = 0;
  for (const item of DATA.legend) {
    total += textWidth(item.tag, 8.5, true) + 4 + textWidth(item.def, 8.5) + 14;
  }
  let lx = 512 - total / 2;
  for (const item of DATA.legend) {
    const bg = TAG_COLORS[item.tag] ?? GRAY;
    const tw = textWidth(item.tag, 8.5, true);
    fillRect(lx, 984, tw + 8, 13, bg);
    drawText(item.tag, lx + 4, 986.5, 8.5, [255, 255, 255], { bold: true });
    lx += tw + 8 + 4;
    drawText(item.def, lx, 986.5, 8.5, GRAY_LT);
    lx += textWidth(item.def, 8.5) + 14;
  }
}

function main(): void {
  fillAll(PAPER);
  drawMasthead();
  drawTicker();
  drawStrip();
  const leadXs = [8, 347, 686];
  DATA.leads.forEach((c, i) => drawLead(c, leadXs[i]!, 156, 330, 200));
  DATA.cards.slice(0, 6).forEach((c, i) => drawSmall(c, 8 + i * 169, 362, 161, 140));
  DATA.cards.slice(6).forEach((c, i) => drawSmall(c, 8 + i * 169, 508, 161, 140));
  drawMapPanel();
  drawBriefsPanel();
  drawFooter();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const png = encodePNG();
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);
  console.log(`entry.png ${png.length} bytes 1024x1024 -> ${outPath}`);
  if (png.length > 1048576) {
    console.error('OVER LIMIT: entry.png exceeds 1 MiB');
    process.exit(1);
  }
}
main();
