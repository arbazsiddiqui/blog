// Page image to the model's 224 x 224 grayscale square, and the image features read from it.
// Ports of pagecleave/_image.py (to_benchmark, decode, ink_profile) and the image parts of tplfeats.py, with
// Pillow's convert("L"), point() and BILINEAR resize and numpy's float32 reductions reproduced exactly.
const f = Math.fround;
export const S = 224;

// Pillow RGB -> L: (r * 19595 + g * 38470 + b * 7471 + 0x8000) >> 16
export function rgbaToGray(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4)
    out[i] = (rgba[j] * 19595 + rgba[j + 1] * 38470 + rgba[j + 2] * 7471 + 0x8000) >>> 16;
  return out;
}

// Pillow ImagingResample for 8-bit images (Resample.c), BILINEAR filter, box = whole image
const PB = 22;
function coeffs(inSize, outSize) {
  const scale = inSize / outSize;
  const filterscale = scale < 1 ? 1 : scale;
  const support = 1.0 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1;
  const bounds = new Int32Array(outSize * 2), kk = new Int32Array(outSize * ksize);
  const ss = 1.0 / filterscale;
  const tri = (x) => { x = Math.abs(x); return x < 1 ? 1 - x : 0; };
  const k = new Float64Array(ksize);
  for (let xx = 0; xx < outSize; xx++) {
    const center = 0 + (xx + 0.5) * scale;
    let ww = 0;
    let xmin = Math.trunc(center - support + 0.5); if (xmin < 0) xmin = 0;
    let xmax = Math.trunc(center + support + 0.5); if (xmax > inSize) xmax = inSize;
    xmax -= xmin;
    for (let x = 0; x < xmax; x++) { const w = tri((x + xmin - center + 0.5) * ss); k[x] = w; ww += w; }
    for (let x = 0; x < xmax; x++) if (ww !== 0) k[x] /= ww;
    for (let x = 0; x < xmax; x++) {
      const v = k[x] * (1 << PB);
      kk[xx * ksize + x] = k[x] < 0 ? Math.trunc(-0.5 + v) : Math.trunc(0.5 + v);
    }
    bounds[xx * 2] = xmin; bounds[xx * 2 + 1] = xmax;
  }
  return { ksize, bounds, kk };
}
const clip8 = (v) => (v >= 1 << (PB + 8) ? 255 : v <= 0 ? 0 : v >> PB);
export function resizeBilinear(src, w, h, ow, oh) {
  if (w === ow && h === oh) return Uint8Array.from(src);
  const H = coeffs(w, ow), V = coeffs(h, oh);
  const tmp = new Uint8Array(ow * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let xx = 0; xx < ow; xx++) {
      const xmin = H.bounds[xx * 2], xmax = H.bounds[xx * 2 + 1], o = xx * H.ksize;
      let s = 1 << (PB - 1);
      for (let x = 0; x < xmax; x++) s += src[row + x + xmin] * H.kk[o + x];
      tmp[y * ow + xx] = clip8(s);
    }
  }
  const out = new Uint8Array(ow * oh);
  for (let yy = 0; yy < oh; yy++) {
    const ymin = V.bounds[yy * 2], ymax = V.bounds[yy * 2 + 1], o = yy * V.ksize;
    for (let xx = 0; xx < ow; xx++) {
      let s = 1 << (PB - 1);
      for (let y = 0; y < ymax; y++) s += tmp[(y + ymin) * ow + xx] * V.kk[o + y];
      out[yy * ow + xx] = clip8(s);
    }
  }
  return out;
}

function padSquare(gray, w, h) {
  const s = Math.max(w, h), c = new Uint8Array(s * s).fill(255);
  const ox = (s - w) >> 1, oy = (s - h) >> 1;
  for (let y = 0; y < h; y++) c.set(gray.subarray(y * w, y * w + w), (y + oy) * s + ox);
  return { c, s };
}

