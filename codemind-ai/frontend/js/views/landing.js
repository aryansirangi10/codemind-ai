import { api } from "../api.js";
import { LANDING_SAMPLE, SAMPLES } from "../samples.js";
import { session } from "../store.js";
import { createEditor } from "../ui/editor.js";
import { $, $$, el, esc, langFromPath, on, prefersReducedMotion, sleep, spotlight } from "../ui/dom.js";
import { highlight } from "../ui/highlight.js";
import { icon } from "../ui/icons.js";
import { countUp, magnetic, reveal, scramble, splitWords, tilt, typewriter } from "../ui/motion.js";
import { toastError } from "../ui/overlay.js";
import { findingList, scoreHeader, scoreRing } from "../ui/results.js";

const LANGS = ["Python", "JavaScript", "TypeScript", "Java", "Go", "PHP", "Ruby", "C#", "Kotlin", "Rust", "Swift", "C / C++"];
const FALLBACK_HITS = [
  { line: 4, title: "Hardcoded secret", severity: "high" },
  { line: 11, title: "SQL injection", severity: "critical" },
  { line: 15, title: "Exception swallowed", severity: "high" },
  { line: 18, title: "Dynamic code execution", severity: "critical" },
];

const FEATURES = [
  ["code", "AST-precise detection", "Python is parsed into a real syntax tree, so findings point at the exact call and line, not a regex guess. 12 other languages use tuned pattern and structure rules."],
  ["wrench", "Fixes you can paste", "SQL injections are rewritten into parameterized queries, secrets moved to env vars, swallowed errors given proper handling. Copy and ship."],
  ["gauge", "Explainable scoring", "Five weighted categories, severity gates and a written reason for every cap. You always know why a file got its grade."],
  ["sparkles", "Optional AI reviewer", "Add an OpenAI, OpenRouter or Gemini key and an LLM looks for logic bugs the rules can't see. Static results never depend on it."],
  ["history", "History and triage", "Every review is saved per project. Resolve or ignore findings and watch the trend line climb as you fix things."],
  ["chat", "Reports and assistant", "Export polished Markdown or HTML reports, or ask the assistant what to fix first and why it matters."],
];

