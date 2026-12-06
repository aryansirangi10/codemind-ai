import { api } from "../api.js";
import { cache } from "../store.js";
import { $, CATEGORIES, esc, on, plural } from "../ui/dom.js";
import { CATEGORY_ICON, icon } from "../ui/icons.js";
import { pageHeader } from "./shell.js";

export async function renderRules(page, { query }) {
  const state = { q: query.q || "", category: "", severity: "" };
  page.innerHTML = `<div class="page page-enter"></div>`;
  const wrap = $(".page", page);
  wrap.appendChild(pageHeader({ title: "Rule catalog", sub: "Every check the engine runs, what it means, and how to fix it." }));
  wrap.insertAdjacentHTML("beforeend", `
    <div class="filters-bar">
      <div class="input-icon">${icon("search")}<input class="input" type="search" placeholder="Search rules, CWE, OWASP…" value="${esc(state.q)}" data-q aria-label="Search rules"></div>
      <select class="select" data-sev aria-label="Severity"><option value="">Any severity</option>${["critical", "high", "medium", "low", "info"].map((s) => `<option value="${s}">${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select>
      <div class="row-wrap" data-cats>
        <button class="chip active" data-cat="">All</button>
        <button class="chip" data-cat="__fix">${icon("wand")}Auto-fixable</button>
        ${CATEGORIES.map((c) => `<button class="chip" data-cat="${c}">${icon(CATEGORY_ICON[c])}<span style="text-transform:capitalize">${c}</span></button>`).join("")}
      </div>
    </div>
    <p class="small muted" data-count></p>
    <div data-list>${'<div class="skeleton" style="height:150px;margin-bottom:12px"></div>'.repeat(3)}</div>`);
  wrap.querySelectorAll("[data-cats] svg").forEach((s) => { s.style.width = "13px"; s.style.height = "13px"; });

  let data;
  try { data = cache.rules ||= await api.rules(); }
  catch (err) { $("[data-list]", wrap).innerHTML = `<div class="card empty">${icon("alert")}<h3>Couldn't load rules</h3><p>${esc(err.message)}</p></div>`; return; }
  const langName = (l) => (l === "*" ? "All languages" : data.languages[l] || l);

  function draw() {
    const q = state.q.toLowerCase();
    const rules = data.rules.filter((r) => (!state.category || r.category === state.category || (state.category === "__fix" && r.autofix)) && (!state.severity || r.severity === state.severity) &&
      (!q || [r.id, r.title, r.description, r.cwe, r.owasp, r.languages.join(" ")].join(" ").toLowerCase().includes(q)));
    $("[data-count]", wrap).textContent = `${plural(rules.length, "rule")} shown of ${data.rules.length}. Severity shown is the default; context can raise or lower it.`;
    const groups = CATEGORIES.map((c) => [c, rules.filter((r) => r.category === c)]).filter(([, list]) => list.length);
    $("[data-list]", wrap).innerHTML = groups.length ? groups.map(([cat, list]) => `
      <div class="cat-head">${icon(CATEGORY_ICON[cat])}<h2 style="text-transform:capitalize">${cat}</h2><span class="badge">${list.length}</span></div>
      <div class="rule-grid stagger">${list.map((r) => `
        <article class="card rule-card" id="rule-${esc(r.id)}">
          <div class="row-wrap"><span class="badge badge-mono">${esc(r.id)}</span><span class="badge sev sev-${esc(r.severity)}">${esc(r.severity)}</span>${r.autofix ? `<span class="badge badge-good" data-tip="CodeMind can apply this fix automatically">${icon("wand")}Auto-fix</span>` : ""}
            ${r.cwe ? `<a class="badge badge-mono" href="https://cwe.mitre.org/data/definitions/${esc(r.cwe.replace("CWE-", ""))}.html" target="_blank" rel="noopener" data-tip="Open in the CWE database">${esc(r.cwe)}</a>` : ""}</div>
          <h3>${esc(r.title)}</h3>
          <p>${esc(r.description)}</p>
          <div class="rule-fix"><b>Fix:</b> ${esc(r.remediation)}</div>
          <div class="tiny muted">${r.owasp ? `OWASP ${esc(r.owasp)} · ` : ""}${esc(r.languages.map(langName).join(", "))}</div>
        </article>`).join("")}</div>`).join("")
      : `<div class="card empty"><div class="empty-icon">${icon("search")}</div><h3>No rules match</h3><p>Try a different search.</p></div>`;
  }

  $("[data-q]", wrap).addEventListener("input", (e) => { state.q = e.target.value.trim(); draw(); });
  $("[data-sev]", wrap).addEventListener("change", (e) => { state.severity = e.target.value; draw(); });
  on(wrap, "click", "[data-cat]", (e, b) => {
    state.category = b.dataset.cat;
    wrap.querySelectorAll("[data-cat]").forEach((c) => c.classList.toggle("active", c === b));
    draw();
  });
  draw();
}
