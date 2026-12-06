import { api } from "../api.js";
import { navigate } from "../router.js";
import { bus, cache, effectiveTheme, prefs, session } from "../store.js";
import { $, $$, el, esc, on, timeAgo } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { menu, modal, modalOpen } from "../ui/overlay.js";
import { brandMark } from "./landing.js";

export const NAV = [
  { id: "dashboard", href: "/app", label: "Dashboard", icon: "dashboard", key: "D" },
  { id: "studio", href: "/studio", label: "Review Studio", icon: "studio", key: "N" },
  { id: "reviews", href: "/reviews", label: "Reviews", icon: "history", key: "R" },
  { id: "projects", href: "/projects", label: "Projects", icon: "folder", key: "P" },
  { id: "assistant", href: "/assistant", label: "Assistant", icon: "chat", key: "A" },
  { id: "rules", href: "/rules", label: "Rule catalog", icon: "book", key: "K" },
  { id: "settings", href: "/settings", label: "Settings", icon: "settings", key: "S" },
];

function initials(user) {
  const src = user?.full_name || user?.email || "?";
  return src.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join("");
}

/** Ensure the app layout exists and return the page container. */
export function ensureShell(root) {
  let shell = $(".app", root);
  if (shell) return $("#page", shell);
  root.innerHTML = `
    <div class="app">
      <aside class="sidebar" aria-label="Main navigation">
        <a href="#/app" class="brand-link sidebar-brand">${brandMark(30)}<span>CodeMind<span class="muted"> AI</span></span></a>
        <nav class="nav">
          ${NAV.map((n) => `<a href="#${n.href}" data-nav="${n.id}">${icon(n.icon)}<span>${n.label}</span></a>`).join("")}
        </nav>
        <div class="sidebar-ai" data-ai-status></div>
        <button class="sidebar-user" data-user-menu aria-label="Account menu">
          <span class="avatar">${esc(initials(session.user))}</span>
          <span class="grow truncate" style="text-align:left"><span class="u-name truncate">${esc(session.user?.full_name || "Developer")}</span><span class="u-mail truncate">${esc(session.user?.email || "")}</span></span>
          ${icon("more")}
        </button>
      </aside>
      <div class="sidebar-scrim" data-close-nav></div>
      <div class="main">
        <header class="topbar">
          <button class="btn btn-ghost btn-icon btn-sm nav-toggle" data-open-nav aria-label="Open navigation">${icon("menu")}</button>
          <div class="crumbs" data-crumbs></div>
          <button class="search-trigger" data-palette aria-label="Search and commands">${icon("search")}<span>Search or jump to…</span><span class="kbd-row"><kbd>⌘</kbd><kbd>K</kbd></span></button>
          <button class="btn btn-ghost btn-icon btn-sm" data-theme-toggle aria-label="Toggle theme" data-tip="Toggle light / dark">${icon(effectiveTheme() === "dark" ? "sun" : "moon")}</button>
          <a class="btn btn-primary btn-sm new-review" href="#/studio">${icon("plus")}<span>New review</span></a>
        </header>
        <main id="page" class="page-host" tabindex="-1"></main>
      </div>
    </div>`;
  shell = $(".app", root);

  on(shell, "click", "[data-open-nav]", () => shell.classList.add("nav-open"));
  on(shell, "click", "[data-close-nav], .nav a", () => shell.classList.remove("nav-open"));
  on(shell, "click", "[data-palette]", () => openPalette());
  on(shell, "click", "[data-theme-toggle]", (e, b) => {
    prefs.theme = effectiveTheme() === "dark" ? "light" : "dark";
    b.innerHTML = icon(effectiveTheme() === "dark" ? "sun" : "moon");
  });
  on(shell, "click", "[data-user-menu]", (e, b) => menu(b, [
    { label: "Settings", icon: "settings", action: () => navigate("/settings") },
    { label: effectiveTheme() === "dark" ? "Light theme" : "Dark theme", icon: effectiveTheme() === "dark" ? "sun" : "moon", action: () => { prefs.theme = effectiveTheme() === "dark" ? "light" : "dark"; } },
    { label: "API docs", icon: "external", action: () => window.open("/docs", "_blank", "noopener") },
    "-",
    { label: "Sign out", icon: "logout", danger: true, action: () => signOut() },
  ]));
  bus.on("session", (user) => {
    if (!user) return;
    $(".avatar", shell).textContent = initials(user);
    $(".u-name", shell).textContent = user.full_name || "Developer";
    $(".u-mail", shell).textContent = user.email;
  });
  bus.on("theme", () => { const b = $("[data-theme-toggle]", shell); if (b) b.innerHTML = icon(effectiveTheme() === "dark" ? "sun" : "moon"); });
  loadAiStatus(shell);
  return $("#page", shell);
}

export function signOut() {
  session.clear();
  cache.projects = null;
  navigate("/login", { replace: true });
}

