import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const install = await readFile(new URL("../pwa-install.js", import.meta.url), "utf8");
const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");

test("PWA manifest includes valid 192px and 512px PNG installation icons", async () => {
  const required = [
    { src: "/icons/app-icon.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/app-icon-512.png", sizes: "512x512", type: "image/png" },
  ];
  for (const icon of required) {
    assert.ok(manifest.icons.some(item => item.src === icon.src && item.sizes === icon.sizes && item.type === icon.type),
      "manifest must declare " + icon.src);
    const bytes = await readFile(new URL("../" + icon.src.slice(1), import.meta.url));
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.equal(bytes.readUInt32BE(16), Number(icon.sizes.split("x")[0]));
    assert.equal(bytes.readUInt32BE(20), Number(icon.sizes.split("x")[1]));
  }
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
});

test("HTML links the PWA manifest and loads the install helper", () => {
  assert.match(html, /<link rel="manifest" href="\/manifest\.json">/);
  assert.match(html, /<script src="\/pwa-install\.js" defer><\/script>/);
});

test("install helper registers the root Service Worker only in a secure context", () => {
  assert.match(install, /navigator\.serviceWorker\.register\('\/sw\.js'/);
  assert.match(install, /location\.protocol === 'https:'/);
  assert.match(install, /beforeinstallprompt/);
  assert.match(install, /appinstalled/);
  assert.match(install, /Add to Home screen/);
  assert.match(install, /Install app/);
});

test("Service Worker precaches the 512px icon with the app shell", () => {
  assert.match(sw, /"\/icons\/app-icon-512\.png"/);
});
