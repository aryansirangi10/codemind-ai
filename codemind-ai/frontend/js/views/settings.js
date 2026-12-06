import { API_BASE, api } from "../api.js";
import { cache, prefs, session } from "../store.js";
import { $, copyText, esc, fmtDate, on } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { toast, toastError } from "../ui/overlay.js";
import { pageHeader, signOut } from "./shell.js";

export async function renderSettings(page) {
  const user = session.user || {};
  page.innerHTML = `<div class="page page-enter"></div>`;
  const wrap = $(".page", page);
  wrap.appendChild(pageHeader({ title: "Settings", sub: "Your profile, appearance and engine configuration." }));
  wrap.insertAdjacentHTML("beforeend", `
    <div class="settings-grid">
      <div class="col gap-16">
        <section class="card">
          <div class="card-head"><h2>Profile</h2></div>
          <form class="card-body" data-profile>
            <div class="field"><label for="s-name">Display name</label><input id="s-name" class="input" maxlength="120" value="${esc(user.full_name || "")}" placeholder="Your name"></div>
            <div class="field"><label for="s-email">Email</label><input id="s-email" class="input" value="${esc(user.email || "")}" disabled></div>
            <div><button class="btn btn-primary btn-sm" type="submit">Save profile</button></div>
          </form>
        </section>
        <section class="card">
          <div class="card-head"><h2>Change password</h2></div>
          <form class="card-body" data-password>
            <div class="field"><label for="s-cur">Current password</label><input id="s-cur" class="input" type="password" autocomplete="current-password"></div>
            <div class="field"><label for="s-new">New password</label><input id="s-new" class="input" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters"></div>
            <div><button class="btn btn-sm" type="submit">Update password</button></div>
          </form>
        </section>
      </div>
      <div class="col gap-16">
        <section class="card">
          <div class="card-head"><h2>Appearance</h2></div>
          <div class="card-body">
            <div class="field"><span class="label">Theme</span>
              <div class="segmented" data-theme-seg>${[["system", "monitor", "System"], ["dark", "moon", "Dark"], ["light", "sun", "Light"]].map(([v, ic, l]) => `<button data-theme="${v}" class="${prefs.theme === v ? "active" : ""}">${icon(ic)}${l}</button>`).join("")}</div></div>
            <div class="field"><span class="label">Motion</span>
              <div class="segmented" data-motion-seg>${[["system", "System"], ["full", "Full"], ["reduced", "Reduced"]].map(([v, l]) => `<button data-motion="${v}" class="${prefs.motion === v ? "active" : ""}">${l}</button>`).join("")}</div>
              <span class="hint">Reduced turns off scan beams, count-ups and page transitions.</span></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>Review engine</h2></div>
          <div class="card-body" data-engine><div class="skeleton" style="height:120px"></div></div>
        </section>
        <section class="card">
          <div class="card-head"><div><h2>Command line &amp; CI</h2><div class="sub">The same engine, from your terminal. Standard-library Python only.</div></div></div>
          <div class="card-body">
            ${[["Scan a project", "./codemind scan src/"], ["Apply every safe fix", "./codemind scan src/ --fix"],
               ["Fail CI on high+ issues", "./codemind scan . --fail-on high"], ["SARIF for code scanning", "./codemind scan . --format sarif -o codemind.sarif"]]
              .map(([label, cmd]) => `<div class="field"><span class="label">${label}</span>
                <div class="cmd-row"><code>${cmd}</code><button class="btn btn-ghost btn-xs" data-copy-cmd="${cmd}" aria-label="Copy command">${icon("copy")}</button></div></div>`).join("")}
            <span class="hint">Suppress a line with <code># codemind: ignore[SEC005]</code> (or <code>//</code> in JS).</span>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>Session</h2></div>
          <div class="card-body">
            <div class="kv"><span>Signed in as</span><span>${esc(user.email || "")}</span></div>
            <div class="kv"><span>Member since</span><span>${esc(fmtDate(user.created_at, { dateStyle: "medium" }) || "–")}</span></div>
            <div><button class="btn btn-danger btn-sm" data-signout>${icon("logout")}Sign out</button></div>
          </div>
        </section>
      </div>
    </div>`);

  on(wrap, "click", "[data-theme]", (e, b) => { prefs.theme = b.dataset.theme; wrap.querySelectorAll("[data-theme]").forEach((x) => x.classList.toggle("active", x === b)); });
  on(wrap, "click", "[data-motion]", (e, b) => { prefs.motion = b.dataset.motion; wrap.querySelectorAll("[data-motion]").forEach((x) => x.classList.toggle("active", x === b)); });
  $("[data-signout]", wrap).addEventListener("click", signOut);
  on(wrap, "click", "[data-copy-cmd]", async (e, b) => {
    if (await copyText(b.dataset.copyCmd)) { b.innerHTML = icon("check"); setTimeout(() => { b.innerHTML = icon("copy"); }, 1500); }
  });

  $("[data-profile]", wrap).addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector("button");
    btn.classList.add("is-loading");
    try {
      const updated = await api.updateMe({ full_name: $("#s-name", wrap).value.trim() });
      session.updateUser(updated);
      toast("Profile saved", { type: "success", duration: 2000 });
    } catch (err) { toastError(err); } finally { btn.classList.remove("is-loading"); }
  });
  $("[data-password]", wrap).addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector("button");
    const cur = $("#s-cur", wrap).value, next = $("#s-new", wrap).value;
    if (next.length < 8) return toast("Password too short", { body: "Use at least 8 characters.", type: "error" });
    btn.classList.add("is-loading");
    try { await api.updateMe({ password: next, current_password: cur }); form.reset(); toast("Password updated", { type: "success" }); }
    catch (err) { toastError(err); } finally { btn.classList.remove("is-loading"); }
  });

  const engine = $("[data-engine]", wrap);
  try {
    const h = cache.health = await api.health();
    const rules = cache.rules ||= await api.rules();
    engine.innerHTML = `
      <div class="kv"><span>Server</span><span class="row gap-6"><span class="live-dot"></span>${esc(h.status)} · v${esc(h.version)}</span></div>
      <div class="kv"><span>Database</span><span>${esc(h.database)}</span></div>
      <div class="kv"><span>Static rules</span><span>${rules.rules.length}</span></div>
      <div class="kv"><span>AI reviewer</span><span>${h.ai.enabled ? `<span class="badge badge-good">${icon("check")}${esc(h.ai.provider)}</span> <span class="mono small">${esc(h.ai.model)}</span>` : `<span class="badge">Not configured</span>`}</span></div>
      <div class="kv"><span>API</span><span class="mono small">${esc(API_BASE)}</span></div>
      ${h.ai.enabled ? "" : `<div class="ai-note">${icon("info")}<div class="small">To enable AI reviews, set one of <code>OPENAI_API_KEY</code>, <code>OPENROUTER_API_KEY</code> or <code>GEMINI_API_KEY</code> in <code>backend/.env</code> and restart the server. Optionally set <code>AI_MODEL</code>.</div></div>`}`;
  } catch (err) {
    engine.innerHTML = `<div class="ai-note warn-note">${icon("alert")}<div>Can't reach the server: ${esc(err.message)}</div></div>`;
  }
}