async function loadAiStatus(shell) {
  const box = $("[data-ai-status]", shell);
  try {
    cache.health ||= await api.health();
    const ai = cache.health.ai;
    box.innerHTML = ai.enabled
      ? `<span class="live-dot"></span><span class="grow"><b>AI reviewer on</b><span class="truncate">${esc(ai.model)}</span></span>`
      : `<span class="dot" style="--c:var(--ink-4)"></span><span class="grow"><b>Static engine</b><span>AI reviewer not configured</span></span>`;
    box.dataset.tip = ai.enabled ? `Reviews use ${ai.provider} (${ai.model}) on top of the static rules.` : "Add OPENAI_API_KEY, OPENROUTER_API_KEY or GEMINI_API_KEY to backend/.env to enable the AI reviewer.";
    box.addEventListener("click", () => navigate("/settings"));
  } catch {
    box.innerHTML = `<span class="dot" style="--c:var(--danger)"></span><span class="grow"><b>Server offline</b><span>Can't reach the API</span></span>`;
  }
}

export function setActiveNav(id, crumbs = []) {
  $$(".nav a").forEach((a) => {
    const active = a.dataset.nav === id;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const box = $("[data-crumbs]");
  if (!box) return;
  const nav = NAV.find((n) => n.id === id);
  const parts = [{ label: nav?.label || "", href: crumbs.length ? `#${nav?.href}` : null }, ...crumbs];
  box.innerHTML = parts.map((p, i) => `${i ? `<span class="crumb-sep">${icon("chevronRight")}</span>` : ""}${p.href ? `<a href="${p.href}">${esc(p.label)}</a>` : `<span class="crumb-current truncate">${esc(p.label)}</span>`}`).join("");
}

// ------------------------------------------------------------------ palette
export function openPalette() {
  if (modalOpen()) return;
  const actions = [
    ...NAV.map((n) => ({ group: "Go to", label: n.label, icon: n.icon, run: () => navigate(n.href) })),
    { group: "Actions", label: "New review", icon: "plus", run: () => navigate("/studio") },
    { group: "Actions", label: "New project", icon: "folder", run: () => navigate("/projects?new=1") },
    { group: "Actions", label: "Ask the assistant what to fix first", icon: "chat", run: () => navigate("/assistant?q=What%20should%20I%20fix%20first%3F") },
    { group: "Actions", label: "Toggle theme", icon: "sun", run: () => { prefs.theme = effectiveTheme() === "dark" ? "light" : "dark"; } },
    { group: "Actions", label: "Sign out", icon: "logout", run: () => signOut() },
  ];
  const m = modal({
    className: "palette", width: 580,
    body: `<div class="palette-input">${icon("search")}<input placeholder="Search pages, actions and reviews…" aria-label="Search" autofocus><kbd>esc</kbd></div><div class="palette-list" role="listbox"></div>`,
  });
  const dialog = m.el;
  dialog.querySelector(".modal-body").style.padding = "0";
  dialog.querySelector(".modal-body").style.gap = "0";
  const input = $("input", dialog);
  const list = $(".palette-list", dialog);
  let items = actions;
  let active = 0;
  let filtered = [];

  api.reviews({ limit: 8 }).then((reviews) => {
    items = [...actions, ...reviews.map((r) => ({ group: "Recent reviews", label: r.title, hint: `${r.scores.overall} · ${timeAgo(r.created_at)}`, icon: "fileText", run: () => navigate(`/reviews/${r.id}`) }))];
    draw();
  }).catch(() => {});

  function draw() {
    const q = input.value.trim().toLowerCase();
    filtered = items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
    active = Math.min(active, Math.max(0, filtered.length - 1));
    let group = "";
    list.innerHTML = filtered.length ? filtered.map((it, i) => {
      const head = it.group !== group ? `<div class="palette-group">${esc((group = it.group))}</div>` : "";
      return `${head}<button class="palette-item ${i === active ? "active" : ""}" data-i="${i}" role="option" aria-selected="${i === active}">${icon(it.icon)}<span class="truncate">${esc(it.label)}</span>${it.hint ? `<span class="hint">${esc(it.hint)}</span>` : ""}</button>`;
    }).join("") : `<div class="empty" style="padding:28px">No matches.</div>`;
  }
  const choose = (i) => { const it = filtered[i]; if (it) { m.close(); it.run(); } };
  input.addEventListener("input", () => { active = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(filtered.length - 1, active + 1); draw(); list.querySelector(".active")?.scrollIntoView({ block: "nearest" }); }
    if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); draw(); list.querySelector(".active")?.scrollIntoView({ block: "nearest" }); }
    if (e.key === "Enter") { e.preventDefault(); choose(active); }
  });
  on(list, "click", "[data-i]", (e, b) => choose(Number(b.dataset.i)));
  on(list, "pointermove", "[data-i]", (e, b) => { const i = Number(b.dataset.i); if (i !== active) { active = i; list.querySelectorAll(".palette-item").forEach((n, j) => n.classList.toggle("active", j === i)); } });
  draw();
}

export function pageHeader({ title, sub = "", actions = "" }) {
  return el(`<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="muted">${sub}</p>` : ""}</div>${actions ? `<div class="row-wrap">${actions}</div>` : ""}</div>`);
}
