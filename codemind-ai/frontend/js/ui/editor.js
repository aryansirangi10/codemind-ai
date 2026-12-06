/* Code editor: native <textarea> for input/undo/IME, a highlighted <pre> underneath, gutter with finding markers. */
import { el } from "./dom.js";
import { highlight } from "./highlight.js";

const SEV_VAR = (s) => `var(--sev-${s || "info"})`;
const RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function createEditor({ value = "", language = "text", readonly = false, placeholder = "", onChange, onMarkerClick, label = "Code editor" } = {}) {
  const root = el(`
    <div class="editor${readonly ? " readonly" : ""}">
      <div class="editor-gutter" aria-hidden="true"><div class="gutter-inner"></div></div>
      <div class="editor-scroll">
        <div class="editor-layer">
          <div class="editor-bands"></div>
          <pre class="editor-hl"><code></code></pre>
          <textarea class="editor-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea>
        </div>
      </div>
      <div class="editor-scan" aria-hidden="true"></div>
    </div>`);
  const gutter = root.querySelector(".gutter-inner");
  const scroller = root.querySelector(".editor-scroll");
  const code = root.querySelector("code");
  const input = root.querySelector("textarea");
  const bands = root.querySelector(".editor-bands");
  input.value = value;
  input.placeholder = placeholder;
  input.setAttribute("aria-label", label);
  let lang = language;
  let markers = [];
  let frame = 0;
  let escaped = false;
  let charWidth = 7.8;

  const lineHeight = () => parseFloat(getComputedStyle(root).getPropertyValue("--lh")) || 21;

  function renderGutter() {
    const count = input.value.split("\n").length;
    const byLine = new Map();
    markers.forEach((m) => {
      const prev = byLine.get(m.line);
      if (!prev || RANK[m.severity] < RANK[prev.severity]) byLine.set(m.line, m);
    });
    let html = "";
    for (let i = 1; i <= count; i++) {
      const m = byLine.get(i);
      html += m ? `<div class="ln mark" data-line="${i}" style="--c:${SEV_VAR(m.severity)}">${i}</div>` : `<div class="ln">${i}</div>`;
    }
    gutter.innerHTML = html;
  }

  function renderBands() {
    const lh = lineHeight();
    const seen = new Set();
    bands.innerHTML = markers
      .filter((m) => (seen.has(m.line) ? false : seen.add(m.line)))
      .map((m) => `<div class="editor-band" data-band="${m.line}" style="top:${(m.line - 1) * lh}px;--c:${SEV_VAR(m.severity)}"></div>`)
      .join("");
  }

  function render() {
    frame = 0;
    // A trailing newline needs a placeholder char so the <pre> is as tall as the textarea.
    code.innerHTML = highlight(input.value, lang) + (input.value.endsWith("\n") || !input.value ? " " : "");
    renderGutter();
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };

  function measure() {
    const probe = el(`<span style="position:absolute;visibility:hidden;white-space:pre">${"M".repeat(40)}</span>`);
    root.querySelector(".editor-hl").appendChild(probe);
    charWidth = probe.getBoundingClientRect().width / 40 || charWidth;
    probe.remove();
  }

  function keepCaretVisible() {
    const pos = input.selectionEnd;
    const before = input.value.slice(0, pos);
    const line = before.split("\n").length;
    const col = pos - before.lastIndexOf("\n") - 1;
    const lh = lineHeight();
    const y = 14 + (line - 1) * lh, x = 16 + col * charWidth;
    if (y < scroller.scrollTop) scroller.scrollTop = y - 8;
    else if (y + lh > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + lh - scroller.clientHeight + 8;
    if (x < scroller.scrollLeft + 40) scroller.scrollLeft = Math.max(0, x - 40);
    else if (x > scroller.scrollLeft + scroller.clientWidth - 40) scroller.scrollLeft = x - scroller.clientWidth + 60;
  }

  function insert(text) {
    // execCommand keeps native undo history intact.
    if (!document.execCommand("insertText", false, text)) {
      const { selectionStart: s, selectionEnd: e } = input;
      input.setRangeText(text, s, e, "end");
      input.dispatchEvent(new Event("input"));
    }
  }

  input.addEventListener("input", () => {
    schedule();
    onChange?.(input.value);
    requestAnimationFrame(keepCaretVisible);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { escaped = true; return; }
    if (e.key === "Tab" && !escaped && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (e.shiftKey) {
        const { selectionStart: s } = input;
        const lineStart = input.value.lastIndexOf("\n", s - 1) + 1;
        const lead = input.value.slice(lineStart, lineStart + 4).match(/^ {1,4}/);
        if (lead) { input.setSelectionRange(lineStart, lineStart + lead[0].length); insert(""); }
      } else insert("    ");
      return;
    }
    escaped = false;
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      const s = input.selectionStart;
      const lineStart = input.value.lastIndexOf("\n", s - 1) + 1;
      const line = input.value.slice(lineStart, s);
      let indent = line.match(/^[ \t]*/)[0];
      if (/[:{[(]\s*$/.test(line)) indent += "    ";
      e.preventDefault();
      insert("\n" + indent);
    }
  });
  input.addEventListener("click", keepCaretVisible);
  scroller.addEventListener("scroll", () => { gutter.style.transform = `translateY(${-scroller.scrollTop}px)`; }, { passive: true });
  gutter.addEventListener("click", (e) => {
    const ln = e.target.closest(".ln.mark");
    if (ln) onMarkerClick?.(Number(ln.dataset.line));
  });

  render();
  requestAnimationFrame(measure);

  return {
    el: root,
    get value() { return input.value; },
    setValue(v, language) {
      if (language) lang = language;
      input.value = v;
      markers = [];
      renderBands();
      render();
      scroller.scrollTop = 0;
      scroller.scrollLeft = 0;
    },
    setLanguage(language) { lang = language; render(); },
    /** Replace the whole text as one undoable edit (Cmd/Ctrl+Z restores the previous code). */
    replaceAll(text) {
      if (readonly) { this.setValue(text); return; }
      input.focus({ preventScroll: true });
      input.select();
      if (!document.execCommand("insertText", false, text)) {
        input.value = text;
        input.dispatchEvent(new Event("input"));
      }
      markers = [];
      renderBands();
      render();
    },
    setMarkers(list) { markers = list || []; renderBands(); renderGutter(); },
    revealLine(line, flash = true) {
      const lh = lineHeight();
      const target = 14 + (line - 1) * lh - scroller.clientHeight / 3;
      scroller.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
      if (flash) {
        let band = bands.querySelector(`[data-band="${line}"]`);
        if (!band) {
          band = el(`<div class="editor-band" style="top:${(line - 1) * lh}px;--c:var(--accent)"></div>`);
          bands.appendChild(band);
          setTimeout(() => band.remove(), 1700);
        }
        band.classList.remove("flash");
        void band.offsetWidth;
        band.classList.add("flash");
      }
      if (!readonly) {
        const lines = input.value.split("\n");
        const offset = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
        input.focus({ preventScroll: true });
        input.setSelectionRange(offset, offset);
      }
    },
    setScanning(on) {
      root.style.setProperty("--scan-h", `${root.clientHeight + 120}px`);
      root.classList.toggle("scanning", on);
    },
    focus() { input.focus(); },
  };
}
