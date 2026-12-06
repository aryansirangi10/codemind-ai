/* Review results: score ring, category meters, summary and the filterable finding list. */
import { CATEGORIES, SEVERITIES, copyText, el, esc, on, prefersReducedMotion, scoreColorVar } from "./dom.js";
import { highlight } from "./highlight.js";
import { CATEGORY_ICON, icon } from "./icons.js";
import { countUp } from "./motion.js";
import { toast } from "./overlay.js";

export function scoreRing(score, { size = 132, stroke = 10, label = "health", grade } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const node = el(`
    <div class="ring" style="width:${size}px;height:${size}px;--c:${scoreColorVar(score)}" role="img" aria-label="Health score ${score} out of 100${grade ? `, grade ${grade}` : ""}">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
        <circle class="ring-value" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"
          stroke-dasharray="${c}" stroke-dashoffset="${c}"/>
      </svg>
      <div class="ring-label"><div><div class="ring-num" style="font-size:${Math.round(size * 0.26)}px">0</div><div class="ring-sub">${esc(label)}</div></div></div>
    </div>`);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    node.querySelector(".ring-value").style.strokeDashoffset = String(c * (1 - score / 100));
    countUp(node.querySelector(".ring-num"), score, { duration: 1300 });
  }));
  return node;
}

export function meters(scores) {
  const node = el(`<div class="col" style="gap:11px">${CATEGORIES.map((cat) => `
    <div class="meter" data-tip="${esc(categoryHelp[cat])}">
      <span class="meter-label">${icon(CATEGORY_ICON[cat])}<span style="text-transform:capitalize">${cat}</span></span>
      <div class="meter-track"><div class="meter-fill" data-w="${scores[cat]}"></div></div>
      <span class="meter-val">${scores[cat]}</span>
    </div>`).join("")}</div>`);
  requestAnimationFrame(() => requestAnimationFrame(() => node.querySelectorAll(".meter-fill").forEach((f) => { f.style.width = `${f.dataset.w}%`; })));
  return node;
}

export const categoryHelp = {
  security: "Injection, secrets, unsafe deserialization, weak crypto, TLS. 35% of the overall score.",
  reliability: "Error handling, crash risks and subtle correctness bugs. 25% of the overall score.",
  performance: "N+1 queries, nested loops, quadratic patterns. 15% of the overall score.",
  maintainability: "Complexity, function size, nesting, imports. 15% of the overall score.",
  documentation: "Docstring and comment coverage. 10% of the overall score.",
};

export function scoreHeader(review) {
  const s = review.scores;
  const node = el(`
    <div class="results-score card card-pad">
      <div class="results-ring"></div>
      <div class="grow col" style="gap:14px">
        <div class="row between">
          <div class="row gap-6"><span class="grade grade-lg grade-${s.grade}">${s.grade}</span>
            <div><div class="upper muted">Grade</div><div class="small subtle">${gradeText[s.grade]}</div></div></div>
        </div>
        <div class="results-meters"></div>
      </div>
    </div>`);
  node.querySelector(".results-ring").appendChild(scoreRing(s.overall, { grade: s.grade }));
  node.querySelector(".results-meters").appendChild(meters(s));
  return node;
}
const gradeText = { A: "Excellent. Ship it.", B: "Good, minor polish left.", C: "Fair. Address the high items.", D: "Risky. Several real problems.", F: "Blocked. Critical issues to fix." };

