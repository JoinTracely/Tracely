/* A PDF's text, with no dependency.
 *
 * The reports a student most wants (WHO, World Bank, OECD, IEA, a central
 * bank) are often only PDFs, and the source judge could not open one: 44 of
 * the 310 judged sources (eval/goldset). This reads the text a PDF carries.
 * It does not render, and it does not read a scan: a picture of a page has no
 * text, and answers "".
 *
 * How: every "N G obj" in the file is found by scanning, never through the
 * cross-reference table, so a download cut short at the byte cap still reads.
 * Pages are walked in order, and each page's text operators are run far enough
 * to know which characters are shown and where a word or a line ends.
 * Characters come from the font's own ToUnicode map, or its named encoding.
 * A font with neither cannot be read, and its text is left out, never guessed.
 *
 * The file is a stranger's. Everything is bounded (LIMITS), a broken part is
 * skipped, and text that does not read like language is "" (readable): a wrong
 * character map would put words in a quote that the source never printed.
 * It runs in a worker (pdfRead.js), never on the server's own thread. */
import { inflateSync, constants } from "node:zlib";

export const LIMITS = {
  objects: 200_000,
  streamBytes: 12_000_000,   // one stream, inflated
  totalBytes: 60_000_000,    // everything inflated for one file
  pages: 200,
  chars: 600_000,
  ms: 2_500,
  depth: 4,                  // a form drawn inside a form
};

/* ── the syntax ──────────────────────────────────────────────────────────
 * Values: number, string { s }, name "/Name", array, Map (a dictionary),
 * reference { r }, operator { op }, null, true, false. */
const WS = new Uint8Array(256), DELIM = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
for (const c of "()<>[]{}/%") DELIM[c.charCodeAt(0)] = 1;
const END = Symbol("end"), CLOSE_ARRAY = Symbol("]"), CLOSE_DICT = Symbol(">>");
const ESC = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

class Reader {
  constructor(text, at = 0, end = text.length) { this.t = text; this.at = at; this.end = end; }
  space() {
    const { t, end } = this;
    while (this.at < end) {
      const c = t.charCodeAt(this.at);
      if (WS[c]) this.at++;
      else if (c === 37) { while (this.at < end && t.charCodeAt(this.at) !== 10 && t.charCodeAt(this.at) !== 13) this.at++; } // % comment
      else break;
    }
  }
  value(depth = 0) {
    this.space();
    const { t } = this;
    if (this.at >= this.end || depth > 60) return END;
    const c = t[this.at];
    if (c === "/") return this.name();
    if (c === "(") return this.literal();
    if (c === "<") {
      if (t[this.at + 1] === "<") { this.at += 2; return this.dict(depth); }
      return this.hex();
    }
    if (c === ">") { this.at += t[this.at + 1] === ">" ? 2 : 1; return CLOSE_DICT; }
    if (c === "[") {
      this.at++;
      const list = [];
      for (;;) {
        const v = this.value(depth + 1);
        if (v === CLOSE_ARRAY || v === END) return this.refs(list);
        if (v !== CLOSE_DICT) list.push(v);
      }
    }
    if (c === "]") { this.at++; return CLOSE_ARRAY; }
    if (c === ")" || c === "{" || c === "}") { this.at++; return null; }
    const start = this.at;
    while (this.at < this.end) { const k = t.charCodeAt(this.at); if (WS[k] || DELIM[k]) break; this.at++; }
    const word = t.slice(start, this.at);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) return Number(word);
    if (word === "true") return true;
    if (word === "false") return false;
    if (word === "null") return null;
    return { op: word };
  }
  name() {
    const start = this.at++;
    while (this.at < this.end) { const k = this.t.charCodeAt(this.at); if (WS[k] || DELIM[k]) break; this.at++; }
    return this.t.slice(start, this.at).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  literal() {
    const { t } = this;
    let depth = 1, out = "";
    this.at++;
    while (this.at < this.end) {
      const c = t[this.at++];
      if (c === "\\") {
        const n = t[this.at++];
        if (n >= "0" && n <= "7") {
          let o = n;
          while (o.length < 3 && t[this.at] >= "0" && t[this.at] <= "7") o += t[this.at++];
          out += String.fromCharCode(parseInt(o, 8) & 255);
        } else if (n === "\r") { if (t[this.at] === "\n") this.at++; } else if (n !== "\n") out += ESC[n] ?? n ?? "";
      } else if (c === "(") { depth++; out += c; } else if (c === ")") { if (!--depth) break; out += c; } else out += c;
    }
    return { s: out };
  }
  hex() {
    const stop = this.t.indexOf(">", this.at);
    const end = stop < 0 || stop > this.end ? this.end : stop;
    let h = this.t.slice(this.at + 1, end).replace(/[^0-9a-fA-F]/g, "");
    if (h.length % 2) h += "0";
    this.at = end + 1;
    let out = "";
    for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return { s: out };
  }
  dict(depth) {
    const list = [];
    for (;;) {
      const v = this.value(depth + 1);
      if (v === CLOSE_DICT || v === END) break;
      if (v !== CLOSE_ARRAY) list.push(v);
    }
    const flat = this.refs(list), map = new Map();
    for (let i = 0; i + 1 < flat.length; i += 2) if (typeof flat[i] === "string") map.set(flat[i], flat[i + 1]);
    return map;
  }
  // "12 0 R" is three tokens until its R is read.
  refs(list) {
    if (!list.some((v) => v?.op === "R")) return list;
    const out = [];
    for (const v of list) {
      if (v?.op === "R" && out.length >= 2) { out.pop(); out.push({ r: out.pop() }); } else out.push(v);
    }
    return out;
  }
}

