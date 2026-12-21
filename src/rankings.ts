import { mountLeaderboard, type Standing } from './leaderboard';
import { loadStats } from './storage';
import { MODEL_BY_ID, TABLE_ORDER, type ModelId } from './config';

interface Row {
  model: ModelId;
  picks: number;
  humanWins: number;
  appearances: number;
  botWins: number;
  avgKills: number | null;
  avgSeconds: number | null;
}

interface Report {
  day: string;
  summary: { rounds: number; completed: number; humans: number; draws: number };
  rows: Row[];
  versions: { version: string; rounds: number; humans: number }[];
  choice: number | null;
}

const today = () => new Date().toISOString().slice(0, 10);
const day = document.querySelector<HTMLInputElement>('#day')!;
const level = document.querySelector<HTMLSelectElement>('#level')!;
const speed = document.querySelector<HTMLSelectElement>('#speed')!;
const live = document.querySelector<HTMLButtonElement>('#live')!;
const status = document.querySelector('#status')!;
const results = document.querySelector<HTMLElement>('#results')!;
const table = document.querySelector('table')!;
const percent = (wins: number, count: number) => count ? `${(100 * wins / count).toFixed(1)}%` : '—';
let following = true;
let pending: AbortController | undefined;
let timer = 0;
let retryAfter = 0;

function leaders(rows: Row[], key: 'picks' | 'botWins') {
  const best = Math.max(...rows.map(row => row[key]));
  const names = rows.filter(row => row[key] === best).map(row => MODEL_BY_ID[row.model].name);
  return `${names.join(' / ')} (${best}${names.length > 1 ? ' each' : ''})`;
}

function render(report: Report) {
  const { rounds, completed, humans, draws } = report.summary;
  const bots = rounds - humans - draws;
  const rows = [...report.rows].sort((a, b) => TABLE_ORDER.indexOf(a.model) - TABLE_ORDER.indexOf(b.model));
  document.querySelector('#totals')!.textContent = `${rounds} rounds · ${completed} series finishes · ${humans} human wins · ${bots} bot wins · ${draws} draws`;
  const bars = document.querySelectorAll<HTMLElement>('.outcomes span');
  bars[0].style.width = `${100 * humans / rounds}%`;
  bars[1].style.width = `${100 * bots / rounds}%`;
  const facts = [
    `Players won ${percent(humans, rounds)} of reported rounds.`,
    `Most popular human pick: ${leaders(rows, 'picks')}.`,
    bots ? `Most bot wins: ${leaders(rows, 'botWins')}.` : 'No bot has won a reported round yet.',
  ];
  const first = report.choice ?? 0;
  const label = report.choice == null ? 'Daily recap' : 'AI-selected highlights';
  document.querySelector('#brief')!.textContent = `${label} · ${facts.splice(first, 1)[0]} ${facts.join(' ')}`;
  document.querySelector('#versions')!.textContent = report.versions.map(entry =>
    `v${entry.version} · ${entry.rounds} rounds · ${percent(entry.humans, entry.rounds)} human wins`).join(' / ');
  const body = table.tBodies[0];
  body.replaceChildren();
  for (const row of rows) {
    const line = body.insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = MODEL_BY_ID[row.model].name;
    name.className = `c-${row.model}`;
    line.append(name);
    for (const value of [row.picks, row.humanWins, percent(row.humanWins, row.picks), row.appearances,
      row.botWins, percent(row.botWins, row.appearances), row.avgKills, row.avgSeconds]) {
      line.insertCell().textContent = String(value ?? '—');
    }
  }
  results.hidden = false;
}

