import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const version = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).version;
const sharedFiles = [
  "html-decoder.js",
  "background.js",
  "context-capture.js",
  "preview-policy.js",
  "viewer.html",
  "viewer.js",
  "viewer.css",
  "README.md",
];
const packages = [
  { browser: "firefox", manifest: "manifest.json" },
  { browser: "chrome", manifest: "manifest.chrome.json" },
];

await mkdir(dist, { recursive: true });

for (const item of packages) {
  const stage = await mkdtemp(path.join(tmpdir(), `gmail-html-renderer-${item.browser}-`));
  const archive = path.join(dist, `gmail-html-renderer-${item.browser}-${version}.zip`);

  try {
    await copyFile(path.join(root, item.manifest), path.join(stage, "manifest.json"));
    for (const file of sharedFiles) {
      await copyFile(path.join(root, file), path.join(stage, file));
    }

    await rm(archive, { force: true });
    const result = spawnSync(
      "zip",
      ["-q", archive, "manifest.json", ...sharedFiles],
      { cwd: stage, encoding: "utf8" },
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || `zip exited with status ${result.status}`);
    }
    console.log(`Created ${path.relative(root, archive)}`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
