// @ts-nocheck  (hides VS Code's red lines: Supabase runs this with Deno, which VS Code does not know)
// Supabase Edge Function: mpesa-stk-push  (now powered by MegaPay instead of Daraja)
// Place at: supabase/functions/mpesa-stk-push/index.ts
// Deploy:   supabase functions deploy mpesa-stk-push     (keep "verify JWT" ON)
//
// The browser sends only { phone, amountUSD }. User, KES amount and reference are decided here.
// Secrets needed: MEGAPAY_API_KEY, MEGAPAY_EMAIL, CALLBACK_TOKEN, KES_RATE (optional, default 130)
// Optional test secrets (delete before launch): MPESA_TEST_UID, MPESA_TEST_KES

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const MEGAPAY = "https://megapay.co.ke/backend/v1/initiatestk";
const MIN_USD = 10;
const MAX_KES = 250000;

const cors = {
  "Access-Control-Allow-Origin": env("ALLOWED_ORIGIN", "*"),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, message: "Method not allowed" }, 405);
  if (!env("MEGAPAY_API_KEY") || !env("MEGAPAY_EMAIL") || !env("CALLBACK_TOKEN")) {
    console.error("MEGAPAY_API_KEY, MEGAPAY_EMAIL or CALLBACK_TOKEN secret is missing");
    return json({ success: false, message: "Payments are not set up yet." }, 500);
  }

  const supa = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
  let txnId = "";

  try {
    // 1) Who is calling? Never trust a user id sent by the browser.
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u, error: ue } = await supa.auth.getUser(jwt);
    if (ue || !u?.user) return json({ success: false, message: "Please sign in again." }, 401);
    const user = u.user;

    // 2) Validate input
    const b = await req.json().catch(() => ({}));
    const m = /^(?:\+?254|0)([17]\d{8})$/.exec(String(b.phone ?? "").replace(/[\s-]/g, ""));
    if (!m) return json({ success: false, message: "Enter a valid Safaricom number, for example 0712345678." }, 400);
    const phone = "254" + m[1];

    const usd = Number(b.amountUSD);
    if (!isFinite(usd) || usd < MIN_USD) return json({ success: false, message: `Minimum deposit is $${MIN_USD}.` }, 400);

    // 3) The server works out the KES amount
    let kes = Math.ceil(usd * Number(env("KES_RATE", "130")));
    if (env("MPESA_TEST_UID") && user.id === env("MPESA_TEST_UID")) kes = Math.max(1, parseInt(env("MPESA_TEST_KES", "1")) || 1);
    if (kes > MAX_KES) return json({ success: false, message: "That amount is too large for one M-Pesa payment." }, 400);

    // 4) Rate limit: 5 M-Pesa attempts per 10 minutes per user
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await supa
      .from("deposits")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("method", "mpesa")
      .gte("created_at", since);
    if ((count ?? 0) >= 5) return json({ success: false, message: "Too many attempts. Please wait 10 minutes." }, 429);

    // 5) Record the deposit FIRST (pending). Our own txnId is the reference MegaPay sends back to us.
    txnId = "DEP" + Date.now() + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const { error: ie } = await supa.from("deposits").insert({
      user_id: user.id,
      txn_id: txnId,
      method: "mpesa",
      amount: usd,
      amount_kes: kes,
      reference: txnId,
      status: "pending",
      created_at: new Date().toISOString(),
    });
    if (ie) throw ie;

    // 6) Ask MegaPay to prompt the customer (auth = api_key + email in the body, per their docs)
    const r = await fetch(MEGAPAY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: env("MEGAPAY_API_KEY"),
        email: env("MEGAPAY_EMAIL"),
        amount: kes,
        msisdn: phone,
        reference: txnId,
      }),
    });
    const t = await r.json().catch(() => ({}));
    console.log("megapay initiate", r.status, JSON.stringify(t));

    const reqId = t.transaction_request_id;
    if (!r.ok || String(t.success) !== "200" || !reqId) {
      await supa.from("deposits").delete().eq("txn_id", txnId).eq("status", "pending");
      return json({ success: false, message: "Could not send the M-Pesa prompt. Please try again in a minute." }, 502);
    }

    // 7) Remember MegaPay's id (used later to double-check the payment)
    await supa.from("deposits").update({ provider_request_id: String(reqId) }).eq("txn_id", txnId);

    // checkoutRequestId is just our reference: the page watches the deposits table by it
    return json({ success: true, checkoutRequestId: txnId, amountKES: kes });
  } catch (e) {
    console.error("mpesa-stk-push error", String((e as Error)?.stack ?? e));
    if (txnId) await supa.from("deposits").delete().eq("txn_id", txnId).eq("status", "pending");
    return json({ success: false, message: "Something went wrong. Please try again." }, 500);
  }
});