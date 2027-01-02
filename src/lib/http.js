// HTTP helpers: security headers (portfolio docs/PROTOTYPES.md §2, tightened), JSON and problem
// responses, capped body parsing and origin checks. The page loads only same-origin scripts and
// styles; the microphone is allowed for this origin only, for voice questions.

export function securityHeaders({ turnstile = false, upgradeInsecure = true, webAnalytics = false } = {}) {
  const ts = turnstile ? " https://challenges.cloudflare.com" : "";
  const wa = webAnalytics ? " https://static.cloudflareinsights.com" : "";
  return {
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self'${ts}${wa}`,
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      `connect-src 'self'${webAnalytics ? " https://cloudflareinsights.com" : ""}`,
      `frame-src ${turnstile ? "https://challenges.cloudflare.com" : "'none'"}`,
      "worker-src 'self'",
      "manifest-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      ...(upgradeInsecure ? ["upgrade-insecure-requests"] : []),
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Permitted-Cross-Domain-Policies": "none",
  };
}

export function withHeaders(response, headers) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) if (!r.headers.has(k)) r.headers.set(k, v);
  return r;
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

/**
 * Error envelope used by every service: a stable machine code, a short human message the UI shows
 * as-is, whether retrying can help, and the trace reference for support.
 */
export function problem(status, code, message, extra = {}, headers = {}) {
  return json({ error: { code, message, retryable: status >= 500 || status === 429, ...extra } }, status, headers);
}

/** The body as text, or null as soon as it passes the cap, so a body sent without a length is never read whole. */
async function readCapped(request, maxBytes) {
  if (!request.body) return "";
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => {}); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

/** Reads a JSON body with a hard byte cap. Returns { ok, value } or { ok:false, response }. */
export async function readJson(request, maxBytes = 4096) {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("application/json")) {
    return { ok: false, response: problem(415, "unsupported_media_type", "Send application/json.") };
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) return { ok: false, response: problem(413, "too_large", "Request body is too large.") };
  const text = await readCapped(request, maxBytes);
  if (text == null) return { ok: false, response: problem(413, "too_large", "Request body is too large.") };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return { ok: true, value };
  } catch {
    return { ok: false, response: problem(400, "bad_json", "Body must be a JSON object.") };
  }
}

/** Same-origin check for state-changing requests (defence in depth on top of SameSite + CSP). */
export function isSameOrigin(request, url, allowed = []) {
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser clients; still rate limited and quota-bound
  return origin === url.origin || allowed.includes(origin);
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Constant-time string comparison for tokens. */
export function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
