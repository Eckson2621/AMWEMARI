import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const SUPER_ADMIN_EMAIL = "mwalimueckson2104@gmail.com";
const severities = ["info", "low", "medium", "high", "critical"];
const findingTypes = ["file_signature", "file_extension_mismatch", "known_hash_match", "suspicious_pattern", "url_reputation", "app_permission_review", "manual_review", "other"];
const verdicts = ["clean", "suspicious", "malicious", "unknown", "needs_review"];
const platforms = ["android", "ios", "windows", "macos", "linux", "web", "unknown"];
const scopes = ["selected_files", "user_selected_urls", "manual_app_review", "quick_check"];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const shortText = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";

const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
};
const makeDeviceSecret = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return json({ error: "Server configuration incomplete" }, 500);

    const adminClient = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const requestId = shortText(req.headers.get("x-request-id"), 100) || null;
    const userAgent = shortText(req.headers.get("user-agent"), 512) || null;
    const recordServerEvent = async (event: { event_type: string; severity: "info" | "low" | "medium" | "high" | "critical"; source: "server" | "auth" | "rate_limit" | "admin_action" | "client_signal"; summary: string; actor_user_id?: string | null; details?: Record<string, unknown> }) => {
      try {
        const { error } = await adminClient.rpc("amwemari_record_security_event", {
          p_event_type: event.event_type,
          p_severity: event.severity,
          p_source: event.source,
          p_summary: event.summary.slice(0, 500),
          p_actor_user_id: event.actor_user_id || null,
          p_request_id: requestId,
          p_user_agent: userAgent,
          p_details: event.details || {}
        });
        if (error) throw error;
      } catch (logError) {
        console.error("cyber_security_event_write_failed", logError instanceof Error ? logError.message : "unknown");
      }
    };
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) {
      await recordServerEvent({ event_type: "cyber_admin_missing_bearer", severity: "medium", source: "auth", summary: "Cyber Admin request had no Bearer session." });
      return json({ error: "Ingia kwanza." }, 401);
    }
    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      await recordServerEvent({ event_type: "cyber_admin_invalid_session", severity: "medium", source: "auth", summary: "Cyber Admin rejected an invalid or expired session." });
      return json({ error: "Session imeisha au si sahihi." }, 401);
    }
    const { data: adminRow, error: adminError } = await adminClient
      .from("amwemari_super_admins")
      .select("user_id,email")
      .eq("user_id", user.id)
      .eq("email", SUPER_ADMIN_EMAIL)
      .maybeSingle();
    if (adminError) throw adminError;
    if (!adminRow || (user.email || "").toLowerCase() !== SUPER_ADMIN_EMAIL) {
      await recordServerEvent({ event_type: "cyber_admin_forbidden_user", severity: "high", source: "auth", actor_user_id: user.id, summary: "Authenticated account attempted to access the Super Admin Cyber Lab endpoint." });
      return json({ error: "Ruhusa ya Super Admin inahitajika." }, 403);
    }

    const body = await req.json().catch(() => null);
    if (!isObj(body) || typeof body.action !== "string") {
      await recordServerEvent({ event_type: "cyber_admin_invalid_request", severity: "low", source: "server", actor_user_id: user.id, summary: "Cyber Admin received a malformed action payload." });
      return json({ error: "Ombi si sahihi." }, 400);
    }



    if (body.action !== "register_device" && body.action !== "device_heartbeat") {
      const deviceKey = shortText(body.device_key, 128);
      const deviceSecret = shortText(body.device_secret, 200);
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(deviceKey) || deviceSecret.length < 40) {
        // Transitional bootstrap: preserve the existing Super Admin dashboard until
        // the first device is enrolled. Once one active device exists, proof is mandatory.
        const { data: anyActiveDevice, error: activeDeviceError } = await adminClient.from("cyber_admin_devices")
          .select("id").eq("admin_user_id", user.id).eq("status", "active").limit(1).maybeSingle();
        if (activeDeviceError) throw activeDeviceError;
        if (anyActiveDevice) return json({ error: "Sajili kifaa hiki kwanza kwa akaunti ya Super Admin." }, 403);
      } else {
        const proofHash = await sha256Hex(deviceSecret);
        const { data: enrolledDevice, error: deviceError } = await adminClient.from("cyber_admin_devices")
          .select("id").eq("admin_user_id", user.id).eq("device_key", deviceKey)
          .eq("proof_hash", proofHash).eq("status", "active").maybeSingle();
        if (deviceError) throw deviceError;
        if (!enrolledDevice) return json({ error: "Kifaa hiki hakijaidhinishwa au kimeondolewa. Sajili tena kwa uthibitisho wa Super Admin." }, 403);
        const { error: touchError } = await adminClient.from("cyber_admin_devices")
          .update({ last_seen_at: new Date().toISOString() }).eq("id", enrolledDevice.id);
        if (touchError) throw touchError;
      }
    }

    if (body.action === "register_device") {
      const deviceKey = shortText(body.device_key, 128);
      const deviceLabel = shortText(body.device_label, 100);
      const platform = shortText(body.platform, 20);
      const metadata = isObj(body.metadata) ? body.metadata : {};
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(deviceKey) || !deviceLabel ||
          !["android","windows","macos","linux","ios","web","unknown"].includes(platform)) {
        return json({ error: "Taarifa za kifaa si sahihi." }, 400);
      }
      if (JSON.stringify(metadata).length > 2000) return json({ error: "Metadata ni kubwa mno." }, 413);
      const { data: existing, error: existingError } = await adminClient.from("cyber_admin_devices")
        .select("id,status").eq("admin_user_id", user.id).eq("device_key", deviceKey).maybeSingle();
      if (existingError) throw existingError;
      if (existing?.status === "revoked") return json({ error: "Kifaa hiki kilifungiwa. Sajili kifaa kama kifaa kipya." }, 409);
      const deviceSecret = makeDeviceSecret();
      const proofHash = await sha256Hex(deviceSecret);
      let saved;
      if (existing) {
        const { data, error } = await adminClient.from("cyber_admin_devices")
          .update({ device_label: deviceLabel, platform, proof_hash: proofHash, last_seen_at: new Date().toISOString(), metadata })
          .eq("id", existing.id).select("id,device_key,device_label,platform,status,registered_at,last_seen_at").single();
        if (error) throw error;
        saved = data;
      } else {
        const { data, error } = await adminClient.from("cyber_admin_devices")
          .insert({ admin_user_id: user.id, device_key: deviceKey, device_label: deviceLabel, platform, proof_hash: proofHash, metadata })
          .select("id,device_key,device_label,platform,status,registered_at,last_seen_at").single();
        if (error) throw error;
        saved = data;
      }
      await recordServerEvent({ event_type: "cyber_admin_device_registered", severity: "info", source: "admin_action",
        actor_user_id: user.id, summary: "Super Admin enrolled a device for Cybersecurity access.",
        details: { device_id: saved.id, platform } });
      return json({ ok: true, device: saved, device_secret: deviceSecret,
        warning: "Hifadhi device_secret kwa usalama kwenye kifaa hiki. Itaonyeshwa mara hii tu." });
    }

    if (body.action === "list_devices") {
      const { data, error } = await adminClient.from("cyber_admin_devices")
        .select("id,device_key,device_label,platform,status,registered_at,last_seen_at,revoked_at")
        .eq("admin_user_id", user.id).order("registered_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ ok: true, devices: data || [] });
    }

    if (body.action === "revoke_device") {
      const deviceId = shortText(body.device_id, 36);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
        return json({ error: "Device ID si sahihi." }, 400);
      }
      const { data, error } = await adminClient.from("cyber_admin_devices")
        .update({ status: "revoked", revoked_at: new Date().toISOString(), proof_hash: "revoked" })
        .eq("id", deviceId).eq("admin_user_id", user.id)
        .select("id,device_label,status,revoked_at").single();
      if (error) throw error;
      await recordServerEvent({ event_type: "cyber_admin_device_revoked", severity: "high", source: "admin_action",
        actor_user_id: user.id, summary: "Super Admin revoked a registered Cybersecurity device.",
        details: { device_id: data.id } });
      return json({ ok: true, device: data });
    }

    if (body.action === "device_heartbeat") {
      const deviceKey = shortText(body.device_key, 128);
      const deviceSecret = shortText(body.device_secret, 200);
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(deviceKey) || deviceSecret.length < 40) {
        return json({ error: "Uthibitisho wa kifaa si sahihi." }, 400);
      }
      const proofHash = await sha256Hex(deviceSecret);
      const { data, error } = await adminClient.from("cyber_admin_devices")
        .select("id,device_label,platform").eq("admin_user_id", user.id)
        .eq("device_key", deviceKey).eq("proof_hash", proofHash).eq("status", "active").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Kifaa hakijaidhinishwa au kimefungiwa." }, 403);
      const { error: touchError } = await adminClient.from("cyber_admin_devices")
        .update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
      if (touchError) throw touchError;
      return json({ ok: true, device: { id: data.id, device_label: data.device_label, platform: data.platform } });
    }

    if (body.action === "create_scan") {
      const platform = shortText(body.platform, 20);
      const scope = shortText(body.scan_scope, 40);
      if (!platforms.includes(platform) || !scopes.includes(scope)) return json({ error: "Aina ya kifaa au scan scope si sahihi." }, 400);
      const metadata = isObj(body.client_metadata) ? body.client_metadata : {};
      if (JSON.stringify(metadata).length > 4000) return json({ error: "Scan metadata ni kubwa mno." }, 413);
      const payload = {
        created_by: user.id,
        device_label: shortText(body.device_label, 100) || null,
        platform,
        scan_scope: scope,
        status: "running",
        started_at: new Date().toISOString(),
        client_metadata: metadata,
      };
      const { data, error } = await userClient.from("cyber_scan_sessions").insert(payload).select("id,created_at,status").single();
      if (error) throw error;
      return json({ ok: true, scan: data });
    }

    if (body.action === "add_finding") {
      const scanId = shortText(body.scan_id, 36);
      const severity = shortText(body.severity, 20);
      const findingType = shortText(body.finding_type, 40);
      const verdict = shortText(body.verdict, 20);
      const summary = shortText(body.summary, 2000);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scanId)) return json({ error: "Scan ID si sahihi." }, 400);
      if (!severities.includes(severity) || !findingTypes.includes(findingType) || !verdicts.includes(verdict) || !summary) return json({ error: "Finding data si sahihi." }, 400);
      // Browser/local scanning is untrusted triage, never proof of malware.
      // Critical alerts and malicious verdicts require independent server verification.
      if (severity === "critical" || verdict === "malicious") {
        return json({
          error: "Local scan haiwezi kuthibitisha tishio la Critical. Tuma matokeo kama suspicious/needs_review; uthibitisho wa server unahitajika.",
          requires_server_verification: true
        }, 422);
      }
      const sha = shortText(body.sha256, 64);
      if (sha && !/^[a-f0-9]{64}$/i.test(sha)) return json({ error: "SHA-256 si sahihi." }, 400);
      const evidence = isObj(body.evidence) ? body.evidence : {};
      if (JSON.stringify(evidence).length > 4000) return json({ error: "Evidence ni kubwa mno." }, 413);
      const payload = {
        scan_id: scanId,
        created_by: user.id,
        severity,
        finding_type: findingType,
        verdict,
        file_name: shortText(body.file_name, 255) || null,
        file_extension: shortText(body.file_extension, 24) || null,
        mime_type: shortText(body.mime_type, 120) || null,
        file_size_bytes: Number.isSafeInteger(body.file_size_bytes) && Number(body.file_size_bytes) >= 0 ? Number(body.file_size_bytes) : null,
        sha256: sha || null,
        target_url: shortText(body.target_url, 2048) || null,
        summary,
        evidence,
        source: "client_local",
      };
      const { data, error } = await userClient.from("cyber_scan_findings").insert(payload).select("id,severity,verdict,created_at").single();
      if (error) throw error;
      return json({ ok: true, finding: data, alert_created: false, source: "client_local", requires_server_verification: false });
    }

    if (body.action === "finish_scan") {
      const scanId = shortText(body.scan_id, 36);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scanId)) return json({ error: "Scan ID si sahihi." }, 400);
      const status = ["completed", "failed", "cancelled"].includes(String(body.status)) ? String(body.status) : "completed";
      const counts = {
        files_scanned: Number.isSafeInteger(body.files_scanned) && Number(body.files_scanned) >= 0 ? Number(body.files_scanned) : 0,
        urls_checked: Number.isSafeInteger(body.urls_checked) && Number(body.urls_checked) >= 0 ? Number(body.urls_checked) : 0,
        apps_reviewed: Number.isSafeInteger(body.apps_reviewed) && Number(body.apps_reviewed) >= 0 ? Number(body.apps_reviewed) : 0,
      };
      const { data, error } = await userClient.from("cyber_scan_sessions")
        .update({ ...counts, status, finished_at: new Date().toISOString() })
        .eq("id", scanId).eq("created_by", user.id).select("id,status,files_scanned,urls_checked,apps_reviewed,findings_count,critical_count").single();
      if (error) throw error;
      return json({ ok: true, scan: data });
    }

    if (body.action === "dashboard") {
      const [scans, findings, alerts, incidents] = await Promise.all([
        userClient.from("cyber_scan_sessions").select("*").order("created_at", { ascending: false }).limit(50),
        userClient.from("cyber_scan_findings").select("*").order("created_at", { ascending: false }).limit(100),
        userClient.from("cyber_security_alerts").select("*").order("created_at", { ascending: false }).limit(100),
        adminClient.rpc("amwemari_get_security_events", { p_admin_user_id: user.id, p_limit: 100 }),
      ]);
      if (scans.error) throw scans.error;
      if (findings.error) throw findings.error;
      if (alerts.error) throw alerts.error;
      if (incidents.error) throw incidents.error;
      return json({
        ok: true,
        scans: scans.data || [],
        findings: findings.data || [],
        alerts: alerts.data || [],
        incidents: incidents.data || []
      });
    }

    if (body.action === "update_alert") {
      const alertId = shortText(body.alert_id, 36);
      const status = shortText(body.status, 30);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(alertId)) return json({ error: "Alert ID si sahihi." }, 400);
      if (!["acknowledged", "resolved", "false_positive", "open"].includes(status)) return json({ error: "Alert status si sahihi." }, 400);
      const now = new Date().toISOString();
      const update: Record<string, unknown> = { status };
      if (status === "acknowledged") { update.acknowledged_by = user.id; update.acknowledged_at = now; }
      if (status === "resolved") { update.resolved_at = now; update.resolution_note = shortText(body.resolution_note, 1000) || null; }
      const { data, error } = await userClient.from("cyber_security_alerts").update(update).eq("id", alertId).select("id,status,acknowledged_at,resolved_at").single();
      if (error) throw error;
      await recordServerEvent({ event_type: "cyber_alert_status_changed", severity: "info", source: "admin_action", actor_user_id: user.id, summary: "Super Admin changed a Cyber Lab alert status.", details: { alert_id: data.id, new_status: data.status } });
      return json({ ok: true, alert: data });
    }

    await recordServerEvent({ event_type: "cyber_admin_unknown_action", severity: "medium", source: "server", actor_user_id: user.id, summary: "Cyber Admin received an unsupported action.", details: { action: shortText(body.action, 60) } });
    return json({ error: "Action haijulikani." }, 400);
  } catch (error) {
    console.error("amwemari-cyber-admin", error);
    return json({ error: error instanceof Error ? error.message : "Hitilafu ya ndani." }, 500);
  }
});