// A PDF's text (lib/pdfText.js), and reading one away from the server's thread (lib/pdfRead.js).
// The files are built here, byte by byte: nobody's document is in the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { pdfText, readable } from "../lib/pdfText.js";
import { isPdf, readPdf } from "../lib/pdfRead.js";

const BODY = [
  "Spending on youth facilities fell by 73% between 2010 and 2022, and most of the cuts came early.",
  "Councils closed more than four hundred centres, and the smallest towns lost the most of them.",
  "Young people told the inquiry that the nearest open centre was now more than an hour away by bus.",
];
const esc = (s) => s.replace(/[\\()]/g, "\\$&");
/* objects: { number: string | { dict, data } }, or [number, object] pairs in file order. No cross-reference table: the reader never needs one. */
function build(objects, { header = "%PDF-1.5\n", tail = "" } = {}) {
  const parts = [Buffer.from(header, "latin1")];
  for (const [n, o] of Array.isArray(objects) ? objects : Object.entries(objects)) {
    if (typeof o === "string") parts.push(Buffer.from(`${n} 0 obj\n${o}\nendobj\n`, "latin1"));
    else parts.push(Buffer.from(`${n} 0 obj\n<< ${o.dict ?? ""} /Length ${o.data.length} >>\nstream\n`, "latin1"), o.data, Buffer.from("\nendstream\nendobj\n", "latin1"));
  }
  return new Uint8Array(Buffer.concat([...parts, Buffer.from(tail, "latin1")]));
}
const flate = (text) => ({ dict: "/Filter /FlateDecode", data: deflateSync(Buffer.from(text, "latin1")) });
const lines = (list, step = 14) => `BT /F1 12 Tf 72 700 Td ${list.map((l, i) => `${i ? `0 -${step} Td ` : ""}(${esc(l)}) Tj`).join("\n")} ET`;
const doc = (content, font = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", extra = {}) => ({
  1: "<< /Type /Catalog /Pages 2 0 R >>",
  2: "<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 4 0 R >> >> >>",
  3: "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>",
  4: font, 5: flate(content), ...extra,
});

test("a PDF's lines are read in order: a wrapped sentence is one sentence, a word broken over a line is whole", () => {
  const text = pdfText(build(doc(lines(["Spending on youth facili-", "ties fell by 73% between 2010 and", "2022, and most of the cuts came early.", ...BODY.slice(1)]))));
  assert.ok(text.startsWith("Spending on youth facilities fell by 73% between 2010 and 2022, and most of the cuts came early."), text.slice(0, 120));
  assert.ok(text.includes(BODY[2]));
});

test("a heading, a new paragraph and a new page end a sentence; double spacing does not", () => {
  const page = (y) => `BT /F1 20 Tf 72 740 Td (Youth services) Tj ET BT /F1 12 Tf 72 700 Td (${BODY[0].slice(0, 40)}) Tj 0 -${y} Td (${BODY[0].slice(41)}) Tj 0 -${y} Td (${BODY[1]}) Tj 0 -${y} Td (${BODY[2]}) Tj 0 -${3 * y} Td (A later paragraph starts here) Tj ET`;
  for (const y of [14, 28]) {
    const text = pdfText(build(doc(page(y))));
    assert.ok(text.startsWith(`Youth services. ${BODY[0]}`), text.slice(0, 130));
    assert.ok(text.endsWith("by bus. A later paragraph starts here"));
  }
});

test("kerning inside a word is not a space, and a gap drawn without one is", () => {
  const text = pdfText(build(doc(`BT /F1 12 Tf 72 700 Td [(Sp) 40 (ending) -300 (on) -300 (youth) -300 (facilities)] TJ ET ${lines(BODY).replace("700", "650")}`)));
  assert.ok(text.startsWith("Spending on youth facilities"), text.slice(0, 60));
});

