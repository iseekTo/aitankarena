import { t as tr, phrase, locale } from './i18n';
// Comment board. v1 persists to localStorage behind a store interface so a
// shared backend (API + DB + anti-spam) can replace LocalCommentStore later.

export interface Comment {
  id: string;
  parentId: string | null;
  name: string;
  text: string;
  ts: number;
  /** Set ONLY by the server after verifying the owner's secret token — never trusted from the client. */
  owner?: boolean;
}

export interface CommentStore {
  list(): Promise<Comment[]>;
  add(c: Omit<Comment, 'id' | 'ts'>): Promise<Comment>;
}

const KEY = 'ata.comments.v1';

export class LocalCommentStore implements CommentStore {
  private read(): Comment[] {
    try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Comment[]; } catch { return []; }
  }
  async list() { return this.read(); }
  async add(c: Omit<Comment, 'id' | 'ts'>) {
    const all = this.read();
    const item: Comment = { ...c, id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), ts: Date.now() };
    all.push(item);
    try { localStorage.setItem(KEY, JSON.stringify(all.slice(-500))); } catch { /* ignore */ }
    return item;
  }
}

const NAME_MAX = 24;
const TEXT_MAX = 500;
const AVATAR_COLORS = ['#D93829', '#2E8B57', '#2563EB', '#7C3AED', '#E08A00', '#0E9F9F', '#C2367A'];
// This is a public, cosmetic label only. Vite exposes VITE_* values to visitors.
const SITE_OWNER_NAME = import.meta.env.VITE_SITE_OWNER_NAME?.trim().toLocaleLowerCase() ?? '';

function timeAgo(ts: number): string {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (locale!=='en' && s>=60) {
    const relative = new Intl.RelativeTimeFormat(locale);
    if (s<3600) return relative.format(-Math.floor(s/60),'minute');
    if (s<86400) return relative.format(-Math.floor(s/3600),'hour');
    return relative.format(-Math.floor(s/86400),'day');
  }
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function form(onSubmit: (name: string, text: string) => void, compact: boolean, placeholder: string, onCancel?: () => void): HTMLFormElement {
  const f = h('form', compact ? 'c-form c-form-reply' : 'c-form');
  const name = h('input', 'g-input');
  name.placeholder = tr('Name (optional)');
  name.maxLength = NAME_MAX;
  name.value = localStorage.getItem('ata.commentName') ?? '';
  const ta = h('textarea', 'g-input');
  ta.placeholder = placeholder;
  ta.maxLength = TEXT_MAX;
  ta.rows = compact ? 2 : 3;
  ta.required = true;
  const row = h('div', 'c-form-row');
  const count = h('span', 'c-count', `0/${TEXT_MAX}`);
  ta.addEventListener('input', () => (count.textContent = `${ta.value.length}/${TEXT_MAX}`));
  const actions = h('div', 'c-actions');
  if (onCancel) {
    const cancel = h('button', 'btn btn-ghost btn-sm', tr('Cancel'));
    cancel.type = 'button';
    cancel.onclick = onCancel;
    actions.append(cancel);
  }
  const submit = h('button', 'btn btn-sm', compact ? tr('Reply') : tr('Post'));
  submit.type = 'submit';
  actions.append(submit);
  row.append(count, actions);
  f.append(name, ta, row);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    const nm = name.value.trim().slice(0, NAME_MAX);
    localStorage.setItem('ata.commentName', nm);
    onSubmit(nm, text.slice(0, TEXT_MAX));
    ta.value = '';
    count.textContent = `0/${TEXT_MAX}`;
  });
  return f;
}

export function mountComments(root: HTMLElement, store: CommentStore) {
  root.innerHTML = '';
  const header = h('div', 'panel-h');
  header.innerHTML = `<span>${tr('Comments')}</span><small>${tr('No login needed')}</small>`;
  const list = h('div', 'c-list');
  const main = form(async (name, text) => {
    await store.add({ parentId: null, name, text });
    void render();
  }, false, tr('Share your strategy, report a bug, or trash-talk the bots…'));
  root.append(header, main, list);

  function item(c: Comment, replies: Comment[]): HTMLElement {
    const wrap = h('article', 'c-item');
    const display = c.name || tr('Anonymous Tanker');
    let hash = 0;
    for (const ch of display) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const av = h('div', 'c-avatar', display.charAt(0).toUpperCase());
    av.style.background = AVATAR_COLORS[hash % AVATAR_COLORS.length];
    const body = h('div', 'c-body');
    const meta = h('div', 'c-meta');
    meta.append(h('b', 'c-name', display));
    const isOwner = c.owner === true || (!!SITE_OWNER_NAME && display.trim().toLocaleLowerCase() === SITE_OWNER_NAME);
    if (isOwner) {
      meta.append(h('span', 'c-owner', tr('Site Owner')));
      wrap.classList.add('is-owner');
    }
    meta.append(h('span', 'c-time', timeAgo(c.ts)));
    const text = h('p', 'c-text', c.text);
    const replyBtn = h('button', 'c-reply-btn', tr('Reply'));
    replyBtn.type = 'button';
    const slot = h('div', 'c-reply-slot');
    replyBtn.onclick = () => {
      if (slot.firstChild) { slot.innerHTML = ''; return; }
      const f = form(async (name, t) => {
        await store.add({ parentId: c.parentId ?? c.id, name, text: t });
        void render();
      }, true, phrase('replyTo',`Reply to ${display}…`,display), () => (slot.innerHTML = ''));
      slot.append(f);
      (f.querySelector('textarea') as HTMLTextAreaElement).focus();
    };
    body.append(meta, text, replyBtn, slot);
    if (replies.length) {
      const rs = h('div', 'c-replies');
      for (const r of replies) rs.append(item(r, []));
      body.append(rs);
    }
    wrap.append(av, body);
    return wrap;
  }

  async function render() {
    const all = await store.list();
    const top = all.filter((c) => !c.parentId).sort((a, b) => b.ts - a.ts);
    list.innerHTML = '';
    if (!top.length) {
      list.append(h('p', 'c-empty', tr('No comments yet — be the first to report from the arena.')));
      return;
    }
    for (const c of top) {
      const replies = all.filter((r) => r.parentId === c.id).sort((a, b) => a.ts - b.ts);
      list.append(item(c, replies));
    }
  }
  void render();
}
