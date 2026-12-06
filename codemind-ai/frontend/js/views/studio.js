import { api } from "../api.js";
import { navigate } from "../router.js";
import { SAMPLES } from "../samples.js";
import { cache, prefs } from "../store.js";
import { $, debounce, el, esc, langFromPath, langLabel, on, plural, sleep } from "../ui/dom.js";
import { createEditor } from "../ui/editor.js";
import { icon } from "../ui/icons.js";
import { confetti } from "../ui/motion.js";
import { menu, modal, toast, toastError } from "../ui/overlay.js";
import { deltaBanner, findingList, scoreHeader } from "../ui/results.js";
import { downloadReport } from "./review.js";

const MAX_FILE_BYTES = 300_000;
const EXT_FOR = { python: "py", javascript: "js", typescript: "ts", java: "java", go: "go", php: "php", ruby: "rb", csharp: "cs" };

export async function renderStudio(page, { query }) {
  const draft = prefs.studioDraft;
  const sample = SAMPLES.find((s) => s.id === query.sample);
  const state = {
    files: sample ? [{ path: sample.path, content: sample.code }]
      : draft?.files?.length ? draft.files : [{ path: SAMPLES[0].path, content: SAMPLES[0].code }],
    active: 0,
    findings: [],
    review: null,
    running: false,
    reviewed: {},   // path -> content at the time of the last review (patch line numbers refer to this)
    title: draft?.title || null,
  };

  page.innerHTML = `
    <div class="studio page-enter">
      <div class="studio-toolbar">
        <select class="select select-sm" data-project aria-label="Project"><option>Loading projects…</option></select>
        <button class="btn btn-sm" data-samples>${icon("sparkles")}Samples${icon("chevronDown")}</button>
        <label class="btn btn-sm" data-tip="Add files (or drag and drop onto the editor)">${icon("upload")}Upload<input type="file" multiple hidden data-upload></label>
        <button class="btn btn-sm" data-import data-tip="Load source files from a public GitHub repository">${icon("git")}GitHub</button>
        <span class="grow"></span>
        <label class="switch" data-ai-wrap><input type="checkbox" data-ai><span class="track"></span><span>AI reviewer</span></label>
        <button class="btn btn-primary btn-sm" data-run data-tip="Run review (⌘/Ctrl + Enter)">${icon("play")}Run review</button>
      </div>
      <div class="studio-split">
        <div class="studio-left">
          <div class="tabs" role="tablist" data-tabs></div>
          <div class="editor-host" data-editor></div>
          <div class="editor-footer"><span data-lang></span><span data-stats></span></div>
          <div class="drop-zone">${icon("upload")} Drop files to add them to this review</div>
        </div>
        <div class="studio-right" data-results></div>
      </div>
    </div>`;

  const editor = createEditor({
    value: state.files[0].content,
    language: langFromPath(state.files[0].path),
    placeholder: "# Paste code here, or drop files onto the editor…",
    label: "Code to review",
    onChange: (v) => { state.files[state.active].content = v; updateFooter(); saveDraft(); },
    onMarkerClick: (line) => focusFinding(state.files[state.active].path, line),
  });
  $("[data-editor]", page).appendChild(editor.el);
  const results = $("[data-results]", page);
  const tabsEl = $("[data-tabs]", page);
  const saveDraft = debounce(() => { prefs.studioDraft = { files: state.files, title: state.title }; }, 400);

  // ----------------------------------------------------------- projects / AI
  const projectSel = $("[data-project]", page);
  loadProjects();
  async function loadProjects() {
    try {
      const projects = cache.projects = await api.projects();
      const preferred = Number(query.project) || prefs.lastProject;
      projectSel.innerHTML = `<option value="">Scratchpad (default)</option>` +
        projects.filter((p) => p.name !== "Scratchpad").map((p) => `<option value="${p.id}" ${p.id === preferred ? "selected" : ""}>${esc(p.name)}</option>`).join("") +
        `<option value="__new">+ New project…</option>`;
    } catch (err) { projectSel.innerHTML = `<option value="">Scratchpad (default)</option>`; }
  }
  projectSel.addEventListener("change", () => {
    if (projectSel.value === "__new") { projectSel.value = ""; navigate("/projects?new=1"); return; }
    prefs.lastProject = Number(projectSel.value) || null;
  });

  const aiToggle = $("[data-ai]", page);
  const aiWrap = $("[data-ai-wrap]", page);
  (async () => {
    try { cache.health ||= await api.health(); } catch { /* offline */ }
    const ai = cache.health?.ai;
    if (ai?.enabled) {
      aiToggle.checked = prefs.useAI;
      aiWrap.dataset.tip = `Adds an LLM pass (${ai.model}) on top of the static rules. Slower, finds logic bugs.`;
    } else {
      aiToggle.checked = false;
      aiToggle.disabled = true;
      aiWrap.dataset.tip = "Not configured. Add OPENAI_API_KEY, OPENROUTER_API_KEY or GEMINI_API_KEY to backend/.env and restart.";
    }
  })();
  aiToggle.addEventListener("change", () => { prefs.useAI = aiToggle.checked; });

  // ----------------------------------------------------------------- tabs
  function renderTabs() {
    const counts = {};
    state.findings.forEach((f) => { counts[f.file_path] = counts[f.file_path] || { n: 0, worst: "info" }; counts[f.file_path].n++; if (rank(f.severity) < rank(counts[f.file_path].worst)) counts[f.file_path].worst = f.severity; });
    tabsEl.innerHTML = state.files.map((f, i) => {
      const c = counts[f.path];
      return `<div class="tab ${i === state.active ? "active" : ""}" role="tab" aria-selected="${i === state.active}" tabindex="0" data-tab="${i}" title="Double-click to rename">
        <span class="truncate" style="max-width:220px">${esc(f.path)}</span>
        ${c ? `<span class="tab-count" style="--c:var(--sev-${c.worst})" data-tip="${plural(c.n, "finding")}">${c.n}</span>` : ""}
        ${state.files.length > 1 ? `<span class="tab-x" data-close-tab="${i}" role="button" aria-label="Close ${esc(f.path)}">${icon("x")}</span>` : ""}
      </div>`;
    }).join("") + `<button class="tab-add" data-add-tab aria-label="Add file" data-tip="Add a file">${icon("plus")}</button>`;
  }
  const rank = (s) => ["critical", "high", "medium", "low", "info"].indexOf(s);

  function switchTab(i) {
    state.active = i;
    const f = state.files[i];
    editor.setValue(f.content, langFromPath(f.path));
    applyMarkers();
    renderTabs();
    updateFooter();
  }
  function applyMarkers() {
    const path = state.files[state.active].path;
    editor.setMarkers(state.findings.filter((f) => f.file_path === path).map((f) => ({ line: f.line, severity: f.severity })));
  }
  function updateFooter() {
    const f = state.files[state.active];
    $("[data-lang]", page).innerHTML = `${icon("code", "inline-ico")} ${langLabel(langFromPath(f.path))}`;
    const lines = f.content ? f.content.split("\n").length : 0;
    $("[data-stats]", page).textContent = `${plural(state.files.length, "file")} · ${lines} lines · ${f.content.length.toLocaleString()} chars`;
  }

  on(tabsEl, "click", "[data-tab]", (e, t) => {
    if (e.target.closest("[data-close-tab]")) return;
    const i = Number(t.dataset.tab);
    if (i !== state.active) switchTab(i);
  });
  on(tabsEl, "keydown", "[data-tab]", (e, t) => { if (e.key === "Enter") switchTab(Number(t.dataset.tab)); });
  on(tabsEl, "click", "[data-close-tab]", (e, b) => {
    const i = Number(b.dataset.closeTab);
    state.files.splice(i, 1);
    state.findings = state.findings.filter((f) => state.files.some((x) => x.path === f.file_path));
    switchTab(Math.min(state.active >= i ? Math.max(0, state.active - 1) : state.active, state.files.length - 1));
    saveDraft();
  });
  on(tabsEl, "click", "[data-add-tab]", () => {
    const lang = langFromPath(state.files[state.active].path);
    let n = state.files.length + 1, path;
    do { path = `untitled-${n++}.${EXT_FOR[lang] || "py"}`; } while (state.files.some((f) => f.path === path));
    state.files.push({ path, content: "" });
    switchTab(state.files.length - 1);
    editor.focus();
    saveDraft();
  });
  on(tabsEl, "dblclick", "[data-tab]", (e, t) => {
    const i = Number(t.dataset.tab);
    const input = el(`<input class="tab-rename" aria-label="File name">`);
    input.value = state.files[i].path;
    t.replaceChildren(input);
    input.focus();
    input.select();
    const commit = () => {
      const v = input.value.trim().replace(/\\/g, "/").replace(/^\/+/, "");
      if (v && !v.split("/").includes("..") && !state.files.some((f, j) => j !== i && f.path === v)) {
        state.findings.forEach((f) => { if (f.file_path === state.files[i].path) f.file_path = v; });
        state.files[i].path = v;
        if (i === state.active) editor.setLanguage(langFromPath(v));
        saveDraft();
      }
      renderTabs();
      updateFooter();
    };
    input.addEventListener("blur", commit, { once: true });
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") input.blur(); if (ev.key === "Escape") { input.value = state.files[i].path; input.blur(); } });
  });

  // ------------------------------------------------------- samples / upload
  $("[data-samples]", page).addEventListener("click", (e) => menu(e.currentTarget, SAMPLES.map((s) => ({
    label: s.label, icon: s.tone === "good" ? "shieldCheck" : "alert",
    action: () => { state.files = [{ path: s.path, content: s.code }]; state.findings = []; state.title = null; switchTab(0); showEmpty(); saveDraft(); },
  }))));

  async function addFiles(fileList) {
    const added = [];
    for (const file of Array.from(fileList).slice(0, 25)) {
      if (file.size > MAX_FILE_BYTES) { toast(`${file.name} is too large`, { body: "Files must be under 300 KB.", type: "error" }); continue; }
      const text = await file.text();
      if (text.includes("\u0000")) { toast(`${file.name} looks binary`, { body: "Only text source files can be reviewed.", type: "error" }); continue; }
      let path = file.webkitRelativePath || file.name;
      while (state.files.some((f) => f.path === path)) path = path.replace(/(\.[^.]+)?$/, "-copy$1");
      added.push({ path, content: text });
    }
    if (!added.length) return;
    const onlyEmpty = state.files.length === 1 && !state.files[0].content.trim();
    state.files = onlyEmpty ? added : [...state.files, ...added];
    switchTab(onlyEmpty ? 0 : state.files.length - added.length);
    saveDraft();
    toast(`Added ${plural(added.length, "file")}`, { type: "success", duration: 2000 });
  }
  $("[data-upload]", page).addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
  const left = $(".studio-left", page);
  let dragDepth = 0;
  left.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; left.classList.add("dragging"); });
  left.addEventListener("dragover", (e) => e.preventDefault());
  left.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; left.classList.remove("dragging"); } });
  left.addEventListener("drop", (e) => { e.preventDefault(); dragDepth = 0; left.classList.remove("dragging"); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });

  // ------------------------------------------------------------- run review
  const runBtn = $("[data-run]", page);
  runBtn.addEventListener("click", run);
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); run(); } };
  document.addEventListener("keydown", onKey);

  async function run(options = {}) {
    if (state.running) return;
    const files = state.files.filter((f) => f.content.trim());
    if (!files.length) { toast("Nothing to review", { body: "Paste some code or pick a sample first.", type: "error" }); editor.focus(); return; }
    state.running = true;
    runBtn.classList.add("is-loading");
    runBtn.innerHTML = `<span class="spinner"></span>Reviewing…`;
    editor.setScanning(true);
    const useAI = aiToggle.checked && !aiToggle.disabled;
    const progress = showProgress(files, useAI);
    const started = performance.now();
    try {
      const review = await api.createReview({
        files: files.map((f) => ({ path: f.path, content: f.content })),
        project_id: Number(projectSel.value) || null,
        use_ai: useAI,
        title: state.title || undefined,
      });
      await progress.finish(Math.max(0, 1100 - (performance.now() - started)));
      // The server may normalize paths (e.g. add an extension); keep tabs in sync.
      review.files.forEach((rf, i) => { if (files[i] && files[i].path !== rf.path) files[i].path = rf.path; });
      state.review = review;
      state.findings = review.findings;
      state.reviewed = Object.fromEntries(review.files.map((f) => [f.path, f.content]));
      renderTabs();
      applyMarkers();
      showResults(review, options.afterFix);
      cache.projects = null;
    } catch (err) {
      progress.fail();
      toastError(err, "Review failed");
      showEmpty(err.message);
    } finally {
      state.running = false;
      editor.setScanning(false);
      runBtn.classList.remove("is-loading");
      runBtn.innerHTML = `${icon("play")}Run review`;
    }
  }

  function showProgress(files, useAI) {
    const steps = [
      ["file", `Reading ${plural(files.length, "file")}`],
      ["code", "Parsing syntax trees"],
      ["shield", `Running ${cache.rules?.rules?.length || 38} security & quality rules`],
      ...(useAI ? [["sparkles", "AI reviewer looking for logic bugs"]] : []),
      ["gauge", "Scoring and prioritizing"],
    ];
    results.innerHTML = `<div class="card running-card page-enter">
      <div class="orbit"><span></span></div>
      <div style="text-align:center"><h3>Reviewing your code</h3><p class="muted small" style="margin:4px 0 0">${useAI ? "The AI pass can take 10–40 seconds." : "This usually takes under a second."}</p></div>
      <div class="progress-steps">${steps.map(([ic, label], i) => `<div class="pstep" data-step="${i}"><span class="pdot">${icon(ic)}</span>${esc(label)}</div>`).join("")}</div>
    </div>`;
    const nodes = results.querySelectorAll(".pstep");
    let i = 0, timer;
    const advance = () => {
      if (i > 0) { nodes[i - 1].classList.replace("active", "done"); nodes[i - 1].querySelector(".pdot").innerHTML = icon("check"); }
      if (i < nodes.length - 1) { nodes[i].classList.add("active"); i++; timer = setTimeout(advance, i === steps.length - 1 && useAI ? 1e9 : 260); }
      else nodes[i].classList.add("active");
    };
    advance();
    return {
      async finish(wait) {
        clearTimeout(timer);
        await sleep(Math.min(wait, 700));
        for (const n of nodes) { n.classList.remove("active"); n.classList.add("done"); n.querySelector(".pdot").innerHTML = icon("check"); await sleep(70); }
        await sleep(200);
      },
      fail() { clearTimeout(timer); },
    };
  }

  function showEmpty(error) {
    results.innerHTML = `
      <div class="card empty page-enter" style="margin:auto 0">
        <div class="empty-icon">${icon(error ? "alert" : "target")}</div>
        <h3>${error ? "The review didn't run" : "Ready when you are"}</h3>
        <p>${error ? esc(error) : "Paste code, drop files onto the editor, or pick a sample. Then press <b>Run review</b>."}</p>
        <div class="row-wrap" style="justify-content:center;margin-top:6px"><span class="kbd-row"><kbd>⌘</kbd><kbd>↵</kbd></span><span class="small">to run</span>
          <span class="small muted">·</span><span class="small">double-click a tab to rename</span></div>
      </div>`;
  }

  function showResults(review, afterFix) {
    results.innerHTML = "";
    const wrap = el(`<div class="col gap-16 page-enter"></div>`);
    if (afterFix) {
      const banner = deltaBanner(afterFix.prev, review.scores, afterFix.fixed);
      wrap.appendChild(banner);
      const rank = "FDCBA";
      if (rank.indexOf(review.scores.grade) > rank.indexOf(afterFix.prev.grade)) setTimeout(() => confetti(banner.querySelector(".grade-lg")), 350);
    }
    wrap.appendChild(scoreHeader(review));
    wrap.appendChild(el(`
      <div class="card summary-card">
        <div class="row between"><span class="upper muted">Summary</span>
          <span class="row gap-6"><span class="badge" data-tip="Engine used for this review">${icon(review.engine.startsWith("static+") ? "sparkles" : "cpu")}${esc(review.engine.startsWith("static+") ? "Static + AI" : "Static engine")}</span>
          <span class="badge badge-mono">${review.duration_ms ?? 0} ms</span></span></div>
        <p>${esc(review.summary)}</p>
        ${(review.score_notes || []).map((n) => `<p class="small muted">${icon("info", "inline-ico")} ${esc(n)}</p>`).join("")}
      </div>`));
    if (review.ai_summary) wrap.appendChild(el(`<div class="ai-note">${icon("sparkles")}<div><b>AI assessment.</b> ${esc(review.ai_summary)}</div></div>`));
    if (review.ai_error) wrap.appendChild(el(`<div class="ai-note warn-note">${icon("alert")}<div><b>AI pass skipped:</b> ${esc(review.ai_error)}. Static results are complete.</div></div>`));
    wrap.appendChild(el(`<div class="row-wrap">
      <a class="btn btn-sm" href="#/reviews/${review.id}">${icon("external")}Open full review</a>
      <button class="btn btn-sm" data-dl="md">${icon("download")}Markdown</button>
      <button class="btn btn-sm" data-dl="html">${icon("fileText")}HTML report</button>
      <button class="btn btn-sm" data-dl="sarif" data-tip="SARIF for GitHub code scanning and CI tools">${icon("shield")}SARIF</button>
      <a class="btn btn-ghost btn-sm" href="#/assistant?review=${review.id}&q=${encodeURIComponent("What should I fix first?")}">${icon("chat")}Ask assistant</a>
    </div>`));
    const langs = Object.fromEntries(review.files.map((f) => [f.path, f.language]));
    wrap.appendChild(findingList(review.findings, {
      languageOf: (p) => langs[p] || "text",
      onLocate: (file, line) => locate(file, line),
      triage: (f, status) => api.updateFinding(review.id, f.id, status),
      sourceOf: (p) => state.reviewed[p],
      onApply: (f) => applyFixes([f]),
      onApplyAll: (list) => applyFixes(list),
    }));
    on(wrap, "click", "[data-dl]", (e, b) => downloadReport(review, b.dataset.dl, b));
    results.appendChild(wrap);
    results.scrollTop = 0;
  }

  // ------------------------------------------------------------- auto-fix
  let undoToast = null;
  async function applyFixes(list) {
    if (!state.review || !list.length || state.running) return;
    const stale = list.some((f) => {
      const file = state.files.find((x) => x.path === f.file_path);
      return !file || file.content !== state.reviewed[f.file_path];
    });
    if (stale) {
      toast("The code changed since this review", { body: "Run the review again so fixes line up with your edits.", type: "error" });
      return;
    }
    const before = state.files.map((f) => ({ ...f }));
    const groups = new Map();
    list.forEach((f) => groups.set(f.file_path, [...(groups.get(f.file_path) || []), f]));
    let applied = 0;
    const appliedIds = [];
    try {
      for (const [path, fs] of groups) {
        const file = state.files.find((x) => x.path === path);
        const res = await api.fix(file.content, path, fs.map((f) => ({ id: String(f.id), edits: f.patch })));
        if (res.changed) { file.content = res.code; applied += res.applied.length; appliedIds.push(...res.applied); }
      }
    } catch (err) { toastError(err, "Couldn't apply fixes"); return; }
    if (!applied) { toast("Nothing could be applied", { body: "These fixes overlap. Apply them one at a time.", type: "error" }); return; }
    const active = state.files[state.active];
    if (active.content !== before[state.active].content) editor.replaceAll(active.content);
    saveDraft();
    const reviewId = state.review.id;
    appliedIds.forEach((id) => api.updateFinding(reviewId, Number(id), "resolved").catch(() => {}));
    const prev = { overall: state.review.scores.overall, grade: state.review.scores.grade };
    // Only the most recent apply can be undone, and only while the code is exactly as the fix left it.
    undoToast?.close();
    const fixedSnapshot = state.files.map((f) => f.content).join("\u0000");
    undoToast = toast(`Applied ${plural(applied, "fix", "fixes")}`, {
      body: "Re-reviewing the updated code…", type: "success", duration: 8000,
      action: { label: "Undo", onClick: () => {
        if (state.files.map((f) => f.content).join("\u0000") !== fixedSnapshot) {
          toast("Can't undo from here", { body: "The code changed after the fix. Use Cmd/Ctrl+Z in the editor instead.", type: "error" });
          return;
        }
        state.files = before; switchTab(Math.min(state.active, before.length - 1)); saveDraft(); run();
      } },
    });
    await run({ afterFix: { prev, fixed: applied } });
  }

  // ---------------------------------------------------------- GitHub import
  $("[data-import]", page).addEventListener("click", () => {
    const examples = ["https://github.com/pallets/itsdangerous/tree/main/src", "https://github.com/expressjs/morgan", "https://github.com/psf/requests/tree/main/src/requests"];
    modal({
      title: "Import from GitHub", description: "Load up to 25 source files from a public repository. Nothing is saved until you run the review.",
      body: `<div class="field"><label for="gh-url">Repository URL</label>
          <div class="input-icon">${icon("git")}<input id="gh-url" class="input" placeholder="https://github.com/owner/repo" autofocus></div>
          <span class="hint">Paste a repo, or a folder link like <code>…/tree/main/src</code> to focus the review.</span></div>
        <div class="row-wrap">${examples.map((u) => `<button type="button" class="chip" data-example="${esc(u)}">${esc(u.replace("https://github.com/", ""))}</button>`).join("")}</div>
        <div class="form-error" role="alert">${icon("alert")}<span></span></div>`,
      footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-go>${icon("download")}Import files</button>`,
      onMount(d, close) {
        const input = $("#gh-url", d), err = $(".form-error", d), go = $("[data-go]", d);
        on(d, "click", "[data-example]", (e, b) => { input.value = b.dataset.example; input.focus(); });
        const submit = async () => {
          err.classList.remove("show");
          if (!input.value.trim()) { input.focus(); return; }
          go.classList.add("is-loading");
          go.innerHTML = `<span class="spinner"></span>Fetching…`;
          try {
            const res = await api.importGithub(input.value.trim());
            state.files = res.files.map((f) => ({ path: f.path, content: f.content }));
            state.findings = [];
            state.title = `${res.repo}${res.path ? `/${res.path}` : ""} @ ${res.ref}`;
            switchTab(0);
            showEmpty();
            saveDraft();
            close(true);
            toast(`Imported ${plural(res.files.length, "file")} from ${res.repo}`, {
              body: res.truncated ? `Showing the ${res.files.length} most relevant of ${res.candidates} source files.` : "Press Run review when ready.",
              type: "success", action: { label: "Run review", onClick: () => run() },
            });
          } catch (ex) {
            $("span", err).textContent = ex.message;
            err.classList.add("show");
            go.classList.remove("is-loading");
            go.innerHTML = `${icon("download")}Import files`;
          }
        };
        go.addEventListener("click", submit);
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
      },
    });
  });

  function locate(file, line) {
    const i = state.files.findIndex((f) => f.path === file);
    if (i >= 0 && i !== state.active) switchTab(i);
    requestAnimationFrame(() => editor.revealLine(line));
  }
  function focusFinding(file, line) {
    const card = Array.from(results.querySelectorAll(".finding")).find((c) => c.querySelector(`[data-locate="${line}"][data-file="${CSS.escape(file)}"]`));
    if (card) { card.classList.add("open-state"); card.scrollIntoView({ behavior: "smooth", block: "center" }); }
  }

  renderTabs();
  updateFooter();
  showEmpty();
  api.rules().then((r) => { cache.rules = r; }).catch(() => {});
  if (query.run) {
    const compare = prefs.studioCompare;
    prefs.studioCompare = null;
    run(compare ? { afterFix: compare } : {});
  }

  return () => document.removeEventListener("keydown", onKey);
}
