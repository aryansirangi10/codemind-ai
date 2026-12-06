import { api } from "../api.js";
import { navigate } from "../router.js";
import { $, downloadBlob, el, esc, fmtDate, langLabel, on, plural } from "../ui/dom.js";
import { createEditor } from "../ui/editor.js";
import { icon } from "../ui/icons.js";
import { confirmDialog, toast, toastError } from "../ui/overlay.js";
import { findingList, scoreHeader } from "../ui/results.js";
import { setActiveNav } from "./shell.js";

export async function downloadReport(review, kind, button) {
  button?.classList.add("is-loading");
  try {
    const res = await api.report(review.id, kind);
    const blob = await res.blob();
    const slug = review.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "review";
    if (kind === "html") {
      const url = URL.createObjectURL(new Blob([blob], { type: "text/html" }));
      const win = window.open(url, "_blank");
      if (!win) downloadBlob(blob, `codemind-review-${review.id}-${slug}.html`);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } else {
      downloadBlob(blob, `codemind-review-${review.id}-${slug}.${kind === "sarif" ? "sarif" : "md"}`);
      toast(kind === "sarif" ? "SARIF report downloaded" : "Report downloaded", { type: "success", duration: 2200 });
    }
  } catch (err) {
    toastError(err, "Couldn't create the report");
  } finally {
    button?.classList.remove("is-loading");
  }
}

