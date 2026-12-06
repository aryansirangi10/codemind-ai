/* API client: same-origin by default, with timeouts, JSON errors and session expiry handling. */
import { session } from "./store.js";

function resolveBase() {
  try {
    const override = localStorage.getItem("cm_api");
    if (override) return override.replace(/\/$/, "");
  } catch { /* storage blocked */ }
  if (window.CODEMIND_API) return window.CODEMIND_API;
  // When the frontend is served separately (e.g. python -m http.server 3000), talk to the default backend port.
  if (location.port === "3000") return `${location.protocol}//${location.hostname}:8123/api/v1`;
  return "/api/v1";
}

export const API_BASE = resolveBase();

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function request(path, { method = "GET", body, form, timeout = 20000, raw = false, auth = true, signal } = {}) {
  const headers = {};
  if (auth && session.token) headers.Authorization = `Bearer ${session.token}`;
  let payload;
  if (form) {
    payload = new URLSearchParams(form);
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), timeout);
  if (signal) signal.addEventListener("abort", () => ctrl.abort(signal.reason), { once: true });

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body: payload, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    if (signal?.aborted) throw err;
    if (ctrl.signal.aborted) throw new ApiError(`The server took longer than ${Math.round(timeout / 1000)}s to respond.`, 0);
    throw new ApiError("Can't reach the CodeMind server. Is the backend running?", 0);
  }
  clearTimeout(timer);

  if (res.status === 401 && auth && session.token) {
    onUnauthorized();
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  if (raw) {
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
    return res;
  }
  if (res.status === 204) return null;

  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { detail: text }; }
  if (!res.ok) {
    const detail = data && (typeof data.detail === "string" ? data.detail : Array.isArray(data.detail) ? data.detail[0]?.msg : null);
    throw new ApiError(detail || `Request failed (${res.status})`, res.status, data);
  }
  return data;
}

export const api = {
  health: () => request("/health", { auth: false, timeout: 6000 }),
  rules: () => request("/rules", { auth: false }),
  analyze: (code, file_name) => request("/analyze", { method: "POST", body: { code, file_name }, auth: false }),
  /** Apply specific fixes ([{id, edits}]) or, with fixes omitted, every safe fix. */
  fix: (code, file_name, fixes) => request("/fix", { method: "POST", body: { code, file_name, ...(fixes ? { fixes } : {}) }, auth: false }),
  importGithub: (url, path) => request("/import/github", { method: "POST", body: { url, path: path || null }, timeout: 60000 }),

  login: (email, password) => request("/auth/login", { method: "POST", form: { username: email, password }, auth: false }),
  register: (data) => request("/auth/register", { method: "POST", body: data, auth: false }),
  me: () => request("/auth/me"),
  updateMe: (data) => request("/auth/me", { method: "PATCH", body: data }),

  projects: () => request("/projects"),
  createProject: (data) => request("/projects", { method: "POST", body: data }),
  updateProject: (id, data) => request(`/projects/${id}`, { method: "PATCH", body: data }),
  deleteProject: (id) => request(`/projects/${id}`, { method: "DELETE" }),

  reviews: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    return request(`/reviews${q.toString() ? `?${q}` : ""}`);
  },
  review: (id) => request(`/reviews/${id}`),
  createReview: (data) => request("/reviews", { method: "POST", body: data, timeout: 120000 }),
  deleteReview: (id) => request(`/reviews/${id}`, { method: "DELETE" }),
  updateFinding: (reviewId, findingId, status) => request(`/reviews/${reviewId}/findings/${findingId}`, { method: "PATCH", body: { status } }),
  report: (id, kind) => request(`/reviews/${id}/report.${kind}`, { raw: true }),

  overview: (projectId) => request(`/insights/overview${projectId ? `?project_id=${projectId}` : ""}`),

  messages: (projectId) => request(`/assistant/messages${projectId ? `?project_id=${projectId}` : ""}`),
  sendMessage: (data) => request("/assistant/messages", { method: "POST", body: data, timeout: 90000 }),
  clearMessages: (projectId) => request(`/assistant/messages${projectId ? `?project_id=${projectId}` : ""}`, { method: "DELETE" }),
};
