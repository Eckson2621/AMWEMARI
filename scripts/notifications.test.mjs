import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");

test("admin notifications are sent through an activated ServiceWorkerRegistration", async () => {
  const registrationFn = html.match(/async function getAmwAdminNotificationRegistration\(\)\s*\{[\s\S]*?\n\}/);
  const showFn = html.match(/async function showAmwAdminNotification\(title,options\)\s*\{[\s\S]*?\n\}/);
  assert.ok(registrationFn, "registration readiness helper must exist");
  assert.ok(showFn, "admin notification helper must exist");

  const shown = [];
  const registration = {
    active: { state: "activated" },
    showNotification: async (title, options) => shown.push({ title, options }),
  };
  const context = {
    window: { isSecureContext: true, Notification: { permission: "granted" } },
    navigator: { serviceWorker: {
      getRegistration: async () => registration,
      ready: Promise.resolve(registration),
    } },
    console: { warn() {} },
  };
  const program = registrationFn[0] + "\n" + showFn[0] + "\nshowAmwAdminNotification('New pending account',{tag:'pending-1'});";
  const result = await vm.runInNewContext(program, context);
  assert.equal(result, true);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "New pending account");
  assert.equal(shown[0].options.tag, "pending-1");
  assert.equal(shown[0].options.icon, "/icons/icon.svg");
});

test("no Notification constructor is used in the page or Service Worker", () => {
  assert.doesNotMatch(html, /\bnew\s+(?:window\.)?Notification\s*\(/);
  assert.doesNotMatch(sw, /\bnew\s+(?:self\.)?Notification\s*\(/);
  assert.match(html, /await registration\.showNotification\(/);
  assert.match(sw, /amwemari-shell-v\\d+/);
});

test("the enable button verifies the Service Worker and sends a test notification before claiming success", () => {
  const start = html.indexOf("async function enableAmwAdminNotifications()");
  const end = html.indexOf("function startAmwAdminNotificationPolling()", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const enable = html.slice(start, end);
  assert.ok(enable.indexOf("await NotificationApi.requestPermission()") < enable.indexOf("await getAmwAdminNotificationRegistration()"));
  assert.ok(enable.includes("await registration.showNotification("));
  assert.ok(enable.includes("Service Worker imethibitishwa"));
});


test("admin account list keeps registered businesses, new signups, and delete-pending accounts visible", () => {
  const start = html.indexOf("async function loadAdminPanel()");
  const end = html.indexOf("async function grantTrial(", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const loader = html.slice(start, end);
  assert.match(loader, /const normal=rows\.filter\(r=>r\.owner_id\)/);
  assert.match(loader, /const isPending=pendingIds\.has\(r\.owner_id\)/);
  assert.match(loader, /DELETE PENDING/);
  assert.match(loader, /HAJAFUNGUA BIASHARA BADO/);
  assert.match(loader, /restorePendingAccount/);
  assert.match(loader, /Imeshindikana kupakia orodha:/);
});

test("PWA update check waits for updatefound before falling back to the old active worker", () => {
  const start = html.indexOf("async function checkForUpdate()");
  const end = html.indexOf('if(document.readyState==="loading")', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const checker = html.slice(start, end);
  assert.ok(checker.indexOf('addEventListener("updatefound"') < checker.indexOf("await registration.update()"));
  assert.ok(checker.indexOf("await Promise.race([updateFound") < checker.indexOf("const worker=registration.waiting"));
  assert.match(checker, /registration\.installing\|\|registration\.active/);
});


test("Supabase SDK is same-origin cached and network status paints before app initialization", () => {
  assert.ok(html.includes('src="/supabase.js"') && html.includes('@supabase/supabase-js@2.119.0/dist/umd/supabase.js'));
  assert.ok(!html.includes("https://unpkg.com/@supabase/supabase-js"));
  const status = html.indexOf('id="connectionStatus"');
  const early = html.indexOf('(function(){', status);
  const mainDb = html.indexOf('window.supabase.createClient');
  const statusScriptEnd = html.indexOf("</script>", status);
  const sdkTag = html.search(/<script\\s+src=["\\\']\\/supabase\\.js["\\\']/);
  assert.ok(status >= 0 && early > status && statusScriptEnd > early && sdkTag > statusScriptEnd && mainDb > sdkTag,
    "connection status must paint before the blocking Supabase SDK is loaded and before client initialization");
  assert.match(sw, /amwemari-shell-v\\d+/);
  assert.ok(sw.includes('"/supabase.js"'));
});


test("Super Admin can manually check for PWA updates without bypassing approval", () => {
  assert.ok(html.includes("data-amw-check-update"));
  assert.ok(html.includes("window.amwemariCheckForUpdate"));
  assert.ok(html.includes("Kubali na Update"));
});

test("Service Worker preserves old shell caches for per-device rollback", () => {
  const start = sw.indexOf('self.addEventListener("activate"');
  const end = sw.indexOf('self.addEventListener("fetch"', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const activate = sw.slice(start, end);
  assert.ok(activate.includes("Keep old version caches"));
  assert.ok(activate.includes("await getPinnedCache()"));
  assert.ok(!sw.includes("caches.delete"));
});
