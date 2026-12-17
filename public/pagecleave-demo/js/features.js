// PageCleave Tiny features, ported from the Python training code:
//   evidence/probe.py (word stats), evidence/mlfeat.py (script-agnostic stats), evidence/cues.py (cue regexes),
//   evidence/mlfeat2.py (how they combine), scripts/stage4/feats.py (OCR quality, page counters, ink profile),
//   scripts/stage4/frozen.py (hand, gbm_x), scripts/stage4/tplfeats.py (34 template features).
// pileFeatures(texts, grays) returns one Float32Array(369) per join between page i-1 and page i.
import * as py from "./pyshim.js";
import { inkProfile, band as bandOf, cos, rowBands, bandInk } from "./image.js";

const { W, D, S, NOT_D, NOT_WS, BL, BR, re, count, findall, ciI } = py;
const f = Math.fround;

// ---------------------------------------------------------------- evidence/probe.py
const R_WORD = re(`${W}+`), R_DIGITS = re(`${D}+`);
const PROBE_PATS = ["[A-Z]", D, S, NOT_WS, "@", ":", `${BL}1${BR}`, `${BL}${D}{1,2}${BR}`].map((p) => re(p));
function probeBase(t) {
  const w = findall(R_WORD, py.lower(t)).map((m) => m[0]);
  const lines = py.splitlines(py.strip(t));
  const stats = [py.len(t), lines.length, w.length, new Set(w).size, py.len(py.strip(t)),
    lines.length ? py.len(lines[0]) : 0, lines.length ? py.len(lines[lines.length - 1]) : 0];
  for (const s of [t, py.head(t, 120), py.tail(t, 120)]) for (const p of PROBE_PATS) stats.push(count(p, s));
  return { stats, sets: [new Set(w), new Set(w.slice(0, 20)), new Set(w.slice(-20)), new Set(findall(R_DIGITS, t).map((m) => m[0]))] };
}
function delta(a, b) {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const x = a[i], y = b[i], n = py.interSize(x, y);
    out.push(n, n / Math.max(1, x.size + y.size - n), n / Math.max(1, Math.min(x.size, y.size)));
  }
  return out;
}

// ---------------------------------------------------------------- evidence/cues.py (Dutch and English cues)
const CUE_SRC = [String.raw`\bpagina\s+(\d+)\s+(van|/)\s+(\d+)`, String.raw`\bpage\s+(\d+)\s+of\s+(\d+)`,
  String.raw`\b(\d+)\s*/\s*(\d+)\s*$`, String.raw`\bgeachte\b`, String.raw`\bdear\b`, "retouradres",
  String.raw`\bonderwerp\b`, String.raw`\bkenmerk\b`, String.raw`\bdatum\b`, String.raw`\bons kenmerk\b`,
  String.raw`\buw kenmerk\b`, String.raw`\bbesluit\b`, String.raw`\bbijlage\b`, "met vriendelijke groet",
  "hoogachtend", String.raw`\bsincerely\b`, String.raw`\bpostbus\b`, String.raw`\bbezoekadres\b`,
  String.raw`\btelefoon\b`, String.raw`\bform\s+\d{3,4}\b`];
