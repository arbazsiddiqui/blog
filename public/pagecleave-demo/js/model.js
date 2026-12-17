// PageCleave Tiny: 300 gradient-boosted trees over the 369 features of each join (401 with the fix round 2 columns
// of fix2.js), read from tiny.json or tiny_fix2.json
// (format pagecleave-trees-1, see FORMAT.md in the Python package). Evaluated as scikit-learn does: go left when
// x <= threshold (a missing value follows missing_left), add the leaf values in tree order to the baseline, and
// the start probability is 1 / (1 + exp(-score)).
import { pileFeatures } from "./features.js";
import { extend } from "./fix2.js";

export class Tiny {
  constructor(doc) {
    if (doc.format !== "pagecleave-trees-1" && doc.format !== "pagecleave-trees-2") throw new Error(`unknown model format ${doc.format}`);
    if (doc.pile_adjustment) throw new Error("this reader has no pile adjustment step");
    this.baseline = doc.baseline;
    this.cut = doc.decision_cut;
    this.nFeatures = doc.n_features;
    this.trees = doc.trees.map((t) => ({ f: Int32Array.from(t.feature), t: Float64Array.from(t.threshold),
      l: Int32Array.from(t.left), r: Int32Array.from(t.right), m: Uint8Array.from(t.missing_left),
      v: Float64Array.from(t.value) }));
  }
  score(x) {
    let s = this.baseline;
    for (const t of this.trees) {
      let n = 0;
      while (t.l[n] !== -1) {
        const v = x[t.f[n]];
        n = (v !== v ? t.m[n] === 1 : v <= t.t[n]) ? t.l[n] : t.r[n];
      }
      s += t.v[n];
    }
    return s;
  }
  prob(x) { return 1 / (1 + Math.exp(-this.score(x))); }
  // texts and 224 x 224 grayscale squares of one pile, in page order. Returns the start probability of every page
  // (page 1 is always a start) and the start decisions at the model's cut.
  split(texts, grays) {
    let X = pileFeatures(texts, grays);
    if (this.nFeatures === 401) X = extend(X, texts);
    else if (this.nFeatures !== 369) throw new Error(`model expects ${this.nFeatures} features`);
    const prob = [1.0, ...X.map((x) => this.prob(x))];
    return { prob, start: prob.map((p, i) => i === 0 || p >= this.cut) };
  }
}
