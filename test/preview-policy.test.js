import test from "node:test";
import assert from "node:assert/strict";

import { buildPreviewDocument, normalizeDownloadName } from "../preview-policy.js";

test("inserts the restrictive policy at the start of an existing head", () => {
  const result = buildPreviewDocument(
    "<!doctype html><html><head><style>p { color: red; }</style></head><body><p>Hello</p></body></html>",
  );

  assert.match(result, /<head><meta http-equiv="Content-Security-Policy"/);
  assert.match(result, /default-src 'none'/);
  assert.match(result, /img-src data: blob:/);
  assert.doesNotMatch(result, /img-src https:/);
});

test("permits only remote display assets when explicitly enabled", () => {
  const result = buildPreviewDocument("<html><body>Hello</body></html>", true);

  assert.match(result, /img-src https: data: blob:/);
  assert.match(result, /style-src 'unsafe-inline' https: data:/);
  assert.match(result, /script-src 'none'/);
  assert.match(result, /frame-src 'none'/);
  assert.match(result, /form-action 'none'/);
});

test("wraps an HTML fragment in a complete preview document", () => {
  const result = buildPreviewDocument("<section>Report</section>");

  assert.match(result, /^<!doctype html><html><head>/);
  assert.match(result, /<body><section>Report<\/section><\/body><\/html>$/);
});

test("normalizes a safe HTML download filename", () => {
  assert.equal(normalizeDownloadName("report"), "report.html");
  assert.equal(normalizeDownloadName("report.htm"), "report.htm");
  assert.equal(normalizeDownloadName("bad/name.html"), "bad_name.html");
});
