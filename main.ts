// THE WORLD IN ONE DAY — Saturday, 5 December 2026.
// A broadsheet front page drawn from scratch: own stroke font, own PNG
// encoder, own layout. No network, no system fonts, no copied assets.
// Writes /output/entry.png (or $MAKEFUN_OUTPUT_DIR/entry.png), 1024x1024.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;

// ---- colours ----
const PAPER = [246, 241, 231, 255];
const INK = [25, 23, 19, 255];
const RED = [168, 35, 26, 255];
const NAVY = [30, 58, 95, 255];
const GOLD = [185, 138, 29, 255];
const GREEN = [45, 106, 46, 255];
const BLUE = [3, 105, 161, 255];
const TEAL = [15, 118, 110, 255];
const PURPLE = [91, 58, 122, 255];
const BROWN = [122, 74, 33, 255];
const GREY = [85, 85, 85, 255];
const WHITE = [255, 255, 255, 255];
const DARKRED = [127, 29, 29, 255];
const INDIGO = [49, 46, 129, 255];
const ORANGE = [194, 65, 12, 255];
const LIGHTGREY = [220, 214, 200, 255];

// ---- CRC32 (PNG chunks) ----
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(w: number, h: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter: none
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- canvas ----
class Canvas {
  buf: Buffer;
  w: number;
  h: number;
  constructor(w: number, h: number, bg: number[]) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      this.buf[i * 4] = bg[0];
      this.buf[i * 4 + 1] = bg[1];
      this.buf[i * 4 + 2] = bg[2];
      this.buf[i * 4 + 3] = bg[3];
    }
  }
  set(x: number, y: number, c: number[]): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const o = (iy * this.w + ix) * 4;
    this.buf[o] = c[0];
    this.buf[o + 1] = c[1];
    this.buf[o + 2] = c[2];
    this.buf[o + 3] = c[3];
  }
  rect(x: number, y: number, w: number, h: number, c: number[]): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w));
    const y1 = Math.min(this.h, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const o = (yy * this.w + xx) * 4;
        this.buf[o] = c[0];
        this.buf[o + 1] = c[1];
        this.buf[o + 2] = c[2];
        this.buf[o + 3] = c[3];
      }
    }
  }
  disc(cx: number, cy: number, r: number, c: number[]): void {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    const rr = r * r;
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx + 0.5 - cx;
        const dy = yy + 0.5 - cy;
        if (dx * dx + dy * dy <= rr) {
          const o = (yy * this.w + xx) * 4;
          this.buf[o] = c[0];
          this.buf[o + 1] = c[1];
          this.buf[o + 2] = c[2];
          this.buf[o + 3] = c[3];
        }
      }
    }
  }
  // thick line: stamp discs along the segment (round caps/joins)
  line(x0: number, y0: number, x1: number, y1: number, wd: number, c: number[]): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const r = wd / 2;
    if (len < 0.001) {
      this.disc(x0, y0, r, c);
      return;
    }
    const steps = Math.max(1, Math.ceil(len / 0.35));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.disc(x0 + dx * t, y0 + dy * t, r, c);
    }
  }
  polyline(pts: number[][], wd: number, c: number[]): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], wd, c);
    }
  }
  // scanline fill for simple polygons
  fillPoly(pts: number[][], c: number[]): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.h - 1, Math.ceil(maxY)); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
          const t = (y + 0.5 - a[1]) / (b[1] - a[1]);
          xs.push(a[0] + t * (b[0] - a[0]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k]));
        const x1 = Math.min(this.w - 1, Math.floor(xs[k + 1]));
        for (let x = x0; x <= x1; x++) {
          const o = (y * this.w + x) * 4;
          this.buf[o] = c[0];
          this.buf[o + 1] = c[1];
          this.buf[o + 2] = c[2];
          this.buf[o + 3] = c[3];
        }
      }
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, wd: number, c: number[]): void {
    const n = Math.max(24, Math.floor((2 * Math.PI * Math.max(rx, ry)) / 3));
    const pts: number[][] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 * Math.PI;
      pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
    }
    this.polyline(pts, wd, c);
  }
}

