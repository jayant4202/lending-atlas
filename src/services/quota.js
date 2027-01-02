// Quota service: the weekly usage pass.
//
// Policy (configurable, docs/engineering/SETUP.md): each unique visitor gets SESSIONS_PER_WINDOW (default 1)
// session per QUOTA_WINDOW_DAYS (default 7). A session lasts SESSION_MINUTES (default 30) and allows
// QUESTIONS_PER_SESSION (default 10) questions. Browsing the dashboard, status page and guide is free.
// Fails closed: if the store can't be read or written, no question is answered.
//
// All of a visitor's subjects (cookie and IP pseudonyms) share one pass: the strictest active one.

export class QuotaError extends Error {
  constructor(code, message, retryAt = null) {
    super(message);
    this.name = "QuotaError";
    this.code = code;
    this.retryAt = retryAt;
  }
}

const fmt = (ms) => new Date(ms).toISOString();

export function makeQuotaService(repo, cfg, clock = () => Date.now()) {
  function effective(passes, at) {
    const active = passes.filter((p) => p.window_ends_at > at);
    if (!active.length) return null;
    // Strictest pass: most sessions used, then most questions used, then earliest start.
    active.sort((a, b) => b.sessions_used - a.sessions_used || b.questions_used - a.questions_used || a.started_at - b.started_at);
    return active[0];
  }

  function view(p, at) {
    if (!cfg.quotaEnabled) return { enabled: false, state: "unlimited" };
    if (!p) return { enabled: true, state: "available", questionsPerSession: cfg.questionsPerSession, sessionMinutes: cfg.sessionMinutes, windowDays: cfg.quotaWindowDays };
    const open = p.session_ends_at > at && p.questions_used < cfg.questionsPerSession;
    const canStartAnother = p.sessions_used < cfg.sessionsPerWindow;
    return {
      enabled: true,
      state: open ? "in_session" : canStartAnother ? "available" : "used",
      questionsUsed: open || !canStartAnother ? p.questions_used : 0,
      questionsLeft: open ? cfg.questionsPerSession - p.questions_used : canStartAnother ? cfg.questionsPerSession : 0,
      questionsPerSession: cfg.questionsPerSession,
      sessionEndsAt: open ? fmt(p.session_ends_at) : null,
      nextSessionAt: open || canStartAnother ? null : fmt(p.window_ends_at),
      sessionsLeft: Math.max(0, cfg.sessionsPerWindow - p.sessions_used),
      windowDays: cfg.quotaWindowDays,
    };
  }

  return {
    async status({ subjects }) {
      if (!cfg.quotaEnabled) return view(null, clock());
      try {
        return view(effective(await repo.getPasses(subjects), clock()), clock());
      } catch {
        return { enabled: true, state: "unknown" };
      }
    },

    /** Reserves one question. Throws QuotaError when the visitor has no question left. */
    async consume({ subjects }) {
      if (!cfg.quotaEnabled) return view(null, clock());
      const at = clock();
      let passes;
      try { passes = await repo.getPasses(subjects); } catch { throw new QuotaError("quota_unavailable", "Usage limits can't be checked right now, so questions are paused. Please try again in a minute."); }
      let p = effective(passes, at);
      if (!p) {
        p = { started_at: at, session_ends_at: at + cfg.sessionMinutes * 60000, window_ends_at: at + cfg.quotaWindowDays * 86400000, sessions_used: 1, questions_used: 0 };
      } else if (!(p.session_ends_at > at && p.questions_used < cfg.questionsPerSession)) {
        if (p.sessions_used >= cfg.sessionsPerWindow) {
          const why = p.questions_used >= cfg.questionsPerSession ? "all the questions in your session" : "your session";
          throw new QuotaError("weekly_limit", `You've used ${why} for this week. Each visitor gets ${cfg.sessionsPerWindow === 1 ? "one session" : `${cfg.sessionsPerWindow} sessions`} every ${cfg.quotaWindowDays} days so the demo stays available for everyone.`, fmt(p.window_ends_at));
        }
        p = { ...p, session_ends_at: at + cfg.sessionMinutes * 60000, sessions_used: p.sessions_used + 1, questions_used: 0 };
      }
      const next = { ...p, questions_used: p.questions_used + 1 };
      try {
        // Write the shared pass to every subject, then take the question atomically on each of them. Requests sent
        // together, with the same cookie or with none, can't both take the last one.
        for (const subject of subjects) await repo.upsertPass({ ...next, subject, questions_used: p.questions_used }, at);
        const taken = [];
        let used = 0;
        for (const subject of subjects) {
          const n = await repo.consumeQuestion(subject, cfg.questionsPerSession, at);
          if (n == null) {
            for (const s of taken) await repo.refundQuestion(s);
            throw new QuotaError("weekly_limit", "You've used all the questions in this session.", fmt(p.window_ends_at));
          }
          taken.push(subject);
          used = Math.max(used, n);
        }
        return view({ ...next, questions_used: used }, at);
      } catch (e) {
        if (e instanceof QuotaError) throw e;
        throw new QuotaError("quota_unavailable", "Usage limits can't be checked right now, so questions are paused. Please try again in a minute.");
      }
    },

    /** Gives a question back when it failed for a reason that wasn't the visitor's (best effort). */
    async refund({ subjects }) {
      if (!cfg.quotaEnabled) return;
      for (const s of subjects) await repo.refundQuestion(s).catch(() => {});
    },

    /**
     * Gives back a question the sources didn't cover, a few times per window. Counted for the cookie and the network,
     * so clearing one doesn't start again. Returns the visitor's pass, or null when the question stays counted.
     */
    async forgive({ subjects }) {
      if (!cfg.quotaEnabled || !cfg.freeRefusalsPerWindow) return null;
      try {
        const counts = [];
        for (const s of subjects) counts.push(await repo.increment(`free:${s}`, cfg.quotaWindowDays * 86400));
        if (Math.max(...counts) > cfg.freeRefusalsPerWindow) return null;
        for (const s of subjects) await repo.refundQuestion(s);
        return await this.status({ subjects });
      } catch {
        return null;
      }
    },

    /** Site-wide daily ceiling on questions (fails closed). */
    async reserveGlobal() {
      const key = `q:day:${new Date(clock()).toISOString().slice(0, 10)}`;
      try {
        const n = await repo.increment(key, 2 * 86400);
        if (n > cfg.questionsPerDayGlobal) {
          await repo.decrement(key);
          throw new QuotaError("daily_capacity", "Today's demo capacity has been reached. Please come back tomorrow.");
        }
      } catch (e) {
        if (e instanceof QuotaError) throw e;
        throw new QuotaError("quota_unavailable", "Usage limits can't be checked right now, so questions are paused. Please try again in a minute.");
      }
    },
  };
}
