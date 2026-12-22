/* polish layer: behaviour for the picks from the ideas lab.
   Everything here is idempotent and re-runs when the app swaps pages client-side. */
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const seenEls = new WeakSet();
const once = (el) => (seenEls.has(el) ? false : (seenEls.add(el), true));
const dpr = () => window.devicePixelRatio || 1;

/* ---- clouds drift: slow, steady and continuous, each at its own depth, wrapping across the card ---- */
let drift = null;
function setupClouds() {
  const card = document.querySelector(".hero-card");
  if (!card || still) return;
  if (drift && drift.card === card) return;
  drift?.stop();
  // px per second: the far puff moves slower than the nearer bank
  const layers = [
    [".hc-c", 7],
    [".hc-b", 11],
  ]
    .map(([sel, v]) => ({ el: card.querySelector(sel), v, x: 0, shown: null }))
    .filter((l) => l.el);
  if (!layers.length) return;
  let W = 0;
  const measure = () => {
    W = card.clientWidth;
    for (const l of layers) {
      l.left = l.el.offsetLeft;
      l.w = l.el.offsetWidth;
      l.on = l.el.offsetParent !== null && l.w > 0;
    }
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(card);
  let visible = true,
    raf = 0,
    last = 0,
    t = 0;
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  });
  io.observe(card);
  function frame(now) {
    raf = 0;
    if (!visible || !card.isConnected) return;
    // clamp the step so a hidden tab or a long frame never makes a cloud jump
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    t += dt;
    const k = dpr();
    for (const l of layers) {
      if (!l.on) continue;
      // absolute position wraps from just past the right edge back to just before the left edge
      const span = W + l.w;
      const pos = ((((l.left + l.w + l.v * t) % span) + span) % span) - l.w;
      // snap to device pixels so the 1-bit dither stays crisp
      const x = Math.round((pos - l.left) * k) / k;
      if (x !== l.shown) {
        l.el.style.transform = `translate3d(${x}px,0,0)`;
        l.shown = x;
      }
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  drift = {
    card,
    stop() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    },
  };
}

/* ---- stickers you can pick up: drag one out, a dashed slot shows its home, let go and it springs back ---- */
function spring(from, to, cb, { k = 520, c = 26, v = 0 } = {}) {
  let x = from,
    t = performance.now(),
    id;
  const f = (n) => {
    const dt = Math.min(0.032, (n - t) / 1000);
    t = n;
    for (let i = 0; i < 4; i++) {
      const a = -k * (x - to) - c * v;
      v += (a * dt) / 4;
      x += (v * dt) / 4;
    }
    if (Math.abs(x - to) < 0.05 && Math.abs(v) < 0.05) return cb(to);
    cb(x);
    id = requestAnimationFrame(f);
  };
  id = requestAnimationFrame(f);
  return () => cancelAnimationFrame(id);
}
const badge = new WeakMap();
function setupStickers() {
  for (const b of document.querySelectorAll(".portrait-stage .tool-badge")) {
    if (once(b)) b.setAttribute("data-cursor", "drag");
  }
}
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch" || e.button !== 0) return; // phones keep scrolling through the stickers
  const b = e.target.closest?.(".portrait-stage .tool-badge");
  if (!b) return;
  let s = badge.get(b);
  if (!s) badge.set(b, (s = { x: 0, y: 0, stop: [] }));
  s.stop.forEach((f) => f());
  s.stop = [];
  const put = () => (b.style.translate = `${s.x}px ${s.y}px`);
  const ox = e.clientX - s.x,
    oy = e.clientY - s.y;
  let lx = e.clientX,
    ly = e.clientY,
    lt = e.timeStamp,
    vx = 0,
    vy = 0;
  b.setPointerCapture(e.pointerId);
  b.classList.add("held");
  const slot = document.createElement("i");
  slot.className = "sticker-slot";
  slot.setAttribute("aria-hidden", "true");
  slot.style.cssText = `left:${b.offsetLeft}px;top:${b.offsetTop}px;width:${b.offsetWidth}px;height:${b.offsetHeight}px;transform:${getComputedStyle(b).transform}`;
  b.parentNode.append(slot);
  requestAnimationFrame(() => slot.classList.add("on"));
  e.preventDefault();
  const move = (m) => {
    const dt = Math.max(4, m.timeStamp - lt);
    vx = 0.6 * vx + (0.4 * (m.clientX - lx)) / dt * 1000;
    vy = 0.6 * vy + (0.4 * (m.clientY - ly)) / dt * 1000;
    lx = m.clientX;
    ly = m.clientY;
    lt = m.timeStamp;
    s.x = m.clientX - ox;
    s.y = m.clientY - oy;
    const d = Math.hypot(s.x, s.y);
    slot.classList.toggle("near", d < 70);
    if (d < 70) {
      // a little magnetic pull near home
      const p = (1 - d / 70) ** 2;
      b.style.translate = `${s.x * (1 - p)}px ${s.y * (1 - p)}px`;
    } else put();
  };
  const up = () => {
    b.removeEventListener("pointermove", move);
    b.removeEventListener("pointerup", up);
    b.removeEventListener("pointercancel", up);
    b.classList.remove("held");
    slot.classList.remove("on");
    setTimeout(() => slot.remove(), 300);
    if (still) {
      s.x = s.y = 0;
      return put();
    }
    s.stop = [
      spring(s.x, 0, (v) => ((s.x = v), put()), { v: vx }),
      spring(s.y, 0, (v) => ((s.y = v), put()), { v: vy }),
    ];
  };
  b.addEventListener("pointermove", move);
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
});
/* a drag must not count as a click on whatever is under the sticker */
document.addEventListener("dragstart", (e) => {
  if (e.target.closest?.(".portrait-stage .tool-badge")) e.preventDefault();
});

/* ---- photos develop as they come into view, silver to colour like a print in a tray ---- */
let devIO = null;
function setupDevelop() {
  if (still || !("IntersectionObserver" in window)) return;
  devIO ??= new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        devIO.unobserve(e.target);
        e.target.classList.remove("predev");
        e.target.classList.add("dev");
      }
    },
    { threshold: 0.15 },
  );
  let i = 0;
  for (const m of document.querySelectorAll(".ft-photo img, .ft-photo video, .fan-media img")) {
    if (!once(m)) continue;
    const r = m.getBoundingClientRect();
    // anything already on screen when this runs stays as it is
    if (r.bottom > 0 && r.top < innerHeight && r.width) continue;
    m.style.setProperty("--d", (i++ % 6) * 130 + "ms");
    m.classList.add("predev");
    devIO.observe(m);
  }
}

/* ---- run now, and again whenever the app renders a new page ---- */
function run() {
  setupClouds();
  setupStickers();
  setupDevelop();
}
let queued = false;
const schedule = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    run();
  });
};
const start = () => {
  run();
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
};
if (document.readyState === "complete") setTimeout(start, 0);
else addEventListener("load", () => setTimeout(start, 0), { once: true });
