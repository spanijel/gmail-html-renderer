import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../context-capture.js", import.meta.url), "utf8");
const sandbox = { URL, decodeURIComponent, Node: { ELEMENT_NODE: 1 } };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);

const capture = sandbox.GmailHtmlContextCapture;

test("parses Gmail's MIME, filename, and download URL attribute", () => {
  const result = capture.parseDownloadAttribute(
    "text/html:weekly-report.html:https://mail.google.com/mail/u/0/?view=att&attid=0.1",
  );

  assert.equal(result.mimeType, "text/html");
  assert.equal(result.title, "weekly-report.html");
  assert.equal(
    result.url,
    "https://mail.google.com/mail/u/0/?view=att&attid=0.1",
  );
});

test("parses a URL-encoded Gmail download attribute", () => {
  const result = capture.parseDownloadAttribute(
    "text%2Fhtml%3Areport.html%3Ahttps%3A%2F%2Fmail.google.com%2Fmail%2Fu%2F0%2F%3Fview%3Datt%26attid%3D0.2",
  );

  assert.equal(result.title, "report.html");
  assert.match(result.url, /attid=0\.2$/);
});

test("rejects a download URL outside Gmail-controlled hosts", () => {
  assert.equal(
    capture.parseDownloadAttribute("text/html:report.html:https://example.com/report.html"),
    null,
  );
});

test("accepts a Gmail blob URL for page-local extraction", () => {
  const result = capture.parseDownloadAttribute(
    "text/html:report.html:blob:https://mail.google.com/4e9f3d98-1234",
  );

  assert.equal(result.pageLocal, true);
  assert.equal(result.url, "blob:https://mail.google.com/4e9f3d98-1234");
});

test("extracts an HTML filename from attachment text", () => {
  assert.equal(capture.htmlFilenameFromText("Download weekly report.html (42 KB)"), "weekly report.html");
});

test("selects Gmail's download control instead of its Drive control", () => {
  const downloadControl = {
    getAttribute: (name) => name === "aria-label" ? "Download attachment weekly report.html" : null,
    classList: { contains: () => false },
    closest: () => downloadControl,
    parentElement: null,
  };
  const driveControl = {
    getAttribute: (name) => name === "aria-label" ? "Add attachment to Drive" : null,
    classList: { contains: () => false },
    closest: () => driveControl,
    parentElement: null,
  };
  const container = {
    textContent: "weekly report.html 42 KB",
    querySelectorAll: () => [driveControl, downloadControl],
  };
  const target = {
    nodeType: 1,
    closest: (selector) => selector === ".aQH" ? container : null,
  };

  const result = capture.findDownloadActivator(target);
  assert.equal(result.element, downloadControl);
  assert.equal(result.title, "weekly report.html");
});

test("recognizes the Gmail preview anchor from the reported attachment DOM", () => {
  const container = { textContent: "weekly report.html 42 KB" };
  const preview = { textContent: "", setAttribute() {} };
  const target = {
    nodeType: 1,
    closest: (selector) => {
      if (selector === ".aQH") return container;
      if (selector === "a.aQy[role]") return preview;
      return null;
    },
  };

  const result = capture.findPreviewActivator(target);
  assert.equal(result.element, preview);
  assert.equal(result.title, "weekly report.html");
});
