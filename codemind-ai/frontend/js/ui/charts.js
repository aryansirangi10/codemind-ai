/* Hand-built SVG charts: single-series trend line with crosshair, and labelled severity bars. */
import { el, esc, fmtDate } from "./dom.js";

/**
 * Score trend (0-100) over reviews. Single series, so the card title names it and no legend is drawn.
 * points: [{score, grade, title, created_at}]
 */
export function trendChart(points, { height = 220 } = {}) {
  const W = 640, H = height, padL = 34, padR = 12, padT = 12, padB = 26;
  const iw = W - padL - padR, ih = H - padT - padB;
  const n = points.length;
  const x = (i) => padL + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => padT + ih - (v / 100) * ih;
  const coords = points.map((p, i) => [x(i), y(p.score)]);
  const path = coords.map(([cx, cy], i) => `${i ? "L" : "M"}${cx.toFixed(1)},${cy.toFixed(1)}`).join("");
  const area = n > 1 ? `${path}L${coords[n - 1][0].toFixed(1)},${padT + ih}L${coords[0][0].toFixed(1)},${padT + ih}Z` : "";
  const grid = [0, 25, 50, 75, 100].map((v) => `
    <line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/>
    <text class="axis-label" x="${padL - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  const ticks = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i)
    .map((i) => `<text class="axis-label" x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${esc(fmtDate(points[i].created_at, { month: "short", day: "numeric" }))}</text>`).join("") : "";
  const last = coords[n - 1];
  const length = Math.ceil(coords.reduce((sum, [cx, cy], i) => (i ? sum + Math.hypot(cx - coords[i - 1][0], cy - coords[i - 1][1]) : 0), 0)) + 2;

  const node = el(`
    <div class="chart">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Health score trend across ${n} reviews, latest ${points[n - 1].score}">
        <defs><linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--viz-1)" stop-opacity="0.28"/><stop offset="1" stop-color="var(--viz-1)" stop-opacity="0"/>
        </linearGradient></defs>
        ${grid}${ticks}
        ${area ? `<path class="series-area fade-area" d="${area}"/>` : ""}
        <path class="series-line draw" d="${path}" style="--len:${length}"/>
        <circle class="series-dot" cx="${last[0]}" cy="${last[1]}" r="4.5"/>
        <text class="axis-label" x="${Math.min(last[0], W - padR)}" y="${last[1] - 12}" text-anchor="end" style="fill:var(--ink);font-weight:600">${points[n - 1].score}</text>
        <g class="hover" style="opacity:0">
          <line class="crosshair" y1="${padT}" y2="${padT + ih}"/>
          <circle class="focus-dot" r="5"/>
        </g>
        <rect class="hit" x="${padL}" y="0" width="${iw}" height="${H}" fill="transparent" tabindex="0" aria-label="Explore data points"/>
      </svg>
      <div class="tooltip chart-tip"></div>
    </div>`);

  const svg = node.querySelector("svg");
  const hover = node.querySelector(".hover");
  const cross = node.querySelector(".crosshair");
  const dot = node.querySelector(".focus-dot");
  const tip = node.querySelector(".chart-tip");
  tip.style.position = "absolute";
  let active = n - 1;

  function show(i) {
    active = Math.max(0, Math.min(n - 1, i));
    const [cx, cy] = coords[active];
    const p = points[active];
    hover.style.opacity = "1";
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
    dot.setAttribute("cx", cx); dot.setAttribute("cy", cy);
    tip.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = `${p.score} · grade ${p.grade}`;
    const title = document.createElement("div");
    title.textContent = p.title;
    const date = document.createElement("div");
    date.className = "tt-muted";
    date.textContent = fmtDate(p.created_at);
    tip.append(strong, title, date);
    tip.classList.add("show");
    const scale = svg.getBoundingClientRect().width / W;
    const left = cx * scale, top = cy * scale;
    tip.style.left = `${Math.max(0, Math.min(svg.clientWidth - tip.offsetWidth, left - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(0, top - tip.offsetHeight - 14)}px`;
  }
  function hide() { hover.style.opacity = "0"; tip.classList.remove("show"); }
  const hit = node.querySelector(".hit");
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    coords.forEach(([cx], i) => { if (Math.abs(cx - px) < Math.abs(coords[best][0] - px)) best = i; });
    show(best);
  });
  hit.addEventListener("pointerleave", hide);
  hit.addEventListener("focus", () => show(active));
  hit.addEventListener("blur", hide);
  hit.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); show(active - 1); }
    if (e.key === "ArrowRight") { e.preventDefault(); show(active + 1); }
  });
  hit.addEventListener("click", () => { if (points[active]?.id) location.hash = `#/reviews/${points[active].id}`; });
  hit.style.cursor = "pointer";

  // Accessible table view of the same data.
  const table = el(`<details class="chart-table"><summary>View as table</summary>
    <div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Review</th><th>Score</th><th>Grade</th></tr></thead><tbody></tbody></table></div></details>`);
  const tbody = table.querySelector("tbody");
  points.slice().reverse().forEach((p) => {
    const tr = document.createElement("tr");
    [fmtDate(p.created_at), p.title, String(p.score), p.grade].forEach((v) => { const td = document.createElement("td"); td.textContent = v; tr.appendChild(td); });
    tbody.appendChild(tr);
  });
  node.appendChild(table);
  return node;
}

/** Labelled horizontal bars. items: [{label, value, color, tip}] */
export function hbars(items) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const node = el(`<div class="hbars">${items.map((it) => `
    <div class="hbar" tabindex="0" data-tip="${esc(it.tip || `${it.label}: ${it.value}`)}" style="--c:${it.color}">
      <span class="hbar-label"><span class="dot" style="--c:${it.color}"></span>${esc(it.label)}</span>
      <div class="hbar-track"><div class="hbar-fill" data-w="${it.value ? Math.max(3, (it.value / max) * 100) : 0}"></div></div>
      <span class="hbar-val">${it.value}</span>
    </div>`).join("")}</div>`);
  requestAnimationFrame(() => requestAnimationFrame(() => node.querySelectorAll(".hbar-fill").forEach((f) => { f.style.width = `${f.dataset.w}%`; })));
  return node;
}
