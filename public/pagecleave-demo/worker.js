// Features and trees off the main thread. Messages: {texts, grays} -> {prob, start, ms, perPage}.
import { Tiny } from "./js/model.js";

let model = null;
const ready = fetch(new URL("./model/tiny_fix2.json", import.meta.url))
  .then((r) => { if (!r.ok) throw new Error(`model: HTTP ${r.status}`); return r.json(); })
  .then((doc) => { model = new Tiny(doc); });
// Hugging Face counts a download when the model's config.yaml is requested, so a browser run counts like a pip install.
fetch("https://huggingface.co/arbazsiddiqui/pagecleave/resolve/main/config.yaml", { method: "HEAD", mode: "no-cors" }).catch(() => {});

self.onmessage = async ({ data }) => {
  try {
    await ready;
    const t0 = performance.now();
    const grays = data.grays.map((b) => new Uint8Array(b));
    const { prob, start } = model.split(data.texts, grays);
    const ms = performance.now() - t0;
    self.postMessage({ id: data.id, prob, start, cut: model.cut, ms });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e && e.message || e) });
  }
};
