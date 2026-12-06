import { api } from "../api.js";
import { navigate } from "../router.js";
import { session } from "../store.js";
import { $, esc } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/overlay.js";
import { scoreRing } from "../ui/results.js";
import { brandMark } from "./landing.js";

const DEMO = { email: "dev@codemind.ai", password: "password123" };

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return pw ? Math.max(1, s) : 0;
}

export function renderAuth(root, { mode, query }) {
  const isLogin = mode === "login";
  root.innerHTML = `
    <div class="auth">
      <div class="auth-form-side">
        <a href="#/" class="brand-link">${brandMark()}<span>CodeMind<span class="muted"> AI</span></span></a>
        <div class="auth-card page-enter">
          <h1>${isLogin ? "Welcome back" : "Create your account"}</h1>
          <p class="muted">${isLogin ? "Sign in to see your reviews, trends and projects." : "Free and local. Your code never leaves your server."}</p>
          <form novalidate>
            <div class="form-error" role="alert">${icon("alert")}<span></span></div>
            ${isLogin ? "" : `<div class="field"><label for="f-name">Name</label>
              <div class="input-icon">${icon("user")}<input id="f-name" class="input" name="full_name" autocomplete="name" placeholder="Ada Lovelace" maxlength="120"></div></div>`}
            <div class="field"><label for="f-email">Email</label>
              <div class="input-icon">${icon("mail")}<input id="f-email" class="input" name="email" type="email" autocomplete="email" placeholder="you@company.com" required autofocus></div></div>
            <div class="field"><label for="f-pw">Password</label>
              <div class="input-icon">${icon("lock")}<input id="f-pw" class="input" name="password" type="password" autocomplete="${isLogin ? "current-password" : "new-password"}" placeholder="${isLogin ? "Your password" : "At least 8 characters"}" required minlength="${isLogin ? 1 : 8}">
                <span class="input-suffix"><button type="button" class="btn btn-ghost btn-icon btn-xs" data-toggle-pw aria-label="Show password" data-tip="Show password">${icon("eye")}</button></span></div>
              ${isLogin ? "" : `<div class="strength" data-level="0" aria-hidden="true"><i></i><i></i><i></i><i></i></div><span class="hint" data-strength-text>Use 12+ characters with a mix of letters, numbers and symbols.</span>`}
            </div>
            <button class="btn btn-primary" type="submit">${isLogin ? "Sign in" : "Create account"} ${icon("arrowRight")}</button>
            ${isLogin ? `<div class="or">or</div><button type="button" class="btn" data-demo>${icon("sparkles")} Continue with the demo account</button>` : ""}
          </form>
          <p class="auth-alt">${isLogin ? `New here? <a href="#/register${query.next ? `?next=${encodeURIComponent(query.next)}` : ""}">Create an account</a>` : `Already have an account? <a href="#/login">Sign in</a>`}</p>
        </div>
        <p class="tiny muted">Accounts and reviews are stored in your own local database.</p>
      </div>
      <aside class="auth-art" aria-hidden="true">
        <div class="auth-preview card"><div class="ring-host"></div>
          <div><div class="upper muted">Example review</div><div style="font-weight:650;font-size:16px;margin-top:2px">auth/login.py</div>
          <div class="row-wrap mt-8"><span class="badge sev sev-critical">0 critical</span><span class="badge sev sev-low">1 low</span></div></div></div>
        <h2>Every finding comes with the <span class="grad-text">why</span> and the <span class="grad-text">fix</span>.</h2>
        <div class="ticks">
          ${["38 rules mapped to CWE and OWASP Top 10", "Parameterized-query fixes generated from the AST", "Score history per project, with triage", "Optional AI reviewer with OpenAI, OpenRouter or Gemini"]
            .map((t, i) => `<div class="tick" style="--i:${i}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>${esc(t)}</div>`).join("")}
        </div>
      </aside>
    </div>`;

  $(".ring-host", root)?.appendChild(scoreRing(96, { size: 92, stroke: 8, label: "health" }));

  const form = $("form", root);
  const err = $(".form-error", root);
  const pw = $("#f-pw", root);
  const submit = $('button[type="submit"]', root);
  const showError = (msg) => { $("span", err).textContent = msg; err.classList.add("show"); };

  $("[data-toggle-pw]", root).addEventListener("click", (e) => {
    const b = e.currentTarget;
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    b.innerHTML = icon(show ? "eyeOff" : "eye");
    b.setAttribute("aria-label", show ? "Hide password" : "Show password");
    b.dataset.tip = show ? "Hide password" : "Show password";
  });
  if (!isLogin) {
    const meter = $(".strength", root);
    const text = $("[data-strength-text]", root);
    pw.addEventListener("input", () => {
      const level = strength(pw.value);
      meter.dataset.level = String(level);
      text.textContent = pw.value.length < 8 ? "At least 8 characters." : ["", "Weak", "Okay", "Good", "Strong"][level] + " password.";
    });
  }

  async function signIn(email, password) {
    const res = await api.login(email, password);
    session.set(res.access_token, res.user);
    toast(`Welcome${res.user.full_name ? `, ${res.user.full_name.split(" ")[0]}` : ""}`, { type: "success", duration: 2500 });
    navigate(query.next && query.next.startsWith("/") ? query.next : "/app", { replace: true });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.classList.remove("show");
    const data = Object.fromEntries(new FormData(form));
    if (!data.email || !/^\S+@\S+\.\S+$/.test(data.email)) return showError("Enter a valid email address.");
    if (!data.password) return showError("Enter your password.");
    if (!isLogin && data.password.length < 8) return showError("Password must be at least 8 characters.");
    submit.classList.add("is-loading");
    try {
      if (isLogin) await signIn(data.email, data.password);
      else {
        const res = await api.register({ email: data.email, password: data.password, full_name: data.full_name || null });
        session.set(res.access_token, res.user);
        toast("Account created", { body: "Run your first review in the Studio.", type: "success" });
        navigate("/studio", { replace: true });
      }
    } catch (ex) {
      showError(ex.message);
      submit.classList.remove("is-loading");
    }
  });

  const demoBtn = $("[data-demo]", root);
  demoBtn?.addEventListener("click", async () => {
    demoBtn.classList.add("is-loading");
    try { await signIn(DEMO.email, DEMO.password); }
    catch (ex) { showError(ex.status === 401 ? "The demo account is disabled on this server (SEED_DEMO_DATA=false)." : ex.message); demoBtn.classList.remove("is-loading"); }
  });
  if (isLogin && query.demo) demoBtn?.click();
}
