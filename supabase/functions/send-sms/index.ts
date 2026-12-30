// Deploy: supabase functions deploy send-sms
// Secrets (Dashboard → Edge Functions → send-sms → Secrets):
//   SMS_PROVIDER = twilio | msg91 | fast2sms
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
//   MSG91_AUTH_KEY, MSG91_SENDER_ID (optional template: MSG91_TEMPLATE_ID)
//   FAST2SMS_API_KEY

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function normalizePhone(phone: string) {
  let d = String(phone).replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;
  if (d.length === 11 && d.startsWith("0")) d = `91${d.slice(1)}`;
  return d;
}

async function sendTwilio(to: string, message: string) {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const token = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_FROM_NUMBER");
  if (!sid || !token || !from) {
    throw new Error("Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER secrets");
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
  const body = new URLSearchParams({ To: `+${to}`, From: from, Body: message });
  const r = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${sid}:${token}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(txt || `Twilio error ${r.status}`);
  return JSON.parse(txt);
}

async function sendMsg91(to: string, message: string) {
  const authkey = Deno.env.get("MSG91_AUTH_KEY");
  const sender = Deno.env.get("MSG91_SENDER_ID") || "STARVA";
  if (!authkey) throw new Error("Set MSG91_AUTH_KEY secret");
  const params = new URLSearchParams({
    authkey,
    mobiles: to,
    message,
    sender,
    route: "4",
    country: "91",
  });
  const template = Deno.env.get("MSG91_TEMPLATE_ID");
  if (template) params.set("DLT_TE_ID", template);
  const r = await fetch(`https://api.msg91.com/api/sendhttp.php?${params}`);
  const txt = await r.text();
  if (!r.ok || txt.toLowerCase().includes("error")) throw new Error(txt || "MSG91 failed");
  return { id: txt };
}

async function sendFast2sms(to: string, message: string) {
  const key = Deno.env.get("FAST2SMS_API_KEY");
  if (!key) throw new Error("Set FAST2SMS_API_KEY secret");
  const r = await fetch("https://www.fast2sms.com/dev/bulkV2", {
    method: "POST",
    headers: {
      authorization: key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      route: "q",
      message,
      language: "english",
      numbers: to,
    }),
  });
  const data = await r.json();
  if (!r.ok || data.return === false) {
    throw new Error(data.message || JSON.stringify(data) || "Fast2SMS failed");
  }
  return data;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  try {
    const { phone, message } = await req.json();
    if (!phone || !message) {
      return new Response(JSON.stringify({ error: "phone and message required" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }
    const to = normalizePhone(phone);
    const text = String(message).trim().slice(0, 480);
    const provider = (Deno.env.get("SMS_PROVIDER") || "twilio").toLowerCase();

    let detail;
    if (provider === "msg91") detail = await sendMsg91(to, text);
    else if (provider === "fast2sms") detail = await sendFast2sms(to, text);
    else detail = await sendTwilio(to, text);

    return new Response(JSON.stringify({ ok: true, provider, to, detail }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