// np.rint (round half to even)
const rint = (x) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };
// benchmark tint: G' = v * 157 / 255 - 20, R = G' - 7, B = G' + 13, read back as L by Pillow
const TINT_L = new Uint8Array(256);
for (let v = 0; v < 256; v++) {
  const g = v * 157.0 / 255.0 - 20.0;
  const c = [g - 7.0, g, g + 13.0].map((x) => Math.min(255, Math.max(0, rint(x))));
  TINT_L[v] = (c[0] * 19595 + c[1] * 38470 + c[2] * 7471 + 0x8000) >>> 16;
}

function whiteLut(hist) {
  let total = 0; for (const n of hist) total += n;
  const want = 0.99 * total;
  let c = 0, w = 256;
  for (let i = 0; i < 256; i++) { c += hist[i]; if (c >= want) { w = i; break; } }
  w = Math.max(w, 1);
  const q = 255.0 / w, lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.trunc(Math.min(255, Math.max(0, v * q)));
  return lut;
}

// paper white point (pagecleave/_image.py paper_white): when the paper level, the most common grey from 128 up, is
// below 240, stretch it to 255 as the training scans were. Returns the same array when nothing changes.
export const PAPER_GREY = 240;
export function paperWhite(gray) {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  let paper = 128;
  for (let v = 129; v < 256; v++) if (hist[v] > hist[paper]) paper = v;
  if (paper >= PAPER_GREY) return gray;
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.min(255, rint(v * 255 / paper));
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = lut[gray[i]];
  return out;
}

// decode(): a grayscale page -> white point -> padded square -> 224 (pagecleave/_image.py, fastdecode.py)
export function decode(gray, w, h) {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const lut = whiteLut(hist);
  const g = new Uint8Array(gray.length);
  for (let i = 0; i < g.length; i++) g[i] = lut[gray[i]];
  const { c, s } = padSquare(g, w, h);
  return s === S ? c : resizeBilinear(c, s, s, S, S);
}

// prepare(): any grayscale page -> paper white point -> the 224 tinted benchmark thumbnail -> decode(), as the
// training pages went (pagecleave/_image.py prepare)
export function prepare(gray, w, h) {
  const { c, s } = padSquare(paperWhite(gray), w, h);
  const small = resizeBilinear(c, s, s, S, S);
  const l = new Uint8Array(S * S);
  for (let i = 0; i < l.length; i++) l[i] = TINT_L[small[i]];
  return decode(l, S, S);
}

// numpy float32 pairwise summation (loops_utils.h), and reductions as numpy runs them for these shapes
function pw(a, off, n, st) {
  if (n < 8) { let r = 0; for (let i = 0; i < n; i++) r = f(r + a[off + i * st]); return r; }
  if (n <= 128) {
    const r = new Float32Array(8);
    for (let j = 0; j < 8; j++) r[j] = a[off + j * st];
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] = f(r[j] + a[off + (i + j) * st]);
    let res = f(f(f(r[0] + r[1]) + f(r[2] + r[3])) + f(f(r[4] + r[5]) + f(r[6] + r[7])));
    for (; i < n; i++) res = f(res + a[off + i * st]);
    return res;
  }
  let n2 = Math.floor(n / 2); n2 -= n2 % 8;
  return f(pw(a, off, n2, st) + pw(a, off + n2 * st, n - n2, st));
}
const mean = (a, off, n) => f(f(0 + pw(a, off, n, 1)) / n);

