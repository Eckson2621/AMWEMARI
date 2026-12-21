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

test("multi-item stock purchases use one server-confirmed atomic receipt", async () => {
  assert.ok(html.includes("db.rpc('record_purchase_batch_with_funding'"));
  assert.ok(html.includes("saved.items.length!==lines.length"));
  assert.ok(html.includes("Risiti imehifadhiwa kwa bidhaa"));
  assert.ok(html.includes("lines.length>50"));
  assert.ok(html.includes("Bidhaa ileile imeongezwa mara mbili"));
  const migration = await readFile(new URL("../supabase/migrations/20261208150000_add_atomic_multi_item_stock_purchase.sql", import.meta.url), "utf8");
  const hardening = await readFile(new URL("../supabase/migrations/20261208151000_use_invoker_for_batch_stock_purchase.sql", import.meta.url), "utf8");
  assert.ok(migration.includes("for v_line in select value from jsonb_array_elements(p_lines)"));
  assert.ok(migration.includes("public.record_purchase_with_funding("));
  assert.ok(migration.includes("raise exception"), "any failed line must abort the entire transaction");
  assert.ok(migration.includes("revoke all") && migration.includes("to authenticated"));
  assert.ok(hardening.includes("security invoker"), "batch wrapper should not add another exposed SECURITY DEFINER function");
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
  const edge = await readFile(new URL("../supabase/functions/amwemari-admin-subscriptions/index.ts", import.meta.url), "utf8");
  assert.ok(edge.includes("Automatic 14-day registration trial"), "backend must create an automatic 14-day trial for new owners");
  assert.ok(edge.includes("trialStart.getTime()+14*24*60*60*1000"), "automatic trial must last exactly 14 days");
  assert.ok(edge.includes("const isStaffMember=!(ownedStores||[]).length && accessStores.length>0"), "staff accounts must not receive an owner's trial");
  assert.ok(html.includes("siku 14 za majaribio moja kwa moja"), "signup must explain the automatic trial");
  const approvalMigration = await readFile(new URL("../supabase/migrations/20261208095638_require_super_admin_trial_grant.sql", import.meta.url), "utf8");
  assert.ok(approvalMigration.includes("drop trigger if exists trg_amwemari_auto_trial_after_signup on auth.users"), "automatic trigger remains disabled; trial is granted safely on first verified login");
  assert.ok(html.includes("Airtel Lipa: 653740570"), "subscription payment instructions must use Airtel");
  assert.ok(!html.includes("Halotel Lipa: 653740570"), "old Halotel payment label must not remain");
});


