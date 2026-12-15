// Access-policy service (RBAC). Maps a caller's role to the document access levels it may read.
// Enforced twice: as a pre-filter in retrieval (restricted chunks are never scored for a role that
// cannot read them) and again by the checker before an answer is released (defence in depth).
//
// Roles are decided on the server only. Every visitor is "public". The "internal" role exists for
// future single sign-on: a request proves it with an X-Role-Token header equal to the
// INTERNAL_ROLE_TOKEN secret (unset in production, so nobody can claim it).

import { safeEqual } from "../lib/http.js";

export const ROLE_ACCESS = Object.freeze({
  public: Object.freeze(["public"]),
  internal: Object.freeze(["public", "internal"]),
});

export function resolveRole(request, env) {
  const token = request.headers.get("x-role-token");
  if (token && env.INTERNAL_ROLE_TOKEN && env.INTERNAL_ROLE_TOKEN.length >= 32 && safeEqual(token, env.INTERNAL_ROLE_TOKEN)) return "internal";
  return "public";
}

export function makePolicyService() {
  return {
    allowedAccess({ role }) {
      return ROLE_ACCESS[role] || ROLE_ACCESS.public;
    },
    canRead({ role, access }) {
      return (ROLE_ACCESS[role] || ROLE_ACCESS.public).includes(access);
    },
  };
}