function inkArray(g) {
  const x = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) x[i] = f(1.0 - f(g[i] / 255.0));
  return x;
}
const INK_ROWS = 16, INK_COLS = 8;
export function inkProfile(g) {
  const x = inkArray(g), rows = new Float32Array(S), cols = new Float32Array(S);
  for (let r = 0; r < S; r++) rows[r] = mean(x, r * S, S);
  for (let j = 0; j < S; j++) { let s = x[j]; for (let i = 1; i < S; i++) s = f(s + x[i * S + j]); cols[j] = f(s / S); }
  const out = [];
  const rs = S / INK_ROWS, cs = S / INK_COLS;
  for (let r = 0; r < INK_ROWS; r++) out.push(mean(rows, r * rs, rs));
  for (let c = 0; c < INK_COLS; c++) out.push(mean(cols, c * cs, cs));
  const top = Math.trunc(S * .12), bot = Math.trunc(S * .88);
  out.push(mean(x, 0, S * S), mean(x, 0, top * S), mean(x, bot * S, (S - bot) * S));
  const t02 = f(0.02);
  let nr = 0, nh = 0;
  for (let r = 0; r < S; r++) if (rows[r] > t02) nr++;
  for (let i = 0; i < x.length; i++) if (x[i] > 0.5) nh++;
  out.push(f(nr / S), f(nh / (S * S)));
  return out;
}

const BAND = 32;
// top band pooled to 8 x 28 ink densities, centred (tplfeats._band)
export function band(g) {
  const x = inkArray(g.subarray(0, BAND * S));
  const v = new Float32Array(8 * 28), t = new Float32Array(8);
  for (let a = 0; a < 8; a++) for (let c = 0; c < 28; c++) {
    let s = 0;
    for (let b = 0; b < 4; b++) {
      for (let d = 0; d < 8; d++) t[d] = x[(a * 4 + b) * S + c * 8 + d];
      s = f(s + pw(t, 0, 8, 1));
    }
    v[a * 28 + c] = f(s / 32);
  }
  const m = mean(v, 0, v.length);
  for (let i = 0; i < v.length; i++) v[i] = f(v[i] - m);
  return v;
}

// float32 dot product as numpy computes it for these vectors: numpy hands 1-D float32 dots to OpenBLAS sdot, and on
// the x86-64 machines that ran the training code OpenBLAS picks its Haswell kernel: four 8-lane accumulators updated
// with fused multiply-adds over blocks of 32, then a fixed reduction order. This reproduces that kernel bit for bit
// (the fused multiply-add is rounded once, through round-to-odd in float64).
const F64 = new Float64Array(1), I64 = new BigInt64Array(F64.buffer);
function fma32(a, b, c) {
  const p = a * b, s = p + c, bb = s - p, err = (p - (s - bb)) + (c - bb);
  if (err === 0) return f(s);
  F64[0] = s;
  if ((I64[0] & 1n) === 0n) I64[0] += (err > 0) === (s > 0) ? 1n : -1n;
  return f(F64[0]);
}
const ACC = [new Float32Array(8), new Float32Array(8), new Float32Array(8), new Float32Array(8)];
function sdot(x, y) {
  for (const a of ACC) a.fill(0);
  const n1 = x.length & -32;
  for (let i = 0; i < n1; i += 32)
    for (let k = 0; k < 4; k++) {
      const a = ACC[k];
      for (let l = 0; l < 8; l++) { const j = i + k * 8 + l; a[l] = fma32(x[j], y[j], a[l]); }
    }
  const h = (k, j) => f(ACC[k][j] + ACC[k][j + 4]);
  const lane = (j) => f(f(h(0, j) + h(1, j)) + f(h(2, j) + h(3, j)));
  let dot = f(f(lane(0) + lane(1)) + f(lane(2) + lane(3)));
  for (let i = n1; i < x.length; i++) dot = f(dot + f(y[i] * x[i]));
  return dot;
}
export function cos(a, b) {
  if (a === null || b === null) return -1.0;
  const d = f(f(Math.sqrt(sdot(a, a))) * f(Math.sqrt(sdot(b, b))));
  return d > 1e-9 ? f(sdot(a, b) / d) : 0.0;
}

export function rowBands(g) {
  const x = inkArray(g), t02 = f(0.02), out = [];
  let run = 0;
  for (let r = 0; r < S; r++) {
    if (mean(x, r * S, S) > t02) run++;
    else if (run) { out.push(run); run = 0; }
  }
  if (run) out.push(run);
  return out;
}
export const bandInk = (g) => mean(inkArray(g.subarray(0, BAND * S)), 0, BAND * S);
