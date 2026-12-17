// The 32 columns fix round 2 adds after the 369 Tiny columns, ported from scripts/stage4/fix2_feats.py:
// 10 form columns from the two page texts of a join, then 22 pile columns computed from the pile's own rows.
// extend(X, texts) returns rows of 401 values.
import * as py from "./pyshim.js";

const { S, B, BL, BR, re, findall } = py;
const f = Math.fround;

// columns of the 369-column Tiny rows
const C_PREV_CHARS = 0, C_CUR_CHARS = 102, C_PREV_EMPTY = 204, C_CUR_EMPTY = 218;
const C_WORDS_J = 233, C_GRAMS_J = 236, C_HEAD_J = 239;
const C_PREV_HAS_CTR = 244, C_CUR_HAS_CTR = 245, C_CTR_CONT = 246, C_CUR_CTR_ONE = 247;
const PREV_ROWS = 277, CUR_ROWS = 306, N_ROWS = 16;
const C_TPL_HEAD_LAG1 = 335, C_TPL_HEAD_P0 = 347;
const HEAD_LINES = 6;
export const N_FORM = 10, N_CTX = 22;

// re.I: Python's [a-z] and literal i also match U+0130 and U+0131; /iu covers the rest (ſ, K, upper case)
const AZ = "a-zİı";
const I = "[iİı]";
const R_FORM = re(`${BL}form${S}+(?:no\\.?${S}*)?([0-9]{1,5}[0-9${AZ}\\-]*)${B}`, "i");
const R_SCHED = re(`${BL}schedule${S}+([${AZ}0-9]{1,3}(?:-[${AZ}0-9]{1,3})?)${BR}`, "i");
const R_OMB = re(`${BL}omb${S}+no\\.?${S}*([0-9]{4}${S}*-${S}*[0-9]{4})`, "i");
const R_REV = re(`${BL}rev\\.?${S}*\\(?${S}*([0-9]{1,2}${S}*[-/]${S}*[0-9]{2,4})`, "i");
const R_YEAR = re("(?<![0-9])((?:19|20)[0-9]{2})(?![0-9])");
const PAGE_WORD = `(?:page|pag(?:e|${I}na)?|se${I}te|strona|p\\.)`;
const R_PAGE_ONE = re(`${BL}${PAGE_WORD}${S}*1${BR}(?!${S}*[0-9])`, "i");
const R_PAGE_ANY = re(`${BL}${PAGE_WORD}${S}*[0-9]{1,4}${BR}`, "i");
const R_SPACES = re(`${S}+`);

function headTail(text) {
  const lines = py.splitlines(text || "").map(py.strip).filter((x) => x.length > 0);
  return [lines.slice(0, HEAD_LINES).join("\n"), lines.slice(-HEAD_LINES).join("\n")];
}
const search = (r, s) => { r.lastIndex = 0; const ok = r.test(s); r.lastIndex = 0; return ok; };
function ids(text) {
  const [head, tail] = headTail(text);
  const zone = head + "\n" + tail;
  const norm = (ms) => new Set(ms.map((m) => py.lower(m[1].replace(R_SPACES, ""))));
  return { form: norm(findall(R_FORM, zone)), sched: norm(findall(R_SCHED, zone)), omb: norm(findall(R_OMB, zone)),
    rev: norm(findall(R_REV, zone)), year: new Set(findall(R_YEAR, head).map((m) => m[1])),
    pageOne: search(R_PAGE_ONE, zone), pageAny: search(R_PAGE_ANY, zone) };
}
const changed = (a, b) => +(a.size > 0 && b.size > 0 && py.interSize(a, b) === 0);
const same = (a, b) => +(py.interSize(a, b) > 0);

export function formFeatures(texts) {
  const d = texts.map(ids), out = [];
  for (let j = 0; j < texts.length - 1; j++) {
    const a = d[j], b = d[j + 1];
    out.push(Float32Array.from([+(a.form.size > 0), +(b.form.size > 0), same(a.form, b.form), changed(a.form, b.form),
      same(a.sched, b.sched), changed(a.sched, b.sched), changed(a.omb, b.omb),
      Math.max(changed(a.rev, b.rev), changed(a.year, b.year)), +b.pageOne, +!b.pageAny]));
  }
  return out;
}

