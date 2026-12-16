// Drives the Worker's fetch handler in-process with a D1 stand-in, a fake ASSETS binding and a
// ctx that collects waitUntil promises (so tests can await logging before asserting on it).
import worker from "../../src/index.js";
import { createD1 } from "./d1.mjs";

export function makeEnv(vars = {}) {
  return {
    DB: createD1(),
    ASSETS: { fetch: async (req) => new Response(`<!doctype html><title>asset ${new URL(req.url).pathname}</title>`, { headers: { "content-type": "text/html" } }) },
    ENVIRONMENT: "test",
    // A fixed, obviously fake key built at runtime so secret scanners do not mistake it for a real one.
    VISITOR_HASH_KEY: "fixture-".repeat(4),
    ANSWER_CACHE_SECONDS: "0",
    SOURCES_CACHE_SECONDS: "0",
    ...vars,
  };
}

export async function call(env, path, { method = "GET", body, headers = {}, ip = "203.0.113.7", cookie } = {}) {
  const h = new Headers({ "cf-connecting-ip": ip, ...headers });
  if (body !== undefined && !h.has("content-type")) h.set("content-type", "application/json");
  if (cookie) h.set("cookie", cookie);
  const req = new Request(`https://lending-atlas.test${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const waits = [];
  const res = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p), passThroughOnException() {} });
  await Promise.allSettled(waits);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, headers: res.headers, text, json, cookie: setCookie ? setCookie.split(";")[0] : null };
}

export const ask = (env, q, opts = {}) => call(env, "/api/ask", { method: "POST", body: { q }, ...opts });
