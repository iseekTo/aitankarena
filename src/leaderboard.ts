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

interface Page {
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

function loadIdentity(): Identity {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Identity>;
    if (typeof saved.id === 'string' && NAME.test(saved.name ?? '')) return { id: saved.id, name: saved.name as string };
    if (typeof saved.id === 'string') {
      const kept = { id: saved.id, name: randomName() };
      saveIdentity(kept);
      return kept;
    }
  } catch { /* generate a new one */ }
  const created = { id: randomId(), name: randomName() };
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
    handle.textContent = you ? mine.name : row.name;
    name.append(handle);
    if (you) {
      const tag = document.createElement('span');
      tag.className = 'lb-you';
      tag.textContent = '(you)';
      name.append(tag);
      handle.title = 'Double-click to rename';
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
}) {
  const { list, status, periods } = opts;
  let period = 'all';
  periods.hidden = !opts.enabled;
  function bindPeriods(refresh: () => void) {
    const buttons = periods.querySelectorAll<HTMLButtonElement>('button[data-period]');
    for (const button of buttons) {
      button.onclick = () => {
        if (button.dataset.period === period) return;
        period = button.dataset.period!;
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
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
    return { refresh, publish() {}, clear() {} };
  }
  const mine = loadIdentity();
  let next: number | null = 0;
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

  function beginRename(handle: HTMLElement) {
    if (handle.querySelector('input')) return;
    const input = document.createElement('input');
    input.className = 'lb-rename';
    input.maxLength = 5;
    input.value = mine.name;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Your name');
    handle.replaceChildren(input);
    input.focus();
    input.select();
    let settled = false;
    const close = (commit: boolean) => {
      if (settled) return;
      settled = true;
      const next = input.value.replace(/[^A-Za-z]/g, '').slice(0, 5);
      if (!commit || !NAME.test(next) || next === mine.name) {
        handle.textContent = mine.name;
        return;
      }
      const previous = mine.name;
      mine.name = next;
      saveIdentity(mine);
      handle.textContent = next;
      void push().catch(() => {
        mine.name = previous;
        saveIdentity(mine);
        handle.textContent = previous;
        note('Could not update your name.');
      });
    };
    input.addEventListener('input', () => {
      const clean = input.value.replace(/[^A-Za-z]/g, '').slice(0, 5);
      if (clean !== input.value) input.value = clean;
    });
    input.addEventListener('keydown', (event) => {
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

  async function fetchPage(offset: number, ticket: number): Promise<Page | null> {
    const response = await fetch(`/api/leaderboard?period=${period}&offset=${offset}`);
    if (ticket !== job) return null;
    if (!response.ok) throw new Error(String(response.status));
    return response.json() as Promise<Page>;
  }

  async function reload() {
    const ticket = ++job;
    busy = true;
    try {
      const page = await fetchPage(0, ticket);
      if (!page || ticket !== job) return;
      paint(list, page.rows, mine, 1, true, beginRename);
      next = page.next;
      const empty = period === 'today' ? 'No wins yet today.' :
        period === 'week' ? 'No wins yet this week.' : 'No wins on the board yet.';
      note(page.rows.length ? '' : empty);
    } catch {
      if (ticket === job) note(list.children.length ? '' : 'Leaderboard unavailable.');
    } finally {
      if (ticket === job) {
        busy = false;
        schedule();
        if (list.children.length) void loadMore();
      }
    }
  }

  async function poll() {
    if (document.hidden || quiet()) { schedule(); return; }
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
      next = page.next;
      if (page.rows.length) requestAnimationFrame(() => void loadMore());
    } catch {
      if (ticket === job) note('Could not load more.');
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
    refresh() {
      if (!opts.enabled || document.hidden || quiet()) return;
      void reload();
    },
    publish() {
      if (!opts.enabled) return;
      void (async () => {
        try { await push(); } catch { note('Could not update your rank.'); return; }
        await reload();
      })();
    },
    clear() {
      try { localStorage.setItem(DROP_KEY, '1'); } catch { /* ignore */ }
      this.publish();
    },
  };
}
