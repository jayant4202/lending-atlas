// TEMPORARY: remove before 2.0.0 is merged. Reports each Firefox test's result, slow steps and heartbeat as one GitHub notice.
export default class {
  constructor() { this.lines = []; }
  onTestEnd(test, result) {
    const slow = [], walk = (steps, depth) => { for (const s of steps) { if (s.duration > 1200 || s.duration < 0 || s.error) slow.push(`${"  ".repeat(depth)}${s.title.slice(0, 90)}${s.location ? ` line ${s.location.line}` : ""} ${s.duration} ms${s.error ? ` ERROR ${String(s.error.message).split("\n")[0].slice(0, 90)}` : ""}`); walk(s.steps, depth + 1); } };
    walk(result.steps, 1);
    for (const e of result.errors) for (const l of String(e.message).split("\n")) if (/first at/.test(l)) slow.push(`  ${l.slice(0, 300)}`);
    const beat = test.annotations.concat(result.annotations || []).filter((a) => a.type === "beat").map((a) => a.description);
    const interesting = result.status === "failed" || result.status === "timedOut" || beat.length || /own chart/.test(test.title);
    if (interesting) this.lines.push(`${result.status} ${result.duration} ms w${result.workerIndex} | ${test.parent.project()?.name}: ${test.title}${beat.length ? `\n  beat: ${[...new Set(beat)].join(" > ")}` : ""}${slow.length ? `\n${slow.slice(0, 14).join("\n")}` : ""}`);
  }
  onError(e) { this.lines.push(`setup error: ${String(e.message).slice(0, 300)}`); }
  onEnd() { console.log(`\n::notice title=${process.env.PHASE || "Firefox"}::${this.lines.join("\n").replaceAll("%", "%25").replaceAll("\n", "%0A")}`); }
}
