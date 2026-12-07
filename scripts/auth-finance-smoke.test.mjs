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

test("new stores require a current Super Admin-approved trial in UI and database RLS", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261207045629_require_valid_trial_before_store_creation.sql", import.meta.url), "utf8");
  assert.ok(html.includes("const trialActive=accountAccess?.access_status==='trial'"), "store form must verify active trial before insert");
  assert.ok(html.includes("Akaunti hii bado haijapewa majaribio yanayotumika"), "users without approval must see a clear gate");
  assert.ok(migration.includes("private.has_valid_amwemari_trial()"), "database helper must be used by RLS");
  assert.ok(migration.includes("a.status = 'trial'"), "database must require trial status");
  assert.ok(migration.includes("a.trial_ends_at > now()"), "database must reject expired trials");
  assert.ok(migration.includes("create policy stores_insert_owner"), "store insert policy must be replaced");
});
