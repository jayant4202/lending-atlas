// Service bus: the orchestration layer's transport. Every call between services goes through
// bus.call(service, method, payload), which
//   - records a child span (service, method, duration, outcome) in the request's trace,
//   - enforces a per-call timeout,
//   - converts any failure into a ServiceError that names the failing service, so the gateway can
//     show a precise, friendly message and the health page can attribute errors.
//
// Services are registered as plain objects with JSON-in/JSON-out methods and no shared mutable
// state. Today they run in-process inside one Worker (lowest latency, no network hop). Because the
// contract is JSON, any service can move to its own Worker behind a service binding without changing
// callers: register `env.RETRIEVAL_SERVICE` (an RPC stub) under the same name. See
// docs/engineering/SERVICES.md → "Splitting a service out".

import { childSpan } from "../lib/trace.js";

export class ServiceError extends Error {
  constructor(service, method, cause, code = "service_failed") {
    super(`${service}.${method} failed: ${cause?.message || cause}`);
    this.name = "ServiceError";
    this.service = service;
    this.method = method;
    this.code = cause?.code || code;
    this.cause = cause;
  }
}

export class ServiceBus {
  constructor(trace, { timeoutMs = 8000, now = () => Date.now() } = {}) {
    this.trace = trace;
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.services = new Map();
    this.spans = [];
  }

  register(name, impl) {
    if (!impl || typeof impl !== "object") throw new TypeError(`service ${name} must be an object`);
    this.services.set(name, impl);
    return this;
  }

  has(name) {
    return this.services.has(name);
  }

  async call(name, method, payload, { timeoutMs = this.timeoutMs } = {}) {
    const svc = this.services.get(name);
    if (!svc || typeof svc[method] !== "function") throw new ServiceError(name, method, new Error("not registered"), "not_registered");
    const span = childSpan(this.trace);
    const started = this.now();
    let timer;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => svc[method](payload, { trace: span })),
        new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error("timed out"), { code: "timeout" })), timeoutMs); }),
      ]);
      this.spans.push({ service: name, method, span_id: span.spanId, ms: this.now() - started, ok: true });
      return result;
    } catch (e) {
      this.spans.push({ service: name, method, span_id: span.spanId, ms: this.now() - started, ok: false, code: e?.code || "error" });
      throw e instanceof ServiceError ? e : new ServiceError(name, method, e);
    } finally {
      clearTimeout(timer);
    }
  }
}