// Python-syntax pattern -> JS source: case-insensitive "i", then \b \d \s \w classes; "$" with re.M is end of
// input or before "\n" only. Every \b in these patterns sits next to a word character: at the pattern start or after
// "(" or "|" it opens a word, elsewhere it closes one.
const py2js = (src) => ciI(src).replace(/(^|\(\?:|\(|\|)\\b/g, `$1${BL}`).replace(/\\b/g, BR).replace(/\\d/g, D).replace(/\\s/g, S).replace(/\\w/g, W)
  .replace(/\$$/, "(?=\\n|$)");
const CUES = CUE_SRC.map((p) => re(py2js(p), "i"));
const R_CUE_PAGE = re(py2js(String.raw`\b(?:pagina|page)\s+(\d+)\s+(?:van|of|/)\s+(\d+)`), "i");
function cue(t) {
  const h = py.head(t, 400), tl = py.tail(t, 300), out = [];
  for (const p of CUES) out.push(count(p, h), count(p, tl));
  R_CUE_PAGE.lastIndex = 0;
  const m = R_CUE_PAGE.exec(t);
  R_CUE_PAGE.lastIndex = 0;
  const cur = m ? py.pyInt(m[1]) : -1n, tot = m ? py.pyInt(m[2]) : -1n;
  out.push(Number(cur), Number(tot), cur === 1n ? 1 : 0, cur > 1n ? 1 : 0);
  return out;
}

// ---------------------------------------------------------------- evidence/mlfeat.py
export function norm(t) {
  let out = "";
  for (const ch of py.nfkc(t || "")) {
    const cp = ch.codePointAt(0), d = py.decimalValue(cp);
    out += d !== undefined && cp > 127 ? String(d) : ch;
  }
  return out;
}
export function script(cp) {
  if (cp < 0x250) return 0;
  if (cp >= 0x370 && cp < 0x530) return 1;
  if (cp >= 0x590 && cp < 0x800) return 2;
  if (cp >= 0x900 && cp < 0xE80) return 3;
  if ((cp >= 0x1100 && cp < 0x11FF) || (cp >= 0xAC00 && cp < 0xD7B0)) return 4;
  if ((cp >= 0x3040 && cp < 0x3100) || (cp >= 0x3400 && cp < 0xA000) || (cp >= 0xF900 && cp < 0xFB00)) return 5;
  return 6;
}
const R_SPACES = re(`${S}+`);
export function grams(s, n = 3) {
  const a = Array.from(py.lower(s).replace(R_SPACES, ""));
  const out = new Set();
  for (let i = 0; i < Math.max(0, a.length - n + 1); i++) out.add(a.slice(i, i + n).join(""));
  return out;
}
const R_INT4 = re(`${D}{1,4}`);
const ints = (s) => findall(R_INT4, s).map((m) => py.smallInt(m[0]));
const R_COUNTER = re(py2js(String.raw`(\d{1,4})\s*(?:/|\||of|van|von|sur|de|di|da|z|из|из|के|จาก|trên|dari|من|中|之|から|の)\s*(\d{1,4})`), "i");
const R_CJK = re(String.raw`第${S}*(${D}{1,4})${S}*[页頁]${NOT_D}{0,6}?共${S}*(${D}{1,4})${S}*[页頁]|(${D}{1,4})${S}*[页頁]${S}*/${S}*共?${S}*(${D}{1,4})`);
const EDGE = 160;
const isAlpha = (cp) => py.flag(cp, py.ALPHA);
function counterPairs(zone) {
  return findall(R_COUNTER, zone).map((m) => [m[1], m[2]])
    .concat(findall(R_CJK, zone).map((m) => [m[1] || m[3] || "", m[2] || m[4] || ""]));
}
function mlfeat(t0) {
  const t = norm(t0), s = py.strip(t), sc = Array.from(s);
  const lines = py.splitlines(s).filter((x) => py.strip(x).length > 0);
  const n = Math.max(sc.length, 1);
  let space = 0, digit = 0, punct = 0, letters = 0;
  const scr = [0, 0, 0, 0, 0, 0, 0];
  for (const ch of sc) {
    const cp = ch.codePointAt(0);
    if (py.flag(cp, py.SPACE)) space++;
    if (py.flag(cp, py.DIGIT)) digit++;
    if (!py.flag(cp, py.ALNUM) && !py.flag(cp, py.SPACE)) punct++;
    if (isAlpha(cp)) { letters++; scr[script(cp)]++; }
  }
  const nl = Math.max(letters, 1);
  const h = sc.slice(0, EDGE).join(""), tl = sc.slice(Math.max(0, sc.length - EDGE)).join("");
  const hi = ints(h), ti = ints(tl);
  const ctr = counterPairs(h + " " + tl).map(([a, b]) => [py.smallInt(a), py.smallInt(b)]).filter(([a, b]) => a <= b);
  const cur = ctr.length ? Math.min(...ctr.map((x) => x[0])) : -1;
  const tot = ctr.length ? Math.max(...ctr.map((x) => x[1])) : -1;
  const small = hi.concat(ti).filter((x) => x > 0 && x < 1000);
  const smallEdge = small.length ? Math.min(...small) : -1;
  let lineChars = 0; for (const x of lines) lineChars += py.len(x);
  const stats = [sc.length, lines.length, space / n, digit / n, letters / n, punct / n, ...scr.map((x) => x / nl),
    lineChars / Math.max(lines.length, 1), lines.length ? py.len(lines[0]) : 0, lines.length ? py.len(lines[lines.length - 1]) : 0,
    new Set(sc).size / n, cur, tot, +(cur === 1), +(cur > 1), +(cur === tot && cur > 0), smallEdge, +(smallEdge === 1),
    hi.length, ti.length, +(sc.length < 30)];
  return { stats, sets: [grams(s), grams(h), grams(tl), new Set(hi.concat(ti).map(String))] };
}

// mlfeat2.features with ML_CUES=1: probe stats (31) + mlfeat stats (27) + cue stats (44)
function pageStats(t) {
  const base = probeBase(t), ml = mlfeat(t);
  return { stats: base.stats.concat(ml.stats, cue(t)), sets: [base.sets[0], ml.sets[0], ml.sets[1], ml.sets[2]] };
}

// ---------------------------------------------------------------- scripts/stage4/feats.py
const R_RUNS = re(`([^\\n])\\1{3,}`);
const REPL = 0xFFFD;
function ocrQuality(text) {
  const t = py.nfkc(text || ""), s = py.strip(t), sc = Array.from(s), tc = Array.from(t);
  const n = Math.max(sc.length, 1), toks = py.split(s), nt = Math.max(toks.length, 1);
  let letters = 0, digits = 0, punct = 0, bad = 0;
  const scr = [0, 0, 0, 0, 0, 0, 0];
  for (const ch of sc) {
    const cp = ch.codePointAt(0);
    if (isAlpha(cp)) { letters++; scr[script(cp)]++; }
    if (py.flag(cp, py.DIGIT)) digits++;
    if (!py.flag(cp, py.ALNUM) && !py.flag(cp, py.SPACE)) punct++;
    if (cp === REPL || (py.flag(cp, py.CC_CO_CN) && ch !== "\n" && ch !== "\t" && ch !== "\r")) bad++;
  }
  let spaces = 0; for (const ch of tc) if (py.flag(ch.codePointAt(0), py.SPACE)) spaces++;
  const dom = Math.max(...scr) / Math.max(letters, 1);
  const mixed = (w) => {
    const a = Array.from(w), kinds = new Set(), scripts = new Set();
    for (const ch of a) {
      const cp = ch.codePointAt(0);
      kinds.add(isAlpha(cp) ? "a" : py.flag(cp, py.DIGIT) ? "d" : "p");
      if (isAlpha(cp)) scripts.add(script(cp));
    }
    return (a.length >= 3 && kinds.size === 3) || scripts.size > 1;
  };
  let nMixed = 0, single = 0, tokChars = 0;
  for (const w of toks) { const l = py.len(w); if (mixed(w)) nMixed++; if (l === 1) single++; tokChars += l; }
  let runChars = 0; for (const m of s.matchAll(R_RUNS)) runChars += py.len(m[0]);
  const lines = py.splitlines(s).filter((x) => py.strip(x).length > 0);
  let lineChars = 0; for (const x of lines) lineChars += py.len(x);
  return [+(sc.length === 0), Math.log1p(sc.length), letters / n, digits / n, punct / n, spaces / Math.max(tc.length, 1),
    dom, nMixed / nt, single / nt, bad / n, tokChars / nt, runChars / n, Math.log1p(lines.length),
    lineChars / Math.max(lines.length, 1)];
}
const R_COUNTER3 = re(py2js(String.raw`\b(?:pagina|page|seite|página|pagina|strona)\s+(\d{1,4})\s+(?:van|of|von|de|di|z|/)\s+(\d{1,4})`), "i");
export function counters(text) {
  const s = Array.from(py.strip(norm(text)));
  const h = s.slice(0, EDGE).join(""), tl = s.slice(Math.max(0, s.length - EDGE)).join("");
  const zone = h + " " + tl, pairs = new Map();
  const add = (a, b) => { if (0 < a && a <= b) pairs.set(a + "," + b, [a, b]); };
  for (const [a, b] of counterPairs(zone)) add(py.smallInt(a), py.smallInt(b));
  for (const m of findall(R_COUNTER3, zone)) add(py.smallInt(m[1]), py.smallInt(m[2]));
  const edge = [...new Set(ints(h).concat(ints(tl)).filter((x) => x > 0 && x < 1000))].sort((a, b) => a - b);
  return { pairs: [...pairs.values()], edge };
}
function pairCounterFeats(A, Bc) {
  const pa = A.pairs, ea = A.edge, pb = Bc.pairs, eb = Bc.edge;
  const cont = pa.some((x) => pb.some((y) => y[1] === x[1] && y[0] === x[0] + 1));
  const ta = new Set(pa.map((x) => x[1]));
  const shared = pb.some((y) => ta.has(y[1]));
  const edgeNext = ea.some((x) => eb.includes(x + 1));
  return [+(pa.length > 0), +(pb.length > 0), +cont, +pb.some((y) => y[0] === 1), +pa.some((x) => x[0] === x[1]),
    +(pa.length > 0 && pb.length > 0 && !shared), +pb.some((y) => y[0] > 1), +edgeNext, +eb.includes(1)];
}
function pageRecord(text) {
  const ps = pageStats(text || "");
  return { stats: ps.stats, sets: ps.sets, ocrq: ocrQuality(text), ctr: counters(text || "") };
}

// ---------------------------------------------------------------- scripts/stage4/tplfeats.py
const STRIP_SHARE = 0.5, HEAD_LINES = 3, BODY_CHARS = 2000, ZONE_LINES = 3, ZONE_MAX_CHARS = 100;
const TPL_LAGS = [2, 3, 4, 5, 6];
const R_PAGE_ONE = re(py2js(String.raw`(?:\b(?:page|seite|pagina|página|strona|blatt|feuille|folha|foglio|hoja)\s*1\b(?!\s*[0-9]))`) +
  "|" + String.raw`第${S}*1${S}*[页頁]|หน้า${S}*1${BR}(?!${S}*[0-9])|1${S}*페이지`, "i");
const R_DATE = /^0[./-]0[./-]0[.,;:]?$/u;
const R_ASCII_DIGITS = re("[0-9]+");
export const maskDigits = (text) => norm(text).replace(R_ASCII_DIGITS, "0");
export const lines = (text) => py.splitlines(norm(text)).filter((x) => py.strip(x).length > 0)
  .map((x) => py.strip(x.replace(R_SPACES, " ")));
export const lineKey = (line) => py.split(py.lower(maskDigits(line))).sort(py.cpCompare).join(" ");
const jac = (a, b) => {
  if (!a.size || !b.size) return 0.0;
  const n = py.interSize(a, b);
  return n / (a.size + b.size - n);
};
function boilerplate(lineLists) {
  const n = lineLists.length, df = new Map();
  for (const ls of lineLists) for (const k of new Set(ls.map(lineKey))) df.set(k, (df.get(k) || 0) + 1);
  const need = Math.max(2, Math.ceil(STRIP_SHARE * n));
  return new Set([...df].filter(([k, c]) => c >= need && k).map(([k]) => k));
}
const R_GROUP = re(String.raw`[0-9]+(?:${S}?[./-]${S}?[0-9]+)*`);
const R_S = re(S);
function fields(headLines, footLines) {
  const out = new Map();
  for (const [zone, ls] of [["h", headLines], ["f", footLines]]) {
    const seen = new Map();
    const txt = ls.filter((x) => py.len(x) <= ZONE_MAX_CHARS).map(norm).join(" ");
    for (const m of txt.matchAll(R_GROUP)) {
      const g = m[0].replace(R_S, ""), shape = g.replace(R_ASCII_DIGITS, "0");
      const k = seen.get(shape) || 0;
      out.set(`${zone}\u0000${shape}\u0000${k}`, { shape, nums: (g.match(/[0-9]+/g) || []).map((x) => BigInt(x)) });
      seen.set(shape, k + 1);
    }
  }
  return out;
}
export function headerDiff(a, b) {
  const fa = a.fields, fb = b.fields;
  const common = [...fa.keys()].filter((k) => fb.has(k) && fa.get(k).nums.length === fb.get(k).nums.length);
  if (!common.length) return [0.0, 0.0, -1.0, -1.0, -1.0, -1.0, -1.0];
  const diffs = [];
  for (const k of common) {
    const x = fa.get(k).nums, y = fb.get(k).nums, shape = fa.get(k).shape;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diffs.push([shape, x[i], y[i]]);
  }
  const plus = diffs.filter((d) => d[2] === d[1] + 1n);
  const date = diffs.some((d) => R_DATE.test(d[0]));
  const reset = diffs.some(([s, x, y]) => y === 1n && x > 1n && !R_DATE.test(s));
  const other = diffs.some(([s, x, y]) => !R_DATE.test(s) && y !== x + 1n && !(y === 1n && x > 1n));
  return [1.0, Math.log1p(common.length), +!diffs.length, +(diffs.length === 1 && plus.length === 1), +date, +other, +reset];
}
function median(a) {
  const s = a.slice().sort((x, y) => x - y), n = s.length, m = n >> 1;
  return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function prepPile(texts, grays) {
  const raw = texts.map(lines), boiler = boilerplate(raw);
  return texts.map((text, i) => {
    const ls = raw[i], g = grays ? grays[i] : null;
    const kept = ls.filter((x) => !boiler.has(lineKey(x)));
    const mk = kept.map(maskDigits);
    const { pairs } = counters(text || "");
    const nm = Array.from(norm(text));
    const headTxt = kept.slice(0, HEAD_LINES).join("");
    let cased = 0, upper = 0, letters = 0;
    for (const ch of headTxt) {
      const cp = ch.codePointAt(0);
      if (isAlpha(cp)) { letters++; if (py.flag(cp, py.CASED)) { cased++; if (py.flag(cp, py.UPPER)) upper++; } }
    }
    const lens = kept.map(py.len), med = lens.length ? median(lens) : 0.0;
    let rowRatio = -1.0, ink = -1.0;
    if (g) {
      const bands = rowBands(g);
      rowRatio = bands.length ? Math.max(...bands.slice(0, 3)) / Math.max(median(bands), 1.0) : -1.0;
      ink = bandInk(g);
    }
    const edgeTxt = nm.slice(0, EDGE).join("") + " " + nm.slice(Math.max(0, nm.length - EDGE)).join("");
    R_PAGE_ONE.lastIndex = 0;
    const pageOne = R_PAGE_ONE.test(edgeTxt);
    R_PAGE_ONE.lastIndex = 0;
    const meanHead = lens.length ? lens.slice(0, HEAD_LINES).reduce((x, y) => x + y, 0) / Math.min(HEAD_LINES, lens.length) : 0;
    return {
      head: grams(mk.slice(0, HEAD_LINES).join(" ")),
      body: grams(Array.from(mk.slice(HEAD_LINES).join(" ")).slice(0, BODY_CHARS).join("")),
      first: mk.length ? py.lower(mk[0]) : "", band: g ? bandOf(g) : null,
      fields: fields(ls.slice(0, ZONE_LINES), ls.slice(ZONE_LINES).slice(-ZONE_LINES)),
      cues: [+pairs.some(([a]) => a === 1), +pairs.some(([a]) => a > 1), +pageOne, +pairs.some(([a, b]) => a === b && b > 1)],
      shape: [cased ? upper / cased : -1.0, letters ? cased / letters : -1.0, lens.length ? Math.log1p(lens[0]) : 0.0,
        med ? meanHead / med : -1.0, rowRatio, ink, ls.length ? 1.0 - kept.length / ls.length : 0.0],
    };
  });
}
function lagk(pages, i, sim, lags) {
  let best = -1.0, arg = 0;
  for (const k of lags) {
    if (i - k < 0) break;
    const s = sim(pages[i], pages[i - k]);
    if (s > best) { best = s; arg = k; }
  }
  return [best, best > 0 ? arg : 0];
}
export const N_TPL = 34;
export function templateJoins(pages) {
  const hs = (a, b) => jac(a.head, b.head), bs = (a, b) => cos(a.band, b.band);
  const eq = (a, b) => +(a.first !== "" && a.first === b.first);
  const out = [], p0 = pages[0];
  for (let i = 1; i < pages.length; i++) {
    const c = pages[i], p = pages[i - 1];
    const h1 = hs(c, p), b1 = jac(c.body, p.body);
    const [hk, hka] = lagk(pages, i, hs, TPL_LAGS);
    const [tk, tka] = c.band !== null ? lagk(pages, i, bs, TPL_LAGS) : [-1.0, 0];
    const [ph, pha] = lagk(pages, i - 1, hs, TPL_LAGS.map((k) => k - 1));
    const h0 = hs(c, p0);
    out.push([h1, b1, h1 - b1, eq(c, p), bs(c, p), hk, hka, tk, tka, hk >= 0 ? hk - h1 : -1.0, ph, pha, h0, bs(c, p0),
      eq(c, p0), h0 - h1, ...headerDiff(p, c), ...c.cues.slice(0, 3), p.cues[3], ...c.shape]);
  }
  return out;
}

// ---------------------------------------------------------------- frozen.hand + frozen.gbm_x + template features
export const N_FEATURES = 369;
export function pileFeatures(texts, grays) {
  const n = texts.length;
  if (n < 2) return [];
  const recs = texts.map(pageRecord);
  const pair = [];
  for (let j = 0; j < n - 1; j++) pair.push(delta(recs[j].sets, recs[j + 1].sets).concat(pairCounterFeats(recs[j].ctr, recs[j + 1].ctr)));
  const ink = grays.map(inkProfile);
  const tpl = templateJoins(prepPile(texts, grays));
  const m = n - 1, neg = new Array(12).fill(-1), out = [];
  for (let r = 0; r < m; r++) {
    const a = r, b = r + 1;
    const row = [].concat(recs[a].stats, recs[b].stats, recs[a].ocrq, recs[b].ocrq, pair[r],
      r > 0 ? pair[r - 1].slice(0, 12) : neg, r < m - 1 ? pair[r + 1].slice(0, 12) : neg, ink[a], ink[b], tpl[r]);
    if (row.length !== N_FEATURES) throw new Error(`feature row has ${row.length} values`);
    const x = new Float32Array(N_FEATURES);
    for (let k = 0; k < N_FEATURES; k++) x[k] = f(Number(row[k]));
    out.push(x);
  }
  return out;
}
