// Silences the structured request logs during tests (set LA_TEST_LOGS=1 to see them) and keeps the
// last lines so tests can assert that logs carry no PII.
export const logLines = [];
if (!process.env.LA_TEST_LOGS) {
  for (const k of ["log", "warn", "error"]) console[k] = (line) => { logLines.push(String(line)); if (logLines.length > 2000) logLines.shift(); };
}
