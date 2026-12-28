import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
function resolveServiceKey(): string {
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys) as Record<string, string>;
      const value = parsed.default || Object.values(parsed)[0];
      if (value) return value;
    } catch { /* fall through to legacy key */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
const serviceRoleKey = resolveServiceKey();
const pushSecret = Deno.env.get("PUSH_WEBHOOK_SECRET") || "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "";
const vapidPublicKey = "BMKyb8QVecMF4ty4uY_OgzibfPMwgEx1lr-ioqUjGkfYN8JmLpG-RNaX9NNx2V0rnGMmgM3o7Dvn1F_CHflcjnM";
const dashboardUrl = "https://www.sudanesetouch.com/dashboard";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" },
});

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function supabaseFetch(path: string, init: RequestInit = {}) {
  return fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      // New sb_secret_ keys are not JWTs: send them as apikey only.
      ...(serviceRoleKey.startsWith("sb_") ? {} : { Authorization: `Bearer ${serviceRoleKey}` }),
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!pushSecret || req.headers.get("x-push-secret") !== pushSecret) return json({ error: "unauthorized" }, 401);
  if (!supabaseUrl || !serviceRoleKey || !vapidPrivateKey || !vapidSubject) {
    return json({ error: "push_secrets_not_configured" }, 503);
  }

  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const source = payload.record && typeof payload.record === "object" ? payload.record as Record<string, unknown> : payload;
  const userId = source.user_id || source.merchant_user_id || source.ref_user_id;
  const title = typeof source.title === "string" ? source.title.trim() : "";
  const body = typeof source.body === "string" ? source.body : "";
  const url = typeof source.url === "string" && source.url.startsWith("https://www.sudanesetouch.com/") ? source.url : dashboardUrl;
  if (!isUuid(userId) || !title || title.length > 200 || body.length > 2000) return json({ error: "invalid_payload" }, 400);

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  const subscriptionsResponse = await supabaseFetch(`push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq.${encodeURIComponent(userId)}`);
  if (!subscriptionsResponse.ok) return json({ error: "subscriptions_read_failed" }, 502);
  const subscriptions = await subscriptionsResponse.json() as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;

  let sent = 0;
  let removed = 0;
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify({ title, body, url }),
      );
      sent++;
    } catch (error) {
      const statusCode = Number((error as { statusCode?: number })?.statusCode || 0);
      if (statusCode === 404 || statusCode === 410) {
        const deleted = await supabaseFetch(`push_subscriptions?id=eq.${encodeURIComponent(subscription.id)}`, { method: "DELETE" });
        if (deleted.ok) removed++;
      } else {
        console.error("web_push_delivery_failed", statusCode || "unknown");
      }
    }
  }
  return json({ ok: true, sent, removed });
});