/** Render a patch as a compact diff against the original source: removed lines red, added lines green. */
export function renderDiff(source, patch, lang = "text") {
  if (!source || !patch?.length) return "";
  const lines = source.split("\n");
  const rows = [];
  const edits = patch.slice().sort((a, b) => a.start - b.start);
  edits.forEach((ed, i) => {
    if (i) rows.push(`<div class="dl dl-gap">⋯</div>`);
    const insert = ed.end === ed.start - 1;
    const ctx = insert ? ed.start - 1 : ed.start - 1;
    if (ctx >= 1 && ctx <= lines.length && (insert || ctx < ed.start)) {
      rows.push(`<div class="dl"><span class="dn">${ctx}</span><span class="ds"> </span><span>${highlight(lines[ctx - 1], lang) || " "}</span></div>`);
    }
    if (!insert) {
      for (let n = ed.start; n <= ed.end; n++) {
        rows.push(`<div class="dl dl-del"><span class="dn">${n}</span><span class="ds">-</span><span>${highlight(lines[n - 1] ?? "", lang) || " "}</span></div>`);
      }
    }
    if (ed.text !== null && ed.text !== undefined) {
      ed.text.split("\n").forEach((t) => rows.push(`<div class="dl dl-add"><span class="dn"></span><span class="ds">+</span><span>${highlight(t, lang) || " "}</span></div>`));
    }
  });
  return `<div class="diff">${rows.join("")}</div>`;
}

function findingCard(f, { triage, index, source, canApply }) {
  const fixable = Boolean(f.fix_code);
  const lang = f.language || "text";
  const diff = f.patch && (!f.status || f.status === "open") ? renderDiff(source, f.patch, lang) : "";
  return `
    <article class="finding is-${esc(f.status || "open")}" style="--c:var(--sev-${esc(f.severity)})" data-id="${f.id ?? index}" data-index="${index}">
      <button class="finding-head" aria-expanded="false">
        ${icon("chevronRight", "chev")}
        <div class="grow">
          <div class="finding-title">${esc(f.title)}</div>
          <div class="finding-meta">
            <span class="badge sev sev-${esc(f.severity)}">${esc(f.severity)}</span>
            <span class="badge badge-mono" data-tip="Rule ${esc(f.rule_id)}${f.source === "ai" ? " (AI reviewer)" : ""}">${esc(f.rule_id)}</span>
            ${f.cwe ? `<span class="badge badge-mono" data-tip="Common Weakness Enumeration">${esc(f.cwe)}</span>` : ""}
            ${f.source === "ai" ? `<span class="badge source-ai">${icon("sparkles")}AI</span>` : ""}
            ${f.patch ? `<span class="badge badge-good" data-tip="CodeMind can apply this fix for you">${icon("wand")}Auto-fix</span>` : fixable ? `<span class="badge badge-good">${icon("wrench")}Fix ready</span>` : ""}
            ${f.status && f.status !== "open" ? `<span class="badge">${esc(f.status)}</span>` : ""}
            <span class="finding-loc" data-locate="${f.line}" data-file="${esc(f.file_path)}" role="link" tabindex="-1" data-tip="Jump to line">${esc(f.file_path)}:${f.line}</span>
          </div>
        </div>
      </button>
      <div class="finding-body"><div class="finding-inner"><div class="finding-content">
        <p>${esc(f.message)}</p>
        ${f.owasp ? `<div class="small muted">${icon("shield", "inline-ico")} OWASP ${esc(f.owasp)}</div>` : ""}
        ${f.snippet ? `<div><div class="finding-section-label">Problem</div><pre class="code-block bad">${highlight(f.snippet, lang)}</pre></div>` : ""}
        ${f.suggestion ? `<div><div class="finding-section-label">How to fix</div><p>${esc(f.suggestion)}</p></div>` : ""}
        ${diff ? `<div><div class="finding-section-label"><span>Auto-fix preview</span>
            ${canApply ? `<button class="btn btn-primary btn-xs" data-apply>${icon("wand")}Apply fix</button>` : ""}</div>${diff}</div>`
          : fixable ? `<div><div class="finding-section-label"><span>Suggested fix</span>
            <button class="btn btn-ghost btn-xs" data-copy>${icon("copy")}Copy</button></div>
            <pre class="code-block fix">${highlight(f.fix_code, lang)}</pre></div>` : ""}
        <div class="finding-actions">
          <button class="btn btn-sm" data-locate="${f.line}" data-file="${esc(f.file_path)}">${icon("target")}Show in code</button>
          ${triage ? (f.status === "open" || !f.status
            ? `<button class="btn btn-sm" data-status="resolved">${icon("check")}Mark resolved</button>
               <button class="btn btn-ghost btn-sm" data-status="ignored" data-tip="Ignored findings are excluded from counts and reports">${icon("eyeOff")}Ignore</button>`
            : `<button class="btn btn-sm" data-status="open">${icon("refresh")}Reopen</button>`) : ""}
        </div>
      </div></div></div>
    </article>`;
}

