// Phone-first fullscreen plumbing.
//
// The Fullscreen API only works from a user gesture, so "auto fullscreen on
// landscape" means: arm on boot, then enter on the first real touch (DEPLOY /
// arena / joystick / FIRE). Nothing here touches desktop layouts.

const LANDSCAPE_MAX_H = 560; // phones & small tablets; leaves tall tablets/laptops alone

let dismissed = false;
let queued = false;

const coarse = () => window.matchMedia('(pointer: coarse)').matches;

/** Landscape phone (or small tablet) — the only place we take the screen over. */
export function isLandscapePhone(): boolean {
  return coarse() && window.innerWidth > window.innerHeight && window.innerHeight <= LANDSCAPE_MAX_H;
}

export function isPortraitPhone(): boolean {
  return coarse() && window.innerHeight > window.innerWidth;
}

export const isFullscreen = () => !!document.fullscreenElement;

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

export function canFullscreen(): boolean {
  const el = document.documentElement as FsElement;
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

/** Must be called synchronously from a user gesture to satisfy the API. */
export async function enterFullscreen(): Promise<boolean> {
  if (isFullscreen()) return true;
  if (!canFullscreen()) return false;
  const el = document.documentElement as FsElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else await el.webkitRequestFullscreen?.();
  } catch {
    return false;
  }
  // Only allowed while fullscreen, and not on iOS at all.
  try {
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch { /* unsupported: the device simply stays as it is */ }
  return true;
}

/**
 * Enter fullscreen if we are on a landscape phone and the player has not
 * bailed out of it this series. Safe to call from any gesture handler.
 */
export function autoFullscreen(layout: () => void): void {
  if (queued || dismissed || isFullscreen()) return;
  if (!isLandscapePhone()) return;
  queued = true;
  void enterFullscreen().then((ok) => {
    queued = false;
    if (!ok) return;
    // The viewport changes after the transition, so measure once now and once after.
    requestAnimationFrame(layout);
    window.setTimeout(layout, 260);
  });
}

/** Leaving the series re-arms auto fullscreen. */
export function rearmFullscreen(): void {
  dismissed = false;
}

export function watchFullscreen(layout: () => void): void {
  document.addEventListener('fullscreenchange', () => {
    const on = isFullscreen();
    // The player pressed back / ESC / the system gesture: respect it until the next series.
    if (!on) dismissed = true;
    document.documentElement.classList.toggle('is-fs', on);
    requestAnimationFrame(layout);
    window.setTimeout(layout, 260);
  });
  // iOS Safari moves its toolbars without firing resize on the window.
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(layout));
}
