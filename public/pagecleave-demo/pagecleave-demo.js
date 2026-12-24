// PageCleave demo widget: a PDF in, separate documents out, all in this tab.
// pdf.js renders each page and reads its text layer, tesseract.js reads pages without one, the features and the
// trees run in worker.js, pdf-lib writes one PDF per document. Mounts into <div id="pagecleave-demo"> and, when
// present, fills <div id="pagecleave-results"> from results.json. Every asset loads relative to this file.
const asset = (p) => new URL(p, import.meta.url).href;
const PDFJS = "lib/pdfjs-6.5.438/", TESS = "lib/tesseract.js-7.0.0/", TESS_CORE = "lib/tesseract.js-core-7.0.0/";
const DPI = 150, MIN_TEXT_CHARS = 20, THIN_TEXT_CHARS = 200, SCAN_COVER = 0.3, MAX_SIDE = 3400, MAX_PAGES = 400;
const LANGS = [["eng", "English"], ["deu", "German"], ["fra", "French"], ["spa", "Spanish"], ["ita", "Italian"],
  ["por", "Portuguese"], ["pol", "Polish"], ["nld", "Dutch"], ["ind", "Indonesian"], ["vie", "Vietnamese"],
  ["tha", "Thai"], ["hin", "Hindi"], ["jpn", "Japanese"], ["kor", "Korean"], ["chi_sim", "Chinese (Simplified)"],
  ["chi_tra", "Chinese (Traditional)"]];
// OCR as the training data was read: Tesseract's fast models (tessdata_fast 4.1.0, the Debian language packs),
// the page's language plus English, page segmentation mode 3, 150 dpi
const LANG_DATA = "https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_fast@4.1.0";
const ocrLangs = (lang) => (lang === "eng" ? "eng" : `${lang}+eng`);

import { rgbaToGray, prepare, paperWhite } from "./js/image.js";
import { stripBates } from "./js/stamps.js";

let pdfjsLib = null;
async function pdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(asset(PDFJS + "pdf.min.mjs"));
    pdfjsLib.GlobalWorkerOptions.workerSrc = asset(PDFJS + "pdf.worker.min.mjs");
  }
  return pdfjsLib;
}

// the training format of a text layer (PyMuPDF get_text, pagecleave.pages.normalize_layer): lines end in "\n" and
// the page ends with one
const normalizeLayer = (t) => {
  t = (t || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\x02/g, "-\n");
  return t && !t.endsWith("\n") ? t + "\n" : t;
};
// one page of text: items joined, a line break at each end of line
function layerText(content) {
  let out = "", lastY = null;
  for (const it of content.items) {
    if (typeof it.str !== "string") continue;
    const y = it.transform[5];
    if (lastY !== null && Math.abs(y - lastY) > Math.max(2, (it.height || 0) * 0.5) && out && !out.endsWith("\n")) out += "\n";
    out += it.str;
    if (it.hasEOL) out += "\n";
    if (it.str) lastY = y;
  }
  return normalizeLayer(out);
}
const visible = (t) => t.replace(/\s+/gu, "").length;
// A layer this short on a scan may be only a stamp (Bates number, court header). In other scripts it is kept, as OCR
// in the wrong language would replace good text with noise.
const maybeStamp = (t) => visible(t) < THIN_TEXT_CHARS && [...t].every((c) => c < "\u0250" || !/\p{L}/u.test(c));
// a picture over a third or so of the page makes it a scan; a logo or a signature does not
async function isScan(page) {
  const { fnArray, argsArray } = await page.getOperatorList(), O = pdfjsLib.OPS, [x0, y0, x1, y1] = page.view, stack = [];
  const det = (m) => (m ? Math.abs(m[0] * m[3] - m[1] * m[2]) : 1);
  let scale = 1, area = 0;
  fnArray.forEach((f, i) => {
    const a = argsArray[i];
    if (f === O.save) stack.push(scale);
    else if (f === O.restore || f === O.paintFormXObjectEnd) scale = stack.pop() ?? scale;
    else if (f === O.transform) scale *= det(a);
    else if (f === O.paintFormXObjectBegin) { stack.push(scale); scale *= det(a[0]); }
    else if (f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject) area += scale;
    else if (f === O.paintImageXObjectRepeat) area += scale * Math.abs(a[1] * a[2]) * a[3].length / 2;
  });
  return area >= SCAN_COVER * (x1 - x0) * (y1 - y0);
}

let splitWorker = null, splitSeq = 0;
function runSplit(texts, grays) {
  splitWorker ||= new Worker(asset("worker.js"), { type: "module" });
  const id = ++splitSeq;
  return new Promise((resolve, reject) => {
    const on = ({ data }) => {
      if (data.id !== id) return;
      splitWorker.removeEventListener("message", on);
      data.error ? reject(new Error(data.error)) : resolve(data);
    };
    splitWorker.addEventListener("message", on);
    splitWorker.addEventListener("error", (e) => reject(new Error(e.message || "worker failed")), { once: true });
    const bufs = grays.map((g) => g.slice().buffer);
    splitWorker.postMessage({ id, texts, grays: bufs }, bufs);
  });
}

