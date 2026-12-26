// Starts the page and moves between screens. Every screen has an address (#ask, #sources, …), so Back, Forward,
// reload and shared links work. Screens that aren't needed for asking load their code when first opened.
import { $, $$, CFG, api, el, plural } from "./ui.js";
import * as ask from "./ask.js";

const TITLE = { ask: "", sources: "Sources", how: "How it works", dashboard: "Dashboard", status: "Status", about: "About", disclaimer: "Disclaimer", privacy: "Privacy", licence: "Licence", versions: "Version history" };
const ALIAS = { "": "ask", home: "ask", guide: "how" }; // addresses from earlier versions
// A Map, so a name from the address can only reach these functions.
const ENTER = new Map([
  ["ask", (from) => ask.show(from === "home")],
  ["sources", () => import("./sources.js").then((m) => m.show())],
  ["dashboard", () => import("./dashboard.js").then((m) => m.show())],
  ["status", () => import("./status.js").then((m) => m.show())],
  ["versions", corpusNote],
]);
// Chrome on Android can shrink the page above the keyboard, which keeps the question box in view. Other browsers do
// their own thing and Safari logs an error for the setting, so only browsers that know it are given it.
if ("virtualKeyboard" in navigator) $("meta[name=viewport]").content += ", interactive-widget=resizes-content";
const scrolls = new Map();
let here = null, clicked = false;

function route() {
  const raw = location.hash.slice(1).split("?")[0], name = Object.hasOwn(ALIAS, raw) ? ALIAS[raw] : Object.hasOwn(TITLE, raw) ? raw : "ask";
  const moved = here !== null && here !== name, address = location.hash;
  here = name;
  for (const v of $$(".view")) v.hidden = v.id !== `view-${name}`;
  for (const a of $$("a[data-nav]")) { if (a.hash === `#${name}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  document.body.dataset.view = name;
  document.title = TITLE[name] ? `${TITLE[name]} | ${CFG.appName}` : `${CFG.appName}: ${CFG.tagline || "AI assistant for teams building lending and payments products"}`;
  delete document.documentElement.dataset.boot;
  Promise.resolve(ENTER.get(name)?.(raw)).catch(() => { $(`#view-${name} [data-out]`)?.replaceChildren(el("p", { role: "alert", text: "This screen couldn't load. Check your connection and refresh the page." })); });
  if (clicked) {
    clicked = false;
    if (raw === "guide") $("#use").scrollIntoView(); else scrollTo({ top: 0, behavior: "instant" });
    if (moved) $(`#view-${name} h1`).focus({ preventScroll: true }); // screen readers start at the new heading
  } else if (moved) requestAnimationFrame(() => scrollTo({ top: scrolls.get(address) || 0, behavior: "instant" })); // Back and Forward
  else if (raw === "guide") $("#use").scrollIntoView();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='#']");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (a.hash === "#main") { e.preventDefault(); $("#main").focus(); return; }
  if (a.hash === "#top") { e.preventDefault(); scrollTo(0, 0); $(`#view-${here} h1`).focus({ preventScroll: true }); return; }
  clicked = true;
  if (a.hash === location.hash) route();
});
addEventListener("scroll", () => {
  scrolls.set(location.hash, scrollY);
  $("#top-link").hidden = here === "ask" || document.documentElement.scrollHeight < 2.5 * innerHeight; // long screens only
}, { passive: true });
addEventListener("hashchange", route);

// The 1.2.0 entry in the version history describes a larger library. The note under it stays until health says it is live.
async function corpusNote() {
  const h = await fetch("/api/health", { headers: { accept: "application/json" } }).then((r) => r.json()).catch(() => null);
  $("#library-note").hidden = h?.services?.find((s) => s.id === "corpus")?.status === "operational";
}

route();
try {
  Object.assign(CFG, await api("/api/config"));
  $("#app-name").textContent = CFG.appName;
  if (CFG.links?.repo) $("#repo-link").href = CFG.links.repo;
  if (CFG.version) $("#version-current").textContent = `You're using version ${CFG.version}. The latest release is listed first.`;
  const u = CFG.usage;
  if (u?.enabled) $("#limits").textContent = `To keep this free for everyone, each visitor can ask ${u.questionsPerSession * u.sessionsPerWindow === 1 ? "one question" : plural(u.questionsPerSession * u.sessionsPerWindow, "question")} every ${u.windowDays} days. Everything else is always open.`;
  if (CFG.environment !== "production") $(".foot .wrap").append(el("p", { class: "env", text: `Test environment: ${CFG.environment}` }));
} catch { $("#q-note").textContent = "Lending Atlas is having trouble starting. Please refresh in a minute."; }
ask.setup();
document.documentElement.dataset.ready = "1"; // tests wait for this
