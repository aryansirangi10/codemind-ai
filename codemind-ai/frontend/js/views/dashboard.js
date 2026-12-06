import { api } from "../api.js";
import { session } from "../store.js";
import { $, el, esc, fmtNum, langLabel, plural, scoreColorVar, spotlight, timeAgo } from "../ui/dom.js";
import { hbars, trendChart } from "../ui/charts.js";
import { CATEGORY_ICON, icon } from "../ui/icons.js";
import { countUp } from "../ui/motion.js";
import { toastError } from "../ui/overlay.js";
import { meters, scoreRing } from "../ui/results.js";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export async function renderDashboard(page) {
  const name = session.user?.full_name?.split(" ")[0];
  page.innerHTML = `
    <div class="page page-enter">
      <div class="page-head">
        <div><h1 class="hello">${greeting()}${name ? `, ${esc(name)}` : ""}.</h1><p class="muted" data-sub>Loading your code health…</p></div>
        <div class="row-wrap"><a class="btn" href="#/reviews">${icon("history")}All reviews</a><a class="btn btn-primary" href="#/studio">${icon("play")}Run a review</a></div>
      </div>
      <div data-body>${skeleton()}</div>
    </div>`;
  spotlight(page);
  let data;
  try {
    data = await api.overview();
  } catch (err) {
    $("[data-body]", page).innerHTML = `<div class="card empty">${icon("alert")}<h3>Couldn't load the dashboard</h3><p>${esc(err.message)}</p><button class="btn" onclick="location.reload()">Retry</button></div>`;
    toastError(err);
    return;
  }
  const t = data.totals;
  const sub = $("[data-sub]", page);
  if (!t.reviews) {
    sub.textContent = "Let's run your first review.";
    $("[data-body]", page).replaceChildren(welcome());
    return;
  }
  sub.innerHTML = t.critical_open
    ? `You have <b style="color:var(--sev-critical)">${plural(t.critical_open, "critical issue")}</b> open. Start there.`
    : `No critical issues open. Average health is <b>${t.avg_score}</b>.`;

  const body = el(`<div>
      <div class="kpis stagger">
        ${kpi("gauge", "Average health", `<span data-count="${t.avg_score}">0</span><small>/100</small>`, t.score_delta == null ? "Across all reviews" : deltaHtml(t.score_delta, "vs previous 5"), "Mean overall score across every review.")}
        ${kpi("history", "Reviews", `<span data-count="${t.reviews}">0</span>`, `${plural(t.projects, "project")} · ${fmtNum(t.lines_analyzed)} lines`, "Total reviews you have run.")}
        ${kpi("target", "Open findings", `<span data-count="${t.open_findings}">0</span>`, t.fixable_open ? `<span class="delta up">${icon("wand")}${t.fixable_open}</span> auto-fixable · ${t.resolved_findings} resolved` : `${t.resolved_findings} resolved`, "Findings not yet resolved or ignored. Auto-fixable ones can be fixed in one click.")}
        ${kpi("alert", "Critical open", `<span data-count="${t.critical_open}" style="color:${t.critical_open ? "var(--sev-critical)" : "inherit"}">0</span>`, t.critical_open ? "Fix before shipping" : "All clear", "Critical findings block a passing grade.")}
      </div>
      <div class="dash-grid">
        <section class="card card-glow">
          <div class="card-head"><div><h2>Health score over time</h2><div class="sub">Last ${plural(data.trend.length, "review")}. Hover or use arrow keys to inspect, click to open.</div></div></div>
          <div class="card-body" data-trend></div>
        </section>
        <section class="card card-glow">
          <div class="card-head"><div><h2>Open findings by severity</h2><div class="sub">${plural(t.open_findings, "open finding")}</div></div></div>
          <div class="card-body" data-sev></div>
        </section>
      </div>
      <div class="dash-grid">
        <section class="card">
          <div class="card-head"><h2>Recent reviews</h2><a class="btn btn-ghost btn-xs" href="#/reviews">View all ${icon("arrowRight")}</a></div>
          <div class="list mt-8" data-recent></div>
        </section>
        <div class="col gap-16">
          <section class="card card-glow">
            <div class="card-head"><div><h2>Category health</h2><div class="sub">Average score per category</div></div></div>
            <div class="card-body" data-cats></div>
          </section>
          <section class="card">
            <div class="card-head"><div><h2>Recurring issues</h2><div class="sub">Most frequent open rules</div></div><a class="btn btn-ghost btn-xs" href="#/rules">Catalog</a></div>
            <div class="list mt-8" data-rules></div>
          </section>
        </div>
      </div>
    </div>`);
  $("[data-body]", page).replaceChildren(body);
  body.querySelectorAll("[data-count]").forEach((n) => countUp(n, Number(n.dataset.count)));

  $("[data-trend]", body).appendChild(trendChart(data.trend));
  $("[data-sev]", body).appendChild(hbars(["critical", "high", "medium", "low", "info"].map((s) => ({
    label: s, value: data.by_severity[s], color: `var(--sev-${s})`, tip: `${data.by_severity[s]} open ${s} finding${data.by_severity[s] === 1 ? "" : "s"}`,
  }))));
  const cats = $("[data-cats]", body);
  cats.appendChild(meters(data.category_scores));

  $("[data-recent]", body).innerHTML = data.recent.map((r) => `
    <a class="list-row" href="#/reviews/${r.id}">
      <span class="grade grade-${r.scores.grade}">${r.scores.grade}</span>
      <span class="grow"><span class="review-row-title truncate" style="display:block">${esc(r.title)}</span>
        <span class="tiny muted">${esc(r.project_name || "")} · ${langLabel(r.language)} · ${timeAgo(r.created_at)}</span></span>
      ${sevStrip(r.finding_counts)}
      <span class="tabular" style="font-weight:650;color:${scoreColorVar(r.scores.overall)}">${r.scores.overall}</span>
    </a>`).join("");

  const rules = $("[data-rules]", body);
  rules.innerHTML = data.top_rules.length ? data.top_rules.map((r) => `
    <a class="rule-row" href="#/rules?q=${encodeURIComponent(r.rule_id)}" data-tip="${esc(r.title)}: ${r.count} open">
      <span class="badge sev sev-${esc(r.severity)}">${esc(r.severity)}</span>
      <span class="grow truncate"><b style="font-weight:560">${esc(r.title)}</b> <span class="tiny muted mono">${esc(r.rule_id)}</span></span>
      <span class="rule-count">${r.count}</span>
    </a>`).join("") : `<div class="empty" style="padding:24px">${icon("shieldCheck")}<p>No open findings. Nicely done.</p></div>`;
}

