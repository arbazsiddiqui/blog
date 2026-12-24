// Bates stamps: the running number printed on every page of a legal production ("SMITH_000123"). It counts straight
// through the whole stack, so it says nothing about where a document ends, but it reads like the page numbers of one
// long document. stripBates removes it, and the words that travel with it. Same rules as pagecleave/_stamps.py.
const MIN_PAGES = 4, SHARE = 0.8;
// letters and a zero-padded number; the first group is the character before (no lookbehind, for older Safari)
const BATES = /(^|[^A-Za-z0-9])[A-Z][A-Z0-9&.]*(?:[ _-][A-Z][A-Z0-9&.]*){0,3}?[ _.-]{0,2}?(0[0-9]{4,9})(?![A-Za-z0-9])/g;
const stamps = (s) => [...s.matchAll(BATES)].map((m) => ({ start: m.index + m[1].length, end: m.index + m[0].length, num: Number(m[2]) }));

export function stripBates(texts) {
  const n = texts.length;
  if (n < MIN_PAGES) return texts;
  const offsets = new Map();
  texts.forEach((t, i) => {
    for (const off of new Set(stamps(t || "").map((s) => s.num - i))) offsets.set(off, (offsets.get(off) || 0) + 1);
  });
  let off = 0, hits = 0;
  for (const [o, h] of offsets) if (h > hits || (h === hits && o < off)) { off = o; hits = h; }
  if (hits < SHARE * n) return texts;
  const rest = new Map();
  const cut = texts.map((t, i) => {
    const lines = (t || "").split("\n").map((line) => {
      const s = stamps(line).find((x) => x.num === off + i);
      return s ? [(line.slice(0, s.start) + line.slice(s.end)).trim(), true] : [line, false];
    });
    for (const key of new Set(lines.map(([s]) => s.trim()).filter(Boolean))) rest.set(key, (rest.get(key) || 0) + 1);
    return lines;
  });
  // what is left of the stamp's own line goes too when it is the same on most pages
  return cut.map((lines) => lines.filter(([s, stamped]) => !(stamped && (!s || rest.get(s) >= SHARE * n))).map(([s]) => s).join("\n"));
}