/* ── the file ──────────────────────────────────────────────────────────── */
class Pdf {
  constructor(bytes, limits, now) {
    this.bytes = bytes;
    this.limits = limits;
    this.text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
    this.at = new Map();      // object number → where its value starts
    this.inner = new Map();   // object number → its value, from an object stream
    this.values = new Map();
    this.fonts = new Map();
    this.inflated = 0;
    this.now = now;
    this.until = now() + limits.ms;
    const re = /(?:^|[^\d])(\d{1,8})[ \t\r\n]+\d{1,5}[ \t\r\n]+obj\b/g;
    for (let m, n = 0; (m = re.exec(this.text)) && n < limits.objects; n++) this.at.set(Number(m[1]), m.index + m[0].length); // the last one written wins
    for (const num of [...this.at.keys()]) {
      if (this.late()) break;
      const p = this.at.get(num);
      if (!/\/ObjStm\b/.test(this.text.slice(p, p + 400))) continue;
      const o = this.object(num);
      if (o?.dict?.get("/Type") !== "/ObjStm") continue;
      const body = this.data(o)?.toString("latin1");
      if (!body) continue;
      const first = this.num(o.dict.get("/First")), head = new Reader(body, 0, Math.min(first, body.length));
      const pairs = [];
      for (let i = this.num(o.dict.get("/N")); i > 0; i--) {
        const id = head.value(), off = head.value();
        if (typeof id !== "number" || typeof off !== "number") break;
        pairs.push([id, off]);
      }
      for (const [id, off] of pairs) if (!this.at.has(id)) this.inner.set(id, [body, first + off]);
    }
  }
  late() { return this.now() > this.until; }
  num(v) { const x = this.get(v); return typeof x === "number" ? x : 0; }
  /* An object's value: a Map, an array, a number…, or { dict, start } for a stream. */
  object(num) {
    if (this.values.has(num)) return this.values.get(num);
    this.values.set(num, null); // a reference to itself ends here
    let v = null;
    if (this.at.has(num)) {
      const r = new Reader(this.text, this.at.get(num));
      v = r.value();
      if (v instanceof Map) {
        r.space();
        if (this.text.startsWith("stream", r.at)) {
          let start = r.at + 6;
          if (this.text[start] === "\r") start++;
          if (this.text[start] === "\n") start++;
          v = { dict: v, start };
        }
      }
    } else if (this.inner.has(num)) {
      const [body, at] = this.inner.get(num);
      v = new Reader(body, at).value();
    }
    if (typeof v === "symbol" || v?.op) v = null;
    this.values.set(num, v);
    return v;
  }
  get(v) { for (let i = 0; i < 8 && v && typeof v === "object" && "r" in v; i++) v = this.object(v.r); return v; }
  dict(v) { const x = this.get(v); return x instanceof Map ? x : x?.dict instanceof Map ? x.dict : null; }
  /* A stream's bytes, inflated. null when it is packed some way this does not read. */
  data(o) {
    if (!o?.dict || this.inflated > this.limits.totalBytes) return null;
    const len = this.num(o.dict.get("/Length"));
    let end = o.start + len;
    if (!len || !/^\s*endstream/.test(this.text.slice(end, end + 14))) {
      end = this.text.indexOf("endstream", o.start);
      if (end < 0) end = this.text.length; // cut short by the byte cap
    }
    const raw = this.bytes.subarray(o.start, end);
    const f = this.get(o.dict.get("/Filter"));
    const filters = (Array.isArray(f) ? f : f ? [f] : []).map((x) => this.get(x));
    if (!filters.length) return Buffer.from(raw);
    if (filters.length > 1 || !["/FlateDecode", "/Fl"].includes(filters[0])) return null;
    try {
      const out = inflateSync(raw, { maxOutputLength: this.limits.streamBytes, finishFlush: constants.Z_SYNC_FLUSH });
      this.inflated += out.length;
      return out;
    } catch { return null; }
  }
  pages() {
    const out = [], seen = new Set();
    const walk = (ref, inherited, depth) => {
      if (out.length >= this.limits.pages || depth > 40) return;
      const id = ref?.r;
      if (id !== undefined) { if (seen.has(id)) return; seen.add(id); }
      const d = this.dict(ref);
      if (!d) return;
      const resources = d.get("/Resources") ?? inherited;
      const kids = this.get(d.get("/Kids"));
      if (Array.isArray(kids)) for (const k of kids) walk(k, resources, depth + 1);
      else if (d.has("/Contents")) out.push({ contents: d.get("/Contents"), resources });
    };
    const numbers = [...new Set([...this.at.keys(), ...this.inner.keys()])];
    const typed = (type) => numbers.filter((n) => this.dict({ r: n })?.get("/Type") === type);
    for (const n of typed("/Catalog")) walk(this.dict({ r: n }).get("/Pages"), null, 0);
    // No tree (the end of the file is missing): the pages there are, as numbered.
    if (!out.length) for (const n of typed("/Page").sort((a, b) => a - b)) walk({ r: n }, null, 0);
    return out;
  }