export function renderLanding(root) {
  const loggedIn = session.loggedIn;
  root.innerHTML = `
    <div class="landing">
      <div class="aurora" aria-hidden="true"><span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span></div>
      <div class="grid-bg" aria-hidden="true"></div>

      <header class="l-nav">
        <a href="#/" class="brand-link">${brandMark()}<span>CodeMind<span class="muted"> AI</span></span></a>
        <nav class="l-links">
          <a href="#features" data-scroll>Features</a><a href="#how" data-scroll>How it works</a><a href="#demo" data-scroll>Live demo</a>
        </nav>
        <div class="row gap-6">
          ${loggedIn ? `<a class="btn btn-primary btn-sm" href="#/app">Open dashboard ${icon("arrowRight")}</a>`
            : `<a class="btn btn-ghost btn-sm" href="#/login">Sign in</a><a class="btn btn-primary btn-sm" href="#/register">Get started</a>`}
        </div>
      </header>

      <section class="hero">
        <div class="hero-copy">
          <a class="pill" href="#demo" data-scroll><span class="live-dot"></span><span class="pill-text">v2.0 · <b data-rule-count>38</b> rules · 12 languages</span>${icon("arrowRight")}</a>
          <h1 class="hero-title display">Catch the bug before it <span class="grad-text">ships.</span></h1>
          <p class="hero-sub">CodeMind finds <span class="type-wrap"><span class="type-target">SQL injection</span><span class="caret"></span></span><br class="br-md"> in milliseconds, explains why it matters, and hands you the fix.</p>
          <div class="hero-cta">
            <a class="btn btn-primary btn-lg magnet" href="${loggedIn ? "#/studio" : "#/register"}">${loggedIn ? "Open the studio" : "Start reviewing free"} ${icon("arrowRight")}</a>
            <a class="btn btn-lg" href="#demo" data-scroll>${icon("play")} Try it live</a>
          </div>
          <div class="hero-proof">
            <span>${icon("check")}No setup beyond Python</span><span>${icon("check")}Your code stays local</span><span>${icon("check")}Works offline</span>
          </div>
        </div>

        <div class="hero-visual">
          <div class="window tilt-me">
            <div class="window-bar">
              <span class="lights"><i></i><i></i><i></i></span>
              <span class="window-file">${icon("file")}${esc(LANDING_SAMPLE.path)}</span>
              <span class="window-status"><span class="spinner"></span><span class="status-text">Scanning…</span></span>
            </div>
            <div class="window-body">
              <div class="window-scan"></div>
              <pre class="window-code"></pre>
            </div>
          </div>
          <div class="float-card float-score"><div class="fs-ring"></div><div><div class="upper muted">Health</div><div class="fs-grade display">F</div><div class="tiny muted fs-note">2 critical issues</div></div></div>
          <div class="float-card float-fix">
            <div class="row gap-6 small"><span class="badge badge-good">${icon("wrench")}Fix ready</span><span class="muted mono tiny">line 11</span></div>
            <pre class="code-block fix">${highlight('cursor.execute(\n    "SELECT * FROM users WHERE username = ?",\n    (username,),\n)', "python")}</pre>
          </div>
        </div>
      </section>

      <section class="marquee" aria-label="Supported languages">
        <div class="marquee-track">${[...LANGS, ...LANGS].map((l) => `<span>${icon("code")}${l}</span>`).join("")}</div>
      </section>

      <section class="stats container">
        ${stat("data-rule-count-big", "38", "rules mapped to CWE and OWASP", "rules")}
        ${stat("data-lang-count", "12", "languages analyzed", "langs")}
        ${stat("data-scan-ms", "5", "ms to scan the demo file", "ms")}
        ${stat("data-cats", "5", "explainable score categories", "cats")}
      </section>

      <section id="features" class="section container">
        <div class="section-head" data-reveal>
          <span class="eyebrow">${icon("sparkles")} Why CodeMind</span>
          <h2 class="display">Reviews that read like a <span class="grad-text">senior engineer</span> wrote them</h2>
          <p class="muted">Every finding tells you what's wrong, why it matters, where it is, and exactly how to fix it.</p>
        </div>
        <div class="feature-grid">
          ${FEATURES.map(([ic, title, body], i) => `
            <article class="feature card card-glow tilt-card" data-reveal style="--d:${(i % 3) * 90}ms">
              <div class="feature-icon">${icon(ic)}</div>
              <h3>${title}</h3><p class="muted">${body}</p>
            </article>`).join("")}
        </div>
      </section>

      <section id="how" class="section container">
        <div class="section-head" data-reveal>
          <span class="eyebrow">${icon("activity")} How it works</span>
          <h2 class="display">From paste to fix in three steps</h2>
        </div>
        <div class="steps" data-reveal>
          <svg class="steps-line" viewBox="0 0 1000 4" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="2" x2="1000" y2="2"/></svg>
          ${[["upload", "Paste or drop files", "Up to 25 files per review, any of 12 languages. Or pick a sample to see it work."],
             ["cpu", "Engine + optional AI", "AST and pattern rules run in milliseconds. If an AI key is set, an LLM adds what rules can't see."],
             ["shieldCheck", "Fix with confidence", "Prioritized findings, ready-to-paste fixes, a health grade, and a history to track progress."]]
            .map(([ic, t, b], i) => `<div class="step" style="--d:${i * 160}ms"><div class="step-num">${icon(ic)}<span>${i + 1}</span></div><h3>${t}</h3><p class="muted">${b}</p></div>`).join("")}
        </div>
      </section>

      <section id="demo" class="section container">
        <div class="section-head" data-reveal>
          <span class="eyebrow"><span class="live-dot"></span> Live, no account needed</span>
          <h2 class="display">Try it on real code</h2>
          <p class="muted">This runs the actual engine on the server. Edit the code, pick a sample, or paste your own.</p>
        </div>
        <div class="demo card" data-reveal>
          <div class="demo-editor">
            <div class="demo-bar">
              <div class="row-wrap demo-samples">${SAMPLES.map((s, i) => `<button class="chip ${i === 0 ? "active" : ""}" data-sample="${s.id}"><span class="dot" style="--c:var(--${s.tone === "good" ? "good" : `sev-${s.tone}`})"></span>${esc(s.label)}</button>`).join("")}</div>
              <button class="btn btn-primary btn-sm" data-run>${icon("play")}Analyze</button>
            </div>
            <div class="demo-editor-host"></div>
          </div>
          <div class="demo-results">
            <div class="empty"><div class="empty-icon">${icon("target")}</div><h3>Press Analyze</h3><p>Results appear here with the score, every finding and the suggested fixes.</p></div>
          </div>
        </div>
      </section>

      <section class="section container">
        <div class="cta-final" data-reveal>
          <div class="cta-glow" aria-hidden="true"></div>
          <h2 class="display">Ship cleaner code this afternoon.</h2>
          <p>Create a free local account, keep a history of every review, and let the assistant tell you what to fix first.</p>
          <div class="row-wrap" style="justify-content:center">
            <a class="btn btn-lg cta-btn magnet" href="${loggedIn ? "#/studio" : "#/register"}">${loggedIn ? "Open the studio" : "Create your account"} ${icon("arrowRight")}</a>
            ${loggedIn ? "" : `<a class="btn btn-lg btn-ghost cta-ghost" href="#/login?demo=1">Use the demo account</a>`}
          </div>
        </div>
      </section>

      <footer class="l-foot container">
        <div class="row">${brandMark()}<span class="small">CodeMind AI · open-source code review</span></div>
        <div class="row small muted gap-16"><a href="/docs" target="_blank" rel="noopener">API docs</a><a href="#features" data-scroll>Features</a><a href="#demo" data-scroll>Demo</a></div>
      </footer>
    </div>`;

  const cleanups = [];
  const landing = $(".landing", root);
  cleanups.push(spotlight(landing));
  on(landing, "click", "[data-scroll]", (e, a) => {
    const target = $(a.getAttribute("href"), landing);
    if (target) { e.preventDefault(); target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" }); }
  });

  splitWords($(".hero-title", root));
  cleanups.push(typewriter($(".type-target", root), ["SQL injection", "leaked API keys", "N+1 queries", "swallowed errors", "unsafe eval()", "XSS sinks"]));
  magnetic($$(".magnet", root));
  tilt($$(".tilt-card", root), 6);
  tilt($$(".tilt-me", root), 4);
  reveal(root);

  // Nav gets a solid background once you scroll.
  const nav = $(".l-nav", root);
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 12);
  window.addEventListener("scroll", onScroll, { passive: true });
  cleanups.push(() => window.removeEventListener("scroll", onScroll));

  // Steps connector draws when revealed.
  $(".steps", root).addEventListener("revealed", (e) => e.currentTarget.classList.add("drawn"));

  const stopHero = runHero(root);
  cleanups.push(stopHero);
  initStats(root);
  initDemo(root);
  return () => cleanups.forEach((fn) => fn && fn());
}

