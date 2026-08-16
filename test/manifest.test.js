import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(
  await readFile(new URL("../manifest.json", import.meta.url), "utf8"),
);
const chromeManifest = JSON.parse(
  await readFile(new URL("../manifest.chrome.json", import.meta.url), "utf8"),
);

test("declares both Firefox and Chromium Manifest V3 background entry points", () => {
  assert.deepEqual(manifest.background.scripts, ["html-decoder.js", "background.js"]);
  assert.equal(manifest.background.service_worker, "background.js");
  assert.equal(manifest.background.type, undefined);
});

test("declares a Firefox ID and no external data collection", () => {
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "121.0");
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ["none"],
  );
});

test("captures the exact context-click target in every Gmail attachment frame", () => {
  assert.deepEqual(manifest.content_scripts, [
    {
      matches: [
        "https://mail.google.com/*",
        "https://*.googleusercontent.com/*",
      ],
      js: ["html-decoder.js", "context-capture.js"],
      all_frames: true,
      match_about_blank: true,
      run_at: "document_start",
    },
  ]);
});

test("can observe the Gmail request created by a JavaScript-only attachment tile", () => {
  assert.ok(manifest.permissions.includes("webRequest"));
  assert.ok(manifest.permissions.includes("webRequestBlocking"));
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.ok(!manifest.permissions.includes("downloads"));
});

test("uses a Chrome-compatible non-blocking Manifest V3 background worker", () => {
  assert.equal(chromeManifest.version, manifest.version);
  assert.equal(chromeManifest.background.service_worker, "background.js");
  assert.equal(chromeManifest.background.scripts, undefined);
  assert.equal(chromeManifest.browser_specific_settings, undefined);
  assert.ok(chromeManifest.permissions.includes("webRequest"));
  assert.ok(!chromeManifest.permissions.includes("webRequestBlocking"));
  assert.deepEqual(chromeManifest.content_scripts, manifest.content_scripts);
});
