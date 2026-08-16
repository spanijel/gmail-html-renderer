import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../background.js", import.meta.url), "utf8");
const event = { addListener() {} };
const sessionStorage = new Map();
let lastScriptTarget = null;
const browser = {
  contextMenus: { removeAll() {}, create() {}, onClicked: event },
  runtime: {
    getURL() {
      return "moz-extension://test/";
    },
    onInstalled: event,
    onStartup: event,
  },
  scripting: {
    async executeScript(details) {
      lastScriptTarget = details.target;
      return [{ result: { closed: true } }];
    },
  },
  storage: {
    session: {
      async get(key) {
        return { [key]: sessionStorage.get(key) };
      },
      async remove(key) {
        sessionStorage.delete(key);
      },
    },
  },
  tabs: { onRemoved: event },
  webRequest: { onBeforeRequest: event },
};
const sandbox = {
  URL,
  browser,
  clearTimeout,
  console,
  setTimeout,
  TextDecoder,
  TextEncoder,
};
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);

let chromeWebRequestExtraInfo = null;
const chrome = {
  ...browser,
  runtime: {
    ...browser.runtime,
    getURL() {
      return "chrome-extension://test/";
    },
  },
  webRequest: {
    onBeforeRequest: {
      addListener(_listener, _filter, extraInfo) {
        chromeWebRequestExtraInfo = extraInfo;
      },
    },
  },
};
const chromeSandbox = {
  ...sandbox,
  browser: undefined,
  chrome,
};
chromeSandbox.globalThis = chromeSandbox;
vm.runInNewContext(source, chromeSandbox);

test("rewrites Gmail's safe preview URL to the raw attachment endpoint", () => {
  const raw = sandbox.toRawAttachmentUrl(
    "https://mail.google.com/mail/u/0/?ui=2&view=att&attid=0.1&disp=safe&zw",
  );
  const url = new URL(raw);

  assert.equal(url.searchParams.get("view"), "att");
  assert.equal(url.searchParams.get("disp"), "attd");
  assert.equal(url.searchParams.get("attid"), "0.1");
});

test("refuses to rewrite an attachment URL outside Gmail-controlled hosts", () => {
  assert.throws(
    () => sandbox.toRawAttachmentUrl("https://example.com/?view=att&disp=safe"),
    /trusted Gmail host/,
  );
});

test("closing a viewer tab closes the preview in its originating Gmail tab", async () => {
  sessionStorage.set("viewer-origin:81", { sourceTabId: 17 });

  await sandbox.handleViewerTabClosed(81);

  assert.equal(sessionStorage.has("viewer-origin:81"), false);
  assert.equal(lastScriptTarget.tabId, 17);
});

test("registers Chrome's Gmail request observer without blocking mode", () => {
  assert.deepEqual(Array.from(chromeWebRequestExtraInfo), []);
});