async function refresh(reset = true) {
  clearTimeout(timer);
  pending?.abort();
  pending = undefined;
  day.max = today();
  if (following && day.value !== day.max) { day.value = day.max; reset = true; }
  live.setAttribute('aria-pressed', String(following));
  if (reset) results.hidden = true;
  if (!day.validity.valid) { status.textContent = 'Choose a valid UTC day.'; return; }
  if (import.meta.env.VITE_RANKINGS !== 'true') { status.textContent = 'Community reporting is offline.'; return; }
  if (document.hidden || bots.hidden) return;
  if (retryAfter > Date.now()) {
    status.textContent = 'Rate limit reached. Refresh paused.';
    timer = window.setTimeout(() => refresh(false), retryAfter - Date.now());
    return;
  }
  const controller = new AbortController();
  pending = controller;
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  if (reset) status.textContent = 'Loading results…';
  try {
    const params = new URLSearchParams({ day: day.value, level: level.value, speed: speed.value });
    const response = await fetch(`/api/rankings?${params}`, { signal: controller.signal });
    if (response.status === 429) {
      const delay = response.headers.get('Retry-After') ?? '60';
      retryAfter = Math.max(Date.now() + 60000, Number.isFinite(+delay) ? Date.now() + Number(delay) * 1000 : Date.parse(delay) || 0);
      status.textContent = 'Rate limit reached. Refresh paused.';
      return;
    }
    if (!response.ok) throw new Error();
    const report: Report = await response.json();
    if (controller !== pending) return;
    if (report.summary.rounds) render(report);
    else results.hidden = true;
    const state = report.summary.rounds ? `Updated ${new Date().toISOString().slice(11, 19)} UTC` : 'No reported rounds for this selection.';
    status.textContent = following ? `${state} · Live every 30 seconds` : state;
  } catch {
    if (pending === controller) status.textContent = results.hidden ? 'Results unavailable. Try again later.' : 'Refresh failed. Showing the last successful report.';
  } finally {
    clearTimeout(timeout);
    if (pending === controller && !document.hidden && (following || retryAfter > Date.now())) {
      timer = window.setTimeout(() => refresh(false), Math.max(30000, retryAfter - Date.now()));
    }
  }
}

document.querySelector('#export')!.addEventListener('click', () => {
  const rows = Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent).join(','));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  link.download = `arena-${day.value}-${level.value || 'all'}-${speed.value || 'all'}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
day.onchange = () => { following = day.value === today(); void refresh(); };
live.onclick = () => { following = true; void refresh(); };
level.onchange = speed.onchange = () => void refresh();
document.addEventListener('visibilitychange', () => void refresh(false));

const players = document.getElementById('player-board')!;
const bots = document.getElementById('bot-board')!;
let board: ReturnType<typeof mountLeaderboard> | undefined;

function showStanding(row?: Standing | null) {
  document.getElementById('place')!.textContent = row ? `Your rank  #${row.place}` : 'Your rank  —';
  const gap = document.getElementById('gap')!;
  if (!row) {
    gap.textContent = row === null ? 'Win a round to join this board.' : '';
    return;
  }
  const wins = row.previous === null ? 0 : row.previous - row.wins + 1;
  gap.textContent = wins ? `${wins} more win${wins === 1 ? '' : 's'} to pass #${row.place - 1}` : 'You’re in the lead!';
}

function switchBoard() {
  const ai = location.hash === '#ai';
  players.hidden = ai;
  bots.hidden = !ai;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.rank-tabs a')) {
    if (link.hash === (ai ? '#ai' : '#players')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (ai) { void refresh(); return; }
  clearTimeout(timer);
  pending?.abort();
  pending = undefined;
  if (board) { board.refresh(); return; }
  board = mountLeaderboard({
    list: document.getElementById('players-list')!,
    periods: document.getElementById('periods')!,
    status: document.getElementById('board-status')!,
    refreshBtn: document.getElementById('update-board')!,
    enabled: true,
    wins: () => loadStats().you.wins,
    winDays: () => loadStats().winDays,
    streak: () => loadStats().you.bestStreak,
    onStanding: showStanding,
  });
}
window.addEventListener('hashchange', switchBoard);
switchBoard();