/**
 * Render the finding list with severity/category filters.
 * opts: { triage: async (finding, status) => updated, onLocate: (file, line) => void, languageOf: (path) => lang }
 */
export function findingList(findings, opts = {}) {
  const state = { severity: null, category: null, showClosed: true };
  findings.forEach((f) => { f.language = opts.languageOf ? opts.languageOf(f.file_path) : "text"; });
  const node = el(`
    <div class="findings">
      <div class="findings-toolbar">
        <div class="fix-all-bar" data-fix-all hidden></div>
        <div class="row-wrap" data-filter="severity"></div>
        <div class="row-wrap" data-filter="category"></div>
      </div>
      <div class="col findings-items" style="gap:10px"></div>
    </div>`);
  const sevBox = node.querySelector('[data-filter="severity"]');
  const catBox = node.querySelector('[data-filter="category"]');
  const list = node.querySelector(".findings-items");

  function renderFilters() {
    const counts = (key) => findings.reduce((acc, f) => { if (f.status !== "ignored") acc[f[key]] = (acc[f[key]] || 0) + 1; return acc; }, {});
    const sc = counts("severity"), cc = counts("category");
    sevBox.innerHTML = `<button class="chip ${!state.severity ? "active" : ""}" data-sev="">All <span class="count">${findings.filter((f) => f.status !== "ignored").length}</span></button>` +
      SEVERITIES.filter((s) => sc[s]).map((s) => `<button class="chip ${state.severity === s ? "active" : ""}" data-sev="${s}"><span class="dot" style="--c:var(--sev-${s})"></span>${s} <span class="count">${sc[s]}</span></button>`).join("");
    catBox.innerHTML = CATEGORIES.filter((c) => cc[c]).map((c) => `<button class="chip ${state.category === c ? "active" : ""}" data-cat="${c}">${icon(CATEGORY_ICON[c])}<span style="text-transform:capitalize">${c}</span> <span class="count">${cc[c]}</span></button>`).join("");
    catBox.querySelectorAll("svg").forEach((s) => { s.style.width = "13px"; s.style.height = "13px"; });
  }

  function renderList() {
    const visible = findings.map((f, i) => [f, i]).filter(([f]) =>
      (!state.severity || f.severity === state.severity) && (!state.category || f.category === state.category));
    if (!visible.length) {
      list.innerHTML = `<div class="empty" style="padding:28px">${findings.length ? "No findings match these filters." : `<div class="empty-icon" style="background:var(--good-soft);color:var(--good)">${icon("shieldCheck")}</div><h3>No issues found</h3><p>Every rule passed. This code is clean by CodeMind's standards.</p>`}</div>`;
      return;
    }
    list.innerHTML = visible.map(([f, i]) => findingCard(f, {
      triage: Boolean(opts.triage), index: i, source: opts.sourceOf?.(f.file_path), canApply: Boolean(opts.onApply),
    })).join("");
    const fixAll = node.querySelector("[data-fix-all]");
    const open = findings.filter((f) => f.patch && (!f.status || f.status === "open"));
    fixAll.hidden = !(opts.onApplyAll && open.length);
    if (!fixAll.hidden) {
      fixAll.innerHTML = `<span class="fix-all-icon">${icon("wand")}</span>
        <span class="grow"><b>${open.length} issue${open.length === 1 ? "" : "s"} can be fixed automatically</b><span class="small muted">Every fix is verified before it's applied. Undo anytime.</span></span>
        <button class="btn btn-primary btn-sm" data-apply-all>${icon("wand")}Fix all</button>`;
    }
    list.classList.remove("stagger");
    void list.offsetWidth;
    if (!prefersReducedMotion()) list.classList.add("stagger");
  }

  on(node, "click", "[data-sev]", (e, b) => { state.severity = b.dataset.sev || null; renderFilters(); renderList(); });
  on(node, "click", "[data-cat]", (e, b) => { state.category = state.category === b.dataset.cat ? null : b.dataset.cat; renderFilters(); renderList(); });
  on(node, "click", ".finding-head", (e, head) => {
    if (e.target.closest("[data-locate]")) return;
    const card = head.closest(".finding");
    const open = card.classList.toggle("open-state");
    head.setAttribute("aria-expanded", String(open));
  });
  on(node, "click", "[data-locate]", (e, b) => { e.stopPropagation(); opts.onLocate?.(b.dataset.file, Number(b.dataset.locate)); });
  on(node, "click", "[data-apply]", async (e, b) => {
    const f = findings[Number(b.closest(".finding").dataset.index)];
    b.classList.add("is-loading");
    try { await opts.onApply(f); } finally { if (b.isConnected) b.classList.remove("is-loading"); }
  });
  on(node, "click", "[data-apply-all]", async (e, b) => {
    b.classList.add("is-loading");
    try { await opts.onApplyAll(findings.filter((f) => f.patch && (!f.status || f.status === "open"))); }
    finally { if (b.isConnected) b.classList.remove("is-loading"); }
  });
  on(node, "click", "[data-copy]", async (e, b) => {
    const f = findings[Number(b.closest(".finding").dataset.index)];
    if (await copyText(f.fix_code)) {
      b.innerHTML = `${icon("check")}Copied`;
      setTimeout(() => { b.innerHTML = `${icon("copy")}Copy`; }, 1600);
    }
  });
  on(node, "click", "[data-status]", async (e, b) => {
    const card = b.closest(".finding");
    const f = findings[Number(card.dataset.index)];
    b.classList.add("is-loading");
    try {
      const updated = await opts.triage(f, b.dataset.status);
      Object.assign(f, { status: updated.status });
      renderFilters();
      renderList();
      const again = list.querySelector(`[data-index="${card.dataset.index}"]`);
      again?.classList.add("open-state");
      toast(updated.status === "open" ? "Finding reopened" : `Marked as ${updated.status}`, { type: "success", duration: 2200 });
      opts.onChange?.(findings);
    } catch (err) {
      b.classList.remove("is-loading");
      toast("Couldn't update finding", { body: err.message, type: "error" });
    }
  });

  renderFilters();
  renderList();
  // Open the first blocking finding so the most important detail is visible immediately.
  const first = list.querySelector(".finding");
  if (first && ["critical", "high"].includes(findings[Number(first.dataset.index)]?.severity)) first.classList.add("open-state");
  return node;
}

