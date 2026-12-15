// Visitor identity without accounts, and abuse controls.
//
// A "unique user" is recognised by two pseudonymous subjects, and the usage limit applies if EITHER
// has used its weekly pass (so clearing cookies or switching networks alone doesn't reset it):
//   c:<hash>  a random id in a signed, HttpOnly, host-only first-party cookie (la_vid)
//   i:<hash>  HMAC(VISITOR_HASH_KEY, client IP)
// Raw IPs and raw cookie ids are never stored or logged. For log analytics a separate, daily-rotating
// pseudonym is used (visitorHash), so log rows cannot be linked across days.

import { pseudonymize, randomHexBytes } from "./pii-helpers.js";
import { parseCookies, safeEqual } from "./http.js";

export const COOKIE = "la_vid";
const day = () => new Date().toISOString().slice(0, 10);
const minute = () => new Date().toISOString().slice(0, 16);

let cachedKey = null;
let cachedRaw = null;
export async function visitorKey(env) {
  if (!env.VISITOR_HASH_KEY) return undefined; // falls back to a per-isolate ephemeral key (dev only)
  if (cachedRaw !== env.VISITOR_HASH_KEY) {
    cachedRaw = env.VISITOR_HASH_KEY;
    cachedKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.VISITOR_HASH_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  }
  return cachedKey;
}

const clientIp = (request) => request.headers.get("cf-connecting-ip") || "unknown";

/** Daily-rotating pseudonym used in logs and metrics. */
export async function visitorHash(request, env) {
  return pseudonymize(`log|${day()}|${clientIp(request)}`, await visitorKey(env));
}

/**
 * Resolves the visitor's usage subjects. Returns { subjects, setCookie } where setCookie is a
 * Set-Cookie header value when a new id was issued.
 */
export async function resolveSubjects(request, env, cfg) {
  const key = await visitorKey(env);
  const raw = parseCookies(request.headers.get("cookie"))[COOKIE] || "";
  let id = null;
  const m = /^([0-9a-f]{32})\.([0-9a-f]{32})$/.exec(raw);
  if (m && safeEqual(m[2], await pseudonymize(`vid|${m[1]}`, key))) id = m[1];
  let setCookie = null;
  if (!id) {
    id = randomHexBytes(16);
    const sig = await pseudonymize(`vid|${id}`, key);
    const secure = cfg.environment === "production" || new URL(request.url).protocol === "https:" ? "; Secure" : "";
    setCookie = `${COOKIE}=${id}.${sig}; Path=/; Max-Age=${cfg.quotaWindowDays * 86400}; HttpOnly; SameSite=Lax${secure}`;
  }
  const subjects = [`c:${await pseudonymize(`c|${id}`, key)}`, `i:${await pseudonymize(`ip|${clientIp(request)}`, key)}`];
  return { subjects, setCookie, isNew: Boolean(setCookie) };
}

export async function checkApiRate(repo, cfg, visitor) {
  try {
    const n = await repo.increment(`api:min:${minute()}:v:${visitor}`, 120);
    return n <= cfg.apiRequestsPerVisitorPerMinute;
  } catch {
    return true; // reads stay available if the counter store hiccups; the question quota fails closed
  }
}

export async function verifyTurnstile(env, cfg, token, ip, fetchImpl = fetch) {
  if (!cfg.requireTurnstile) return true;
  if (!env.TURNSTILE_SECRET || typeof token !== "string" || !token || token.length > 2048) return false;
  try {
    const body = new FormData();
    body.append("secret", env.TURNSTILE_SECRET);
    body.append("response", token);
    if (ip) body.append("remoteip", ip);
    const r = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const data = await r.json();
    return data.success === true;
  } catch {
    return false;
  }
}
