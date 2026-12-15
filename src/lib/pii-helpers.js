// Small helpers re-exported for identity and idempotency code.
export { pseudonymize } from "./pii.js";

export function randomHexBytes(n) {
  const buf = crypto.getRandomValues(new Uint8Array(n));
  let out = "";
  for (const b of buf) out += b.toString(16).padStart(2, "0");
  return out;
}

export async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text))));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}
