/* Session + preferences (per-browser) and a tiny event emitter for cross-view updates. */

function read(key, fallback = null) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
function write(key, value) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage blocked: session lives in memory only */ }
}

const listeners = new Map();
export const bus = {
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  },
  emit(event, payload) { listeners.get(event)?.forEach((fn) => fn(payload)); },
};

export const session = {
  token: read("cm_token"),
  user: read("cm_user"),
  get loggedIn() { return Boolean(this.token); },
  set(token, user) {
    this.token = token;
    this.user = user;
    write("cm_token", token);
    write("cm_user", user);
    bus.emit("session", user);
  },
  updateUser(user) {
    this.user = user;
    write("cm_user", user);
    bus.emit("session", user);
  },
  clear() {
    this.token = null;
    this.user = null;
    write("cm_token", null);
    write("cm_user", null);
    bus.emit("session", null);
  },
};

export const prefs = {
  get theme() { try { return localStorage.getItem("cm_theme") || "system"; } catch { return "system"; } },
  set theme(value) {
    try { value === "system" ? localStorage.removeItem("cm_theme") : localStorage.setItem("cm_theme", value); } catch { /* ignore */ }
    if (value === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", value);
    bus.emit("theme", value);
  },
  get motion() { try { return localStorage.getItem("cm_motion") || "system"; } catch { return "system"; } },
  set motion(value) {
    try { value === "system" ? localStorage.removeItem("cm_motion") : localStorage.setItem("cm_motion", value); } catch { /* ignore */ }
    if (value === "system") document.documentElement.removeAttribute("data-motion");
    else document.documentElement.setAttribute("data-motion", value);
  },
  get lastProject() { return read("cm_last_project"); },
  set lastProject(id) { write("cm_last_project", id); },
  get studioDraft() { return read("cm_studio_draft"); },
  set studioDraft(v) { write("cm_studio_draft", v); },
  get studioCompare() { return read("cm_studio_compare"); },
  set studioCompare(v) { write("cm_studio_compare", v); },
  get useAI() { return read("cm_use_ai", true); },
  set useAI(v) { write("cm_use_ai", v); },
};

export function effectiveTheme() {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr) return attr;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

/** Cached server info (health, rules) so views don't refetch on every navigation. */
export const cache = { health: null, rules: null, projects: null };