// numpy float64 reductions: pairwise sum, mean, std, median, quantile (method "linear")
function pw(a, off, n) {
  if (n < 8) { let r = 0; for (let i = 0; i < n; i++) r += a[off + i]; return r; }
  if (n <= 128) {
    const r = a.slice(off, off + 8);
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[off + i + j];
    let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
    for (; i < n; i++) res += a[off + i];
    return res;
  }
  let n2 = Math.floor(n / 2); n2 -= n2 % 8;
  return pw(a, off, n2) + pw(a, off + n2, n - n2);
}
const sum = (a) => 0 + pw(a, 0, a.length);
const mean = (a) => sum(a) / a.length;
function std(a) {
  const m = sum(a) / a.length, x = a.map((v) => (v - m) * (v - m));
  return Math.sqrt(sum(x) / a.length);
}
const sorted = (a) => Float64Array.from(a).sort();
function quantile(a, q) {
  const s = sorted(a), n = s.length;
  const vi = (n - 1) * q, lo = Math.floor(vi), hi = Math.min(lo + 1, n - 1), g = vi - lo;
  const x = s[lo], y = s[hi], d = y - x;
  return g >= 0.5 ? y - d * (1 - g) : x + d * g;
}
function median(a) {
  const s = sorted(a), n = s.length, k = n >> 1;
  return n % 2 ? s[k] : (0 + s[k - 1] + s[k]) / 2;
}
const share = (a, test) => { let k = 0; for (const v of a) if (test(v)) k++; return k / a.length; };

export function pileContext(X, F) {
  const m = X.length;
  if (!m) return [];
  const col = (c) => Float64Array.from(X, (r) => r[c]);
  const gj = col(C_GRAMS_J);
  const med = quantile(gj, 0.5);
  const order = Array.from(gj.keys()).sort((a, b) => gj[a] - gj[b] || a - b);
  const rank = new Float64Array(m);
  order.forEach((i, pos) => { rank[i] = pos / Math.max(m - 1, 1); });
  const first = (c0, c) => Float64Array.from([X[0][c0], ...X.map((r) => r[c])]);
  const hasCtr = first(C_PREV_HAS_CTR, C_CUR_HAS_CTR), empty = first(C_PREV_EMPTY, C_CUR_EMPTY);
  const chars = first(C_PREV_CHARS, C_CUR_CHARS);
  const lay = Float64Array.from(X, (r) => {
    const d = new Float64Array(N_ROWS);
    for (let k = 0; k < N_ROWS; k++) d[k] = Math.abs(r[PREV_ROWS + k] - r[CUR_ROWS + k]);
    return pw(d, 0, N_ROWS) / N_ROWS;
  });
  const layMed = median(lay);
  const pile = [Math.log1p(m + 1), mean(gj), quantile(gj, 0.1), med, quantile(gj, 0.9), share(gj, (v) => v < 0.05),
    null, null, quantile(col(C_WORDS_J), 0.5), quantile(col(C_HEAD_J), 0.5),
    share(hasCtr, (v) => v > 0.5), share(col(C_CTR_CONT), (v) => v > 0.5), share(col(C_CUR_CTR_ONE), (v) => v > 0.5),
    share(empty, (v) => v > 0.5), share(chars, (v) => v < 20), mean(lay), std(lay), null,
    quantile(col(C_TPL_HEAD_LAG1), 0.5), quantile(col(C_TPL_HEAD_P0), 0.5),
    F.length ? share(F, (r) => Math.max(r[0], r[1]) > 0.5) : 0.0, F.length ? share(F, (r) => r[3] > 0.5) : 0.0];
  return X.map((_, j) => {
    const out = new Float32Array(N_CTX);
    pile.forEach((v, k) => { if (v !== null) out[k] = f(v); });
    out[6] = f(gj[j] - med); out[7] = f(rank[j]); out[17] = f(lay[j] - layMed);
    return out;
  });
}

export function extend(X, texts) {
  const F = formFeatures(texts), C = pileContext(X, F);
  return X.map((x, j) => {
    const r = new Float32Array(x.length + N_FORM + N_CTX);
    r.set(x); r.set(F[j], x.length); r.set(C[j], x.length + N_FORM);
    return r;
  });
}
