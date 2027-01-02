// Runtime configuration: the one place that reads Worker vars and secrets. Every value has a safe
// default and is clamped to a sane range, so a typo in the dashboard cannot open the service up.
// Each variable is documented in docs/engineering/SETUP.md → "Configuration reference".

const int = (v, d, min, max) => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const num = (v, d, min, max) => {
  const n = Number.parseFloat(v ?? "");
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const bool = (v, d) => (v == null || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));
const str = (v, d) => (v == null || String(v).trim() === "" ? d : String(v).trim());
const list = (v, d) => (v == null || String(v).trim() === "" ? d : String(v).split(",").map((s) => s.trim()).filter(Boolean));
const httpsUrl = (v, d) => { try { const u = new URL(String(v)); return u.protocol === "https:" ? u.toString() : d; } catch { return d; } };
const oneOf = (v, allowed, d) => (allowed.includes(String(v)) ? String(v) : d);

export const DEFAULT_MODEL = "claude-opus-5-5";
const REPO = "https://github.com/jayant4202/lending-atlas";

export function loadConfig(env = {}) {
  const environment = str(env.ENVIRONMENT, "development");
  return Object.freeze({
    appName: str(env.APP_NAME, "Lending Atlas"),
    tagline: str(env.APP_TAGLINE, "AI assistant for teams building lending and payments products"),
    environment,
    publicOrigin: str(env.PUBLIC_ORIGIN, ""),
    repoUrl: httpsUrl(env.REPO_URL, REPO),
    portfolioUrl: httpsUrl(env.PORTFOLIO_URL, "https://jayantgoswami.com/"),

    // Usage policy (weekly pass): one session per visitor per window; a session allows a fixed
    // number of questions within a time box. Fails closed when the quota store is unavailable.
    quotaEnabled: bool(env.QUOTA_ENABLED, true),
    sessionsPerWindow: int(env.SESSIONS_PER_WINDOW, 1, 1, 50),
    quotaWindowDays: int(env.QUOTA_WINDOW_DAYS, 7, 1, 31),
    questionsPerSession: int(env.QUESTIONS_PER_SESSION, 1, 1, 1000),
    sessionMinutes: int(env.SESSION_MINUTES, 30, 5, 1440),
    // A question the sources don't cover gave the visitor nothing, so the first few in a window aren't counted.
    freeRefusalsPerWindow: int(env.FREE_REFUSALS_PER_WINDOW, 3, 0, 20),
    apiRequestsPerVisitorPerMinute: int(env.API_REQUESTS_PER_VISITOR_PER_MINUTE, 60, 5, 10000),
    questionsPerDayGlobal: int(env.QUESTIONS_PER_DAY_GLOBAL, 5000, 0, 1000000),
    requireTurnstile: bool(env.REQUIRE_TURNSTILE, false),
    turnstileSiteKey: str(env.TURNSTILE_SITE_KEY, ""),

    // Input limits
    maxQueryChars: int(env.MAX_QUERY_CHARS, 400, 20, 2000),
    maxBodyBytes: int(env.MAX_BODY_BYTES, 4096, 1024, 65536),
    maxSubQuestions: int(env.MAX_SUB_QUESTIONS, 3, 1, 5),

    // Retrieval and answer quality (no-guess boundaries)
    retrievalTopK: int(env.RETRIEVAL_TOP_K, 12, 3, 50),
    rerankTopN: int(env.RERANK_TOP_N, 4, 1, 10),
    rrfK: int(env.RRF_K, 60, 1, 200),
    answerKeep: num(env.ANSWER_KEEP, 0.8, 0.5, 1), // how close to the best point another must score to be shown beside it
    minConfidence: num(env.MIN_CONFIDENCE, 0.35, 0, 1),
    maxBullets: int(env.MAX_BULLETS, 6, 1, 12),
    checkerMaxRevisions: int(env.CHECKER_MAX_REVISIONS, 1, 0, 3),
    // Only text at or above this evidence level may be cited (checker rule 4). The build applies the same
    // floor to public documents (KB_MIN_EVIDENCE), so weaker text never reaches the index.
    citeMinEvidence: oneOf(env.CITE_MIN_EVIDENCE, ["sourced", "tested"], "sourced"),
    staleAfterDays: int(env.KB_STALE_DAYS, 120, 7, 3650),
    // Source corpus (D1 full-text search over every indexed regulator / network document).
    corpusEnabled: bool(env.CORPUS_ENABLED, true),
    corpusTopK: int(env.CORPUS_TOP_K, 8, 1, 40), // 8 keeps a two-part question under ~6 ms CPU (Workers free plan: 10 ms)
    corpusMinHits: int(env.CORPUS_MIN_HITS, 6, 1, 40),
    corpusTimeoutMs: int(env.CORPUS_TIMEOUT_MS, 1500, 200, 10000),
    // Chat: how many earlier turns a follow-up may lean on, and how big each may be.
    chatContextTurns: int(env.CHAT_CONTEXT_TURNS, 3, 0, 10),
    chatMaxChats: int(env.CHAT_MAX_CHATS, 20, 1, 100),
    chatMaxTurns: int(env.CHAT_MAX_TURNS, 30, 2, 200),
    sourcesPageSize: int(env.SOURCES_PAGE_SIZE, 25, 5, 100),
    sourcesCacheSeconds: int(env.SOURCES_CACHE_SECONDS, 600, 0, 86400),
    answerCacheSeconds: int(env.ANSWER_CACHE_SECONDS, 3600, 0, 86400 * 7),

    // Live generation (LLM maker). OFF by default: answers are extractive and need no model call.
    generationEnabled: bool(env.GENERATION_ENABLED, false),
    model: str(env.MODEL_MAKER, DEFAULT_MODEL),
    maxOutputTokens: int(env.MAX_OUTPUT_TOKENS, 800, 128, 4000),
    maxContextChars: int(env.MAX_CONTEXT_CHARS, 6000, 1000, 40000),
    llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 20000, 2000, 120000),
    generationsPerDayGlobal: int(env.GENERATIONS_PER_DAY_GLOBAL, 50, 0, 100000),
    minClaimSupport: num(env.MIN_CLAIM_SUPPORT, 0.6, 0.2, 1),

    // Privacy, logging and retention
    requestLogEnabled: bool(env.REQUEST_LOG_ENABLED, true),
    queryLogEnabled: bool(env.QUERY_LOG_ENABLED, true),
    queryStoreEncrypted: bool(env.QUERY_STORE_ENCRYPTED, true),
    logRetentionDays: int(env.LOG_RETENTION_DAYS, 30, 1, 400),
    voiceInput: bool(env.VOICE_INPUT, true),
    voiceLang: str(env.VOICE_LANG, "en-IN"),
    webAnalytics: bool(env.WEB_ANALYTICS, false),
    // Only paths that exist in public/ reach the assets binding; anything else is a 404 from the Worker.
    strictAssetPaths: bool(env.STRICT_ASSET_PATHS, true),
    clientTimeoutMs: int(env.CLIENT_TIMEOUT_MS, 15000, 3000, 60000),
    corsOrigins: list(env.CORS_ORIGINS, []),
    examples: list(env.EXAMPLE_QUESTIONS, [
      "What is the maximum LTV for a gold loan of ₹3 lakh?",
      "How many days does a bank have to close a credit card?",
      "When does a term loan become an NPA?",
      "What is the TAT for a failed UPI transfer?",
      "When must pledged gold be returned after the loan is repaid?",
    ]).slice(0, 8),

    // Secret presence only: values are never copied into config or logs.
    hasAnthropicKey: Boolean(env.ANTHROPIC_API_KEY),
    hasVisitorKey: Boolean(env.VISITOR_HASH_KEY),
    hasKeyring: Boolean(env.PII_KEYRING),
    hasTurnstileSecret: Boolean(env.TURNSTILE_SECRET),
  });
}