export async function renderReview(page, { params }) {
  page.innerHTML = `<div class="page page-enter"><div class="skeleton" style="height:44px;width:40%"></div>
    <div class="review-layout mt-24"><div class="skeleton" style="height:420px"></div><div class="skeleton" style="height:420px"></div></div></div>`;
  let review;
  try {
    review = await api.review(params.id);
  } catch (err) {
    page.innerHTML = `<div class="page"><div class="card empty"><div class="empty-icon">${icon("alert")}</div><h3>${err.status === 404 ? "Review not found" : "Couldn't load this review"}</h3>
      <p>${esc(err.message)}</p><a class="btn" href="#/reviews">${icon("arrowLeft")}Back to reviews</a></div></div>`;
    return;
  }
  setActiveNav("reviews", [{ label: review.title }]);

  page.innerHTML = `
    <div class="page page-enter">
      <div class="review-head">
        <div class="col gap-6">
          <a href="#/reviews" class="small muted row gap-4" style="width:max-content">${icon("arrowLeft", "inline-ico")} All reviews</a>
          <h1>${esc(review.title)}</h1>
          <div class="row-wrap small muted">
            <a class="badge" href="#/reviews?project=${review.project_id}">${icon("folder")}${esc(review.project_name || "Project")}</a>
            <span class="badge">${icon("code")}${esc(langLabel(review.language))}</span>
            <span class="badge">${icon(review.engine.startsWith("static+") ? "sparkles" : "cpu")}${esc(review.engine)}</span>
            <span>${esc(fmtDate(review.created_at, { dateStyle: "medium", timeStyle: "short" }))}</span>
            <span>· ${plural(review.files.length, "file")} · ${review.stats.code_lines ?? 0} lines</span>
          </div>
        </div>
        <div class="row-wrap">
          <a class="btn btn-sm" href="#/assistant?review=${review.id}&q=${encodeURIComponent("Summarize this review")}">${icon("chat")}Ask assistant</a>
          <button class="btn btn-sm" data-dl="md">${icon("download")}Markdown</button>
          <button class="btn btn-sm" data-dl="html">${icon("fileText")}HTML report</button>
          <button class="btn btn-sm" data-dl="sarif" data-tip="SARIF for GitHub code scanning and CI tools">${icon("shield")}SARIF</button>
          ${review.findings.some((f) => f.patch && f.status === "open") ? `<button class="btn btn-primary btn-sm" data-fix-studio data-tip="Apply every safe fix and re-review in the Studio">${icon("wand")}Fix all in Studio</button>` : ""}
          <button class="btn btn-sm" data-rerun data-tip="Open these files in the studio to edit and re-run">${icon("refresh")}Edit & re-run</button>
          <button class="btn btn-danger btn-icon btn-sm" data-delete aria-label="Delete review" data-tip="Delete review">${icon("trash")}</button>
        </div>
      </div>
      <div class="review-layout">
        <div class="col gap-16" data-left></div>
        <section class="card code-panel">
          <div class="tabs" data-tabs></div>
          <div class="editor-host" data-code></div>
        </section>
      </div>
    </div>`;

  const left = $("[data-left]", page);
  left.appendChild(scoreHeader(review));
  left.appendChild(el(`<div class="card summary-card"><span class="upper muted">Summary</span><p>${esc(review.summary)}</p>
    ${(review.score_notes || []).map((n) => `<p class="small muted">${icon("info", "inline-ico")} ${esc(n)}</p>`).join("")}</div>`));
  if (review.ai_summary) left.appendChild(el(`<div class="ai-note">${icon("sparkles")}<div><b>AI assessment.</b> ${esc(review.ai_summary)}</div></div>`));
  if (review.ai_error) left.appendChild(el(`<div class="ai-note warn-note">${icon("alert")}<div><b>AI pass skipped:</b> ${esc(review.ai_error)}</div></div>`));

  let active = 0;
  const viewer = createEditor({ value: review.files[0]?.content || "", language: review.files[0]?.language, readonly: true, label: "Reviewed code",
    onMarkerClick: (line) => {
      const card = Array.from(left.querySelectorAll(".finding")).find((c) => c.querySelector(`[data-locate="${line}"][data-file="${CSS.escape(review.files[active].path)}"]`));
      if (card) { card.classList.add("open-state"); card.scrollIntoView({ behavior: "smooth", block: "center" }); }
    } });
  $("[data-code]", page).appendChild(viewer.el);
  const tabs = $("[data-tabs]", page);

  const openFindings = () => review.findings.filter((f) => f.status !== "ignored");
  function showFile(i) {
    active = i;
    const f = review.files[i];
    viewer.setValue(f.content, f.language);
    viewer.setMarkers(openFindings().filter((x) => x.file_path === f.path).map((x) => ({ line: x.line, severity: x.severity })));
    tabs.innerHTML = review.files.map((file, j) => {
      const n = openFindings().filter((x) => x.file_path === file.path).length;
      return `<div class="tab ${j === i ? "active" : ""}" data-tab="${j}" role="tab" tabindex="0"><span class="truncate" style="max-width:240px">${esc(file.path)}</span>${n ? `<span class="tab-count" style="--c:var(--accent)">${n}</span>` : ""}</div>`;
    }).join("");
  }
  on(tabs, "click", "[data-tab]", (e, t) => showFile(Number(t.dataset.tab)));
  showFile(0);

  const langs = Object.fromEntries(review.files.map((f) => [f.path, f.language]));
  left.appendChild(findingList(review.findings, {
    languageOf: (p) => langs[p] || "text",
    triage: (f, status) => api.updateFinding(review.id, f.id, status),
    sourceOf: (p) => review.files.find((f) => f.path === p)?.content,
    onChange: () => showFile(active),
    onLocate: (file, line) => {
      const i = review.files.findIndex((f) => f.path === file);
      if (i >= 0 && i !== active) showFile(i);
      if (window.innerWidth <= 1100) $(".code-panel", page).scrollIntoView({ behavior: "smooth", block: "start" });
      requestAnimationFrame(() => viewer.revealLine(line));
    },
  }));

  on(page, "click", "[data-dl]", (e, b) => downloadReport(review, b.dataset.dl, b));
  $("[data-fix-studio]", page)?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.classList.add("is-loading");
    try {
      const { prefs } = await import("../store.js");
      let fixed = 0;
      const files = [];
      for (const f of review.files) {
        const hasFix = review.findings.some((x) => x.file_path === f.path && x.patch && x.status === "open");
        if (!hasFix) { files.push({ path: f.path, content: f.content }); continue; }
        const res = await api.fix(f.content, f.path);
        fixed += res.applied.length;
        files.push({ path: f.path, content: res.code });
      }
      prefs.studioDraft = { files, title: review.title };
      prefs.studioCompare = { prev: { overall: review.scores.overall, grade: review.scores.grade }, fixed };
      prefs.lastProject = review.project_id;
      navigate(`/studio?project=${review.project_id}&run=1`);
    } catch (err) {
      btn.classList.remove("is-loading");
      toastError(err, "Couldn't apply fixes");
    }
  });
  $("[data-rerun]", page).addEventListener("click", async () => {
    const { prefs } = await import("../store.js");
    prefs.studioDraft = { files: review.files.map((f) => ({ path: f.path, content: f.content })) };
    prefs.lastProject = review.project_id;
    navigate(`/studio?project=${review.project_id}`);
  });
  $("[data-delete]", page).addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Delete this review?", message: `“${review.title}” and its ${plural(review.findings.length, "finding")} will be permanently removed.`, confirmLabel: "Delete review", danger: true }))) return;
    try {
      await api.deleteReview(review.id);
      toast("Review deleted", { type: "success", duration: 2200 });
      navigate("/reviews");
    } catch (err) { toastError(err); }
  });
}