// tesseract.js puts a space between Chinese, Japanese and Thai characters; the command-line Tesseract that read the
// training pages does not
const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\u3000-\\u303f\\uff00-\\uffef";
const CJK_GAP = new RegExp(`(?<=[${CJK}]) (?=[${CJK}])`, "gu");
const joinCjk = (t) => t.replace(CJK_GAP, "");

let ocrWorker = null, ocrLang = null;
async function ocrPage(canvas, lang, onProgress) {
  if (!ocrWorker || ocrLang !== lang) {
    if (ocrWorker) await ocrWorker.terminate();
    const mod = await import(asset(TESS + "tesseract.esm.min.js"));
    const createWorker = mod.createWorker || mod.default.createWorker;
    ocrWorker = await createWorker(ocrLangs(lang), 1, {
      workerPath: asset(TESS + "worker.min.js"), corePath: asset(TESS_CORE), langPath: LANG_DATA, gzip: false,
      workerBlobURL: false, logger: (m) => onProgress && onProgress(m),
    });
    await ocrWorker.setParameters({ tessedit_pageseg_mode: "3", user_defined_dpi: String(DPI) });
    ocrLang = lang;
  }
  const { data } = await ocrWorker.recognize(canvas);
  return joinCjk(data.text || "");
}

async function renderPage(page, scale) {
  let vp = page.getViewport({ scale });
  const side = Math.max(vp.width, vp.height);
  if (side > MAX_SIDE) vp = page.getViewport({ scale: scale * MAX_SIDE / side });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(vp.width)); canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport: vp, background: "rgb(255,255,255)" }).promise;
  return canvas;
}
// the page as OCR reads it: grey, with the paper white point the package applies before Tesseract
function greyCanvas(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const g = paperWhite(rgbaToGray(img.data, canvas.width, canvas.height));
  for (let i = 0, j = 0; i < g.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = g[i]; img.data[j + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
function thumbOf(canvas, w = 160) {
  const t = document.createElement("canvas");
  t.width = w; t.height = Math.max(1, Math.round(canvas.height * w / canvas.width));
  const g = t.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(canvas, 0, 0, t.width, t.height);
  return t.toDataURL("image/jpeg", 0.8);
}

// fanned three-page stack, used on the sample cards and the drop tile
const fan = (srcs) => `<span class="pc-fan">${srcs.map((u, k) => `<img alt="" src="${u}" style="--k:${k}" loading="lazy">`).join("")}</span>`;
const HUES = [255, 150, 70, 300, 200, 110];
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const plural = (n, w, many = w + "s") => `${n} ${n === 1 ? w : many}`;
// a page whose chance of starting a document sits in this band is shown as worth a second look
const UNSURE_LO = 0.2, UNSURE_HI = 0.8;
const PAPERLESS = "https://github.com/arbazsiddiqui/pagecleave#paperless-ngx";
const VIEW_HEIGHT = 1600, VIEW_CACHE = 12;

function mount(root) {
  root.classList.add("pc");
  root.innerHTML = `
    <div class="pc-pick" data-pick>
      <div class="pc-cards" data-samples>
        <label class="pc-card pc-drop" data-drop tabindex="0">
          <input type="file" accept="application/pdf,.pdf" data-file hidden>
          <span class="pc-art"><span class="pc-plus" aria-hidden="true"></span></span>
          <b>Your PDF</b><small>Drop it here or choose a file</small>
        </label>
      </div>
      <div class="pc-opts">
        <label class="pc-opt">OCR language <select data-lang>${LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</select></label>
        <label class="pc-opt"><input type="checkbox" data-ocr checked> Read pages without text</label>
        <span class="pc-opt pc-quiet">Nothing leaves this tab.</span>
      </div>
    </div>
    <div class="pc-work" data-work hidden>
      <div class="pc-pile" data-pile aria-hidden="true"></div>
      <div class="pc-progress"><p class="pc-status" data-status role="status" aria-live="polite"></p><div class="pc-bar"><div data-bar></div></div></div>
    </div>
    <p class="pc-error" data-error role="alert" hidden></p>
    <div class="pc-result" data-result hidden>
      <div class="pc-head">
        <p class="pc-big" data-big></p>
        <div class="pc-actions">
          <button class="pc-btn pc-ghost" data-undo hidden aria-keyshortcuts="Control+Z Meta+Z">Undo</button>
          <button class="pc-btn pc-ghost" data-reset hidden>Reset to model's splits</button>
          <button class="pc-btn pc-ghost" data-again>Try another</button>
          <button class="pc-btn pc-primary" data-all>Download all</button>
        </div>
      </div>
      <p class="pc-meta" data-meta></p>
      <p class="pc-check" data-check></p>
      <div class="pc-strip" data-strip></div>
      <p class="pc-next">Do this automatically for every scan: <a href="${PAPERLESS}" target="_blank" rel="noopener">add PageCleave to Paperless-ngx ↗</a></p>
    </div>
    <dialog class="pc-view" data-view aria-labelledby="pc-view-title">
      <div class="pc-view-bar">
        <p class="pc-view-title" id="pc-view-title" data-vtitle></p>
        <button class="pc-x" data-vclose aria-label="Close"></button>
      </div>
      <div class="pc-view-stage">
        <figure class="pc-vpane" data-vprev><div class="pc-vmat"><div class="pc-vpage"></div></div><figcaption></figcaption></figure>
        <div class="pc-vseam"><p data-vstate></p><button class="pc-btn" data-vtoggle aria-keyshortcuts="S"></button></div>
        <figure class="pc-vpane" data-vcur><div class="pc-vmat"><div class="pc-vpage"></div></div><figcaption></figcaption></figure>
      </div>
      <div class="pc-view-foot">
        <button class="pc-btn pc-ghost" data-vstep="-1" aria-keyshortcuts="ArrowLeft">← Previous</button>
        <p class="pc-hint"><kbd>←</kbd> <kbd>→</kbd> step <span>·</span> <kbd>S</kbd> split or join <span>·</span> <kbd>Esc</kbd> close</p>
        <button class="pc-btn pc-ghost" data-vstep="1" aria-keyshortcuts="ArrowRight">Next →</button>
      </div>
    </dialog>`;
  const $ = (q) => root.querySelector(q);
  const pick = $("[data-pick]"), work = $("[data-work]"), result = $("[data-result]"), pile = $("[data-pile]");
  const status = $("[data-status]"), barFill = $("[data-bar]"), errorLine = $("[data-error]");
  const say = (msg, frac) => {
    status.textContent = msg;
    if (frac != null) barFill.style.transform = `scaleX(${Math.max(0, Math.min(1, frac)).toFixed(3)})`;
  };
  const view = (v) => {
    // the reading view keeps the height of what it replaces, so the page below does not jump
    if (v === "work") work.style.minHeight = `${Math.max(pick.offsetHeight, result.offsetHeight, 192)}px`;
    pick.hidden = v !== "pick"; work.hidden = v !== "work"; result.hidden = v !== "result";
    if (v !== "pick") errorLine.hidden = true;
  };
  const state = { busy: false, pages: [], starts: new Set(), model: new Set(), bytes: null, name: "", timings: {}, past: [], future: [], doc: null };
  window.__pagecleave = state;
  // for timing from the console: median ms a page of features plus trees over reps runs of the loaded pile
  state.bench = async (reps = 5) => {
    const ms = [];
    for (let i = 0; i < reps; i++) ms.push((await runSplit(state.pages.map((p) => p.text), state.grays)).ms);
    ms.sort((a, b) => a - b);
    return { pages: state.pages.length, msPerPage: ms[reps >> 1] / state.pages.length, runs: ms };
  };
  const langSel = $("[data-lang]"), ocrBox = $("[data-ocr]");
  const navLang = (navigator.language || "").toLowerCase();
  const guess = { de: "deu", fr: "fra", es: "spa", it: "ita", pt: "por", pl: "pol", nl: "nld", id: "ind", vi: "vie",
    th: "tha", hi: "hin", ja: "jpn", ko: "kor", "zh-tw": "chi_tra", "zh-hk": "chi_tra", zh: "chi_sim" };
  langSel.value = guess[navLang] || guess[navLang.slice(0, 2)] || "eng";

  fetch(asset("samples/samples.json")).then((r) => r.json()).then((list) => {
    const box = $("[data-samples]"), dropTile = $("[data-drop]");
    for (const s of list) {
      const b = document.createElement("button");
      b.className = "pc-card";
      b.innerHTML = `<span class="pc-art">${fan((s.thumbs || []).map((t) => asset("samples/" + t)).reverse())}</span><b></b><small></small>`;
      b.querySelector("b").textContent = s.title;
      b.querySelector("small").textContent = s.meta;
      b.onclick = async () => {
        if (state.busy) return;
        langSel.value = s.lang;
        const r = await fetch(asset("samples/" + s.file));
        run(new Uint8Array(await r.arrayBuffer()), s.file);
      };
      box.insertBefore(b, dropTile);
    }
  }).catch(() => {});

  const fileIn = $("[data-file]"), drop = $("[data-drop]");
  fileIn.onchange = async () => { const f = fileIn.files[0]; if (f) run(new Uint8Array(await f.arrayBuffer()), f.name); fileIn.value = ""; };
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileIn.click(); } });
  // a PDF can be dropped anywhere on the widget
  root.addEventListener("dragover", (e) => { e.preventDefault(); root.classList.add("over"); });
  root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("over"); });
  root.addEventListener("drop", async (e) => {
    e.preventDefault(); root.classList.remove("over");
    const f = [...e.dataTransfer.files].find((x) => x.type === "application/pdf" || /\.pdf$/i.test(x.name));
    if (f) run(new Uint8Array(await f.arrayBuffer()), f.name);
    else fail("That is not a PDF. Drop a .pdf file.");
  });
  const fail = (msg) => { view("pick"); errorLine.textContent = msg; errorLine.hidden = false; };

  // the reading pile: each rendered page lands on top, slightly askew
  function addToPile(src, i) {
    const img = document.createElement("img");
    img.src = src; img.alt = "";
    const r = Math.sin(i * 12.9898) * 43758.5453;
    img.style.setProperty("--r", `${((r - Math.floor(r)) * 6 - 3).toFixed(2)}deg`);
    pile.append(img);
    while (pile.children.length > 6) pile.firstElementChild.remove();
    pile.dataset.count = i;
  }

  async function run(bytes, name) {
    if (state.busy) return;
    state.busy = true;
    root.classList.add("busy");
    pile.replaceChildren(); say("Opening the PDF", 0);
    view("work");
    const lang = langSel.value, useOcr = ocrBox.checked;
    const T = { render: 0, text: 0, ocr: 0, ocrPages: 0, prepare: 0 };
    let task = null, ok = false;
    if (state.doc) { state.doc.destroy().catch(() => {}); state.doc = null; }
    shown.clear();
    try {
      const lib = await pdfjs();
      task = lib.getDocument({ data: bytes.slice(), cMapUrl: asset(PDFJS + "cmaps/"), cMapPacked: true,
        standardFontDataUrl: asset(PDFJS + "standard_fonts/"), wasmUrl: asset(PDFJS + "wasm/"),
        iccUrl: asset(PDFJS + "iccs/"), isEvalSupported: false });
      const pdf = await task.promise;
      const n = pdf.numPages;
      if (n > MAX_PAGES) throw new Error(`This PDF has ${n} pages. The demo takes up to ${MAX_PAGES}.`);
      const pages = [], grays = [];
      for (let i = 1; i <= n; i++) {
        say(`Reading page ${i} of ${n}`, (i - 1) / n);
        const page = await pdf.getPage(i);
        let t = performance.now();
        const canvas = await renderPage(page, DPI / 72);
        T.render += performance.now() - t; t = performance.now();
        const rgba = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        grays.push(prepare(rgbaToGray(rgba, canvas.width, canvas.height), canvas.width, canvas.height));
        T.prepare += performance.now() - t; t = performance.now();
        const text = layerText(await page.getTextContent());
        T.text += performance.now() - t;
        pages.push({ n: i, thumb: thumbOf(canvas), text, source: visible(text) ? "text layer" : "none",
          read: visible(text) < MIN_TEXT_CHARS || (useOcr && maybeStamp(text) && await isScan(page)) });
        addToPile(pages[i - 1].thumb, i);
        page.cleanup();
      }
      const need = useOcr ? pages.filter((p) => p.read) : [];
      for (let k = 0; k < need.length; k++) {
        const p = need[k];
        const label = `Reading the text of page ${p.n} (${k + 1} of ${need.length})`;
        say(ocrLang === lang ? label : "Loading the OCR model for " + LANGS.find((x) => x[0] === lang)[1], k / need.length);
        const page = await pdf.getPage(p.n);
        const canvas = greyCanvas(await renderPage(page, DPI / 72));
        const t = performance.now();
        const layer = visible(p.text) < MIN_TEXT_CHARS ? null : p.text;   // a stamp, or a short page: keep it unless OCR reads far more
        const text = await ocrPage(canvas, lang, (m) => {
          if (m.status === "recognizing text") say(label, (k + m.progress) / need.length);
          else if (m.status && m.status.startsWith("load")) say("Loading the OCR model", (k + (m.progress || 0) * 0.5) / need.length);
        }).catch((e) => { if (layer === null) throw e; return ""; });
        T.ocr += performance.now() - t; T.ocrPages++;
        if (layer !== null && visible(text) <= 2 * visible(layer)) { page.cleanup(); continue; }
        p.text = text;
        p.source = "OCR";
        page.cleanup();
      }
      say("Splitting", 1);
      const res = await runSplit(stripBates(pages.map((p) => p.text)), grays);
      pages.forEach((p, i) => { p.prob = res.prob[i]; });
      Object.assign(state, { pages, grays, bytes, name, cut: res.cut, lang, ocr: useOcr });
      state.model = new Set(res.start.map((s, i) => (s ? i : -1)).filter((i) => i >= 0));
      state.starts = new Set(state.model);
      state.past = []; state.future = [];
      state.doc = task;
      state.timings = { ...T, split: res.ms, pages: n };
      const from = pile.getBoundingClientRect();
      view("result");
      draw({ from });
      ok = true;
    } catch (e) {
      console.error(e);
      fail(/password/i.test(e.message) ? "This PDF is password protected." : `Could not read this PDF. ${e.message}`);
    } finally {
      if (task && !ok) task.destroy().catch(() => {});
      state.runs = (state.runs || 0) + 1;
      state.busy = false;
      root.classList.remove("busy");
      if (!ok && !result.hidden) view("pick");
    }
  }

  const ranges = () => {
    const s = [...state.starts].sort((a, b) => a - b);
    return s.map((a, k) => [a, (k + 1 < s.length ? s[k + 1] : state.pages.length) - 1]);
  };
  const strip = $("[data-strip]");
  const unsure = (i) => i > 0 && state.pages[i].prob >= UNSURE_LO && state.pages[i].prob < UNSURE_HI;
  const chanceText = (i) => (i === 0 ? "the first page" : `${Math.round(state.pages[i].prob * 100)}% chance this page starts a new document`);
  const scoreHelp = () => `The model's chance that this page starts a new document. ${(state.cut ?? 0.48).toFixed(2)} or more starts one. ` +
    `Amber means between ${UNSURE_LO.toFixed(2)} and ${UNSURE_HI.toFixed(2)}: worth a look.`;
  function seam(i) {
    const b = document.createElement("button");
    const on = state.starts.has(i);
    b.className = "pc-seam" + (on ? " on" : "") + (on !== state.model.has(i) ? " edited" : "") + (unsure(i) ? " unsure" : "");
    b.dataset.i = i;
    b.setAttribute("aria-label", on ? `Join pages ${i} and ${i + 1}` : `Split between pages ${i} and ${i + 1}`);
    b.setAttribute("aria-pressed", on);
    if (on) b.innerHTML = `<span class="pc-handle"></span>`;
    return b;
  }
  // draw the documents; opts.from animates the pages out of the reading pile, otherwise pages glide from where
  // they were (after an edit)
  function draw(opts = {}) {
    const n = state.pages.length, R = ranges(), T = state.timings;
    const old = new Map();
    if (!opts.from) for (const f of strip.querySelectorAll(".pc-page")) old.set(f.dataset.i, f.getBoundingClientRect());
    const ms = Math.max(1, Math.round(T.split));
    $("[data-big]").innerHTML = `<span>${plural(R.length, "document")} <i>·</i></span> <span>${plural(n, "page")} <i>·</i></span> <span>${ms} ms</span>`;
    const src = state.pages.some((p) => p.source === "OCR") ? (state.pages.every((p) => p.source === "OCR") ? "Text read with OCR" : "Text from the PDF and OCR") : "Text from the PDF";
    $("[data-meta]").textContent = `${src}, ${(T.split / n).toFixed(1)} ms a page to split` +
      (T.ocrPages ? `, OCR ${(T.ocr / T.ocrPages / 1000).toFixed(1)} s a page` : "") +
      `. Click a page to see it large. Click between two pages to split or join, or drag a split to move it.`;
    const changed = [...state.starts].some((i) => !state.model.has(i)) || [...state.model].some((i) => !state.starts.has(i));
    $("[data-reset]").hidden = !changed;
    $("[data-undo]").hidden = !state.past.length;
    drawCheck();
    strip.replaceChildren();
    R.forEach(([a, b], k) => {
      if (a > 0) strip.append(seam(a));
      const g = document.createElement("section");
      g.className = "pc-group";
      g.style.setProperty("--h", HUES[k % HUES.length]);
      g.style.setProperty("--k", k);
      g.setAttribute("aria-label", `Document ${k + 1}, ${a === b ? `page ${a + 1}` : `pages ${a + 1} to ${b + 1}`}`);
      g.innerHTML = `<header><b>${k + 1}</b><span>${plural(b - a + 1, "page")}</span><button class="pc-dl">Download</button></header><div class="pc-pages"></div>`;
      g.querySelector(".pc-dl").onclick = () => download([[a, b]], k);
      const box = g.querySelector(".pc-pages");
      for (let i = a; i <= b; i++) {
        if (i > a) box.append(seam(i));
        const p = state.pages[i], fig = document.createElement("figure");
        fig.className = "pc-page" + (i === a ? " first" : "") + (unsure(i) ? " unsure" : "");
        fig.dataset.i = i;
        fig.tabIndex = 0;
        fig.setAttribute("role", "button");
        fig.setAttribute("aria-label", `Page ${p.n}, ${chanceText(i)}${unsure(i) ? ", worth checking" : ""}. Open it large.`);
        fig.title = `Page ${p.n}: ${chanceText(i)}. Click to see it large.`;
        const img = new Image();
        img.src = p.thumb; img.alt = "";
        fig.append(img);
        fig.insertAdjacentHTML("beforeend", `<figcaption><span>${p.n}</span><span class="pc-p">${i === 0 ? "start" : p.prob.toFixed(2)}</span></figcaption>`);
        fig.querySelector(".pc-p").title = scoreHelp();
        box.append(fig);
      }
      strip.append(g);
    });
    if (reduced()) return;
    const ease = "cubic-bezier(0.16, 1, 0.3, 1)";
    if (opts.from) {
      // one stack slides apart: every page starts on the pile, groups leave in order, gaps open at the splits
      const fx = opts.from.left + opts.from.width / 2, fy = opts.from.top + opts.from.height / 2;
      const groups = [...strip.querySelectorAll(".pc-group")];
      const step = Math.min(45, 180 / Math.max(1, groups.length - 1));
      strip.classList.remove("enter"); void strip.offsetWidth; strip.classList.add("enter");
      strip.style.setProperty("--step", `${step}ms`);
      let count = 0;
      groups.forEach((g, k) => {
        for (const f of g.querySelectorAll(".pc-page")) {
          if (++count > 80) return;
          const r = f.getBoundingClientRect(), i = +f.dataset.i;
          const rot = (Math.sin(i * 7.31) * 3).toFixed(2);
          f.animate([{ transform: `translate(${fx - (r.left + r.width / 2)}px, ${fy - (r.top + r.height / 2)}px) scale(0.9) rotate(${rot}deg)`, opacity: 0.9 },
            { transform: "none", opacity: 1 }], { duration: 380, delay: k * step + Math.min(i - +g.querySelector(".pc-page").dataset.i, 4) * 6, easing: ease, fill: "backwards" });
        }
      });
      $("[data-big]").animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 360, delay: 120, easing: ease, fill: "backwards" });
    } else if (old.size) {
      for (const f of strip.querySelectorAll(".pc-page")) {
        const o = old.get(f.dataset.i);
        if (!o) continue;
        const r = f.getBoundingClientRect(), dx = o.left - r.left, dy = o.top - r.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) continue;
        f.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: ease });
      }
    }
  }

  // every edit is a step: Undo (Ctrl+Z) walks back one, Ctrl+Shift+Z or Ctrl+Y walks forward again
  function commit(next) {
    const same = next.size === state.starts.size && [...next].every((i) => state.starts.has(i));
    if (same) return;
    state.past.push(state.starts); state.future = []; state.starts = next;
    redraw();
  }
  const toggle = (i) => { const s = new Set(state.starts); s.has(i) ? s.delete(i) : s.add(i); commit(s); };
  function undo() { if (!state.past.length) return; state.future.push(state.starts); state.starts = state.past.pop(); redraw(); }
  function redo() { if (!state.future.length) return; state.past.push(state.starts); state.starts = state.future.pop(); redraw(); }
  function redraw() { draw(); if (view$.open) showView(); }
  document.addEventListener("keydown", (e) => {
    if (!root.isConnected || result.hidden || state.busy || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.target.closest && e.target.closest("input, select, textarea")) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
  });

  // the line that says which splits deserve a second look
  function drawCheck() {
    const box = $("[data-check]"), U = state.pages.map((_, i) => i).filter(unsure);
    box.replaceChildren(); box.classList.toggle("calm", !U.length);
    if (!U.length) { box.textContent = `Every split is clear-cut: no page scores between ${UNSURE_LO.toFixed(2)} and ${UNSURE_HI.toFixed(2)}.`; return; }
    const kinds = new Set(U.map((i) => state.starts.has(i)));
    const noun = kinds.size > 1 ? ["boundary", "boundaries"] : kinds.has(true) ? ["split", "splits"] : ["join", "joins"];
    const b = document.createElement("b");
    b.textContent = `${plural(U.length, ...noun)} worth checking:`;
    box.append(b, ` ${U.length === 1 ? "page" : "pages"} `);
    U.slice(0, 12).forEach((i, k) => {
      if (k) box.append(k === Math.min(U.length, 12) - 1 && U.length <= 12 ? " and " : ", ");
      const a = document.createElement("button");
      a.className = "pc-link"; a.textContent = state.pages[i].n;
      a.title = `Open page ${state.pages[i].n}: ${chanceText(i)}`;
      a.onclick = () => openView(i);
      box.append(a);
    });
    if (U.length > 12) box.append(` and ${U.length - 12} more`);
    box.append(document.createTextNode(". "));
    const why = document.createElement("span");
    why.className = "pc-why"; why.textContent = "Amber scores sit near the line."; why.title = scoreHelp();
    box.append(why);
  }

  // the page viewer: the page large, the page before it beside it, and the split between them as one button
  const view$ = $("[data-view]"), vPrev = $("[data-vprev]"), vCur = $("[data-vcur]");
  const shown = new Map();
  let at = 0, viewSeq = 0;
  function openView(i) {
    if (state.busy || !state.pages.length) return;
    at = Math.max(0, Math.min(state.pages.length - 1, i));
    showView();
    if (!view$.open) view$.showModal();
  }
  const docOf = (i) => { const R = ranges(); const k = R.findIndex(([a, b]) => i >= a && i <= b); return { k, a: R[k][0], b: R[k][1] }; };
  async function pageImage(i) {
    if (shown.has(i)) { const c = shown.get(i); shown.delete(i); shown.set(i, c); return c; }
    const pdf = await state.doc.promise, page = await pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const c = await renderPage(page, Math.min(4, VIEW_HEIGHT / vp.height));
    page.cleanup();
    c.className = "pc-vcanvas"; c.setAttribute("role", "img"); c.setAttribute("aria-label", `Page ${i + 1}`);
    shown.set(i, c);
    while (shown.size > VIEW_CACHE) shown.delete(shown.keys().next().value);
    return c;
  }
  function fill(fig, i, seq) {
    const holder = fig.querySelector(".pc-vpage"), cap = fig.querySelector("figcaption");
    fig.hidden = i < 0;
    if (i < 0) return;
    const d = docOf(i);
    fig.style.setProperty("--h", HUES[d.k % HUES.length]);
    cap.textContent = `Page ${state.pages[i].n} · document ${d.k + 1}, page ${i - d.a + 1} of ${d.b - d.a + 1}`;
    if (holder.dataset.i === String(i) && holder.querySelector("canvas")) return;
    holder.dataset.i = i;
    const ph = new Image(); ph.src = state.pages[i].thumb; ph.alt = ""; ph.className = "pc-vthumb";
    holder.replaceChildren(ph);
    if (!state.doc) return;
    pageImage(i).then((c) => { if (seq === viewSeq && holder.dataset.i === String(i)) holder.replaceChildren(c); }).catch(() => {});
  }
  function showView() {
    const seq = ++viewSeq, p = state.pages[at], n = state.pages.length, split = state.starts.has(at);
    const title = $("[data-vtitle]");
    title.replaceChildren(`Page ${p.n} of ${n}`);
    if (at > 0) {
      const chip = document.createElement("span");
      chip.className = "pc-chip" + (unsure(at) ? " unsure" : "");
      chip.textContent = `${p.prob.toFixed(2)}${unsure(at) ? " · worth checking" : ""}`;
      chip.title = scoreHelp();
      title.append(chip);
    }
    fill(vPrev, at - 1, seq);
    fill(vCur, at, seq);
    view$.classList.toggle("split", split);
    view$.classList.toggle("solo", at === 0);
    const d = docOf(at), stateLine = $("[data-vstate]"), btn = $("[data-vtoggle]");
    btn.hidden = at === 0;
    if (at === 0) stateLine.textContent = "The first page starts document 1.";
    else if (split) { stateLine.textContent = `Page ${p.n} starts document ${d.k + 1}.`; btn.textContent = `Join with page ${p.n - 1}`; }
    else { stateLine.textContent = `Page ${p.n} continues document ${d.k + 1}.`; btn.textContent = "Split here"; }
    btn.className = "pc-btn " + (split ? "pc-ghost" : "pc-primary");
    view$.querySelector('[data-vstep="-1"]').disabled = at === 0;
    view$.querySelector('[data-vstep="1"]').disabled = at === n - 1;
  }
  $("[data-vtoggle]").onclick = () => { if (at > 0) toggle(at); };
  $("[data-vclose]").onclick = () => view$.close();
  view$.querySelectorAll("[data-vstep]").forEach((b) => { b.onclick = () => openView(at + +b.dataset.vstep); });
  view$.addEventListener("click", (e) => { if (e.target === view$) view$.close(); });
  view$.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); openView(at + (e.key === "ArrowRight" ? 1 : -1)); }
    else if (e.key.toLowerCase() === "s" && at > 0) { e.preventDefault(); toggle(at); }
  });
  // on touch screens a sideways swipe steps through the pages
  let swipe = null;
  const stage = view$.querySelector(".pc-view-stage");
  stage.addEventListener("touchstart", (e) => { if (e.touches.length === 1) swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    if (!swipe) return;
    const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) openView(at + (dx < 0 ? 1 : -1));
  });
  view$.addEventListener("close", () => strip.querySelector(`.pc-page[data-i="${at}"]`)?.focus({ preventScroll: false }));

  // splits: click a seam to toggle, drag a split to move it; it snaps to the nearest gap
  let drag = null;
  const seamAt = (x, y) => {
    let best = null, bd = Infinity;
    for (const s of strip.querySelectorAll(".pc-seam")) {
      const r = s.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = Math.hypot((x - cx) * 1, (y - cy) * 1.6);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  };
  strip.addEventListener("pointerdown", (e) => {
    const s = e.target.closest(".pc-seam");
    if (!s || state.busy) return;
    e.preventDefault();
    drag = { from: +s.dataset.i, x: e.clientX, y: e.clientY, moved: false, target: null, on: s.classList.contains("on"), el: s };
    strip.setPointerCapture(e.pointerId);
  });
  strip.addEventListener("pointermove", (e) => {
    if (!drag || !drag.on) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    strip.classList.add("dragging");
    drag.el.classList.add("lifted");
    const t = seamAt(e.clientX, e.clientY);
    if (drag.target && drag.target !== t) drag.target.classList.remove("target");
    drag.target = t;
    if (t && +t.dataset.i !== drag.from && !t.classList.contains("on")) t.classList.add("target");
  });
  const end = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    strip.classList.remove("dragging");
    d.el.classList.remove("lifted");
    if (d.target) d.target.classList.remove("target");
    if (e.type === "pointercancel") return;
    if (d.moved && d.target) {
      const to = +d.target.dataset.i;
      if (to !== d.from && !state.starts.has(to)) { const s = new Set(state.starts); s.delete(d.from); s.add(to); commit(s); }
    } else if (!d.moved) toggle(d.from);
  };
  strip.addEventListener("pointerup", end);
  strip.addEventListener("pointercancel", end);
  strip.addEventListener("keydown", (e) => {
    const s = e.target.closest(".pc-seam");
    if (!s || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    const i = +s.dataset.i;
    toggle(i);
    strip.querySelector(`.pc-seam[data-i="${i}"]`)?.focus();
  });
  // a page opens large, next to the page before it
  strip.addEventListener("click", (e) => { const f = e.target.closest(".pc-page"); if (f) openView(+f.dataset.i); });
  strip.addEventListener("keydown", (e) => {
    const f = e.target.closest(".pc-page");
    if (f && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openView(+f.dataset.i); }
  });
  $("[data-reset]").onclick = () => commit(new Set(state.model));
  $("[data-undo]").onclick = () => undo();
  $("[data-again]").onclick = () => { if (!state.busy) view("pick"); };
  $("[data-all]").onclick = () => download(ranges(), null);

  let pdfLib = null;
  async function download(list, only) {
    pdfLib ||= await import(asset("lib/pdf-lib-1.17.1/pdf-lib.esm.min.js"));
    const { PDFDocument } = pdfLib;
    const src = await PDFDocument.load(state.bytes, { ignoreEncryption: true });
    const stem = state.name.replace(/\.pdf$/i, "") || "pile";
    const all = ranges();
    for (const [a, b] of list) {
      const k = only ?? all.findIndex((r) => r[0] === a);
      const out = await PDFDocument.create();
      const idx = Array.from({ length: b - a + 1 }, (_, j) => a + j);
      for (const p of await out.copyPages(src, idx)) out.addPage(p);
      const blob = new Blob([await out.save()], { type: "application/pdf" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${stem}-${String(k + 1).padStart(2, "0")}-p${a + 1}-${b + 1}.pdf`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      state.lastDownload = { name: link.download, bytes: blob.size, pages: idx.length };
      if (list.length > 1) await new Promise((r) => setTimeout(r, 350));
    }
  }
}

async function mountResults(root) {
  try {
    const r = await (await fetch(asset("results.json"), { cache: "no-cache" })).json();
    if (!r.rows || !r.rows.length) { root.innerHTML = `<p class="pc-fine"></p>`; root.firstChild.textContent = r.empty || ""; return; }
    const t = document.createElement("table");
    t.innerHTML = `<thead><tr>${r.columns.map((c) => `<th></th>`).join("")}</tr></thead><tbody></tbody>`;
    t.querySelectorAll("th").forEach((th, i) => { th.textContent = r.columns[i]; });
    for (const row of r.rows) {
      const tr = document.createElement("tr");
      if (row.bold) tr.className = "pc-ours";
      for (const v of row.cells) { const td = document.createElement("td"); td.textContent = v; tr.append(td); }
      t.tBodies[0].append(tr);
    }
    root.innerHTML = "";
    if (r.caption) { const p = document.createElement("p"); p.textContent = r.caption; root.append(p); }
    root.append(t);
    if (r.note) { const p = document.createElement("p"); p.className = "pc-fine"; p.textContent = r.note; root.append(p); }
  } catch { root.textContent = ""; }
}

// mount now, and again after Astro's client-side navigation brings the page back
function boot() {
  const el = document.getElementById("pagecleave-demo");
  if (el && !el.dataset.mounted) { el.dataset.mounted = "1"; mount(el); }
  const res = document.getElementById("pagecleave-results");
  if (res && !res.dataset.mounted) { res.dataset.mounted = "1"; mountResults(res); }
}
boot();
document.addEventListener("astro:page-load", boot);