  /* ── fonts: code → text, code → width (thousandths of the size) ──────── */
  font(ref) {
    const key = ref?.r ?? ref;
    if (this.fonts.has(key)) return this.fonts.get(key);
    let font = null;
    try { font = this.readFont(this.dict(ref)); } catch { /* left out */ }
    this.fonts.set(key, font);
    return font;
  }
  readFont(d) {
    if (!d) return null;
    const uni = this.get(d.get("/ToUnicode"));
    const map = uni?.dict ? toUnicode(this.data(uni)?.toString("latin1") ?? "") : null;
    const widths = new Map();
    if (d.get("/Subtype") === "/Type0") {
      const kids = this.get(d.get("/DescendantFonts"));
      const kid = this.dict(Array.isArray(kids) ? kids[0] : null);
      const w = this.get(kid?.get("/W"));
      if (Array.isArray(w)) {
        for (let i = 0; i < w.length;) {
          const a = this.get(w[i]), b = this.get(w[i + 1]);
          if (Array.isArray(b)) { b.forEach((x, k) => widths.set(a + k, this.num(x))); i += 2; } else {
            const x = this.num(w[i + 2]);
            for (let k = a; k <= b && k - a < 70_000; k++) widths.set(k, x);
            i += 3;
          }
        }
      }
      if (!map?.size) return null;
      return { bytes: 2, text: (c) => map.get(c) ?? "", width: (c) => widths.get(c) ?? (this.num(kid?.get("/DW")) || 1000) };
    }
    const first = this.num(d.get("/FirstChar"));
    const list = this.get(d.get("/Widths"));
    if (Array.isArray(list)) list.forEach((x, i) => widths.set(first + i, this.num(x)));
    const enc = this.get(d.get("/Encoding"));
    const base = enc instanceof Map ? this.get(enc.get("/BaseEncoding")) : enc;
    const byName = new Map();
    const diff = enc instanceof Map ? this.get(enc.get("/Differences")) : null;
    if (Array.isArray(diff)) { let c = 0; for (const x of diff) if (typeof x === "number") c = x; else if (typeof x === "string") byName.set(c++, glyph(x.slice(1))); }
    // A symbol font with no map of its own draws pictures, or its own order.
    const flags = this.num(this.dict(d.get("/FontDescriptor"))?.get("/Flags"));
    const plain = Boolean(base) || !(flags & 4) || byName.size > 0;
    const table = base === "/MacRomanEncoding" ? MAC : WIN;
    if (!map?.size && !plain) return null;
    const scale = d.get("/Subtype") === "/Type3" ? 1000 * Math.abs(this.num(this.get(d.get("/FontMatrix"))?.[0]) || 0.001) : 1;
    return { bytes: 1, text: (c) => map?.get(c) ?? byName.get(c) ?? (plain ? table[c] : ""), width: (c) => (widths.get(c) ?? 500) * scale };
  }

