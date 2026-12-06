import { api } from "../api.js";
import { cache, session } from "../store.js";
import { $, el, esc, on, timeAgo } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { renderMarkdown } from "../ui/markdown.js";
import { confirmDialog, toastError } from "../ui/overlay.js";
import { brandMark } from "./landing.js";

const STARTERS = ["Summarize my latest review", "What should I fix first?", "Explain SQL injection (SEC002)", "How is the health score calculated?", "Am I improving over time?"];

export async function renderAssistant(page, { query }) {
  const state = { project: query.project ? Number(query.project) : null, review: query.review ? Number(query.review) : null, sending: false };
  page.innerHTML = `
    <div class="chat page-enter">
      <div class="chat-head">
        <div><h1 class="display" style="font-size:24px;letter-spacing:-0.03em">Assistant</h1>
          <p class="small muted" style="margin:2px 0 0" data-engine>Answers from your review data.</p></div>
        <div class="row-wrap">
          <select class="select select-sm" data-project aria-label="Conversation scope" style="width:auto"><option value="">All projects</option></select>
          <button class="btn btn-ghost btn-sm" data-clear>${icon("trash")}Clear</button>
        </div>
      </div>
      <div class="chat-log" data-log aria-live="polite"></div>
      <div class="chat-input">
        <div class="suggestions" data-suggestions></div>
        <form class="chat-box" data-form>
          <textarea rows="1" placeholder="Ask about your reviews, a rule, or what to fix next…" aria-label="Message" maxlength="4000"></textarea>
          <button class="btn btn-primary btn-icon btn-sm" type="submit" aria-label="Send" data-tip="Send (Enter)">${icon("send")}</button>
        </form>
      </div>
    </div>`;
  const log = $("[data-log]", page);
  const input = $("textarea", page);
  const form = $("[data-form]", page);
  const projectSel = $("[data-project]", page);

  try {
    cache.health ||= await api.health();
    const ai = cache.health.ai;
    $("[data-engine]", page).innerHTML = ai.enabled
      ? `${icon("sparkles", "inline-ico")} Powered by ${esc(ai.model)}, grounded in your reviews.`
      : `${icon("cpu", "inline-ico")} Offline mode: answers come from your review data and the rule catalog. <a href="#/settings" style="color:var(--accent)">Enable AI</a>`;
  } catch { /* offline */ }
  (cache.projects ? Promise.resolve(cache.projects) : api.projects()).then((ps) => {
    cache.projects = ps;
    projectSel.insertAdjacentHTML("beforeend", ps.map((p) => `<option value="${p.id}" ${p.id === state.project ? "selected" : ""}>${esc(p.name)}</option>`).join(""));
  }).catch(() => {});

  const userInitial = (session.user?.full_name || session.user?.email || "?")[0].toUpperCase();
  function bubble(m) {
    const isUser = m.role === "user";
    const node = el(`<div class="msg ${isUser ? "user" : "assistant"}">
      <div class="msg-avatar">${isUser ? esc(userInitial) : icon("sparkles")}</div>
      <div style="min-width:0"><div class="bubble">${isUser ? `<p>${esc(m.content)}</p>` : renderMarkdown(m.content)}</div>
      ${!isUser ? `<div class="msg-meta">${m.engine === "offline" ? "Offline engine" : esc(m.engine || "")}${m.created_at ? ` · ${timeAgo(m.created_at)}` : ""}</div>` : ""}</div></div>`);
    return node;
  }
  function showEmpty() {
    log.innerHTML = `<div class="chat-empty">${brandMark(56)}<h2>How can I help?</h2>
      <p class="muted">I can summarize reviews, prioritize what to fix, explain any rule, and show how your scores are trending.</p></div>`;
  }
  function suggestions(list) {
    $("[data-suggestions]", page).innerHTML = list.map((s) => `<button class="chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join("");
  }
  const scrollDown = () => log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });

  async function loadHistory() {
    log.innerHTML = `<div class="col" style="gap:12px">${'<div class="skeleton" style="height:56px;width:60%"></div>'.repeat(3)}</div>`;
    try {
      const msgs = await api.messages(state.project);
      if (!msgs.length) showEmpty();
      else { log.innerHTML = ""; msgs.forEach((m) => log.appendChild(bubble(m))); log.scrollTop = log.scrollHeight; }
    } catch (err) { showEmpty(); toastError(err); }
    suggestions(STARTERS);
  }

  async function send(text) {
    text = text.trim();
    if (!text || state.sending) return;
    state.sending = true;
    if (log.querySelector(".chat-empty")) log.innerHTML = "";
    log.appendChild(bubble({ role: "user", content: text }));
    input.value = "";
    autosize();
    const typing = el(`<div class="msg assistant"><div class="msg-avatar">${icon("sparkles")}</div><div class="bubble"><span class="typing-dots"><span></span><span></span><span></span></span></div></div>`);
    log.appendChild(typing);
    scrollDown();
    try {
      const res = await api.sendMessage({ message: text, project_id: state.project, review_id: state.review });
      typing.replaceWith(bubble(res.reply));
      suggestions(res.suggestions?.length ? res.suggestions : STARTERS);
      state.review = null; // only the first question is pinned to a specific review
    } catch (err) {
      typing.remove();
      toastError(err, "The assistant couldn't answer");
    } finally {
      state.sending = false;
      scrollDown();
      input.focus();
    }
  }

  const autosize = () => { input.style.height = "auto"; input.style.height = `${Math.min(180, input.scrollHeight)}px`; };
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } });
  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  on(page, "click", "[data-suggest]", (e, b) => send(b.dataset.suggest));
  projectSel.addEventListener("change", () => { state.project = Number(projectSel.value) || null; loadHistory(); });
  $("[data-clear]", page).addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Clear this conversation?", message: "Messages in this scope will be deleted.", confirmLabel: "Clear", danger: true }))) return;
    try { await api.clearMessages(state.project); showEmpty(); } catch (err) { toastError(err); }
  });

  await loadHistory();
  if (query.q) { history.replaceState(null, "", "#/assistant"); send(query.q); }
  else input.focus();
}
