/* Toasts, modals, confirm dialogs, popover menus and the global tooltip. */
import { $, el, esc, on } from "./dom.js";
import { icon } from "./icons.js";

// ------------------------------------------------------------------ toasts
export function toast(title, { body = "", type = "info", duration = 4200, action = null } = {}) {
  const wrap = $("#toasts");
  const iconName = { success: "checkCircle", error: "xCircle", info: "info" }[type] || "info";
  const node = el(`
    <div class="toast toast-${type}" role="${type === "error" ? "alert" : "status"}">
      ${icon(iconName, "toast-icon")}
      <div class="grow"><div class="toast-title">${esc(title)}</div>${body ? `<div class="toast-body">${esc(body)}</div>` : ""}</div>
      ${action ? `<button class="btn btn-sm toast-action">${esc(action.label)}</button>` : ""}
      <button class="btn btn-ghost btn-icon btn-xs" data-dismiss aria-label="Dismiss">${icon("x")}</button>
      <div class="toast-bar" style="animation-duration:${duration}ms"></div>
    </div>`);
  const close = () => {
    if (node.classList.contains("leaving")) return;
    node.classList.add("leaving");
    setTimeout(() => node.remove(), 260);
  };
  node.querySelector("[data-dismiss]").addEventListener("click", close);
  node.querySelector(".toast-action")?.addEventListener("click", () => { close(); action.onClick(); });
  let timer = setTimeout(close, duration);
  node.addEventListener("mouseenter", () => { clearTimeout(timer); node.querySelector(".toast-bar").style.animationPlayState = "paused"; });
  // Resume with a comfortable delay (layout shifts can fire mouseleave right after a toast appears).
  node.addEventListener("mouseleave", () => { clearTimeout(timer); timer = setTimeout(close, Math.max(3000, duration / 2)); });
  wrap.appendChild(node);
  while (wrap.children.length > 4) wrap.firstElementChild.remove();
  return { close };
}
export const toastError = (err, title = "Something went wrong") => toast(title, { body: err?.message || String(err), type: "error", duration: 6000 });

// ------------------------------------------------------------------ modals
let openModals = 0;
export function modal({ title, description = "", body = "", footer = "", width = 480, onMount, className = "" }) {
  const root = $("#overlay-root");
  const previousFocus = document.activeElement;
  const backdrop = el(`
    <div class="modal-backdrop" role="presentation">
      <div class="modal ${className}" role="dialog" aria-modal="true" aria-label="${esc(title || "Dialog")}" style="max-width:${width}px">
        ${title ? `<div class="modal-head"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ""}</div>
          <button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon("x")}</button></div>` : ""}
        ${body ? `<div class="modal-body">${body}</div>` : ""}
        ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
      </div>
    </div>`);
  const dialog = backdrop.querySelector(".modal");
  let closed = false;
  const close = (value) => {
    if (closed) return;
    closed = true;
    openModals--;
    backdrop.classList.add("leaving");
    document.removeEventListener("keydown", onKey, true);
    setTimeout(() => backdrop.remove(), 180);
    previousFocus?.focus?.();
    api.resolve(value);
  };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(null); }
    if (e.key === "Tab") {
      const focusables = dialog.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  const api = { el: dialog, close, resolve: () => {} };
  const done = new Promise((resolve) => { api.resolve = resolve; });
  api.done = done;
  backdrop.addEventListener("mousedown", (e) => { if (e.target === backdrop) close(null); });
  on(dialog, "click", "[data-close]", () => close(null));
  document.addEventListener("keydown", onKey, true);
  root.appendChild(backdrop);
  openModals++;
  onMount?.(dialog, close);
  requestAnimationFrame(() => (dialog.querySelector("[autofocus]") || dialog.querySelector("input, textarea, select, .btn-primary, .btn-danger"))?.focus());
  return api;
}
export const modalOpen = () => openModals > 0;

export function confirmDialog({ title, message, confirmLabel = "Confirm", danger = false }) {
  const m = modal({
    title, description: message, width: 420,
    footer: `<button class="btn btn-ghost" data-close>Cancel</button>
             <button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-ok>${esc(confirmLabel)}</button>`,
    onMount: (d, close) => d.querySelector("[data-ok]").addEventListener("click", () => close(true)),
  });
  return m.done.then(Boolean);
}

// ------------------------------------------------------------------ menus
export function menu(anchor, items) {
  document.querySelectorAll(".menu").forEach((m) => m.remove());
  const node = el(`<div class="menu" role="menu">${items.map((it, i) => it === "-" ? `<div class="divider"></div>` :
    `<button role="menuitem" data-i="${i}" class="${it.danger ? "danger" : ""}">${it.icon ? icon(it.icon) : ""}${esc(it.label)}</button>`).join("")}</div>`);
  document.body.appendChild(node);
  const r = anchor.getBoundingClientRect();
  const w = node.offsetWidth, h = node.offsetHeight;
  node.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  node.style.top = `${r.bottom + h + 6 > window.innerHeight ? r.top - h - 6 : r.bottom + 6}px`;
  const close = () => { node.remove(); document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", key, true); };
  const outside = (e) => { if (!node.contains(e.target)) close(); };
  const key = (e) => { if (e.key === "Escape") { close(); anchor.focus(); } };
  on(node, "click", "button[data-i]", (e, b) => { close(); items[Number(b.dataset.i)].action?.(); });
  setTimeout(() => { document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", key, true); });
  node.querySelector("button")?.focus();
}

// ------------------------------------------------------------------ tooltip
export function initTooltips() {
  const tip = el(`<div class="tooltip" role="tooltip"></div>`);
  document.body.appendChild(tip);
  let current = null;
  const show = (target) => {
    const text = target.getAttribute("data-tip");
    if (!text) return;
    current = target;
    if (target.hasAttribute("data-tip-html")) tip.innerHTML = text; else tip.textContent = text;
    tip.classList.add("show");
    const r = target.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    const left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = () => { current = null; tip.classList.remove("show"); };
  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (t && t !== current) show(t);
    else if (!t && current) hide();
  });
  document.addEventListener("focusin", (e) => { const t = e.target.closest?.("[data-tip]"); if (t) show(t); });
  document.addEventListener("focusout", hide);
  window.addEventListener("scroll", hide, true);
  return { show, hide };
}
