/* Hash router with params, query strings, auth guards and teardown hooks. */
import { session } from "./store.js";

const routes = [];
let current = null;
let renderer = null;

export function route(pattern, options) {
  const keys = [];
  const regex = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push({ pattern, regex, keys, ...options });
}

export function parseHash() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs = ""] = raw.split("?");
  return { path: path || "/", query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function navigate(to, { replace = false } = {}) {
  const hash = to.startsWith("#") ? to : `#${to}`;
  if (location.hash === hash) { resolve(); return; }
  if (replace) history.replaceState(null, "", hash);
  else location.hash = hash;
  if (replace) resolve();
}

export function currentRoute() { return current; }

async function resolve() {
  const { path, query } = parseHash();
  let match = null;
  for (const r of routes) {
    const m = path.match(r.regex);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      match = { ...r, params, query, path };
      break;
    }
  }
  if (!match) { navigate("/", { replace: true }); return; }
  if (match.auth && !session.loggedIn) {
    navigate(`/login?next=${encodeURIComponent(path)}`, { replace: true });
    return;
  }
  if (match.guestOnly && session.loggedIn) {
    navigate(query.next || "/app", { replace: true });
    return;
  }
  const prev = current;
  current = match;
  await renderer(match, prev);
}

export function startRouter(render) {
  renderer = render;
  window.addEventListener("hashchange", resolve);
  resolve();
}