function stat(attr, value, label, key) {
  return `<div class="stat" data-reveal><div class="stat-num display"><span ${attr}>${value}</span>${key === "langs" ? "+" : ""}</div><div class="stat-label muted">${label}</div></div>`;
}

export function brandMark(size = 28) {
  return `<span class="brand-mark" style="width:${size}px;height:${size}px">${icon("logo")}</span>`;
}

async function initStats(root) {
  const counters = () => {
    countUp($("[data-lang-count]", root), 12, { duration: 1400 });
    countUp($("[data-cats]", root), 5, { duration: 1000 });
  };
  const statsSection = $(".stats", root);
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); counters(); statsSection.classList.add("live"); }
  }, { threshold: 0.4 });
  io.observe(statsSection);
  try {
    const { rules } = await api.rules();
    $$("[data-rule-count]", root).forEach((n) => { n.textContent = rules.length; });
    const big = $("[data-rule-count-big]", root);
    const run = () => countUp(big, rules.length, { duration: 1500 });
    statsSection.classList.contains("live") ? run() : new IntersectionObserver((en, o) => { if (en.some((x) => x.isIntersecting)) { o.disconnect(); run(); } }, { threshold: 0.4 }).observe(statsSection);
  } catch { /* backend offline: keep defaults */ }
}

