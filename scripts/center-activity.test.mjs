import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Center activity reporting is authenticated, scoped, and non-blocking", async () => {
  const source = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(source.includes("EAM_ACTIVITY_ENDPOINT"), "Center endpoint must be configured");
  assert.ok(source.includes('"Authorization":"Bearer "+accessToken'), "source access token must be sent in Authorization header");
  assert.ok(source.includes('action:"system_activity_ingest"'), "ingestion action must be selected");
  assert.ok(source.includes('app_name:"AMWEMARI"'), "exact source system must be identified");
  assert.ok(source.includes('catch(error){console.warn("EAM Center activity report failed",error);}'), "telemetry failures must be non-blocking");
  assert.ok(source.includes("reportEamActivity('register'"), "registration reporting must be wired");
  assert.ok(source.includes("reportEamActivity('login'"), "login reporting must be wired");
});
