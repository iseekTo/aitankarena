import { t as tr, phrase } from './i18n';
import { dismissPopup } from './popup';
const PAGE_GAP = 16;
const POLL_MS = 15_000;
const KEY = 'ata.player.v1';
const DROP_KEY = 'ata.player.drop.v1';

const NAMES = ['Amber', 'Blaze', 'Brisk', 'Comet', 'Dusty', 'Frost', 'Lucky', 'Nova', 'Quiet', 'Rapid', 'Ridge', 'Rusty', 'Sharp', 'Shell', 'Spark', 'Swift', 'Viper'];
const NAME = /^[A-Za-z]{1,5}$/;

export interface RankRow {
  id: string;
  name: string;
  wins: number;
  streak: number;
}

export type Standing = { place: number; wins: number; previous: number | null };

interface Page {
  standing?: Standing | null;
  rows: RankRow[];
  next: number | null;
}

interface Identity {
  id: string;
  name: string;
}

function randomId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomName(): string {
  return NAMES[Math.floor(Math.random() * NAMES.length)];
}

function saveIdentity(player: Identity) {
  try { localStorage.setItem(KEY, JSON.stringify(player)); } catch { /* storage disabled */ }
}

let sessionIdentity: Identity | undefined;
export function loadIdentity(): Identity {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Identity>;
    if (typeof saved.id === 'string' && NAME.test(saved.name ?? '')) return { id: saved.id, name: saved.name as string };
    if (typeof saved.id === 'string') {
      const kept = { id: saved.id, name: randomName() };
      saveIdentity(kept);
      return kept;
    }
  } catch { /* generate a new one */ }
  if (sessionIdentity) return sessionIdentity;
  const created = { id: randomId(), name: randomName() };
  sessionIdentity = created;
  saveIdentity(created);
  return created;
}

function paint(
  list: HTMLElement,
  rows: RankRow[],
  mine: Identity,
  startRank: number,
  replace: boolean,
  onRename: (handle: HTMLElement) => void,
) {
  const items = rows.map((row, index) => {
    const you = row.id === mine.id;
    const line = document.createElement('li');
    line.className = you ? 'lb-row you' : 'lb-row';
    line.dataset.id = row.id;
    const name = document.createElement('span');
    name.className = 'lb-name';
    const handle = document.createElement('span');
    handle.className = 'lb-handle';
    handle.textContent = row.name;
    name.append(handle);
    if (you) {
      const tag = document.createElement('span');
      tag.className = 'lb-you';
      tag.textContent = tr('(you)');
      name.append(tag);
      handle.title = tr('Double-click to rename')+' · '+tr('Once every 14 days');
      handle.tabIndex = 0;
      handle.setAttribute('role', 'button');
      handle.setAttribute('aria-label', phrase('renamePlayer','Rename ' + row.name + ' (once every 14 days)',row.name));
      handle.onkeydown = event => {
        if (event.target !== handle || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        onRename(handle);
      };
      let tap = 0;
      name.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch' || handle.querySelector('input')) return;
        if (tap && event.timeStamp - tap < 400) onRename(handle);
        tap = event.timeStamp;
      });
      name.addEventListener('dblclick', (event) => {
        if ((event.target as HTMLElement).closest('input')) return;
        onRename(handle);
      });
    }
    const win = document.createElement('span');
    win.className = 'lb-num';
    win.textContent = String(row.wins);
    const rank = document.createElement('span');
    rank.className = 'lb-num';
    rank.textContent = String(startRank + index);
    line.append(rank, name, win);
    return line;
  });
  if (replace) list.replaceChildren(...items);
  else list.append(...items);
}

/**
 * Side-panel leaderboard. The first request is one page of 10.
 * Load more when the panel has space or the player scrolls to the bottom.
 */
