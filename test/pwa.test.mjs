import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const publicDirectory = new URL("../public/", import.meta.url);

test("PWA manifest exposes a standalone app with installable PNG icons", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", publicDirectory), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((entry) => entry.sizes === `${size}x${size}` && entry.purpose === "any");
    assert.ok(icon, `missing ${size}x${size} install icon`);
    const image = await readFile(new URL(icon.src.slice(1), publicDirectory));
    assert.equal(image.toString("ascii", 1, 4), "PNG");
    assert.equal(image.readUInt32BE(16), size);
    assert.equal(image.readUInt32BE(20), size);
  }
  assert.ok(manifest.icons.some((entry) => entry.purpose === "maskable"));
});

test("app page links the manifest and registers the root service worker", async () => {
  const [html, app, serviceWorker] = await Promise.all([
    readFile(new URL("index.html", publicDirectory), "utf8"),
    readFile(new URL("app.js", publicDirectory), "utf8"),
    readFile(new URL("service-worker.js", publicDirectory), "utf8"),
  ]);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(app, /register\("\/service-worker\.js"\)/);
  assert.match(app, /beforeinstallprompt/);
  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
});
