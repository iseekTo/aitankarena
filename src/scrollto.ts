// In-page anchors ("How to play ↓") glide to their section instead of snapping.
// A plain `scroll-behavior: smooth` in CSS is browser-timed and feels rushed over
// a full screen, so this runs its own short easing and lets the user grab the
// page back at any moment.

let frame = 0;

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function animateTo(targetY: number, duration: number) {
  cancelAnimationFrame(frame);
  const startY = window.scrollY;
  const dist = targetY - startY;
  if (Math.abs(dist) < 4) { window.scrollTo(0, targetY); return; }
  const t0 = performance.now();
  const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / duration);
    window.scrollTo(0, Math.round(startY + dist * easeInOut(p)));
    if (p < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

/** Slow, distance-aware glide to a section. */
export function scrollToSection(el: HTMLElement) {
  const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 10);
  if (reduceMotion()) { window.scrollTo(0, top); return; }
  const dist = Math.abs(top - window.scrollY);
  animateTo(top, Math.min(1600, 700 + dist * 0.4));
}

export function initSmoothAnchors() {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null;
    if (!a) return;
    const id = decodeURIComponent(a.getAttribute('href')!.slice(1));
    const el = id ? document.getElementById(id) : null;
    if (!el) return; // let the browser handle anything we don't own
    e.preventDefault();
    scrollToSection(el);
    history.replaceState(null, '', `#${id}`);
  });
  // Any real input should take control back immediately.
  for (const ev of ['wheel', 'touchstart', 'keydown'] as const) {
    window.addEventListener(ev, () => cancelAnimationFrame(frame), { passive: true });
  }
}
