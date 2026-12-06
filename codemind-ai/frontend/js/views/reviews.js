import { api } from "../api.js";
import { navigate } from "../router.js";
import { cache } from "../store.js";
import { $, debounce, esc, langLabel, on, scoreColorVar, timeAgo, fmtDate } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { toastError } from "../ui/overlay.js";
import { sevStrip } from "./dashboard.js";
import { pageHeader } from "./shell.js";

export async function renderReviews(page, { query }) {
  const state = { q: query.q || "", project_id: query.project || "", grade: query.grade || "" };
  page.innerHTML = `<div class="page page-enter"></div>`;
  const wrap = $(".page", page);
  wrap.appendChild(pageHeader({ title: "Reviews", sub: "Every review you've run, newest first.", actions: `<a class="btn btn-primary" href="#/studio">${icon("plus")}New review</a>` }));
  wrap.insertAdjacentHTML("beforeend", `
    <div class="filters-bar">
      <div class="input-icon">${icon("search")}<input class="input" type="search" placeholder="Search by title, language or project" value="${esc(state.q)}" data-q aria-label="Search reviews"></div>
      <select class="select" data-project aria-label="Filter by project"><option value="">All projects</option></select>
      <div class="segmented" data-grades role="group" aria-label="Filter by grade">
        ${["", "A", "B", "C", "D", "F"].map((g) => `<button class="${state.grade === g ? "active" : ""}" data-grade="${g}">${g || "All"}</button>`).join("")}
      </div>
    </div>
    <div class="card"><div class="table-wrap" data-table></div></div>`);

  const projectSel = $("[data-project]", wrap);
  (cache.projects ? Promise.resolve(cache.projects) : api.projects()).then((projects) => {
    cache.projects = projects;
    projectSel.insertAdjacentHTML("beforeend", projects.map((p) => `<option value="${p.id}" ${String(p.id) === String(state.project_id) ? "selected" : ""}>${esc(p.name)}</option>`).join(""));
  }).catch(() => {});

  const table = $("[data-table]", wrap);
  const syncUrl = () => {
    const q = new URLSearchParams(Object.entries(state).filter(([, v]) => v));
    history.replaceState(null, "", `#/reviews${q.toString() ? `?${q}` : ""}`);
  };

  let seq = 0;
  async function load() {
    const mine = ++seq;
    table.innerHTML = `<div style="padding:16px">${'<div class="skeleton" style="height:44px;margin:8px 0"></div>'.repeat(5)}</div>`;
    try {
      const reviews = await api.reviews({ q: state.q, project_id: state.project_id, grade: state.grade, limit: 200 });
      if (mine !== seq) return;
      if (!reviews.length) {
        const filtered = state.q || state.project_id || state.grade;
        table.innerHTML = `<div class="empty"><div class="empty-icon">${icon(filtered ? "search" : "history")}</div>
          <h3>${filtered ? "No reviews match" : "No reviews yet"}</h3><p>${filtered ? "Try a different search or clear the filters." : "Run your first review in the studio. It takes a second."}</p>
          ${filtered ? `<button class="btn" data-clear>Clear filters</button>` : `<a class="btn btn-primary" href="#/studio">${icon("play")}Open the studio</a>`}</div>`;
        return;
      }
      table.innerHTML = `<table class="table">
        <thead><tr><th>Grade</th><th>Review</th><th class="hide-sm">Project</th><th class="hide-sm">Issues</th><th>Score</th><th class="hide-sm">When</th></tr></thead>
        <tbody class="stagger">${reviews.map((r) => `
          <tr class="clickable" data-id="${r.id}" tabindex="0">
            <td><span class="grade grade-${r.scores.grade}">${r.scores.grade}</span></td>
            <td><div style="font-weight:560" class="truncate">${esc(r.title)}</div><div class="tiny muted">${esc(langLabel(r.language))} · ${r.open_findings} open${r.engine.startsWith("static+") ? ` · ${icon("sparkles", "inline-ico")} AI` : ""}</div></td>
            <td class="hide-sm"><span class="small subtle">${esc(r.project_name || "")}</span></td>
            <td class="hide-sm">${sevStrip(r.finding_counts)}</td>
            <td><div class="score-cell"><b class="tabular" style="width:26px">${r.scores.overall}</b><span class="score-bar" style="--c:${scoreColorVar(r.scores.overall)}"><i style="width:${r.scores.overall}%"></i></span></div></td>
            <td class="hide-sm"><span class="small muted nowrap" data-tip="${esc(fmtDate(r.created_at))}">${timeAgo(r.created_at)}</span></td>
          </tr>`).join("")}</tbody></table>`;
    } catch (err) {
      table.innerHTML = `<div class="empty">${icon("alert")}<h3>Couldn't load reviews</h3><p>${esc(err.message)}</p></div>`;
      toastError(err);
    }
  }

  const search = debounce(() => { syncUrl(); load(); }, 250);
  $("[data-q]", wrap).addEventListener("input", (e) => { state.q = e.target.value.trim(); search(); });
  projectSel.addEventListener("change", () => { state.project_id = projectSel.value; syncUrl(); load(); });
  on(wrap, "click", "[data-grade]", (e, b) => {
    state.grade = b.dataset.grade;
    wrap.querySelectorAll("[data-grade]").forEach((x) => x.classList.toggle("active", x === b));
    syncUrl(); load();
  });
  on(wrap, "click", "[data-clear]", () => {
    Object.assign(state, { q: "", project_id: "", grade: "" });
    $("[data-q]", wrap).value = ""; projectSel.value = "";
    wrap.querySelectorAll("[data-grade]").forEach((x) => x.classList.toggle("active", !x.dataset.grade));
    syncUrl(); load();
  });
  on(table, "click", "tr[data-id]", (e, tr) => navigate(`/reviews/${tr.dataset.id}`));
  on(table, "keydown", "tr[data-id]", (e, tr) => { if (e.key === "Enter") navigate(`/reviews/${tr.dataset.id}`); });
  load();
}