test("characters come from the font's own map: a two-byte font with ToUnicode, and named differences", () => {
  const letters = [...new Set(BODY.join(" "))];
  const hex = (n) => n.toString(16).padStart(4, "0");
  const cmap = `begincmap ${letters.length} beginbfchar ${letters.map((c, i) => `<${hex(i + 1)}> <${hex(c.charCodeAt(0))}>`).join(" ")} endbfchar endcmap`;
  const content = `BT /F1 12 Tf 72 700 Td ${BODY.map((l, i) => `${i ? "0 -14 Td " : ""}<${[...l].map((c) => hex(letters.indexOf(c) + 1)).join("")}> Tj`).join(" ")} ET`;
  const two = "<< /Type /Font /Subtype /Type0 /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>";
  const rest = { 6: "<< /Type /Font /Subtype /CIDFontType2 /DW 500 >>", 7: flate(cmap) };
  assert.equal(pdfText(build(doc(content, two, rest))), BODY.join(" "));
  assert.equal(pdfText(build(doc(content, two.replace("/ToUnicode 7 0 R", ""), rest))), "", "with no map the codes are not guessed at");
  const named = "<< /Type /Font /Subtype /Type1 /Encoding << /Differences [1 /fi /quoteright /eacute] >> >>";
  assert.ok(pdfText(build(doc(lines(["The \x01nal report\x02s caf\x03 survey", ...BODY]), named))).startsWith("The final report\u2019s caf\u00e9 survey"));
});

test("objects packed in an object stream are found, and so is a file cut short", () => {
  const all = doc(lines(BODY));
  const packed = [1, 2, 3, 4].map((n) => [n, all[n]]);
  let at = 0;
  const head = packed.map(([n, s]) => { const x = `${n} ${at}`; at += s.length + 1; return x; }).join(" ") + " ";
  const objstm = flate(head + packed.map(([, s]) => s).join(" "));
  objstm.dict += ` /Type /ObjStm /N 4 /First ${head.length}`;
  assert.equal(pdfText(build({ 5: all[5], 9: objstm })), BODY.join(" "));
  const whole = build([[3, "<< /Type /Page /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"], [4, all[4]], [5, all[5]], [1, all[1]]]);
  const cut = Buffer.from(whole).indexOf("1 0 obj");
  assert.equal(pdfText(whole.subarray(0, cut)), BODY.join(" "), "no catalogue: the pages there are");
});

test("no text is no text: a scan, a locked file, another kind of file, and characters that are not language", () => {
  assert.equal(pdfText(build(doc("q 612 0 0 792 0 0 cm /Im1 Do Q"))), "");
  assert.equal(pdfText(build(doc(lines(BODY)), { tail: "trailer << /Encrypt 8 0 R >>" })), "", "locked: its strings are ciphertext");
  assert.equal(pdfText(new TextEncoder().encode("<html>not one</html>")), "");
  assert.equal(readable("\u0001\u0002xq".repeat(200)), false);
  assert.equal(readable("7 1 9 4 2 5 3 ".repeat(80)), false, "a table of figures alone");
  assert.equal(readable(BODY.join(" ")), true);
});

test("a hostile file ends in time: a page tree that loops, a form that draws itself, a stream that never stops growing", () => {
  const loop = { ...doc(lines(BODY)), 2: "<< /Type /Pages /Kids [2 0 R 3 0 R] /Resources << /Font << /F1 4 0 R >> >> >>" };
  assert.equal(pdfText(build(loop)), BODY.join(" "));
  const self = doc("/X1 Do", undefined, { 6: { dict: "/Subtype /Form /Resources << /XObject << /X1 6 0 R >> >>", data: Buffer.from("/X1 Do /X1 Do") } });
  self[2] = "<< /Type /Pages /Kids [3 0 R] /Resources << /XObject << /X1 6 0 R >> >> >>";
  assert.equal(pdfText(build(self)), "");
  const bomb = doc(lines(BODY));
  bomb[5] = { dict: "/Filter /FlateDecode", data: deflateSync(Buffer.alloc(3_000_000, 32)) };
  assert.equal(pdfText(build(bomb), { limits: { streamBytes: 1_000_000 } }), "");
  let clock = 0;
  assert.equal(pdfText(build(doc(lines(BODY))), { now: () => (clock += 10_000) }), "", "past its time it stops");
  assert.equal(pdfText(build(doc("[".repeat(100_000)))), "", "nesting is bounded");
});

test("readPdf reads in a worker, gives nothing for a file that is not one, and ends at the search's deadline", async () => {
  const good = build(doc(lines(BODY)));
  assert.equal(isPdf(good), true);
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map(() => readPdf(good))), Array(5).fill(BODY.join(" ")), "more at once than it runs at once");
  assert.equal(await readPdf(new TextEncoder().encode("<html>")), "");
  assert.equal(await readPdf(good, { signal: AbortSignal.abort() }), "");
  assert.equal(await readPdf(good, { timeoutMs: 0 }), "");
  assert.equal(await readPdf(good), BODY.join(" "), "and the next one still reads");
});