function runHero(root) {
  const code = $(".window-code", root);
  const lines = LANDING_SAMPLE.code.replace(/\n$/, "").split("\n");
  code.innerHTML = lines.map((l, i) => `<div class="wl" data-line="${i + 1}"><span class="wl-n">${i + 1}</span><span class="wl-c">${highlight(l, "python") || " "}</span></div>`).join("");
  let hits = FALLBACK_HITS;
  let score = 45;
  let stopped = false;

  api.analyze(LANDING_SAMPLE.code, LANDING_SAMPLE.path).then((res) => {
    const seen = new Set();
    const real = res.findings.filter((f) => ["critical", "high"].includes(f.severity) && !seen.has(f.line) && seen.add(f.line))
      .slice(0, 5).map((f) => ({ line: f.line, title: f.title, severity: f.severity }));
    if (real.length) hits = real.sort((a, b) => a.line - b.line);
    score = res.scores.overall;
    const ms = $("[data-scan-ms]", root);
    if (ms) ms.textContent = Math.max(1, res.duration_ms);
    const crit = res.findings.filter((f) => f.severity === "critical").length;
    const note = $(".fs-note", root);
    if (note) note.textContent = `${crit} critical issue${crit === 1 ? "" : "s"}`;
    const grade = $(".fs-grade", root);
    if (grade) grade.textContent = res.scores.grade;
  }).catch(() => {});

  const win = $(".window", root);
  const scan = $(".window-scan", root);
  const status = $(".status-text", root);
  const scoreCard = $(".float-score", root);
  const fixCard = $(".float-fix", root);

  const alive = () => !stopped && win.isConnected;
  async function cycle() {
    while (alive()) {
      win.classList.remove("done");
      $$(".wl", code).forEach((n) => { n.className = "wl"; n.querySelector(".wl-tag")?.remove(); });
      scoreCard.classList.remove("show");
      fixCard.classList.remove("show");
      status.textContent = "Scanning…";
      await sleep(500);
      if (!alive()) return;
      win.classList.add("scanning");
      const total = lines.length;
      const reduced = prefersReducedMotion();
      for (let i = 1; i <= total; i++) {
        if (!alive()) return;
        scan.style.transform = `translateY(${(i - 1) * 21}px)`;
        const hit = hits.find((h) => h.line === i);
        if (hit) {
          const row = $(`.wl[data-line="${i}"]`, code);
          if (row) {
            row.classList.add("hit", `hit-${hit.severity}`);
            const tag = el(`<span class="wl-tag sev-${hit.severity}"><span class="dot" style="--c:var(--sev-${hit.severity})"></span><span></span></span>`);
            row.appendChild(tag);
            scramble(tag.lastElementChild, hit.title, { duration: 500 });
          }
        }
        await sleep(reduced ? 0 : 110);
      }
      if (!alive()) return;
      win.classList.remove("scanning");
      win.classList.add("done");
      status.textContent = `${hits.length} issues found`;
      const ringHost = $(".fs-ring", root);
      ringHost.innerHTML = "";
      ringHost.appendChild(scoreRing(score, { size: 64, stroke: 6, label: "" }));
      scoreCard.classList.add("show");
      await sleep(500);
      if (!alive()) return;
      fixCard.classList.add("show");
      await sleep(reduced ? 60000 : 5200);
    }
  }
  cycle();
  return () => { stopped = true; };
}

function initDemo(root) {
  let sample = SAMPLES[0];
  const editor = createEditor({ value: sample.code, language: "python", label: "Demo code" });
  $(".demo-editor-host", root).appendChild(editor.el);
  const results = $(".demo-results", root);
  const runBtn = $("[data-run]", root);

  on($(".demo", root), "click", "[data-sample]", (e, b) => {
    sample = SAMPLES.find((s) => s.id === b.dataset.sample);
    $$(".demo-samples .chip", root).forEach((c) => c.classList.toggle("active", c === b));
    editor.setValue(sample.code, langFromPath(sample.path));
    run();
  });
  runBtn.addEventListener("click", run);

  async function run() {
    runBtn.classList.add("is-loading");
    editor.setScanning(true);
    const started = performance.now();
    try {
      const res = await api.analyze(editor.value, sample.path);
      await sleep(Math.max(0, 650 - (performance.now() - started)));
      const review = { scores: res.scores, findings: res.findings };
      results.innerHTML = "";
      const head = scoreHeader(review);
      head.classList.add("demo-score");
      results.appendChild(head);
      const summary = el(`<p class="small subtle demo-summary">${esc(res.summary)} <span class="muted">(${res.duration_ms} ms)</span></p>`);
      results.appendChild(summary);
      results.appendChild(findingList(res.findings, {
        languageOf: () => langFromPath(sample.path),
        onLocate: (_, line) => editor.revealLine(line),
      }));
      editor.setMarkers(res.findings.map((f) => ({ line: f.line, severity: f.severity })));
      results.scrollTop = 0;
    } catch (err) {
      toastError(err, "Analysis failed");
    } finally {
      editor.setScanning(false);
      runBtn.classList.remove("is-loading");
    }
  }
}
