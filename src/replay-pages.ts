import { t, locale } from './i18n';
import { dismissPopup } from './popup';
import { trackEvent } from './events';
import { replayKeys, category, clock, library, title, matchup, readVictory, removeClip, type Replay } from './replay';
import { player, watch } from './replay-ui';
import { ReplayScene } from './replay-render';

async function load(root: HTMLElement, id?: string) {
  try {
    const response = await fetch(id ? '/api/replays?id=' + encodeURIComponent(id) : '/ricochet.json');
    if (!response.ok) throw Error();
    player(root, await response.json(), !id, id ? new URL('./replays?id=',location.href).href + encodeURIComponent(id) : '');
  } catch {
    root.textContent = id
      ? t('This link is invalid, expired or unavailable.')
      : t('The demo could not load. Reload to try again.');
  }
}

let dismissRemoval: (() => void) | undefined;

function confirmRemoval(trigger: HTMLButtonElement, onRemove: () => void) {
  if (trigger.getAttribute('aria-expanded') === 'true') {
    dismissRemoval?.();
    return;
  }
  dismissRemoval?.();
  const bubble = document.createElement('div');
  bubble.className = 'clip-confirm';
  bubble.setAttribute('role', 'dialog');
  bubble.setAttribute('aria-label', t('Remove this clip?'));
  bubble.innerHTML = `<b>${t('Remove this clip?')}</b>
    <div>${t('Shared links will still work.')}</div>
    <div class="clip-confirm-actions"><button>${t('Cancel')}</button><button>${t('Remove')}</button></div>`;
  trigger.after(bubble);
  trigger.setAttribute('aria-expanded', 'true');
  const [cancel, confirm] = bubble.querySelectorAll('button');
  const listeners = new AbortController();
  const { signal } = listeners;
  function place() {
    const bounds = trigger.getBoundingClientRect();
    // Align the left edges when possible. Keep the arrow over Remove when the panel shifts.
    const maxLeft = document.documentElement.clientWidth - bubble.offsetWidth - 8;
    const left = Math.max(8, Math.min(bounds.left, maxLeft));
    const below = bounds.top < bubble.offsetHeight + 20;
    bubble.classList.toggle('below', below);
    bubble.style.left = trigger.offsetLeft + left - bounds.left + 'px';
    bubble.style.top = trigger.offsetTop + (below ? trigger.offsetHeight + 12 : -bubble.offsetHeight - 12) + 'px';
    bubble.style.setProperty('--arrow', bounds.left + bounds.width / 2 - left + 'px');
  }
  place();
  window.addEventListener('resize', place, { signal });
  window.addEventListener('scroll', place, { signal, passive: true });
  async function close(remove = false) {
    if (signal.aborted) return;
    listeners.abort();
    dismissRemoval = undefined;
    trigger.setAttribute('aria-expanded', 'false');
    if (bubble.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    await dismissPopup(bubble);
    if (remove) onRemove();
  }
  dismissRemoval = () => void close();
  cancel.onclick = () => void close();
  confirm.onclick = () => void close(true);
  function outside(event: Event) {
    if (event.target !== trigger && !bubble.contains(event.target as Node)) void close();
  }
  document.addEventListener('pointerdown', outside, { signal });
  document.addEventListener('focusin', outside, { signal });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') void close();
    },
    { signal },
  );
  cancel.focus({ preventScroll: true });
}

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.clip-tabs button'));
const empty = {
  all: t('No clips yet.'),
  wins: t('Win a round to save the whole battle here.'),
  kills: t('Your kills will appear here.'),
  deaths: t('Kill cam saves the last shot when you lose a final duel.'),
};
function collection(root: HTMLElement) {
  const selected = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')!.id as keyof typeof empty;
  const counts = { all: 0, wins: 0, kills: 0, deaths: 0 };
  root.setAttribute('aria-labelledby', selected);
  dismissRemoval?.();
  const dates = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  });
  root.replaceChildren();
  try {
    for (const key of library()) {
      let clip: Replay;
      try {
        clip = JSON.parse(localStorage.getItem(key)!);
        if (![1, 2].includes(clip?.v) || !clip.frames?.length) continue;
        const group = category(clip);
        counts.all++;
        counts[group]++;
        if (selected !== 'all' && selected !== group) continue;
      } catch {
        continue;
      }
      const card = document.createElement('article');
      card.innerHTML =
        `<button><canvas width="420" height="300"></canvas><strong></strong><span></span></button><footer><time></time><button>${t('Remove')}</button></footer>`;
      const canvas = card.querySelector('canvas')!;
      const scene = new ReplayScene(clip, true);
      scene.draw(clip.v === 2 ? 0.6 : 0.94);
      const w = clip.portrait ? 214 : 420;
      canvas.getContext('2d')!.drawImage(scene.canvas, (420 - w) / 2, 0, w, 300);
      card.querySelector('strong')!.textContent = '▶ ' + title(clip);
      card.querySelector('span')!.textContent = matchup(clip) + (clip.v === 2 ? ' · ' + clock(scene.duration) : '');
      const recorded = new Date(Number(key.split(':').at(-1)!.split('-')[0]));
      if (!Number.isFinite(recorded.getTime())) continue;
      const time = card.querySelector('time')!;
      time.dateTime = recorded.toISOString();
      time.textContent = dates.format(recorded);
      time.title = dates.resolvedOptions().timeZone;
      const [open, remove] = card.querySelectorAll('button');
      open.onclick = async () => {
        open.disabled = true;
        try {
          const full = clip.v === 2 ? await readVictory(key) : clip;
          replayKeys.set(full, key);
          if (card.isConnected) watch(full, () => open.focus({ preventScroll: true }));
        } catch {
          card.querySelector('span')!.textContent = t('Could not load this replay from your browser.');
        } finally {
          open.disabled = false;
        }
      };
      remove.setAttribute('aria-haspopup', 'dialog');
      remove.setAttribute('aria-expanded', 'false');
      remove.onclick = () =>
        confirmRemoval(remove, () => {
          const index = Array.from(root.children).indexOf(card);
          removeClip(key);
          collection(root);
          const next = root.children[index] ?? root.lastElementChild;
          next?.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
        });
      root.append(card);
    }
    for (const tab of tabs) tab.querySelector('span')!.textContent = String(counts[tab.id as keyof typeof counts]);
    if (!root.children.length)
      root.innerHTML = `<p>${empty[selected]} <a href="./">${t('Play a round')}</a> · <a href="./kill-cam">${t('watch a ricochet')}</a></p>`;
  } catch {
    root.textContent = t('Could not read highlights. Allow site storage to keep clips here.');
  }
}
const demo = document.getElementById('demo');
if (demo) void load(demo);
const list = document.getElementById('collection');
if (list) {
  tabs.forEach((tab, index) => {
    tab.onclick = () => {
      for (const item of tabs) {
        item.setAttribute('aria-selected', String(item === tab));
        item.tabIndex = item === tab ? 0 : -1;
      }
      collection(list);
    };
    tab.onkeydown = (e) => {
      const next =
        e.key === 'ArrowLeft'
          ? index - 1
          : e.key === 'ArrowRight'
            ? index + 1
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? tabs.length - 1
                : null;
      if (next === null) return;
      e.preventDefault();
      const item = tabs[(next + tabs.length) % tabs.length];
      item.focus();
      item.click();
    };
  });
  const id = new URLSearchParams(location.search).get('id');
  if (id) {
    document.getElementById('shared')!.hidden = false;
    void load(document.getElementById('viewer')!, id);
  }
  if (!id) trackEvent('highlights_open');
  collection(list);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key.startsWith('ata:clip:')) collection(list);
  });
}