/** Before -> after banner shown after fixes are applied. prev/next: {overall, grade} */
export function deltaBanner(prev, next, fixed) {
  const delta = next.overall - prev.overall;
  const up = delta > 0;
  const node = el(`
    <div class="delta-banner ${up ? "up" : delta < 0 ? "down" : ""}" role="status">
      <div class="db-scores">
        <span class="grade grade-${esc(prev.grade)}">${esc(prev.grade)}</span>
        <span class="db-num muted">${prev.overall}</span>
        ${icon("arrowRight")}
        <span class="grade grade-lg grade-${esc(next.grade)}">${esc(next.grade)}</span>
        <span class="db-num db-new" style="color:${scoreColorVar(next.overall)}">${prev.overall}</span>
      </div>
      <div class="grow">
        <div class="db-title">${up ? `Health up ${delta} point${delta === 1 ? "" : "s"}` : delta < 0 ? `Health down ${-delta}` : "Score unchanged"}</div>
        <div class="small muted">${fixed} fix${fixed === 1 ? "" : "es"} applied and re-reviewed${prev.grade !== next.grade ? ` · grade ${esc(prev.grade)} → ${esc(next.grade)}` : ""}.</div>
      </div>
    </div>`);
  requestAnimationFrame(() => countUp(node.querySelector(".db-new"), next.overall, { from: prev.overall, duration: 1200 }));
  return node;
}