function kpi(ic, label, value, foot, tip) {
  return `<div class="card kpi card-glow" data-tip="${esc(tip)}"><div class="kpi-top"><span>${label}</span><span class="kpi-ico">${icon(ic)}</span></div>
    <div class="kpi-val">${value}</div><div class="kpi-foot">${foot}</div></div>`;
}

function deltaHtml(delta, suffix) {
  if (!delta) return `<span class="delta">±0</span> ${suffix}`;
  return `<span class="delta ${delta > 0 ? "up" : "down"}">${icon(delta > 0 ? "arrowUp" : "arrowDown")}${Math.abs(delta)}</span> ${suffix}`;
}

export function sevStrip(counts) {
  const parts = ["critical", "high", "medium"].filter((s) => counts[s]);
  if (!parts.length) return `<span class="mini-sev hide-sm" data-tip="No critical, high or medium findings">${icon("check", "inline-ico")}</span>`;
  return `<span class="sev-strip hide-sm">${parts.map((s) => `<span class="mini-sev" data-tip="${counts[s]} ${s}"><span class="dot" style="--c:var(--sev-${s})"></span>${counts[s]}</span>`).join("")}</span>`;
}

function welcome() {
  const node = el(`
    <div class="card welcome-hero">
      <div style="position:relative;z-index:1">
        <span class="eyebrow">${icon("sparkles")} Welcome to CodeMind</span>
        <h2 class="display" style="font-size:30px;margin:14px 0 10px;letter-spacing:-0.03em">Your dashboard fills up as you review code.</h2>
        <p class="muted" style="max-width:520px">Paste a file, drop a few, or start from a sample. You'll get a health grade, every issue with its fix, and a trend line that shows your progress.</p>
        <div class="row-wrap mt-16">
          <a class="btn btn-primary btn-lg" href="#/studio">${icon("play")}Open the Review Studio</a>
          <a class="btn btn-lg" href="#/projects?new=1">${icon("folder")}Create a project</a>
        </div>
      </div>
      <div class="col" style="position:relative;z-index:1;align-items:center" data-ring></div>
    </div>`);
  $("[data-ring]", node).appendChild(scoreRing(100, { size: 170, stroke: 12, label: "your next score?" }));
  return node;
}

function skeleton() {
  return `<div class="kpis">${'<div class="card kpi"><div class="skeleton sk-line" style="width:40%"></div><div class="skeleton" style="height:34px;width:55%;margin-top:14px"></div><div class="skeleton sk-line" style="width:70%"></div></div>'.repeat(4)}</div>
    <div class="dash-grid"><div class="card card-pad"><div class="skeleton" style="height:240px"></div></div><div class="card card-pad"><div class="skeleton" style="height:240px"></div></div></div>`;
}

export { CATEGORY_ICON };
