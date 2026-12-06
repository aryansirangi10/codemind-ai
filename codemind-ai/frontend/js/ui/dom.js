/* Small DOM + formatting helpers. Every piece of user/API data goes through esc() before reaching innerHTML. */

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Parse an HTML string into a single element. */
export function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/** Delegated event listener. */
export function on(root, type, selector, handler, opts) {
  const fn = (e) => {
    const target = e.target.closest(selector);
    if (target && root.contains(target)) handler(e, target);
  };
  root.addEventListener(type, fn, opts);
  return () => root.removeEventListener(type, fn, opts);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function prefersReducedMotion() {
  const attr = document.documentElement.getAttribute("data-motion");
  if (attr === "reduced") return true;
  if (attr === "full") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
export function timeAgo(iso) {
  if (!iso) return "";
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, secs] of units) if (abs >= secs) return rtf.format(Math.round(diff / secs), unit);
  return "just now";
}
export function fmtDate(iso, opts = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) {
  return iso ? new Date(iso).toLocaleString(undefined, opts) : "";
}
export const fmtNum = (n) => (n == null ? "–" : Number(n).toLocaleString());
export const plural = (n, word, pluralWord) => `${n} ${n === 1 ? word : pluralWord || word + "s"}`;

export const SEVERITIES = ["critical", "high", "medium", "low", "info"];
export const CATEGORIES = ["security", "reliability", "performance", "maintainability", "documentation"];
export const LANG_LABELS = {
  python: "Python", javascript: "JavaScript", typescript: "TypeScript", java: "Java", kotlin: "Kotlin", go: "Go",
  php: "PHP", ruby: "Ruby", csharp: "C#", c: "C", cpp: "C++", rust: "Rust", swift: "Swift", sql: "SQL",
  shell: "Shell", html: "HTML", text: "Text",
};
export const langLabel = (l) => LANG_LABELS[l] || l || "Text";

const EXT = { py: "python", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  java: "java", kt: "kotlin", go: "go", php: "php", rb: "ruby", cs: "csharp", c: "c", h: "c", cpp: "cpp", cc: "cpp", rs: "rust",
  swift: "swift", sql: "sql", sh: "shell", html: "html" };
export function langFromPath(path) {
  const ext = (path.split(".").pop() || "").toLowerCase();
  return EXT[ext] || "text";
}

export function gradeColorVar(grade) { return `var(--grade-${String(grade || "a").toLowerCase()})`; }
export function scoreColorVar(score) {
  if (score >= 90) return "var(--grade-a)";
  if (score >= 80) return "var(--grade-b)";
  if (score >= 70) return "var(--grade-c)";
  if (score >= 55) return "var(--grade-d)";
  return "var(--grade-f)";
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el(`<textarea style="position:fixed;opacity:0"></textarea>`);
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el(`<a download></a>`);
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Track cursor position on an element as CSS vars (--mx/--my) for spotlight effects. */
export function spotlight(root) {
  return on(root, "pointermove", ".card-glow, .spot", (e, card) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}