  /* ── a page's text ───────────────────────────────────────────────────── */
  run(stream, resources, out, depth = 0) {
    const res = this.dict(resources), fonts = this.dict(res?.get("/Font")), forms = this.dict(res?.get("/XObject"));
    const r = new Reader(stream);
    let args = [], font = null, size = 1, charGap = 0, wordGap = 0, leading = 0, scale = 1, saved = [];
    let line = [1, 0, 0, 1, 0, 0], x = 0; // the text line's matrix, and how far along it the pen is
    const show = (s) => {
      if (!font) return;
      let text = "", w = 0;
      for (let i = 0; i + font.bytes <= s.length; i += font.bytes) {
        const c = font.bytes === 2 ? (s.charCodeAt(i) << 8) | s.charCodeAt(i + 1) : s.charCodeAt(i);
        text += font.text(c);
        w += (font.width(c) / 1000) * size + charGap + (font.bytes === 1 && c === 32 ? wordGap : 0);
      }
      const h = Math.hypot(line[2], line[3]) * Math.abs(size) || 1, k = Math.hypot(line[0], line[1]);
      out.put(text, line[4] + x * line[0], line[5] + x * line[1], w * scale * k, h, Math.abs(line[1]) > Math.abs(line[0]));
      x += w * scale;
    };
    const next = (tx, ty) => { line = [line[0], line[1], line[2], line[3], line[4] + tx * line[0] + ty * line[2], line[5] + tx * line[1] + ty * line[3]]; x = 0; };
    for (let n = 0; ; n++) {
      if ((n & 1023) === 0 && (this.late() || out.length > this.limits.chars)) return;
      const v = r.value();
      if (v === END) return;
      if (!v?.op) { if (typeof v !== "symbol") args.push(v); if (args.length > 400) args = args.slice(-10); continue; }
      const a = args;
      args = [];
      switch (v.op) {
        case "BT": line = [1, 0, 0, 1, 0, 0]; x = 0; break;
        case "Tf": font = this.font(fonts?.get(a.at(-2))); size = Number(a.at(-1)) || 1; break;
        case "Tc": charGap = Number(a[0]) || 0; break;
        case "Tw": wordGap = Number(a[0]) || 0; break;
        case "Tz": scale = (Number(a[0]) || 100) / 100; break;
        case "TL": leading = Number(a[0]) || 0; break;
        case "Td": next(+a[0] || 0, +a[1] || 0); break;
        case "TD": leading = -(+a[1] || 0); next(+a[0] || 0, +a[1] || 0); break;
        case "Tm": if (a.length >= 6) { line = a.slice(-6).map((z) => +z || 0); x = 0; } break;
        case "T*": next(0, -leading); break;
        case "Tj": if (a[0]?.s !== undefined) show(a[0].s); break;
        case "'": next(0, -leading); if (a[0]?.s !== undefined) show(a[0].s); break;
        case '"': wordGap = +a[0] || 0; charGap = +a[1] || 0; next(0, -leading); if (a[2]?.s !== undefined) show(a[2].s); break;
        case "TJ": for (const z of Array.isArray(a[0]) ? a[0] : []) if (typeof z === "number") x -= (z / 1000) * size * scale; else if (z?.s !== undefined) show(z.s); break;
        case "q": saved.push([font, size, charGap, wordGap, leading, scale]); if (saved.length > 200) saved = saved.slice(-100); break;
        case "Q": if (saved.length) [font, size, charGap, wordGap, leading, scale] = saved.pop(); break;
        case "Do": {
          const form = depth < this.limits.depth ? this.get(forms?.get(a[0])) : null;
          if (form?.dict?.get("/Subtype") !== "/Form") break;
          const body = this.data(form)?.toString("latin1");
          if (body) { out.gap(); this.run(body, form.dict.get("/Resources") ?? resources, out, depth + 1); }
          break;
        }
        case "ID": { // an inline picture's bytes, up to its own EI
          const end = /\sEI(?=\s|$)/.exec(stream.slice(r.at, r.at + 2_000_000));
          if (!end) return;
          r.at += end.index + end[0].length;
          break;
        }
        default:
      }
    }
  }
}

