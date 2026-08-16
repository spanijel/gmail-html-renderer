import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../html-decoder.js", import.meta.url), "utf8");
const sandbox = { TextDecoder, Uint8Array };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);

const decoder = sandbox.HtmlAttachmentDecoder;
const ascii = (value) => Array.from(Buffer.from(value, "ascii"));
const hebrewShalomWindows1255 = [0xf9, 0xec, 0xe5, 0xed];

test("decodes Hebrew using an HTML Windows-1255 meta declaration", () => {
  const bytes = Uint8Array.from([
    ...ascii('<html dir="rtl"><head><meta charset="windows-1255"></head><body>'),
    ...hebrewShalomWindows1255,
    ...ascii("</body></html>"),
  ]);
  const result = decoder.decodeHtml(bytes.buffer, "application/octet-stream");

  assert.match(result.html, /שלום/);
  assert.equal(result.charset.toLowerCase(), "windows-1255");
  assert.equal(result.charsetSource, "HTML meta");
});

test("falls back to Windows-1255 when undeclared bytes are invalid UTF-8 Hebrew", () => {
  const bytes = Uint8Array.from([
    ...ascii("<html><body>"),
    ...hebrewShalomWindows1255,
    ...ascii("</body></html>"),
  ]);
  const result = decoder.decodeHtml(bytes.buffer);

  assert.match(result.html, /שלום/);
  assert.equal(result.charset, "windows-1255");
  assert.equal(result.charsetSource, "Hebrew fallback");
});

test("keeps valid UTF-8 Hebrew as UTF-8", () => {
  const bytes = Uint8Array.from(Buffer.from("<p>שלום</p>", "utf8"));
  const result = decoder.decodeHtml(bytes.buffer);

  assert.equal(result.html, "<p>שלום</p>");
  assert.equal(result.charset, "utf-8");
  assert.equal(result.charsetSource, "valid UTF-8");
});