export function mountLeaderboard(opts: {
  list: HTMLElement;
  status: HTMLElement;
  refreshBtn: HTMLElement;
  periods: HTMLElement;
  wins: () => number;
  winDays: () => Record<string, number>;
  streak: () => number;
  enabled: boolean;
  preview?: boolean;
  showRenameHint?: boolean;
  onStanding?: (standing?: Standing | null) => void;
}) {
  const { list, status, periods } = opts;
  let period = 'all';
  let next: number | null = 0;
  let rendered: RankRow[] = [];
  periods.hidden = !opts.enabled;
  function bindPeriods(refresh: () => void) {
    const buttons = periods.querySelectorAll<HTMLButtonElement>('button[data-period]');
    for (const button of buttons) {
      button.onclick = () => {
        if (button.dataset.period === period) return;
        period = button.dataset.period!;
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
        opts.onStanding?.();
        rendered = [];
        next = 0;
        list.replaceChildren();
        list.scrollTop = 0;
        status.hidden = true;
        refresh();
      };
    }
  }
  if (import.meta.env.DEV && opts.preview) {
    const refresh = () => {
      const wins = period === 'today' ? [3, 2, 0, 1, 0, 0, 1] :
        period === 'week' ? [12, 7, 5, 4, 3, 0, 1] : [38, 26, 19, 13, 8, 2, 1];
      const rows = ['Rex', 'Kaito', 'Max', 'Nova', 'Leo', 'Finn', 'York'].map((name, i) =>
        ({ id: name, name, wins: wins[i], streak: 0 }));
      paint(list, rows.filter(row => row.wins), rows[6], 1, true, () => {});
    };
    bindPeriods(refresh);
    opts.refreshBtn.onclick = refresh;
    refresh();
    return { refresh, reveal() {}, publish() {}, clear() {} };
  }
  const mine = loadIdentity();
  const hintKey = 'ata.rename-hint.v1';
  let hintSeen = opts.showRenameHint === false;
  try { hintSeen ||= localStorage.getItem(hintKey) === mine.id; } catch { /* Session only. */ }
  let saving = false;
  let availableAt = 0;
  let busy = false;
  let job = 0;
  let timer = 0;

  const quiet = () => list.scrollTop > 0 || !!list.querySelector('input');
  const schedule = () => {
    clearTimeout(timer);
    if (!opts.enabled) return;
    timer = window.setTimeout(() => { void poll(); }, POLL_MS);
  };

  const note = (text: string) => { status.textContent = text; status.hidden = !text; };

  // Only count a hint once the actual name is visible, including in a scrolled list.
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (hintSeen || document.hidden || entry.intersectionRatio < 0.9 || !list.contains(entry.target)) continue;
      const handle = entry.target as HTMLElement;
      const rect = handle.getBoundingClientRect();
      if (document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) !== handle) continue;
      const row = handle.closest<HTMLElement>('.you')!;
      const tip = document.createElement('div');
      tip.className = 'rename-tip';
      tip.setAttribute('role', 'tooltip');
      tip.id = 'rename-tip';
      tip.textContent = matchMedia('(pointer: coarse)').matches ? tr('Double-tap to rename') : tr('Double-click to rename');
      const detail = document.createElement('small');
      detail.textContent = tr('Once every 14 days');
      tip.append(detail);
      const box = row.getBoundingClientRect();
      const above = box.top - Math.max(0, list.getBoundingClientRect().top) > 68;
      tip.classList.toggle('below', !above);
      tip.style.setProperty('--arrow', (handle.getBoundingClientRect().left - box.left + handle.offsetWidth / 2) + 'px');
      row.append(tip);
      handle.setAttribute('aria-describedby', tip.id);
      window.setTimeout(() => { void dismissPopup(tip); handle.removeAttribute('aria-describedby'); }, 7000);
      observer.disconnect();
      hintSeen = true;
      try { localStorage.setItem(hintKey, mine.id); } catch { /* Session only. */ }
    }
  }, { threshold: 0.9 });

  function showOwnRow() {
    observer.disconnect();
    const handle = list.querySelector<HTMLElement>('.you .lb-handle');
    if (saving || !handle || handle.querySelector('input')) return;
    const name = handle.textContent!;
    if (mine.name !== name) { mine.name = name; saveIdentity(mine); }
    if (hintSeen) return;
    const row = handle.getBoundingClientRect();
    const panel = list.getBoundingClientRect();
    if (row.bottom > panel.bottom && !list.scrollTop && list.clientHeight) {
      list.scrollTop = row.bottom - panel.bottom + 18;
    }
    observer.observe(handle);
  }

  function explainCooldown() {
    const when = new Date(availableAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
    note(phrase('renameDate','Once every 14 days. Try again on ' + when + '.',when));
  }

  async function rename(handle: HTMLElement, name: string) {
    saving = true;
    try {
      const response = await fetch('/api/leaderboard', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: mine.id, name, rename: true }),
      });
      if (!response.ok && response.status !== 409) throw new Error();
      const result = await response.json();
      mine.name = result.name;
      saveIdentity(mine);
      handle.textContent = mine.name;
      handle.setAttribute('aria-label', phrase('renamePlayer','Rename ' + mine.name + ' (once every 14 days)',mine.name));
      const row = rendered.find(r => r.id === mine.id);
      if (row) row.name = mine.name;
      availableAt = result.availableAt * 1000 || 0;
      if (response.status === 409) explainCooldown();
      else note('');
    } catch {
      note(tr('Could not update your name.'));
    } finally {
      saving = false;
      if (!handle.isConnected) void reload();
    }
  }

  function beginRename(handle: HTMLElement) {
    if (saving) return;
    const hint = list.querySelector<HTMLElement>('.rename-tip');
    if (hint) void dismissPopup(hint);
    handle.removeAttribute('aria-describedby');
    if (Date.now() < availableAt) return explainCooldown();
    if (handle.querySelector('input')) return;
    const input = document.createElement('input');
    input.className = 'lb-rename';
    input.maxLength = 5;
    input.value = mine.name;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', tr('Your name'));
    handle.replaceChildren(input);
    input.focus();
    input.select();
    let settled = false;
    const close = (commit: boolean) => {
      if (settled) return;
      settled = true;
      const next = input.value.replace(/[^A-Za-z]/g, '').slice(0, 5);
      handle.textContent = mine.name;
      if (commit && NAME.test(next) && next !== mine.name) void rename(handle, next);
    };
    input.addEventListener('input', () => {
      const clean = input.value.replace(/[^A-Za-z]/g, '').slice(0, 5);
      if (clean !== input.value) input.value = clean;
    });
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      else if (event.key === 'Escape') { event.preventDefault(); close(false); }
    });
    input.addEventListener('blur', () => close(true));
  }

  async function push() {
    const wins = opts.wins();
    const drop = localStorage.getItem(DROP_KEY) === '1';
    if (!opts.enabled || (wins === 0 && !drop)) return;
    const response = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: mine.id, name: mine.name, wins, winDays: opts.winDays(), streak: Math.min(opts.streak(), wins) }),
    });
    if (response.ok && wins === 0) localStorage.removeItem(DROP_KEY);
    if (!response.ok) throw new Error(String(response.status));
  }

  async function fetchPage(offset: number, ticket: number, limit = 10): Promise<Page | null> {
    const response = await fetch(`/api/leaderboard?period=${period}&offset=${offset}&limit=${limit}&summary=${opts.onStanding ? 1 : 0}`, {
      headers: { 'X-Player-Id': mine.id },
    });
    if (ticket !== job) return null;
    if (!response.ok) throw new Error(String(response.status));
    const page: Page = await response.json();
    return ticket === job ? page : null;
  }

  async function reload() {
    const ticket = ++job;
    busy = true;
    try {
      // Refresh the loaded range as a single snapshot. Never paint a partial response.
      const target = Math.max(rendered.length, !hintSeen && opts.wins() && periods.clientHeight ? 100 : 10);
      const page = await fetchPage(0, ticket, Math.min(100, target));
      if (!page || ticket !== job) return;
      const rows = page.rows;
      let cursor = page.next;
      while (cursor !== null && rows.length < target) {
        const more = await fetchPage(cursor, ticket, Math.min(100, target - rows.length));
        if (!more || ticket !== job || !more.rows.length) return;
        rows.push(...more.rows);
        cursor = more.next;
      }
      if (saving || list.querySelector('input')) return;
      const changed = rows.length !== rendered.length || rows.some((r, i) =>
        r.id !== rendered[i].id || r.wins !== rendered[i].wins || r.name !== rendered[i].name);
      if (changed) {
        const top = list.scrollTop;
        paint(list, rows, mine, 1, true, beginRename);
        rendered = rows;
        list.scrollTop = top;
      }
      if (changed || !hintSeen) showOwnRow();
      opts.onStanding?.(page.standing);
      next = cursor;
      const empty = period === 'today' ? tr('No wins yet today.') :
        period === 'week' ? tr('No wins yet this week.') : tr('No wins on the board yet.');
      note(page.rows.length ? '' : empty);
    } catch {
      if (ticket === job) note(list.children.length ? '' : tr('Leaderboard unavailable.'));
    } finally {
      if (ticket === job) {
        busy = false;
        schedule();
        if (list.children.length) void loadMore();
      }
    }
  }

  async function poll() {
    if (document.hidden || periods.closest('[hidden], .hidden') || busy || saving || quiet()) { schedule(); return; }
    await reload();
  }

  async function loadMore() {
    if (!opts.enabled || busy || next === null || !list.clientHeight || !list.children.length) return;
    if (list.scrollTop + list.clientHeight < list.scrollHeight - PAGE_GAP) return;
    const ticket = job;
    const offset = next;
    busy = true;
    try {
      const page = await fetchPage(offset, ticket);
      if (!page || ticket !== job) return;
      paint(list, page.rows, mine, offset + 1, false, beginRename);
      rendered.push(...page.rows);
      if (page.rows.some(row => row.id === mine.id)) showOwnRow();
      next = page.next;
      if (page.rows.length) requestAnimationFrame(() => void loadMore());
    } catch {
      if (ticket === job) note(tr('Could not load more.'));
    } finally {
      if (ticket === job) busy = false;
    }
  }

  new ResizeObserver(() => void loadMore()).observe(list);
  list.addEventListener('scroll', () => { void loadMore(); }, { passive: true });
  const refreshBtn = opts.refreshBtn;
  if (!opts.enabled) refreshBtn.hidden = true;
  else {
    bindPeriods(reload);
    let spinning = false;
    let stopAfterTurn = false;
    const icon = refreshBtn.querySelector('svg');
    icon?.addEventListener('animationiteration', () => {
      if (!stopAfterTurn) return;
      spinning = false;
      stopAfterTurn = false;
      refreshBtn.classList.remove('spinning');
    });
    refreshBtn.addEventListener('click', () => {
      if (spinning) return;
      spinning = true;
      stopAfterTurn = false;
      refreshBtn.classList.add('spinning');
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      void reload().finally(() => {
        stopAfterTurn = true;
        if (reduced || !icon) {
          spinning = false;
          refreshBtn.classList.remove('spinning');
        }
      });
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (!opts.enabled) return;
    if (document.hidden) { clearTimeout(timer); return; }
    if (!hintSeen) showOwnRow();
    void poll();
  });
  window.addEventListener('pageshow', (event) => {
    if (opts.enabled && event.persisted) void poll();
  });

  if (!opts.enabled) note('Leaderboard is on the website.');
  else void (async () => {
    try { await push(); } catch { /* the list still loads */ }
    await reload();
  })();

  return {
    reveal: showOwnRow,
    refresh() {
      if (!opts.enabled || document.hidden || periods.closest('[hidden], .hidden') || quiet()) return;
      void reload();
    },
    publish() {
      if (!opts.enabled) return;
      void (async () => {
        try { await push(); } catch { note(tr('Could not update your rank.')); return; }
        await reload();
      })();
    },
    clear() {
      try { localStorage.setItem(DROP_KEY, '1'); } catch { /* ignore */ }
      this.publish();
    },
  };
}