/* Words and lines from where each piece was drawn. A gap on the same line of
 * more than a fifth of the letters' height is a space. Another line is a line,
 * and one a good deal further down than this page's lines usually are, back up
 * the page, or in another size (a paragraph, a column, a box, a heading) ends
 * the sentence, as a block element does in pageText. The usual step is the
 * page's own: a double-spaced paper's lines are not paragraphs. */
class Lines {
  constructor() { this.parts = []; this.steps = []; this.pages = []; this.length = 0; this.last = null; }
  add(s) { this.parts.push(s); this.length += s.length; }
  gap() { if (this.last) { this.add("\n\n"); this.last = null; } }
  page() {
    this.gap();
    const steps = this.parts.filter((p) => typeof p === "object" && p.down).map((p) => p.down).sort((a, b) => a - b);
    const usual = steps.length ? steps[steps.length >> 1] : 0;
    this.pages.push(this.parts.map((p) => (typeof p === "string" ? p : !p.down || p.down > 1.35 * usual ? "\n\n" : "\n")).join(""));
    this.parts = [];
  }
  put(text, x, y, w, h, upright) {
    if (!text) return;
    const p = this.last;
    if (p) {
      const down = upright ? Math.abs(x - p.x) : Math.abs(y - p.y), along = upright ? 0 : x - p.end;
      const big = Math.max(h, p.h), small = Math.min(h, p.h);
      if (down > 0.55 * small && !(big > 1.25 * small && down < 0.75 * big && Math.abs(along) < big)) { // else a raised note mark, or a lowered 2
        this.parts.push({ down: y > p.y + h || big > 1.15 * small ? 0 : down });
      } else if (along > 0.2 * h || along < -2 * h) this.add(" ");
    }
    this.add(text);
    this.last = { x, y, end: x + w, h };
  }
  text() { return this.pages.join(""); }
}

/* ── characters ────────────────────────────────────────────────────────── */
const utf16 = (s) => { let out = ""; for (let i = 0; i + 1 < s.length; i += 2) out += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1)); return out; };
const code = (s) => { let n = 0; for (let i = 0; i < s.length && i < 4; i++) n = n * 256 + s.charCodeAt(i); return n; };
function toUnicode(cmap) {
  const map = new Map(), r = new Reader(cmap);
  let args = [];
  for (let n = 0; n < 400_000; n++) {
    const v = r.value();
    if (v === END) break;
    if (!v?.op) { if (typeof v !== "symbol") args.push(v); continue; }
    if (v.op === "endbfchar") for (let i = 0; i + 1 < args.length; i += 2) { if (args[i]?.s && args[i + 1]?.s !== undefined) map.set(code(args[i].s), utf16(args[i + 1].s)); }
    if (v.op === "endbfrange") {
      for (let i = 0; i + 2 < args.length; i += 3) {
        if (!args[i]?.s || !args[i + 1]?.s) continue;
        const from = code(args[i].s), to = Math.min(code(args[i + 1].s), from + 65_535), dst = args[i + 2];
        if (Array.isArray(dst)) dst.forEach((d, k) => { if (d?.s !== undefined && from + k <= to) map.set(from + k, utf16(d.s)); });
        else if (dst?.s) { const t = utf16(dst.s), head = t.slice(0, -1), last = t.charCodeAt(t.length - 1); for (let c = from; c <= to; c++) map.set(c, head + String.fromCharCode(last + c - from)); }
      }
    }
    args = [];
  }
  return map;
}
const table = (label) => { const d = new TextDecoder(label); return Array.from({ length: 256 }, (_, c) => (c < 32 ? "" : d.decode(Uint8Array.of(c)))); };
const WIN = table("windows-1252"), MAC = table("macintosh");
const GLYPHS = Object.fromEntries(("space: |exclam:!|quotedbl:\"|numbersign:#|dollar:$|percent:%|ampersand:&|quotesingle:'|parenleft:(|parenright:)|asterisk:*|plus:+|comma:,|hyphen:-|minus:-|period:.|slash:/|colon::|semicolon:;|less:<|equal:=|greater:>|question:?|at:@|bracketleft:[|backslash:\\|bracketright:]|underscore:_|quoteleft:\u2018|quoteright:\u2019|quotedblleft:\u201c|quotedblright:\u201d|endash:\u2013|emdash:\u2014|bullet:\u2022|ellipsis:\u2026|periodcentered:\u00b7|degree:\u00b0|section:\u00a7|copyright:\u00a9|registered:\u00ae|trademark:\u2122|sterling:\u00a3|Euro:\u20ac|cent:\u00a2|yen:\u00a5|multiply:\u00d7|plusminus:\u00b1|onehalf:\u00bd|onequarter:\u00bc|threequarters:\u00be|germandbls:\u00df|ae:\u00e6|AE:\u00c6|oe:\u0153|OE:\u0152|oslash:\u00f8|Oslash:\u00d8|dotlessi:\u0131|mu:\u00b5|dagger:\u2020|daggerdbl:\u2021|guillemotleft:\u00ab|guillemotright:\u00bb|nbspace: |zero:0|one:1|two:2|three:3|four:4|five:5|six:6|seven:7|eight:8|nine:9|ff:ff|fi:fi|fl:fl|ffi:ffi|ffl:ffl|f_f:ff|f_i:fi|f_l:fl|f_f_i:ffi|f_f_l:ffl")
  .split("|").map((x) => { const i = x.indexOf(":"); return [x.slice(0, i), x.slice(i + 1)]; }));
