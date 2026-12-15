// Applies the saved colour theme before first paint (system | light | dark). Loaded as a blocking
// same-origin script because CSP forbids inline scripts.
(function () {
  try {
    var t = localStorage.getItem("la-theme");
    if (t === "light" || t === "dark" || t === "system") document.documentElement.setAttribute("data-theme", t);
  } catch (e) { /* storage blocked: keep system */ }
})();
