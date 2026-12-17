import type { ModelDef } from './config';

const svg = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  soundOn: svg('<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>'),
  soundOff: svg('<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  pause: svg('<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>'),
  play: svg('<path d="M7 5l12 7-12 7z" fill="currentColor" stroke="none"/>'),
  gear: svg('<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M10.3 2h3.4l.5 2.6a7.6 7.6 0 0 1 1.9 1.1l2.5-.9 1.7 2.9-2 1.7a7.7 7.7 0 0 1 0 2.2l2 1.7-1.7 2.9-2.5-.9a7.6 7.6 0 0 1-1.9 1.1l-.5 2.6h-3.4l-.5-2.6a7.6 7.6 0 0 1-1.9-1.1l-2.5.9-1.7-2.9 2-1.7a7.7 7.7 0 0 1 0-2.2l-2-1.7 1.7-2.9 2.5.9a7.6 7.6 0 0 1 1.9-1.1zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z"/>'),
  download: svg('<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v13h1"/>'),
  share: svg('<circle cx="18" cy="5" r="3" fill="currentColor" stroke="none"/><circle cx="6" cy="12" r="3" fill="currentColor" stroke="none"/><circle cx="18" cy="19" r="3" fill="currentColor" stroke="none"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>'),
  trophy: svg('<path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="currentColor" stroke="none"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  eye: svg('<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
  skip: svg('<path d="M5 5l9 7-9 7z" fill="currentColor" stroke="none"/><rect x="16" y="5" width="3" height="14" rx="1" fill="currentColor" stroke="none"/>'),
  crown: svg('<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor" stroke="none"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  arrow: svg('<path d="M12 5v14M5 12l7-7 7 7"/>'),
};

/** Top-down tank badge (facing up) used across the HUD. */
export function tankIcon(m: Pick<ModelDef, 'color' | 'dark' | 'light'>, size = 28, grey = false): string {
  const c = grey ? '#8A90A0' : m.color, d = grey ? '#585E6E' : m.dark, l = grey ? '#B4B9C6' : m.light;
  return `<svg class="tank-ico" viewBox="0 0 26 30" width="${size}" height="${(size * 30) / 26}" aria-hidden="true">
    <rect x="1.5" y="7" width="6" height="21" rx="2" fill="#1D2230"/><rect x="18.5" y="7" width="6" height="21" rx="2" fill="#1D2230"/>
    <g stroke="#40485C" stroke-width="1"><path d="M2.5 10h4M2.5 14h4M2.5 18h4M2.5 22h4M2.5 26h4M19.5 10h4M19.5 14h4M19.5 18h4M19.5 22h4M19.5 26h4"/></g>
    <rect x="5" y="9" width="16" height="18" rx="3" fill="${c}" stroke="${d}" stroke-width="1.6"/>
    <rect x="11" y="1" width="4" height="14" rx="1" fill="${d}"/>
    <circle cx="13" cy="17.5" r="5.2" fill="${c}" stroke="${d}" stroke-width="1.6"/>
    <circle cx="11.6" cy="16" r="1.5" fill="${l}"/>
  </svg>`;
}