// ---- stroke font ----
// Every glyph is a set of polylines on a 5-wide x 7-tall grid (y down,
// baseline at y=6, cap top at y=1). `a` is the advance width in grid units.
// Drawn as thick round-capped strokes, so it stays clean at any size.
type Glyph = { a: number; s: number[][][] };
const G: Record<string, Glyph> = {
  A: { a: 6, s: [[[0, 6], [2, 1], [4, 6]], [[1, 4], [3, 4]]] },
  B: { a: 6, s: [[[0, 1], [0, 6]], [[0, 1], [2.5, 1], [4, 2], [4, 3], [2.5, 3.5], [0, 3.5]], [[0, 3.5], [2.5, 3.5], [4, 4], [4, 5], [3, 6], [0, 6]]] },
  C: { a: 6, s: [[[4, 2], [3, 1], [1, 1], [0, 2], [0, 5], [1, 6], [3, 6], [4, 5]]] },
  D: { a: 6, s: [[[0, 1], [0, 6], [2.5, 6], [4, 5], [4, 2], [2.5, 1], [0, 1]]] },
  E: { a: 6, s: [[[0, 1], [0, 6], [4, 6]], [[0, 1], [4, 1]], [[0, 3.5], [3, 3.5]]] },
  F: { a: 6, s: [[[0, 1], [0, 6]], [[0, 1], [4, 1]], [[0, 3.5], [3, 3.5]]] },
  G: { a: 6, s: [[[4, 2], [3, 1], [1, 1], [0, 2], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3.5]], [[4, 3.5], [2.5, 3.5]]] },
  H: { a: 6, s: [[[0, 1], [0, 6]], [[4, 1], [4, 6]], [[0, 3.5], [4, 3.5]]] },
  I: { a: 4, s: [[[1.5, 1], [1.5, 6]], [[0, 1], [3, 1]], [[0, 6], [3, 6]]] },
  J: { a: 6, s: [[[3, 1], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  K: { a: 6, s: [[[0, 1], [0, 6]], [[4, 1], [0.5, 3.5]], [[2, 4.5], [4, 6]]] },
  L: { a: 6, s: [[[0, 1], [0, 6], [4, 6]]] },
  M: { a: 6, s: [[[0, 6], [0, 1], [2, 4], [4, 1], [4, 6]]] },
  N: { a: 6, s: [[[0, 6], [0, 1], [4, 6], [4, 1]]] },
  O: { a: 6, s: [[[1, 1], [3, 1], [4, 2], [4, 5], [3, 6], [1, 6], [0, 5], [0, 2], [1, 1]]] },
  P: { a: 6, s: [[[0, 1], [0, 6]], [[0, 1], [2.5, 1], [4, 2], [4, 3], [2.5, 4], [0, 4]]] },
  Q: { a: 6, s: [[[1, 1], [3, 1], [4, 2], [4, 5], [3, 6], [1, 6], [0, 5], [0, 2], [1, 1]], [[3, 5], [4, 7]]] },
  R: { a: 6, s: [[[0, 1], [0, 6]], [[0, 1], [2.5, 1], [4, 2], [4, 3], [2.5, 4], [0, 4]], [[2, 4], [4, 6]]] },
  S: { a: 6, s: [[[4, 2], [3, 1], [1, 1], [0, 2], [0, 3], [1, 4], [3, 4], [4, 5], [4, 6], [3, 6], [1, 6], [0, 5]]] },
  T: { a: 6, s: [[[0, 1], [4, 1]], [[2, 1], [2, 6]]] },
  U: { a: 6, s: [[[0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1]]] },
  V: { a: 6, s: [[[0, 1], [2, 6], [4, 1]]] },
  W: { a: 6, s: [[[0, 1], [1, 6], [2, 3.5], [3, 6], [4, 1]]] },
  X: { a: 6, s: [[[0, 1], [4, 6]], [[4, 1], [0, 6]]] },
  Y: { a: 6, s: [[[0, 1], [2, 3.5], [4, 1]], [[2, 3.5], [2, 6]]] },
  Z: { a: 6, s: [[[0, 1], [4, 1], [0, 6], [4, 6]]] },
  a: { a: 6, s: [[[1, 2], [3, 2], [4, 3], [4, 6], [3, 6], [1, 6], [0, 5], [0, 3], [1, 2]], [[4, 2], [4, 6]]] },
  b: { a: 6, s: [[[0, 1], [0, 6]], [[0, 3], [1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  c: { a: 6, s: [[[4, 3], [3, 2], [1, 2], [0, 3], [0, 5], [1, 6], [3, 6], [4, 5]]] },
  d: { a: 6, s: [[[0, 3], [1, 2], [3, 2], [4, 3], [4, 6], [3, 6], [1, 6], [0, 5]], [[4, 1], [4, 6]]] },
  e: { a: 6, s: [[[4, 4], [0, 4], [0, 3], [1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  f: { a: 6, s: [[[2.5, 1], [1.5, 1], [1, 2], [1, 6]], [[0, 3], [3, 3]]] },
  g: { a: 6, s: [[[0, 3], [1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5]], [[4, 3], [4, 6], [3, 7], [1, 7]]] },
  h: { a: 6, s: [[[0, 1], [0, 6]], [[0, 3.5], [1, 2.5], [3, 2.5], [4, 3.5], [4, 6]]] },
  i: { a: 4, s: [[[2, 2], [2, 6]], [[2, 0.6], [2, 1.2]]] },
  j: { a: 4, s: [[[2.5, 2], [2.5, 6], [2, 7], [0.5, 7]], [[2.5, 0.6], [2.5, 1.2]]] },
  k: { a: 6, s: [[[0, 1], [0, 6]], [[3, 2], [0.5, 4]], [[1.5, 4.5], [3.5, 6]]] },
  l: { a: 4, s: [[[2, 1], [2, 6]]] },
  m: { a: 6, s: [[[0, 6], [0, 2], [1, 2], [2, 3], [2, 6]], [[2, 3], [3, 2], [4, 2.5], [4, 6]]] },
  n: { a: 6, s: [[[0, 6], [0, 2.5], [1, 2], [3, 2], [4, 3], [4, 6]]] },
  o: { a: 6, s: [[[1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5], [0, 3], [1, 2]]] },
  p: { a: 6, s: [[[0, 2], [0, 7]], [[0, 3], [1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  q: { a: 6, s: [[[4, 2], [4, 7]], [[0, 3], [1, 2], [3, 2], [4, 3], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  r: { a: 6, s: [[[0, 6], [0, 2.5]], [[0, 3], [1, 2], [2.5, 2], [3, 3]]] },
  s: { a: 6, s: [[[4, 3], [3, 2], [1, 2], [0, 3], [0, 4], [1, 5], [3, 5], [4, 6]]] },
  t: { a: 6, s: [[[2, 1], [2, 6], [3, 6]], [[0, 3], [3.5, 3]]] },
  u: { a: 6, s: [[[0, 2], [0, 5], [1, 6], [3, 6], [4, 5], [4, 2]]] },
  v: { a: 6, s: [[[0, 2], [2, 6], [4, 2]]] },
  w: { a: 6, s: [[[0, 2], [1, 6], [2, 3.5], [3, 6], [4, 2]]] },
  x: { a: 6, s: [[[0, 2], [4, 6]], [[4, 2], [0, 6]]] },
  y: { a: 6, s: [[[0, 2], [2, 5], [4, 2]], [[2, 5], [2, 7]]] },
  z: { a: 6, s: [[[0, 2], [4, 2], [0, 6], [4, 6]]] },
  "0": { a: 6, s: [[[1, 1], [3, 1], [4, 2], [4, 5], [3, 6], [1, 6], [0, 5], [0, 2], [1, 1]]] },
  "1": { a: 4, s: [[[0.5, 2], [2, 1], [2, 6]], [[0, 6], [3.5, 6]]] },
  "2": { a: 6, s: [[[0, 2], [1, 1], [3, 1], [4, 2], [4, 3], [0, 6], [4, 6]]] },
  "3": { a: 6, s: [[[0, 2], [1, 1], [3, 1], [4, 2], [4, 3.5], [2.5, 3.5]], [[2.5, 3.5], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  "4": { a: 6, s: [[[0, 4], [3, 1], [3, 6]], [[0, 4], [4, 4]]] },
  "5": { a: 6, s: [[[4, 1], [0, 1], [0, 3.5], [3, 3.5], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]] },
  "6": { a: 6, s: [[[4, 1.5], [3, 1], [1, 1], [0, 2], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 4.5]]] },
  "7": { a: 6, s: [[[0, 1], [4, 1], [1.5, 6]]] },
  "8": { a: 6, s: [[[1, 1.5], [3, 1.5], [4, 2.5], [3, 3.5], [1, 3.5], [0, 2.5], [1, 1.5]], [[1, 3.5], [3, 3.5], [4, 4.5], [3, 6], [1, 6], [0, 5], [0, 4.5], [1, 3.5]]] },
  "9": { a: 6, s: [[[0, 5.5], [1, 6], [3, 6], [4, 5], [4, 2], [3, 1], [1, 1], [0, 2], [0, 3], [1, 4], [3, 4], [4, 3]]] },
  " ": { a: 3.5, s: [] },
  ".": { a: 3.5, s: [[[1.5, 5.8], [1.5, 6.3]]] },
  ",": { a: 3.5, s: [[[1.5, 5.8], [1.5, 6.3], [0.8, 7]]] },
  ":": { a: 3.5, s: [[[1.5, 2.8], [1.5, 3.3]], [[1.5, 5], [1.5, 5.5]]] },
  ";": { a: 3.5, s: [[[1.5, 2.8], [1.5, 3.3]], [[1.5, 5.8], [1.5, 6.3], [0.8, 7]]] },
  "!": { a: 3.5, s: [[[1.5, 1], [1.5, 5]], [[1.5, 5.8], [1.5, 6.3]]] },
  "?": { a: 6, s: [[[1, 2.5], [1, 1.5], [2, 1], [3.5, 1], [4, 2], [4, 3], [2.5, 4.5], [2, 5]], [[2, 5.8], [2, 6.3]]] },
  "'": { a: 3.5, s: [[[2, 1], [1.5, 2.5]]] },
  '"': { a: 5, s: [[[1.5, 1], [1, 2.5]], [[3.5, 1], [3, 2.5]]] },
  "(": { a: 4, s: [[[3, 1], [2, 2], [2, 5], [3, 6]]] },
  ")": { a: 4, s: [[[1, 1], [2, 2], [2, 5], [1, 6]]] },
  "-": { a: 4, s: [[[0.5, 3.5], [3.5, 3.5]]] },
  "—": { a: 6, s: [[[0, 3.5], [5, 3.5]]] },
  "/": { a: 5, s: [[[1, 6], [4, 1]]] },
  "+": { a: 5, s: [[[2.5, 2], [2.5, 5]], [[1, 3.5], [4, 3.5]]] },
  "=": { a: 5, s: [[[0.5, 2.5], [4.5, 2.5]], [[0.5, 4.5], [4.5, 4.5]]] },
  "$": { a: 6, s: [[[3.5, 1.5], [2.5, 1], [1, 1], [0, 2], [0, 3], [1, 4], [2.5, 4], [3.5, 4], [4, 5], [4, 6], [3, 6.5], [1.5, 6.5]], [[2, 0.5], [2, 6.8]]] },
  "%": { a: 6, s: [[[0.5, 6], [4.5, 1]], [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]], [[3, 4.5], [4, 4.5], [4, 5.5], [3, 5.5], [3, 4.5]]] },
};

function glyphOf(ch: string): Glyph {
  return G[ch] || G["?"];
}

// Width of text in px at a given font size (size = em height, 7 grid units).
function textWidth(text: string, size: number): number {
  let u = 0;
  for (const ch of text) u += glyphOf(ch).a;
  return (u * size) / 7;
}

// Draw one line of text. (x, yTop) is the top-left of the em box.
function drawText(cv: Canvas, text: string, x: number, yTop: number, size: number, c: number[], weight = 1): void {
  const sc = size / 7;
  const wd = sc * weight;
  let cx = x;
  for (const ch of text) {
    const g = glyphOf(ch);
    // centre the glyph strokes in their advance cell (grid is 5 wide, advance varies)
    const off = (g.a - 5) / 2;
    for (const stroke of g.s) {
      const pts = stroke.map(([gx, gy]) => [cx + (gx + off) * sc, yTop + gy * sc]);
      cv.polyline(pts, wd, c);
    }
    cx += (g.a * size) / 7;
  }
}

// Greedy word wrap. Returns lines; warns on stderr if a word alone is too wide.
function wrapText(text: string, size: number, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? cur + " " + w : w;
    if (textWidth(trial, size) <= maxW) {
      cur = trial;
    } else {
      if (cur) lines.push(cur);
      if (textWidth(w, size) > maxW) console.error(`OVERFLOW word too wide: ${w} (${size}px)`);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Draw wrapped text; returns the number of lines drawn. Warns if it exceeds maxLines.
function drawBlock(cv: Canvas, text: string, x: number, yTop: number, size: number, maxW: number, maxLines: number, c: number[], weight = 1): number {
  const lines = wrapText(text, size, maxW);
  if (lines.length > maxLines) console.error(`OVERFLOW block too tall (${lines.length} > ${maxLines} lines): ${text}`);
  const lh = size * 1.08;
  for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
    drawText(cv, lines[i], x, yTop + i * lh, size, c, weight);
  }
  return Math.min(lines.length, maxLines);
}

function drawCentered(cv: Canvas, text: string, cx: number, yTop: number, size: number, c: number[], weight = 1): void {
  drawText(cv, text, cx - textWidth(text, size) / 2, yTop, size, c, weight);
}

// ---- illustrations (all drawn with primitives) ----
function iconTarget(cv: Canvas, x: number, y: number, s: number, bg: number[]): void {
  cv.rect(x, y, s, s, bg);
  const cx = x + s * 0.5;
  const cy = y + s * 0.5;
  cv.disc(cx, cy, s * 0.32, WHITE);
  cv.disc(cx, cy, s * 0.23, RED);
  cv.disc(cx, cy, s * 0.14, WHITE);
  cv.disc(cx, cy, s * 0.06, RED);
}

function iconSquad(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, DARKRED);
  const cx = x + s * 0.3;
  const cy = y + s * 0.42;
  cv.disc(cx, cy, s * 0.3, WHITE);
  cv.disc(cx, cy, s * 0.21, RED);
  cv.disc(cx, cy, s * 0.12, WHITE);
  cv.disc(cx, cy, s * 0.05, RED);
  // five figures in a row, facing the target
  for (let i = 0; i < 5; i++) {
    const fx = x + s * (0.6 + i * 0.075);
    cv.disc(fx, y + s * 0.56, s * 0.032, WHITE);
    cv.rect(fx - s * 0.024, y + s * 0.6, s * 0.048, s * 0.22, WHITE);
  }
  cv.rect(x + s * 0.56, y + s * 0.84, s * 0.4, 2, WHITE);
}

function iconFlame(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, NAVY);
  const f = (px: number, py: number): [number, number] => [x + px * s, y + py * s];
  cv.fillPoly(
    [f(0.5, 0.88), f(0.32, 0.6), f(0.48, 0.48), f(0.38, 0.3), f(0.62, 0.08), f(0.66, 0.34), f(0.82, 0.5), f(0.72, 0.88)],
    ORANGE,
  );
  cv.fillPoly([f(0.5, 0.82), f(0.4, 0.62), f(0.52, 0.5), f(0.62, 0.62), f(0.58, 0.82)], GOLD);
}

function iconTower(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, GREEN);
  cv.rect(x + s * 0.3, y + s * 0.86, s * 0.4, s * 0.06, WHITE);
  cv.rect(x + s * 0.4, y + s * 0.26, s * 0.2, s * 0.6, WHITE);
  cv.rect(x + s * 0.36, y + s * 0.2, s * 0.28, s * 0.08, WHITE);
  cv.line(x + s * 0.5, y + s * 0.2, x + s * 0.5, y + s * 0.08, 3, WHITE);
  cv.disc(x + s * 0.5, y + s * 0.08, 2.5, WHITE);
  cv.rect(x + s * 0.46, y + s * 0.36, s * 0.08, s * 0.08, GREEN);
  cv.rect(x + s * 0.46, y + s * 0.52, s * 0.08, s * 0.08, GREEN);
  cv.rect(x + s * 0.46, y + s * 0.68, s * 0.08, s * 0.08, GREEN);
}

function iconFlag(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, NAVY);
  cv.line(x + s * 0.18, y + s * 0.12, x + s * 0.18, y + s * 0.88, 3, WHITE);
  const fx = x + s * 0.2;
  const fy = y + s * 0.14;
  const cw = s * 0.16;
  const ch = s * 0.1;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      if ((r + c) % 2 === 0) cv.rect(fx + c * cw, fy + r * ch, cw, ch, WHITE);
    }
  }
}

function iconRock(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, INDIGO);
  const f = (px: number, py: number): [number, number] => [x + px * s, y + py * s];
  // irregular asteroid body, no orbit ring (a ring read as an eye)
  cv.fillPoly(
    [f(0.3, 0.3), f(0.55, 0.2), f(0.78, 0.32), f(0.82, 0.58), f(0.62, 0.8), f(0.38, 0.76), f(0.22, 0.55)],
    [150, 150, 150, 255],
  );
  cv.disc(x + s * 0.44, y + s * 0.44, s * 0.06, [110, 110, 110, 255]);
  cv.disc(x + s * 0.62, y + s * 0.6, s * 0.045, [110, 110, 110, 255]);
  cv.disc(x + s * 0.2, y + s * 0.2, 2, WHITE);
  cv.disc(x + s * 0.86, y + s * 0.24, 2, WHITE);
  cv.disc(x + s * 0.88, y + s * 0.82, 2, WHITE);
}

function iconMountain(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, BROWN);
  const f = (px: number, py: number): [number, number] => [x + px * s, y + py * s];
  cv.fillPoly([f(0.55, 0.88), f(0.82, 0.34), f(1.02, 0.88)], LIGHTGREY);
  cv.fillPoly([f(0.06, 0.88), f(0.44, 0.18), f(0.86, 0.88)], WHITE);
  cv.fillPoly([f(0.37, 0.32), f(0.44, 0.18), f(0.51, 0.32), f(0.47, 0.37), f(0.41, 0.37)], BROWN);
}

function iconWaves(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, BLUE);
  for (let r = 0; r < 3; r++) {
    const yy = y + s * (0.28 + r * 0.22);
    const pts: number[][] = [];
    for (let i = 0; i <= 8; i++) {
      const px = x + s * (0.1 + (i / 8) * 0.8);
      const py = yy + (i % 2 === 0 ? -s * 0.05 : s * 0.05);
      pts.push([px, py]);
    }
    cv.polyline(pts, 3.5, WHITE);
  }
}

function iconEye(cv: Canvas, x: number, y: number, s: number): void {
  cv.rect(x, y, s, s, GREY);
  cv.ellipse(x + s * 0.5, y + s * 0.5, s * 0.34, s * 0.17, 3, WHITE);
  cv.disc(x + s * 0.5, y + s * 0.5, s * 0.09, WHITE);
}

// ---- the day's stories (all verified 6 Dec 2026 against named sources) ----
type Featured = { h: string; e: string; icon: (cv: Canvas, x: number, y: number, s: number) => void; bg: number[] };
const FEATURED: Featured[] = [
  { h: "SAUDI VOWS DECISIVE RESPONSE", e: "Houthi missile hits Farasan. (Reuters)", icon: iconTower, bg: GREEN },
  { h: "HADJAR TAKES FIRST F1 POLE", e: "1:23.956, beats Antonelli by 0.117. (F1)", icon: iconFlag, bg: NAVY },
  { h: "CHINA SAMPLES AN ASTEROID", e: "Samples taken; return due 2027. (Xinhua)", icon: iconRock, bg: INDIGO },
  { h: "REKO DIQ SIEGE ENDS", e: "8 killed, 950 secured at Pakistan mine. (AP)", icon: iconMountain, bg: BROWN },
  { h: "TWO SWIM WORLD RECORDS", e: "Marchand 3:52.23; Douglass 22.65. (Reuters)", icon: iconWaves, bg: BLUE },
  { h: "MI6 CHIEF: 600,000 RUSSIANS DEAD", e: "Metreweli: Russia gained 0.3% in 2026. (AP)", icon: iconEye, bg: GREY },
];

type Strip = { t: string; cat: number[] };
const CAT = { sport: GREEN, politics: NAVY, conflict: RED, tech: PURPLE, science: BLUE, courts: GREY, world: GOLD, health: TEAL };
const STRIP: Strip[] = [
  { t: "INTER 4-4 FROSINONE", cat: CAT.sport },
  { t: "MAN UTD 3-1 COVENTRY", cat: CAT.sport },
  { t: "F-16 PROBE: FRIENDLY FIRE?", cat: CAT.conflict },
  { t: "BELGIUM IN COALITION TALKS", cat: CAT.politics },
  { t: "AFD SEEKS FIRST PREMIER", cat: CAT.politics },
  { t: "MONZA 2-0 COMO", cat: CAT.sport },
  { t: "GAMBIA VOTES FOR PRESIDENT", cat: CAT.politics },
  { t: "NZ RECOUNT: MCANULTY WINS", cat: CAT.politics },
  { t: "FRANCE CUTS RUSSIAN VISAS", cat: CAT.politics },
  { t: "KREMLIN COOLS TALKS CALL", cat: CAT.politics },
  { t: "IRAN: WE TARGET US BASES", cat: CAT.conflict },
  { t: "AI SAFEGUARDS ACCELERATED", cat: CAT.tech },
  { t: "MARATHON RUN IN SPACE", cat: CAT.science },
  { t: "CHINA FIRES WATER CANNON", cat: CAT.conflict },
  { t: "CHELSEA 3-0 LIVERPOOL", cat: CAT.sport },
  { t: "BRENTFORD 1-1 MAN CITY", cat: CAT.sport },
  { t: "ASTON VILLA 3-3 PALACE", cat: CAT.sport },
  { t: "LEEDS 2-1 IPSWICH", cat: CAT.sport },
  { t: "BOURNEMOUTH 0-2 HULL", cat: CAT.sport },
  { t: "FOREST 0-0 BRIGHTON", cat: CAT.sport },
  { t: "LEVERKUSEN 3-1 GLADBACH", cat: CAT.sport },
  { t: "MAINZ 3-1 LEIPZIG", cat: CAT.sport },
  { t: "FRANKFURT 2-1 BREMEN", cat: CAT.sport },
  { t: "HAMBURG 2-1 UNION BERLIN", cat: CAT.sport },
  { t: "CARNEY: CHARLEMAGNE PRIZE", cat: CAT.politics },
  { t: "CELTICS 117-103 PISTONS", cat: CAT.sport },
  { t: "INDIANA 31-21 UCLA", cat: CAT.sport },
  { t: "GREECE TAX SITE OFFLINE", cat: CAT.tech },
  { t: "MANGIONE ASKS FOR 25 YEARS", cat: CAT.courts },
  { t: "OVECHKIN ENDS GOAL DROUGHT", cat: CAT.sport },
  { t: "CROSBY ENDS DROUGHT TOO", cat: CAT.sport },
  { t: "HEGSETH: $1.5T FOR DEFENCE", cat: CAT.politics },
  { t: "SYRIA TO REBUILD RAILWAYS", cat: CAT.world },
  { t: "NAURU ORDERS HIV TESTS", cat: CAT.health },
  { t: "US RELAY WR 3:24.88", cat: CAT.sport },
  { t: "FORRESTER WINS 400M IM", cat: CAT.sport },
  { t: "HOUTHI THREATS TO RIYADH", cat: CAT.conflict },
];

// ---- layout ----
function drawPage(cv: Canvas): void {
  // Masthead
  drawCentered(cv, "THE WORLD IN ONE DAY", 512, 6, 40, INK, 1.15);
  const dateW = textWidth("SATURDAY, 5 DECEMBER 2026", 22);
  cv.rect(16, 61, (512 - dateW / 2 - 16 - 16), 2, INK);
  cv.rect(512 + dateW / 2 + 16, 61, 1008 - (512 + dateW / 2 + 16), 2, INK);
  drawCentered(cv, "SATURDAY, 5 DECEMBER 2026", 512, 50, 22, RED, 1.1);
  cv.rect(16, 76, 992, 4, INK);

  // Lead: Hasan (left) + Kyiv (right)
  iconSquad(cv, 16, 90, 140);
  drawBlock(cv, "HASAN EXECUTED BY FIRING SQUAD", 172, 88, 34, 484, 2, INK, 1.15);
  drawBlock(cv, "First US military execution in 65 years. 13 died in 2009. (CNN)", 172, 166, 22, 484, 3, INK, 1);
  cv.rect(664, 90, 2, 148, LIGHTGREY);
  iconFlame(cv, 672, 90, 64);
  drawBlock(cv, "KYIV HIT AGAIN", 744, 90, 26, 264, 2, INK, 1.15);
  drawBlock(cv, "2 killed, 17 hurt in overnight strikes. (Reuters)", 672, 158, 20, 336, 3, INK, 1);
  cv.rect(16, 246, 992, 2, INK);

  // Featured grid: 2 columns x 3 rows
  const rowY = [254, 354, 454];
  const colX = [16, 518];
  for (let i = 0; i < FEATURED.length; i++) {
    const f = FEATURED[i];
    const x = colX[i % 2];
    const y = rowY[Math.floor(i / 2)];
    f.icon(cv, x, y + 8, 64, f.bg);
    drawBlock(cv, f.h, x + 76, y + 4, 24, 414, 2, INK, 1.1);
    drawBlock(cv, f.e, x + 76, y + 56, 20, 414, 2, INK, 1);
    if (i % 2 === 0) cv.rect(512, y + 4, 2, 92, LIGHTGREY);
  }
  cv.rect(16, 554, 992, 2, INK);

  // Also today
  drawText(cv, "ALSO TODAY", 16, 562, 22, RED, 1.15);
  const atW = textWidth("ALSO TODAY", 22);
  cv.rect(16 + atW + 12, 572, 1008 - (16 + atW + 12), 2, INK);

  // Strip: two columns, 19 rows
  const stripY0 = 592;
  const rowH = 22.5;
  const leftCount = Math.ceil(STRIP.length / 2);
  for (let i = 0; i < STRIP.length; i++) {
    const col = i < leftCount ? 0 : 1;
    const row = col === 0 ? i : i - leftCount;
    const x = col === 0 ? 16 : 518;
    const y = stripY0 + row * rowH;
    const s = STRIP[i];
    cv.rect(x, y + 4, 14, 14, s.cat);
    const w = textWidth(s.t, 20);
    if (w > 462) console.error(`OVERFLOW strip too wide (${Math.round(w)}px): ${s.t}`);
    drawText(cv, s.t, x + 22, y + 1, 20, INK, 1.05);
  }
  cv.rect(16, 1021, 992, 2, INK);
}

function main(): void {
  const cv = new Canvas(W, H, PAPER);
  drawPage(cv);
  const png = encodePNG(W, H, cv.buf);
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
  console.error(`wrote ${png.length} bytes`);
}

main();
