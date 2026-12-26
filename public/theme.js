// Theme picker, the same behaviour as jayantgoswami.com: Dark (default), Light or System, remembered in this browser.
// Loaded in <head> before the page is drawn, so the wrong theme never flashes. The key stays "la-theme", so choices
// saved by earlier versions survive.
(function () {
  const NAMES = { dark: "Dark", light: "Light", system: "System" }, KEY = "la-theme", BAR = { dark: "#111822", light: "#f5f8fa" };
  const root = document.documentElement, device = matchMedia("(prefers-color-scheme: light)");
  const valid = (t) => Object.hasOwn(NAMES, t ?? "");
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const paint = (t) => {
    root.dataset.theme = t;
    const look = t === "system" ? (device.matches ? "light" : "dark") : t;
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", BAR[look]);
  };
  paint(valid(read(KEY)) ? read(KEY) : "dark");
  device.addEventListener?.("change", () => paint(root.dataset.theme));

  // Opening on another screen, or on a saved chat: hold the page for a moment instead of flashing the question screen.
  const screen = location.hash.slice(1).split("?")[0];
  if ((screen && screen !== "ask" && screen !== "home") || (screen !== "home" && (read("la-chats") || "").includes('"turns":[{'))) {
    root.dataset.boot = "wait";
    setTimeout(() => delete root.dataset.boot, 3000);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.querySelector("#theme-picker"), toggle = picker.querySelector("#theme-toggle"), menu = picker.querySelector("[role=menu]"), options = [...menu.children];
    const apply = (t) => {
      paint(t);
      for (const o of options) o.setAttribute("aria-checked", String(o.dataset.themeOption === t));
      toggle.setAttribute("aria-label", `Change theme (current: ${NAMES[t]})`);
    };
    const open = () => { menu.hidden = false; toggle.setAttribute("aria-expanded", "true"); options.find((o) => o.getAttribute("aria-checked") === "true").focus(); };
    const close = (focus) => { if (menu.hidden) return; menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); if (focus) toggle.focus(); };
    toggle.addEventListener("click", () => (menu.hidden ? open() : close()));
    toggle.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
    options.forEach((o, i) => {
      o.addEventListener("click", () => {
        apply(o.dataset.themeOption);
        try { localStorage.setItem(KEY, o.dataset.themeOption); } catch { /* applies to this visit only */ }
        close(true);
      });
      o.addEventListener("keydown", (e) => {
        const to = { ArrowDown: i + 1, ArrowUp: i - 1 + options.length, Home: 0, End: options.length - 1 }[e.key];
        if (to !== undefined) { e.preventDefault(); options[to % options.length].focus(); } else if (e.key === "Tab") close();
      });
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(true); });
    document.addEventListener("click", (e) => { if (!picker.contains(e.target)) close(); });
    window.addEventListener("storage", (e) => { if (e.key === KEY) apply(valid(e.newValue) ? e.newValue : "dark"); });
    apply(root.dataset.theme);
  });
})();
