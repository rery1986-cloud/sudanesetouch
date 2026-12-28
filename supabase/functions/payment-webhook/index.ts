// Sudanese Touch — payment gateway webhook (DORMANT).
//
// The payment gateway is NOT linked yet: the owner is not officially
// registered, so this function must reject everything until it is
// deliberately configured. It only starts accepting events once BOTH
// PAYMENT_PROVIDER and PAYMENT_WEBHOOK_SECRET are set in the function's
// environment secrets (and platform_settings.gateway_enabled is flipped
// on the database side — see the commerce-readiness migration).
//
// No card data is handled here, ever: card details stay with the gateway.
// This endpoint only receives the gateway's payment-status notification,
// records it in public.payment_events, and asks the database to apply it
// via public.apply_gateway_payment (granted to service_role only).
// Idempotency is handled DB-side (unique provider reference), so a
// duplicate delivery still returns 200.
//
// TODO(adapter): when a real gateway is chosen, replace/augment the
// generic shared-secret + HMAC check below with that provider's official
// signature verification (its header name, signed payload format, and
// timestamp tolerance), and map its event payload onto the normalized
// { provider, event_type, reference, order_id, amount, currency, status }
// shape used here. Do not weaken the unconfigured -> 503 behaviour.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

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
const webhookSecret = Deno.env.get("PAYMENT_WEBHOOK_SECRET") || "";
const configuredProvider = (Deno.env.get("PAYMENT_PROVIDER") || "").trim();

const MAX_BODY_BYTES = 64 * 1024;
const APPLIED_STATUSES = new Set(["paid", "refunded", "failed"]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" },
});

// Constant-time string comparison (length difference is folded into the
// result instead of short-circuiting).
function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < length; i++) {
    diff |= (aBytes[i % Math.max(aBytes.length, 1)] || 0) ^
      (bBytes[i % Math.max(bBytes.length, 1)] || 0);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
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
  // Dormant until deliberately configured: reject everything.
  if (!webhookSecret || !configuredProvider) {
    return json({ error: "gateway_not_configured" }, 503);
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "gateway_not_configured" }, 503);
  }

  // Shared-secret check. Never log the secret or the payload.
  const presentedSecret = req.headers.get("x-payment-secret") || "";
  if (!timingSafeEqual(presentedSecret, webhookSecret)) {
    return json({ error: "unauthorized" }, 401);
  }

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  // Generic HMAC-SHA256 of the raw body, when the sender provides one.
  // TODO(adapter): a real gateway's own signature scheme replaces this.
  const presentedSignature = req.headers.get("x-payment-signature");
  if (presentedSignature !== null) {
    const normalized = presentedSignature.trim().toLowerCase().replace(/^sha256=/, "");
    const expected = await hmacSha256Hex(webhookSecret, rawBody);
    if (!timingSafeEqual(normalized, expected)) {
      return json({ error: "invalid_signature" }, 401);
    }
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    payload = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  // Whitelist only the normalized fields; anything else the gateway sends
  // is ignored and never stored or logged.
  const provider = typeof payload.provider === "string" && payload.provider.trim()
    ? payload.provider.trim()
    : configuredProvider;
  if (provider !== configuredProvider) return json({ error: "provider_mismatch" }, 400);

  const eventType = typeof payload.event_type === "string" ? payload.event_type.trim() : "";
  const reference = typeof payload.reference === "string" ? payload.reference.trim() : "";
  const status = typeof payload.status === "string" ? payload.status.trim().toLowerCase() : "";
  const orderId = payload.order_id ?? null;
  const amount = payload.amount ?? null;
  const currency = typeof payload.currency === "string" && payload.currency.trim()
    ? payload.currency.trim().toUpperCase()
    : null;

  if (!reference || reference.length > 200 || eventType.length > 100 || !status || status.length > 50) {
    return json({ error: "invalid_payload" }, 400);
  }
  if (orderId !== null && !isUuid(orderId)) return json({ error: "invalid_payload" }, 400);
  if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)) {
    return json({ error: "invalid_payload" }, 400);
  }
  if (currency !== null && !/^[A-Z]{3}$/.test(currency)) {
    return json({ error: "invalid_payload" }, 400);
  }

  // Record the event first (service_role only table). A 409 means this
  // reference was already recorded — a duplicate delivery; we still fall
  // through to the idempotent RPC so a retry after a partial failure
  // completes the apply step, then answer 200 either way.
  const insertResponse = await supabaseFetch("payment_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      provider,
      event_type: eventType || status,
      reference,
      order_id: orderId,
      amount,
      currency,
      status,
      signature_valid: true,
    }),
  });
  if (!insertResponse.ok && insertResponse.status !== 409) {
    console.error("payment_event_store_failed", insertResponse.status);
    return json({ error: "payment_event_store_failed" }, 502);
  }

  if (APPLIED_STATUSES.has(status) && orderId !== null) {
    const rpcResponse = await supabaseFetch("rpc/apply_gateway_payment", {
      method: "POST",
      body: JSON.stringify({
        p_provider: provider,
        p_reference: reference,
        p_order_id: orderId,
        p_amount: amount,
        p_currency: currency,
        p_status: status,
      }),
    });
    if (!rpcResponse.ok) {
      console.error("payment_apply_failed", rpcResponse.status);
      return json({ error: "payment_apply_failed" }, 502);
    }
  }

  return json({ ok: true });
});
