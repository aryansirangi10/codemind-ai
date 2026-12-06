/* Application bootstrap: routes, shell, global shortcuts and session handling. */
import { api, setUnauthorizedHandler } from "./api.js";
import { navigate, route, startRouter } from "./router.js";
import { session } from "./store.js";
import { $ } from "./ui/dom.js";
import { initTooltips, modal, modalOpen, toast } from "./ui/overlay.js";
import { renderAssistant } from "./views/assistant.js";
import { renderAuth } from "./views/auth.js";
import { renderDashboard } from "./views/dashboard.js";
import { renderLanding } from "./views/landing.js";
import { renderProjects } from "./views/projects.js";
import { renderReview } from "./views/review.js";
import { renderReviews } from "./views/reviews.js";
import { renderRules } from "./views/rules.js";
import { renderSettings } from "./views/settings.js";
import { ensureShell, openPalette, setActiveNav } from "./views/shell.js";
import { renderStudio } from "./views/studio.js";

const root = $("#root");
let teardown = null;

const TITLES = { landing: "CodeMind AI · Catch the bug before it ships", login: "Sign in", register: "Create account", dashboard: "Dashboard",
  studio: "Review Studio", reviews: "Reviews", review: "Review", projects: "Projects", assistant: "Assistant", rules: "Rule catalog", settings: "Settings" };

route("/", { name: "landing", view: (r) => renderLanding(r) });
route("/login", { name: "login", guestOnly: true, view: (r, m) => renderAuth(r, { mode: "login", query: m.query }) });
route("/register", { name: "register", guestOnly: true, view: (r, m) => renderAuth(r, { mode: "register", query: m.query }) });
route("/app", { name: "dashboard", auth: true, shell: "dashboard", view: (p) => renderDashboard(p) });
route("/studio", { name: "studio", auth: true, shell: "studio", view: (p, m) => renderStudio(p, m) });
route("/reviews", { name: "reviews", auth: true, shell: "reviews", view: (p, m) => renderReviews(p, m) });
route("/reviews/:id", { name: "review", auth: true, shell: "reviews", view: (p, m) => renderReview(p, m) });
route("/projects", { name: "projects", auth: true, shell: "projects", view: (p, m) => renderProjects(p, m) });
route("/assistant", { name: "assistant", auth: true, shell: "assistant", view: (p, m) => renderAssistant(p, m) });
route("/rules", { name: "rules", auth: true, shell: "rules", view: (p, m) => renderRules(p, m) });
route("/settings", { name: "settings", auth: true, shell: "settings", view: (p) => renderSettings(p) });

async function render(match) {
  if (typeof teardown === "function") { try { teardown(); } catch { /* ignore */ } }
  teardown = null;
  document.querySelectorAll(".menu, .tooltip.show").forEach((n) => n.classList.contains("menu") ? n.remove() : n.classList.remove("show"));
  document.title = match.name === "landing" ? TITLES.landing : `${TITLES[match.name]} · CodeMind AI`;

  let host = root;
  if (match.shell) {
    host = ensureShell(root);
    setActiveNav(match.shell);
  }
  try {
    teardown = await match.view(host, match);
  } catch (err) {
    console.error(err);
    host.innerHTML = `<div class="page"><div class="card empty"><h3>Something broke while rendering this page</h3><p>${String(err.message || err).replace(/[<>&]/g, "")}</p><a class="btn" href="#/app">Go to dashboard</a></div></div>`;
  }
  if (!match.shell) window.scrollTo(0, 0);
  else { host.scrollTop = 0; window.scrollTo(0, 0); }
}

setUnauthorizedHandler(() => {
  if (!session.loggedIn) return;
  session.clear();
  toast("Session expired", { body: "Please sign in again.", type: "info" });
  navigate(`/login?next=${encodeURIComponent(location.hash.replace(/^#/, "").split("?")[0] || "/app")}`, { replace: true });
});

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    if (!session.loggedIn || !$(".app")) return;
    e.preventDefault();
    if (!modalOpen()) openPalette();
  }
});

const SHORTCUTS = [["⌘ K", "Search pages, actions and recent reviews"], ["⌘ ↵", "Run the review (Studio)"],
  ["⌘ Z", "Undo an applied fix (Studio editor)"], ["Tab / ⇧ Tab", "Indent / outdent in the editor"],
  ["Esc", "Close dialogs; then Tab leaves the editor"], ["← →", "Step through points on the trend chart"], ["?", "Show this sheet"]];
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if (e.key === "?" && !typing && !modalOpen()) {
    e.preventDefault();
    modal({ title: "Keyboard shortcuts", width: 440,
      body: `<div class="shortcuts">${SHORTCUTS.map(([k, d]) => `<div class="kv"><span>${d}</span><span class="kbd-row">${k.split(" ").map((x) => `<kbd>${x}</kbd>`).join("")}</span></div>`).join("")}</div>` });
  }
});

initTooltips();
startRouter(render);

// Refresh the cached user in the background (also validates the stored token).
if (session.loggedIn) api.me().then((u) => session.updateUser(u)).catch(() => {});