test("Super Admin manually approves only confirmed payments and chooses the subscription duration", async () => {
  const edge = await readFile(new URL("../supabase/functions/amwemari-admin-subscriptions/index.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../supabase/migrations/20261207120000_manual_subscription_period_approval.sql", import.meta.url), "utf8");
  const start = html.indexOf("async function approveStoreSubscription(storeId,storeName)");
  const end = html.indexOf("\nasync function loadSubscription()", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const approve = html.slice(start, end);
  assert.ok(approve.includes("Mteja amelipa miezi mingapi?"));
  assert.ok(approve.includes("months<1||months>24"));
  assert.ok(approve.includes("if(!confirm("), "Super Admin must confirm receipt before activation");
  assert.ok(approve.includes("subscription_months:months"));
  assert.ok(edge.includes('const months=body.subscription_months==null?1:Number(body.subscription_months)'));
  assert.ok(edge.includes('amount:5000*months'));
  assert.ok(edge.includes('p_duration_months:months'));
  assert.ok(edge.includes('duration_months:months'));
  assert.ok(migration.includes("make_interval(months => p_duration_months)"));
  assert.ok(migration.includes("revoke all on function"));
  assert.ok(migration.includes("to service_role"));
});


test("Super Admin explicitly grants a bounded trial to a selected new account", async () => {
  const edge = await readFile(new URL("../supabase/functions/amwemari-admin-subscriptions/index.ts", import.meta.url), "utf8");
  const start = html.indexOf("async function grantTrial(userId,storeName)");
  const end = html.indexOf("function escapeHtml", start);
  assert.notEqual(start, -1, "Super Admin trial control must exist");
  assert.notEqual(end, -1, "trial control must have a clear function boundary");
  const grant = html.slice(start, end);
  assert.ok(grant.includes("if(!isSuperAdmin||!userId)return"), "only Super Admin can start the grant action");
  assert.ok(grant.includes("days<1||days>365"), "trial duration must be bounded from 1 to 365 days");
  assert.ok(grant.includes("action:'grant_trial'"), "UI must use the protected grant-trial action");
  assert.ok(edge.includes('if(body.action==="grant_trial")'), "server must expose the explicit grant action");
  assert.ok(edge.includes('status:"trial"') && edge.includes("granted_by:user.id"), "server must record trial status and granting administrator");
});

test("signup exposes resend-confirmation and auth form errors stay visible", () => {
  assert.ok(html.includes("$('resendConfirmationBtn').classList.remove('hidden')"), "resend confirmation must be available after signup too");
  assert.ok(html.includes("type:'signup'"), "resend action must request signup confirmation");
  assert.ok(html.includes("const target=$('authView').classList.contains('hidden')?'appMsg':'authMsg';message(target,error?.message"), "login and signup errors must be shown directly, not mistaken for boot failures");
  assert.ok(html.includes("Imeshindikana kuingia kama mfanyakazi. Jaribu tena."), "staff login must show its own error");
});

test("AMWEMARI new verified owners receive an automatic 14-day trial", () => {
  assert.ok(html.includes("siku 14 za majaribio moja kwa moja"), "signup must explain automatic 14-day trial");
  assert.ok(html.includes("Airtel Lipa: 653740570"), "subscription payment contact must be Airtel");
  assert.ok(!html.includes("Halotel Lipa: 653740570"), "old Halotel payment label must not remain");
});


test("owner login and signup forms are wired to Supabase Auth and always restore the correct view", () => {
  const handlerStart = html.indexOf("$('authForm').addEventListener('submit'");
  const handlerEnd = html.indexOf("\nasync function resendConfirmation()", handlerStart);
  assert.notEqual(handlerStart, -1, "owner auth form must have a submit handler");
  assert.notEqual(handlerEnd, -1, "owner auth handler must end before resend handler");
  const handler = html.slice(handlerStart, handlerEnd);
  assert.ok(handler.includes("db.auth.signInWithPassword({email,password})"), "login must use Supabase password auth");
  assert.ok(handler.includes("db.auth.signUp({email,password,options:{data:{full_name:fullName}}})"), "signup must submit the user's full name");
  assert.ok(handler.includes("if(!res.data.session)"), "signup must handle email-confirmation mode without pretending a session exists");
  assert.ok(handler.includes("amwWithTimeout(boot(),30000"), "successful authentication must enter the app boot flow");
  assert.ok(handler.includes("finally{btn.disabled=false"), "auth submit button must recover after success or failure");
  assert.ok(handler.includes("const target=$('authView').classList.contains('hidden')?'appMsg':'authMsg'"), "auth failures must be shown in the visible view");
});

test("staff login exchanges credentials for a Supabase session without exposing tokens in the UI", () => {
  const start = html.indexOf("$('staffLoginForm').addEventListener('submit'");
  const end = html.indexOf("\nasync function signOut()", start);
  assert.notEqual(start, -1, "staff login form must have a submit handler");
  assert.notEqual(end, -1, "staff login handler must end before signOut");
  const handler = html.slice(start, end);
  assert.ok(handler.includes("fetch(STAFF_AUTH_URL"), "staff login must call the dedicated Edge Function");
  assert.ok(handler.includes("action:'login'"), "staff login must use the login action");
  assert.ok(handler.includes("if(!d.access_token||!d.refresh_token)"), "staff login must reject incomplete token responses");
  assert.ok(handler.includes("db.auth.setSession({access_token:d.access_token,refresh_token:d.refresh_token})"), "staff tokens must be installed through Supabase Auth");
  assert.ok(handler.includes("await boot()"), "staff login must enter the same app boot flow");
  assert.ok(handler.includes("finally{btn.disabled=false"), "staff login button must recover after failure");
  assert.ok(!handler.includes("console.log(") && !handler.includes("console.info("), "staff credentials and tokens must not be logged");
});

test("staff Edge Function protects owner actions and rate-limits public password login", async () => {
  const edge = await readFile(new URL("../supabase/functions/staff-auth/index.ts", import.meta.url), "utf8");
  const loginStart = edge.indexOf('if(action==="login")');
  const ownerStart = edge.indexOf('if(action==="create_staff"||action==="list_staff"||action==="remove_staff")');
  assert.ok(loginStart >= 0 && ownerStart > loginStart, "login and owner action routes must remain separate");
  const login = edge.slice(loginStart, ownerStart);
  const owner = edge.slice(ownerStart);
  assert.ok(login.includes("staff_login_allowed"), "public login must pass through server-side rate limiting");
  assert.ok(login.includes("staff_login_record_failure"), "failed credentials must be recorded for throttling");
  assert.ok(edge.includes("if(!ALLOWED_ORIGINS.has(origin))"), "function must reject unapproved browser origins before routing actions");
  assert.ok(owner.includes("authenticatedOwner(req)"), "staff management actions must require a verified owner session");
  assert.ok(owner.includes("owner_id=eq."), "owner actions must verify store ownership server-side");
  assert.ok(owner.includes("userId===owner.id"), "owner must not be able to remove their own account as staff");
  assert.ok(edge.includes('Cache-Control":"no-store"'), "auth responses must not be cached");
});


test("owner auth storage treats its custom key as a session and bounds IndexedDB wait time", () => {
  assert.ok(html.includes("const AMW_AUTH_STORAGE_KEY='amwemari-auth-v1'"));
  assert.ok(html.includes("const isAmwSessionStorageKey=key=>key===AMW_AUTH_STORAGE_KEY||String(key).endsWith('-auth-token')"));
  assert.ok(html.includes("amwWithStorageTimeout(amwAuthBackupGet(key),1800,null)"));
  assert.ok(html.includes("amwWithStorageTimeout(amwAuthBackupSet(key,value),1800,false)"));
  assert.ok(html.includes("if(isAmwSessionStorageKey(key))store.put({key:'__amw_auth_signed_out__',value:true})"));
});

test("Super Admin boot uses a lightweight server-verified role check", async () => {
  const start = html.indexOf("async function checkSuperAdmin()");
  const end = html.indexOf("\n}\n\nfunction renderAdminAnalytics", start);
  assert.ok(start >= 0 && end > start);
  const check = html.slice(start, end);
  assert.ok(check.includes("action:'verify_admin'"));
  assert.ok(check.includes("data?.ok!==true"));
  assert.ok(check.includes("amwWithTimeout"));
  const edge = await readFile(new URL("../supabase/functions/amwemari-admin-subscriptions/index.ts", import.meta.url), "utf8");
  const allow = edge.indexOf('if(!allowed)return json({error:"Huna ruhusa ya Super Admin."},403)');
  const verify = edge.indexOf('if(body.action==="verify_admin")');
  const list = edge.indexOf('if(body.action==="list")');
  assert.ok(allow >= 0 && verify > allow && list > verify, "role probe must execute only after server-side allow-list verification");
});

test("owner login surfaces startup failures and restores valid sessions after dashboard boot errors", () => {
  assert.ok(html.includes("form.dataset.amwAuthReady!=="1""));
  assert.ok(html.includes("$('authForm').dataset.amwAuthReady='1'"));
  assert.ok(html.includes("await showAuthFailure(error)"));
  assert.ok(html.includes("Umeingia, lakini dashboard haijafunguka ndani ya sekunde 30"));
});

test("PWA session restoration uses a dedicated Supabase storage key and authoritative initial-session event", () => {
  assert.ok(html.includes("storageKey:AMW_AUTH_STORAGE_KEY"), "auth storage must use the isolated AMWEMARI key");
  assert.ok(html.includes("db.auth.onAuthStateChange((event,session)=>"), "auth restoration must listen for Supabase state changes");
  assert.ok(html.includes("if(event==='INITIAL_SESSION')"), "boot must wait for the initial restored-session signal");
  assert.ok(html.includes("Promise.resolve().then(()=>boot().catch(showAuthFailure))"), "restored sessions must boot with a visible failure fallback");
});
