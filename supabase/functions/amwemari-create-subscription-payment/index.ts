import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" }
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const flwSecret = Deno.env.get("FLW_SECRET_KEY");
    if (!flwSecret) return json({ error: "Malipo bado hayajasanidiwa na mmiliki wa AMWEMARI." }, 503);
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Ingia kwanza." }, 401);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Session imeisha. Ingia tena." }, 401);
    const { store_id } = await req.json();
    if (typeof store_id !== "string") return json({ error: "Biashara haijachaguliwa." }, 400);

    const admin = createClient(url, serviceKey);
    const { data: store, error: storeError } = await admin.from("stores")
      .select("id,name,owner_id").eq("id", store_id).eq("owner_id", user.id).maybeSingle();
    if (storeError || !store) return json({ error: "Huna ruhusa ya kulipia biashara hii." }, 403);

    const { data: sub, error: subError } = await admin.from("store_subscriptions")
      .select("id,status,ends_at,plan_id").eq("store_id", store_id).single();
    if (subError || !sub) return json({ error: "Taarifa za subscription hazijapatikana." }, 404);

    // A new account must first receive explicit Super Admin approval.
    // Only an already-active subscription or a previously approved trial may start/renew payment.
    const { data: access, error: accessError } = await admin.from("amwemari_account_access")
      .select("status").eq("user_id", user.id).maybeSingle();
    if (accessError) throw accessError;
    const subscriptionActive = sub.status === "active" && (!sub.ends_at || new Date(sub.ends_at) > new Date());
    const previouslyApproved = access?.status === "trial" || access?.status === "expired";
    if (!subscriptionActive && !previouslyApproved) {
      return json({ error: "Akaunti bado inasubiri idhini ya Super Admin. Wasiliana na msimamizi kwanza." }, 403);
    }

    const { data: plan, error: planError } = await admin.from("subscription_plans")
      .select("amount,currency,name").eq("id", sub.plan_id).eq("is_active", true).single();
    if (planError || !plan) return json({ error: "Mpango wa malipo haupatikani." }, 404);

    const txRef = "AMW-" + crypto.randomUUID();
    const { data: payment, error: insertError } = await admin.from("subscription_payments").insert({
      store_id, subscription_id: sub.id, amount: plan.amount, currency: plan.currency,
      provider: "flutterwave", tx_ref: txRef, status: "pending"
    }).select("id,tx_ref").single();
    if (insertError || !payment) throw insertError || new Error("Imeshindikana kuanzisha malipo.");

    const baseUrl = Deno.env.get("APP_BASE_URL") || "https://amwemari.eckson.workers.dev";
    const customerName = user.user_metadata?.full_name || store.name;
    const response = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { "Authorization": "Bearer " + flwSecret, "Content-Type": "application/json" },
      body: JSON.stringify({
        tx_ref: txRef, amount: plan.amount, currency: plan.currency,
        redirect_url: baseUrl + "/?subscription_payment=return",
        customer: { email: user.email, name: customerName },
        customizations: {
          title: "AMWEMARI Subscription",
          description: "Ada ya mwezi mmoja — TSh 5,000"
        },
        meta: { store_id, subscription_payment_id: payment.id, product: "AMWEMARI_MONTHLY" }
      })
    });
    const flw = await response.json();
    if (!response.ok || flw.status !== "success" || !flw.data?.link) {
      await admin.from("subscription_payments").update({ status: "failed" }).eq("id", payment.id);
      return json({ error: flw.message || "Flutterwave imeshindwa kuanzisha malipo." }, 502);
    }
    await admin.from("subscription_payments").update({ checkout_url: flw.data.link }).eq("id", payment.id);
    return json({ checkout_url: flw.data.link, tx_ref: txRef, amount: plan.amount, currency: plan.currency });
  } catch (e) {
    console.error("create-subscription-payment", e);
    return json({ error: e instanceof Error ? e.message : "Hitilafu ya ndani." }, 500);
  }
});