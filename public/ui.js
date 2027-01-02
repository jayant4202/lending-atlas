// Shared by every screen: element builder, icons, saved settings, wording helpers and the API client.
// Text only ever reaches the page through textContent, never as HTML.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
/** Draws an icon from the sprite at the top of index.html. */
export function icon(name) {
  const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), u = document.createElementNS(ns, "use");
  s.setAttribute("class", "ico");
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", `#i-${name}`);
  s.append(u);
  return s;
}
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode or full: this visit only */ } },
};
export const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const wide = matchMedia("(min-width: 62rem)"); // room for the source beside the answer
export const touch = matchMedia("(pointer: coarse)");
export const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Says something to screen readers without moving focus. */
export const announce = (text) => { $("#live").textContent = text; };

export const plural = (n, w) => `${Number(n).toLocaleString("en-IN")} ${w}${Number(n) === 1 ? "" : "s"}`;
export const day = (v) => { const d = new Date(typeof v === "string" && v.length === 10 ? `${v}T00:00:00` : v); return v && !Number.isNaN(+d) ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }).replace(/ /g, "\u00a0") : ""; };
export const time = (v) => new Date(v).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
export const seconds = (ms) => (ms < 950 ? "under a second" : `${(ms / 1000).toFixed(1)} seconds`);
export const TYPE = { "master-direction": "Master Direction", "master-circular": "Master Circular", amendment: "Amendment", draft: "Draft", circular: "Circular", notification: "Notification", publication: "Publication", guideline: "Guideline", playbook: "Playbook", "industry-practice": "Industry practice" };
export const STATUS = { "in-force": "In force", withdrawn: "Withdrawn", superseded: "Superseded", draft: "Draft" };
export const label = (map, v) => (Object.hasOwn(map, v ?? "") ? map[v] : v || "");
/** A link to the publisher's own page, always in a new tab. */
export function out(url, text, cls) {
  let host = "the publisher's site", web = false;
  try { const u = new URL(url); host = u.host.replace(/^www\./, ""); web = /^https?:$/.test(u.protocol); } catch { /* keep */ }
  if (!web) return el("span", { class: cls === "btn" ? "muted small" : cls, text: text || "No link to this source" }); // only web addresses become links
  return el("a", { href: url, class: cls, target: "_blank", rel: "noopener noreferrer" }, `${text || `Open on ${host}`}\u00a0↗`, el("span", { class: "sr", text: " (opens in a new tab)" }));
}

// Safe defaults until /api/config answers.
export const CFG = { appName: "Lending Atlas", tagline: "", maxQueryChars: 400, client: { timeoutMs: 15000 }, examples: [], voice: { enabled: false } };

export class ApiError extends Error {
  constructor(status, body, fallback) {
    const e = body?.error || {};
    super(e.message || fallback);
    this.status = status;
    this.code = e.code || (status === 0 ? "network" : `http_${status}`);
    this.retryable = e.retryable ?? (status === 0 || status >= 500);
    this.extra = e;
    this.traceId = e.traceId || null;
  }
}
export async function api(path, { method = "GET", body, headers = {}, timeoutMs = CFG.client.timeoutMs } = {}) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(path, {
      method, signal: ctrl.signal, credentials: "same-origin",
      headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const [code, message] = e.name === "AbortError" ? ["timeout", "This took too long. Please try again."]
      : ["network", navigator.onLine === false ? "You're offline. Check your connection and try again." : "Couldn't reach Lending Atlas. Please try again in a moment."];
    throw new ApiError(0, { error: { code, message, retryable: true } });
  } finally { clearTimeout(timer); }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new ApiError(res.status, data, res.status >= 500 ? "The service is temporarily unavailable. Please try again shortly." : "The request couldn't be completed.");
  return data;
}

const LIMITS = { weekly_limit: "You've used this week's free questions", daily_capacity: "Today's free questions have all been used" };
/** One card for every failure: what happened, what to do, and a reference when there is one. */
export function errorCard(err, retry) {
  const limit = Object.hasOwn(LIMITS, err.code) ? LIMITS[err.code] : null;
  const title = limit || (err.status === 0 ? "Connection problem" : err.status === 429 ? "Too many requests" : err.status >= 500 ? "Service temporarily unavailable" : "That didn't work");
  return el("div", { class: "failed", role: "alert", "data-code": err.code || "error" },
    el("p", { class: "none", text: title }),
    el("p", { class: "muted", text: err.code === "weekly_limit" ? "Your question is kept in the box below. Sources and How it works stay open." : err.message }),
    !limit && err.retryable && retry && el("button", { type: "button", class: "btn", text: "Try again", onclick: retry }),
    err.traceId && el("p", { class: "muted small", text: `Reference: ${err.traceId}` }));
}
