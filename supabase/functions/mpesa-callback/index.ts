// @ts-nocheck  (hides VS Code's red lines: Supabase runs this with Deno, which VS Code does not know)
// Supabase Edge Function: mpesa-callback  (MegaPay webhook)
// Place at: supabase/functions/mpesa-callback/index.ts
// Deploy:   supabase functions deploy mpesa-callback --no-verify-jwt
// In MegaPay dashboard (Account/API Settings) set the webhook URL to:
//   https://xbazuosvlggtolahgcjv.supabase.co/functions/v1/mpesa-callback?token=YOUR_CALLBACK_TOKEN
//
// MegaPay does not sign callbacks, so a success is never trusted on its own:
// we ask MegaPay's transactionstatus endpoint to confirm it before approving.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const ok = () => new Response(JSON.stringify({ success: true }), {
  headers: { "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const expected = env("CALLBACK_TOKEN");
  if (!expected || url.searchParams.get("token") !== expected) return new Response("no", { status: 403 });

  const cb = await req.json().catch(() => null);
  if (!cb) return ok();
  const ref = String(cb.TransactionReference ?? "");
  const pid = String(cb.TransactionID ?? "");
  console.log("megapay callback", JSON.stringify(cb));
  if (!ref && !pid) return ok();

  const supa = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  // Find our deposit by our reference, or by MegaPay's id
  const filters = [ref && `reference.eq.${ref}`, pid && `provider_request_id.eq.${pid}`].filter(Boolean).join(",");
  const { data: dep } = await supa.from("deposits").select("*").or(filters).limit(1).maybeSingle();
  if (!dep || dep.status !== "pending") return ok(); // unknown or already handled (callbacks can repeat)

  if (Number(cb.ResponseCode) === 0) {
    // Double-check with MegaPay before crediting anyone
    let s: any = {};
    try {
      const r = await fetch("https://megapay.co.ke/backend/v1/transactionstatus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: env("MEGAPAY_API_KEY"),
          email: env("MEGAPAY_EMAIL"),
          transaction_request_id: dep.provider_request_id || pid,
        }),
      });
      s = await r.json().catch(() => ({}));
      console.log("megapay status", r.status, JSON.stringify(s));
    } catch (e) {
      console.error("status check failed", String(e));
    }

    const done = String(s.TransactionStatus ?? "").toLowerCase() === "completed" || String(s.ResultCode) === "0";
    const receipt = String(s.TransactionReceipt || cb.TransactionReceipt || "");
    const paid = Number(s.TransactionAmount ?? NaN);
    const refOk = !s.TransactionReference || String(s.TransactionReference) === dep.reference;

    if (done && receipt && refOk && paid >= Number(dep.amount_kes)) {
      await supa
        .from("deposits")
        .update({ status: "approved", mpesa_receipt: receipt })
        .eq("txn_id", dep.txn_id)
        .eq("status", "pending"); // only one callback can flip pending -> approved
    } else {
      console.error("could not confirm payment", dep.reference, done, receipt, paid, dep.amount_kes);
      await supa.from("deposits").update({ note: "Payment not confirmed by MegaPay: check manually" }).eq("txn_id", dep.txn_id).eq("status", "pending");
    }
  } else {
    // cancelled, wrong PIN, not enough balance, timeout...
    await supa
      .from("deposits")
      .update({ status: "rejected", note: String(cb.ResponseDescription ?? "Payment failed").slice(0, 200) })
      .eq("txn_id", dep.txn_id)
      .eq("status", "pending");
  }
  return ok();
});