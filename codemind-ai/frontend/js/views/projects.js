import { api } from "../api.js";
import { navigate } from "../router.js";
import { cache } from "../store.js";
import { $, esc, on, plural, scoreColorVar, spotlight, timeAgo } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { tilt } from "../ui/motion.js";
import { confirmDialog, menu, modal, toast, toastError } from "../ui/overlay.js";
import { pageHeader } from "./shell.js";

const COLORS = ["#7C5CFF", "#FF5A4F", "#22C55E", "#F59E0B", "#06B6D4", "#EC4899"];

export async function renderProjects(page, { query }) {
  page.innerHTML = `<div class="page page-enter"></div>`;
  const wrap = $(".page", page);
  wrap.appendChild(pageHeader({ title: "Projects", sub: "Group reviews by codebase to track each one's health over time.", actions: `<button class="btn btn-primary" data-new>${icon("plus")}New project</button>` }));
  const grid = document.createElement("div");
  grid.className = "project-grid";
  grid.innerHTML = '<div class="card skeleton" style="height:210px"></div>'.repeat(3);
  wrap.appendChild(grid);
  spotlight(wrap);

  async function load() {
    try {
      const projects = cache.projects = await api.projects();
      grid.innerHTML = projects.map((p) => card(p)).join("") +
        `<button class="card new-project-card card-link" data-new><div class="col" style="align-items:center">${icon("plus")}<span style="font-weight:560">New project</span></div></button>`;
      grid.classList.add("stagger");
      tilt(grid.querySelectorAll(".project-card"), 4);
    } catch (err) {
      grid.innerHTML = `<div class="card empty">${icon("alert")}<h3>Couldn't load projects</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  function card(p) {
    const color = p.color || COLORS[0];
    return `<article class="card card-glow card-link project-card" style="--pc:${esc(color)}" data-id="${p.id}" tabindex="0">
      <div class="row" style="align-items:flex-start">
        <div class="project-icon">${icon("folder")}</div>
        <div class="grow"><h3 class="truncate">${esc(p.name)}</h3><p class="small muted" style="margin:3px 0 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(p.description || "No description")}</p></div>
        <button class="btn btn-ghost btn-icon btn-xs" data-menu="${p.id}" aria-label="Project actions">${icon("more")}</button>
      </div>
      ${p.repo_url ? `<span class="tiny muted truncate row gap-4">${icon("git", "inline-ico")}${esc(p.repo_url.replace(/^https?:\/\//, ""))}</span>` : ""}
      <div class="project-stats">
        <div><b style="color:${p.last_score == null ? "var(--ink-4)" : scoreColorVar(p.last_score)}">${p.last_score ?? "–"}</b><span>Latest score</span></div>
        <div><b>${p.review_count}</b><span>${p.review_count === 1 ? "Review" : "Reviews"}</span></div>
        <div><b>${p.open_findings}</b><span>Open issues</span></div>
      </div>
      <div class="tiny muted">${p.last_review_at ? `Last reviewed ${timeAgo(p.last_review_at)}` : "Not reviewed yet"}</div>
    </article>`;
  }

  on(wrap, "click", "[data-new]", () => editProject());
  on(grid, "click", ".project-card", (e, c) => { if (!e.target.closest("[data-menu]")) navigate(`/reviews?project=${c.dataset.id}`); });
  on(grid, "keydown", ".project-card", (e, c) => { if (e.key === "Enter" && e.target === c) navigate(`/reviews?project=${c.dataset.id}`); });
  on(grid, "click", "[data-menu]", (e, b) => {
    e.stopPropagation();
    const p = cache.projects.find((x) => x.id === Number(b.dataset.menu));
    menu(b, [
      { label: "Run a review", icon: "play", action: () => navigate(`/studio?project=${p.id}`) },
      { label: "View reviews", icon: "history", action: () => navigate(`/reviews?project=${p.id}`) },
      { label: "Edit", icon: "edit", action: () => editProject(p) },
      "-",
      { label: "Delete", icon: "trash", danger: true, action: () => removeProject(p) },
    ]);
  });

  function editProject(p = null) {
    let color = p?.color || COLORS[(cache.projects?.length || 0) % COLORS.length];
    const m = modal({
      title: p ? "Edit project" : "New project",
      description: p ? "" : "Projects group related reviews so you can track progress.",
      body: `
        <div class="field"><label for="p-name">Name</label><input id="p-name" class="input" maxlength="120" value="${esc(p?.name || "")}" placeholder="Payments API" autofocus></div>
        <div class="field"><label for="p-desc">Description <span class="muted">(optional)</span></label><textarea id="p-desc" class="textarea" maxlength="500" rows="2" placeholder="What does this codebase do?">${esc(p?.description || "")}</textarea></div>
        <div class="field"><label for="p-repo">Repository URL <span class="muted">(optional)</span></label><input id="p-repo" class="input" maxlength="500" value="${esc(p?.repo_url || "")}" placeholder="https://github.com/acme/payments"></div>
        <div class="field"><span class="label">Color</span><div class="swatches">${COLORS.map((c) => `<button type="button" class="swatch ${c === color ? "active" : ""}" style="--c:${c}" data-color="${c}" aria-label="Color ${c}"></button>`).join("")}</div></div>
        <div class="form-error" role="alert">${icon("alert")}<span></span></div>`,
      footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-save>${p ? "Save changes" : "Create project"}</button>`,
      onMount(d, close) {
        on(d, "click", "[data-color]", (e, b) => { color = b.dataset.color; d.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("active", s === b)); });
        const save = async () => {
          const name = $("#p-name", d).value.trim();
          const err = $(".form-error", d);
          if (!name) { $("span", err).textContent = "Give the project a name."; err.classList.add("show"); $("#p-name", d).focus(); return; }
          const btn = $("[data-save]", d);
          btn.classList.add("is-loading");
          const payload = { name, description: $("#p-desc", d).value.trim() || null, repo_url: $("#p-repo", d).value.trim() || null, color };
          try {
            if (p) await api.updateProject(p.id, payload); else await api.createProject(payload);
            close(true);
            toast(p ? "Project updated" : "Project created", { type: "success", duration: 2200 });
            load();
          } catch (ex) { $("span", err).textContent = ex.message; err.classList.add("show"); btn.classList.remove("is-loading"); }
        };
        $("[data-save]", d).addEventListener("click", save);
        $("#p-name", d).addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
      },
    });
    return m.done;
  }

  async function removeProject(p) {
    const ok = await confirmDialog({ title: `Delete “${p.name}”?`, message: `This permanently deletes the project and its ${plural(p.review_count, "review")}.`, confirmLabel: "Delete project", danger: true });
    if (!ok) return;
    try { await api.deleteProject(p.id); toast("Project deleted", { type: "success", duration: 2200 }); load(); }
    catch (err) { toastError(err); }
  }

  await load();
  if (query.new) { history.replaceState(null, "", "#/projects"); editProject(); }
}
