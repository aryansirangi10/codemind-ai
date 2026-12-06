/* Motion helpers. All of them degrade to the final state when reduced motion is on. */
import { prefersReducedMotion } from "./dom.js";

let revealObserver;
/** Fade elements with [data-reveal] in as they scroll into view. */
export function reveal(root = document) {
  const nodes = root.querySelectorAll("[data-reveal]:not(.in)");
  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    nodes.forEach((n) => n.classList.add("in"));
    return;
  }
  revealObserver ||= new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        revealObserver.unobserve(entry.target);
        entry.target.dispatchEvent(new CustomEvent("revealed"));
      }
    });
  }, { threshold: 0.14, rootMargin: "0px 0px -6% 0px" });
  nodes.forEach((n) => revealObserver.observe(n));
}

/** Animate a number from its current text (or `from`) to `to`. */
export function countUp(node, to, { duration = 1200, from = 0, decimals = 0, suffix = "" } = {}) {
  if (!node) return;
  const format = (v) => `${Number(v).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
  if (prefersReducedMotion() || to === null || to === undefined || Number.isNaN(Number(to))) {
    node.textContent = to === null || to === undefined ? "–" : format(to);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 4);
    node.textContent = format(from + (to - from) * eased);
    if (t < 1 && node.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Buttons drift slightly toward the cursor. */
export function magnetic(nodes, strength = 0.28) {
  if (prefersReducedMotion() || matchMedia("(pointer: coarse)").matches) return;
  nodes.forEach((node) => {
    node.style.transition = "transform 350ms cubic-bezier(.16,1,.3,1)";
    node.addEventListener("pointermove", (e) => {
      const r = node.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) * strength;
      const y = (e.clientY - r.top - r.height / 2) * strength;
      node.style.transform = `translate(${x}px, ${y}px)`;
    });
    node.addEventListener("pointerleave", () => { node.style.transform = ""; });
  });
}

/** Subtle 3D tilt that follows the pointer. */
export function tilt(nodes, max = 7) {
  if (prefersReducedMotion() || matchMedia("(pointer: coarse)").matches) return;
  nodes.forEach((node) => {
    node.style.transformStyle = "preserve-3d";
    node.addEventListener("pointermove", (e) => {
      const r = node.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      node.style.transform = `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg) translateY(-2px)`;
    });
    node.addEventListener("pointerleave", () => { node.style.transform = ""; });
  });
}

/** Cycle through phrases with a type/erase effect. Returns a stop function. */
export function typewriter(node, phrases, { typeMs = 55, eraseMs = 28, hold = 1700 } = {}) {
  if (!node) return () => {};
  if (prefersReducedMotion()) { node.textContent = phrases[0]; return () => {}; }
  let i = 0, len = 0, erasing = false, stopped = false, timer;
  const tick = () => {
    if (stopped || !node.isConnected) return;
    const phrase = phrases[i % phrases.length];
    if (!erasing) {
      len++;
      node.textContent = phrase.slice(0, len);
      if (len >= phrase.length) { erasing = true; timer = setTimeout(tick, hold); return; }
      timer = setTimeout(tick, typeMs + Math.random() * 40);
    } else {
      len--;
      node.textContent = phrase.slice(0, len);
      if (len <= 0) { erasing = false; i++; timer = setTimeout(tick, 260); return; }
      timer = setTimeout(tick, eraseMs);
    }
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}

/** Split a heading into words that animate in one after another. */
export function splitWords(node) {
  if (!node || prefersReducedMotion()) return;
  let i = 0;
  const walk = (parent) => {
    Array.from(parent.childNodes).forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          const span = document.createElement("span");
          span.className = "split-word";
          span.style.setProperty("--i", i++);
          span.textContent = part;
          frag.appendChild(span);
        });
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== "BR") {
        if (child.classList.contains("grad-text") || child.dataset.word !== undefined) {
          child.classList.add("split-word");
          child.style.setProperty("--i", i++);
        } else walk(child);
      }
    });
  };
  walk(node);
}

/** Scramble text into place, character by character. */
export function scramble(node, finalText, { duration = 900 } = {}) {
  if (!node) return;
  if (prefersReducedMotion()) { node.textContent = finalText; return; }
  const chars = "!<>-_\\/[]{}=+*^?#01";
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const settled = Math.floor(finalText.length * t);
    let out = finalText.slice(0, settled);
    for (let i = settled; i < finalText.length; i++) out += finalText[i] === " " ? " " : chars[Math.floor(Math.random() * chars.length)];
    node.textContent = out;
    if (t < 1 && node.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Celebratory particle burst from an element (skipped under reduced motion). */
export function confetti(origin, { count = 70 } = {}) {
  if (prefersReducedMotion() || !origin) return;
  const r = origin.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const colors = ["#ff5a4f", "#7c5cff", "#22d3ee", "#22c55e", "#fab219", "#ec4899"];
  const layer = document.createElement("div");
  layer.className = "confetti-layer";
  document.body.appendChild(layer);
  for (let i = 0; i < count; i++) {
    const p = document.createElement("i");
    const angle = Math.random() * Math.PI * 2;
    const speed = 160 + Math.random() * 260;
    p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]};` +
      `--dx:${Math.cos(angle) * speed}px;--dy:${Math.sin(angle) * speed - 120}px;--rot:${Math.random() * 720 - 360}deg;` +
      `animation-delay:${Math.random() * 80}ms;width:${5 + Math.random() * 5}px;height:${8 + Math.random() * 6}px`;
    layer.appendChild(p);
  }
  setTimeout(() => layer.remove(), 1700);
}
