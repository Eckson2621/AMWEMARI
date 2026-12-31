import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("AMWEMARI PWA manifest declares installable PNG and WebP icons", async () => {
  const manifest = JSON.parse(await read("manifest.json"));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((icon) => icon.src === "/icons/app-icon.png" && icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(manifest.icons.some((icon) => icon.src === "/icons/app-icon.webp" && icon.sizes === "192x192" && icon.type === "image/webp"));
  assert.ok(manifest.icons.some((icon) => icon.src === "/icons/icon.svg" && icon.sizes === "512x512" && icon.type === "image/svg+xml"));
  const html = await read("index.html");
  assert.ok(html.includes('src="/supabase.js"') && html.includes('document.write('));
  assert.ok(html.includes('@supabase/supabase-js@2.119.0/dist/umd/supabase.js'));
  assert.ok(html.includes('<\\/script>'), "fallback must emit a real closing script tag after JavaScript string parsing");
  assert.ok(!html.includes('<\\\\/script>'), "fallback must not emit an extra literal backslash before the closing tag");
  assert.ok(!html.includes("this.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js"), "fallback must finish loading before the following inline auth bootstrap executes");
  const deployWorkflow = await read(".github/workflows/deploy.yml");
  assert.match(deployWorkflow, /Vendor pinned Supabase browser SDK/);
  assert.match(deployWorkflow, /dist\/umd\/supabase\.js/);
});

test("PWA install prompt is captured before the install panel is rendered", async () => {
  const script = await read("pwa-install.js");
  const eventAt = script.indexOf("window.addEventListener('beforeinstallprompt'");
  const bootAt = script.indexOf("const boot = () =>");
  assert.ok(eventAt >= 0 && bootAt > eventAt, "install prompt listener must be registered before boot");
  assert.ok(script.includes("const promptEvent = installPrompt"));
  assert.ok(script.includes("window.addEventListener('appinstalled'"));
});

test("all deployed AMWEMARI Edge Functions have tracked source", async () => {
  const names = [
    "amwemari-create-subscription-payment",
    "amwemari-cyber-admin",
    "staff-auth",
    "amwemari-admin-subscriptions",
    "amwemari-flutterwave-webhook",
    "amwemari-verify-subscription-payment",
  ];
  for (const name of names) {
    const source = await read("supabase/functions/" + name + "/index.ts");
    assert.ok(source.includes("Deno.serve"), name + " must have an Edge Runtime handler");
  }
});

test("Supabase function deployment preserves the existing JWT verification policy", async () => {
  const config = await read("supabase/config.toml");
  assert.match(config, /\[functions\.staff-auth\][\s\S]*?verify_jwt = false/);
  assert.match(config, /\[functions\.amwemari-flutterwave-webhook\][\s\S]*?verify_jwt = false/);
  const workflow = await read(".github/workflows/deploy-supabase-functions.yml");
  assert.match(workflow, /branches:\s*\[main\]/);
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN/);
  assert.match(workflow, /functions deploy/);
});

test("main AMWEMARI auth and application script parses before deployment", async () => {
  const html = await read("index.html");
  const marker = "<script>\nconst SUPABASE_URL=";
  const start = html.indexOf(marker);
  assert.ok(start >= 0, "main inline app script must exist");
  const codeStart = html.indexOf(">", start) + 1;
  const codeEnd = html.indexOf("</script>", codeStart);
  assert.ok(codeEnd > codeStart, "main inline app script must be closed");
  const source = html.slice(codeStart, codeEnd);
  try {
    new vm.Script(source, { filename: "AMWEMARI-inline-app.js" });
  } catch (error) {
    const match = String(error.stack || "").match(/AMWEMARI-inline-app\.js:(\d+):(\d+)/);
    const line = match ? Number(match[1]) : 0;
    const excerpt = line ? source.split("\n").slice(Math.max(0, line - 4), line + 3).join("\n") : source.slice(0, 500);
    throw new Error("AMWEMARI inline app syntax failure: " + (error.stack || error.message) + "\nSource near parser location:\n" + excerpt);
  }
});

 
test("AMWEMARI navigation stays visible for business users and Super Admin", async () => {
  const html = await read("index.html");
  assert.match(html, /<nav class="tabs" aria-label="Menyu kuu ya AMWEMARI">/);
  assert.match(html, /id="superAdminManageNav" class="hidden" onclick="toggleAmwAdminWorkspace\\(true\\)"/);
  assert.match(html, /id="superAdminStoreNav" class="hidden" onclick="openSuperAdminOwnStore\\(\\)"/);
  assert.match(html, /nav\\.classList\\.remove\\('hidden'\\);nav\\.querySelectorAll\\('\[data-page\]'\\)/);
  assert.match(html, /#workspace > nav\\.tabs\\{position:fixed/);
  assert.match(html, /@media\\(max-width:760px\\)\\{[\\s\\S]*?#workspace > nav\\.tabs\\{position:sticky/);
});