const ACCENTS = { acute: "\u0301", grave: "\u0300", circumflex: "\u0302", dieresis: "\u0308", tilde: "\u0303", cedilla: "\u0327", ring: "\u030a", caron: "\u030c" };
function glyph(name) {
  if (name in GLYPHS) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  const base = name.replace(/\.(?:sc|osf|lf|tf|onum|lnum|pnum|tnum|alt\d*|ss\d+|oldstyle|liga)$/i, "");
  if (base !== name) return glyph(base);
  const u = /^(?:uni([0-9A-F]{4})|u([0-9A-F]{4,6}))$/.exec(name);
  if (u) { const n = parseInt(u[1] ?? u[2], 16); return n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ""; }
  const a = /^([A-Za-z])([a-z]+)$/.exec(name);
  return a && ACCENTS[a[2]] ? (a[1] + ACCENTS[a[2]]).normalize("NFC") : "";
}

/* Does it read like language? Mostly letters, in words of an ordinary length,
 * with next to nothing from the private or control ranges. */
export function readable(text) {
  const t = String(text ?? "").slice(0, 60_000);
  const solid = t.replace(/\s+/g, "");
  if (solid.length < 200) return false;
  const letters = (solid.match(/\p{L}/gu) ?? []).length, odd = (solid.match(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g) ?? []).length;
  if (letters / solid.length < 0.55 || odd / solid.length > 0.02) return false;
  const words = t.match(/\p{L}+/gu) ?? [];
  const mean = words.reduce((n, w) => n + w.length, 0) / (words.length || 1);
  if (/[^\u0000-\u024f\u2000-\u22ff]/.test(solid) && !/[a-z]{3}/i.test(solid)) return true; // a script with no such words
  return mean >= 2.8 && mean <= 11;
}

/** The text of a PDF's bytes, or "" when there is none this can read. */
export function pdfText(bytes, { limits = {}, now = Date.now } = {}) {
  const max = { ...LIMITS, ...limits };
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 1024)).toString("latin1");
  if (!head.includes("%PDF-")) return "";
  const pdf = new Pdf(bytes, max, now);
  // A locked file's strings and streams are ciphertext: never text.
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(pdf.text)) return "";
  const out = new Lines();
  for (const page of pdf.pages()) {
    if (pdf.late() || out.length > max.chars) break;
    const c = pdf.get(page.contents);
    const streams = (Array.isArray(c) ? c.map((x) => pdf.get(x)) : [c]).map((s) => pdf.data(s)?.toString("latin1")).filter(Boolean);
    try { pdf.run(streams.join("\n"), page.resources, out); } catch { /* the next page may read */ }
    out.page();
  }
  const text = out.text().trim()
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .replace(/(\p{Ll})[-\u2010]\n+(?=\p{Ll})/gu, "$1") // a word broken over a line
    .replace(/([^\s.!?:;,])[ \t]*\n{2,}\s*(?!\p{Ll})/gu, "$1. ") // a line that goes on in lower case is the same sentence
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max.chars);
  return readable(text) ? text : "";
}
