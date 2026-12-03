import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Regression coverage for local auth cleanup and transactional finance safeguards.
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("AMWEMARI logout stops refresh and clears local and backup sessions", () => {
  const start = html.indexOf("async function signOut()");
  assert.notEqual(start, -1, "signOut handler must exist");
  const logout = html.slice(start, start + 3000);
  assert.ok(logout.includes("db.auth.stopAutoRefresh()"));
  assert.ok(logout.includes("db.auth.signOut({scope:'local'})"));
  assert.ok(logout.includes("AMW_AUTH_SIGNED_OUT_FLAG"));
  assert.ok(logout.includes("amwAuthBackupRemove(storageKey)"));
});

test("sale synchronization uses an idempotency key and preserves unconfirmed sales", () => {
  assert.ok(html.includes("p_request_id:sale.request_id"));
  assert.ok(html.includes("create_sale is idempotent by request_id"));
  assert.ok(html.includes("if(!receipt?.sale_id)"));
  assert.ok(html.includes("await localDelete('pending_sales',sale.request_id)"));
});

test("stock purchases require server confirmation before showing success", () => {
  assert.ok(html.includes("db.rpc('record_purchase_with_funding'"));
  assert.ok(html.includes("!Number.isFinite(quantityAdded)||quantityAdded<=0"));
  assert.ok(html.includes("Seva haikurudisha uthibitisho wa stock kuongezwa"));
});

test("missing translation helper cannot crash AMWEMARI workspace boot", () => {
  assert.ok(html.includes("window.translateStatic?.()"));
});
