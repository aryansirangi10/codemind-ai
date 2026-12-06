/* Minimal, safe Markdown renderer for assistant replies. Escapes everything first, then adds formatting. */
import { esc } from "./dom.js";
import { highlight } from "./highlight.js";

function inline(text) {
  return text
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/_([^_\n]+)_/g, "<em>$1</em>");
}

export function renderMarkdown(src) {
  const blocks = [];
  // Pull fenced code out first so its contents are never formatted.
  const text = String(src || "").replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre class="code-block">${highlight(code.replace(/\n$/, ""), lang || "python")}</pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  const out = [];
  let list = null;
  const closeList = () => { if (list) { out.push(`<${list.tag}>${list.items.join("")}</${list.tag}>`); list = null; } };
  for (const raw of esc(text).split("\n")) {
    const line = raw.trimEnd();
    const block = line.match(/^\u0000(\d+)\u0000$/);
    if (block) { closeList(); out.push(blocks[Number(block[1])]); continue; }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { closeList(); out.push(`<h4>${inline(heading[2])}</h4>`); continue; }
    const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const tag = bullet ? "ul" : "ol";
      if (!list || list.tag !== tag) { closeList(); list = { tag, items: [] }; }
      const nested = bullet && bullet[1].length >= 2;
      list.items.push(`<li${nested ? ' class="nested"' : ""}>${inline(bullet ? bullet[2] : numbered[1])}</li>`);
      continue;
    }
    const quote = line.match(/^&gt;\s?(.*)$/);
    if (quote) { closeList(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join("");
}
