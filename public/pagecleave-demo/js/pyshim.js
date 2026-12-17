// Python string and re semantics for the feature port. Python 3.12 str methods and the re module's Unicode classes
// differ from JavaScript's in many small ways (\d, \s, \w and \b are ASCII in JS, "." stops at \r, splitlines breaks
// on more characters, lengths count code points, case-insensitive "i" also matches "İ" and "ı"). Everything here
// follows the Python behaviour, using tables generated from Python's own unicodedata (unicode-tables.js).
import { RUNS, DIGIT_ZEROS, LINE_BREAKS } from "./unicode-tables.js";

export const ALPHA = 1, DECIMAL = 2, DIGIT = 4, ALNUM = 8, SPACE = 16, UPPER = 32, CASED = 64, CC_CO_CN = 128;
const FLAGS = new Uint8Array(0x110000);
for (let i = 0; i < RUNS.length; i += 2) {
  const f = RUNS[i + 1];
  if (f) FLAGS.fill(f, RUNS[i], i + 2 < RUNS.length ? RUNS[i + 2] : 0x110000);
}
const DEC = new Map();
for (const z of DIGIT_ZEROS) for (let d = 0; d < 10; d++) DEC.set(z + d, d);
const BREAKS = new Set(LINE_BREAKS);

export const flag = (cp, bit) => (FLAGS[cp] & bit) !== 0;
export const cps = (s) => Array.from(s, (c) => c.codePointAt(0));
export const len = (s) => { let n = 0; for (const _ of s) n++; return n; };

// character classes for RegExp with the u flag
function classBody(bit) {
  let out = "", start = -1;
  const hx = (cp) => `\\u{${cp.toString(16)}}`;
  for (let cp = 0; cp <= 0x110000; cp++) {
    const on = cp < 0x110000 && (FLAGS[cp] & bit) !== 0;
    if (on && start < 0) start = cp;
    if (!on && start >= 0) { out += start === cp - 1 ? hx(start) : `${hx(start)}-${hx(cp - 1)}`; start = -1; }
  }
  return out;
}
const W_BODY = classBody(ALNUM) + "_", D_BODY = classBody(DECIMAL), S_BODY = classBody(SPACE);
export const W = `[${W_BODY}]`, D = `[${D_BODY}]`, S = `[${S_BODY}]`, NOT_D = `[^${D_BODY}]`, NOT_WS = `[^${W_BODY}${S_BODY}]`;
export const B = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
// \b next to a word character: before one it only needs no word character behind, after one none ahead
export const BL = `(?<!${W})`, BR = `(?!${W})`;
// Python's IGNORECASE also matches U+0130 and U+0131 for "i"; JavaScript's /iu does not.
export const ciI = (src) => src.replace(/i/g, "[iİı]");
// A regex in Python syntax subset: \w \d \s \b and \D-free classes are rewritten by the caller with the constants
// above. re() compiles with the u flag and caches.
const cache = new Map();
export function re(src, flags = "") {
  const k = flags + "\u0000" + src;
  let r = cache.get(k);
  if (!r) { r = new RegExp(src, "gu" + flags); cache.set(k, r); }
  r.lastIndex = 0;
  return r;
}
export const findall = (r, s) => Array.from(s.matchAll(r));
export const count = (r, s) => { let n = 0; for (const _ of s.matchAll(r)) n++; return n; };

// str methods
const SPACE_RUN = new RegExp(`${S}+`, "gu");
export const isspace = (cp) => (FLAGS[cp] & SPACE) !== 0;
export function strip(s) {
  const a = Array.from(s);
  let i = 0, j = a.length;
  while (i < j && isspace(a[i].codePointAt(0))) i++;
  while (j > i && isspace(a[j - 1].codePointAt(0))) j--;
  return i === 0 && j === a.length ? s : a.slice(i, j).join("");
}
export const split = (s) => s.split(SPACE_RUN).filter((x) => x.length > 0);
export function splitlines(s) {
  const out = [];
  let cur = "", pend = false;
  const a = Array.from(s);
  for (let i = 0; i < a.length; i++) {
    const c = a[i].codePointAt(0);
    if (BREAKS.has(c)) {
      out.push(cur); cur = "";
      if (c === 13 && a[i + 1] === "\n") i++;
      pend = false;
    } else { cur += a[i]; pend = true; }
  }
  if (pend) out.push(cur);
  return out;
}
// code point slicing like Python s[a:b] with optional negative indices
export function slice(s, a, b) {
  const x = Array.from(s);
  return x.slice(a, b).join("");
}
export const head = (s, n) => slice(s, 0, n);
export const tail = (s, n) => { const x = Array.from(s); return x.slice(Math.max(0, x.length - n)).join(""); };

// Characters assigned after Unicode 15.0 (Python 3.12) keep their identity in Python's lower() and NFKC;
// newer JavaScript engines would change them.
const NEW_LOWER = /[\u{1c89}\u{a7cb}\u{a7cc}\u{a7ce}\u{a7d2}\u{a7d4}\u{a7da}\u{a7dc}\u{10d50}-\u{10d65}\u{16ea0}-\u{16eb8}]/u;
const NEW_NFKC = /[\u{a7f1}\u{1ccd6}-\u{1ccf9}]/u;
function guarded(s, test, fn) {
  if (!test.test(s)) return fn(s);
  let out = "", seg = "";
  for (const c of s) {
    if (test.test(c)) { out += fn(seg) + c; seg = ""; } else seg += c;
  }
  return out + fn(seg);
}
export const lower = (s) => guarded(s, NEW_LOWER, (x) => x.toLowerCase());
export const nfkc = (s) => guarded(s, NEW_NFKC, (x) => x.normalize("NFKC"));
export const decimalValue = (cp) => DEC.get(cp);

// int() of a run of Unicode decimal digits, exact, as a BigInt
export function pyInt(digits) {
  let n = 0n;
  for (const c of digits) n = n * 10n + BigInt(DEC.get(c.codePointAt(0)));
  return n;
}
// int() of at most four digits, as a Number
export function smallInt(digits) {
  let n = 0;
  for (const c of digits) n = n * 10 + DEC.get(c.codePointAt(0));
  return n;
}

// Python set helpers
export function interSize(a, b) {
  if (a.size > b.size) [a, b] = [b, a];
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
}
// sorted() of strings by code point (JavaScript sorts by UTF-16 unit)
export function cpCompare(a, b) {
  const x = cps(a), y = cps(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}