/** What browsers may see (GET /api/config). Never includes secrets or internal thresholds. */
export function publicConfig(cfg, kb, version = null) {
  return {
    appName: cfg.appName,
    tagline: cfg.tagline,
    environment: cfg.environment,
    version,
    links: { repo: cfg.repoUrl },
    usage: {
      enabled: cfg.quotaEnabled,
      sessionsPerWindow: cfg.sessionsPerWindow,
      windowDays: cfg.quotaWindowDays,
      questionsPerSession: cfg.questionsPerSession,
      sessionMinutes: cfg.sessionMinutes,
    },
    maxQueryChars: cfg.maxQueryChars,
    generation: { enabled: cfg.generationEnabled && cfg.hasAnthropicKey, mode: cfg.generationEnabled && cfg.hasAnthropicKey ? "generative" : "extractive" },
    voice: { enabled: cfg.voiceInput, lang: cfg.voiceLang },
    turnstileSiteKey: cfg.requireTurnstile ? cfg.turnstileSiteKey : "",
    client: { timeoutMs: cfg.clientTimeoutMs },
    examples: cfg.examples,
    chat: { contextTurns: cfg.chatContextTurns, maxChats: cfg.chatMaxChats, maxTurns: cfg.chatMaxTurns },
    corpus: { enabled: cfg.corpusEnabled },
    kb: kb ? { version: kb.version, docs: kb.stats.docs, chunks: kb.stats.chunks, oldestVerified: kb.stats.oldestVerified } : null,
  };
}
