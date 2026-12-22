import { t as tr, phrase, locale } from './i18n';
import { dismissPopup } from './popup';
import { bindArenaGuide } from './guide';
import { clearOneShot } from './shot-records';
import { trackEvent } from './events';
import { Recorder, keep, keepVictory, death, type Replay } from './replay';
import { watch } from './replay-ui';
import { drawWin, shareWin } from './first-win';
import {
  BULLET_SPEEDS, COUNTDOWN, DT, LANDSCAPE, MODELS, PORTRAIT, POWERS, ROUNDS_PER_SERIES,
  type BulletSpeedKey, type Difficulty, type ModelId, type MoveMode, type World,
} from './config';
import { EMPTY_INPUT, Game } from './game';
import { Renderer } from './render';
import { Sfx } from './audio';
import { Input, isFormTarget, keyLabel, MOVE_CODES } from './input';
import { DEFAULT_FIRE_KEYS, defaultStats, loadSettings, loadStats, recentWins, saveSettings, saveStats } from './storage';
import { ICONS, tankIcon } from './icons';
import { LocalCommentStore, mountComments } from './comments';
import { IS_PORTAL, platform } from './platform';
import { socialLinks, cardBlob, challengeUrl, drawCard, readChallengeSeed, shareText, type ShareData } from './share';
import {
  claimReviveLink, getReviveClientId, getReviveStatus, hasReviveActivity,
  readReviveToken, useReviveCredit, type ReviveClaimResult,
} from './revive';
import { autoFullscreen, isPortraitPhone, rearmFullscreen, watchFullscreen } from './fullscreen';
import { initSmoothAnchors } from './scrollto';
import { mountLeaderboard } from './leaderboard';

// ───────────────────────── helpers ─────────────────────────
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const setText = (el: HTMLElement, s: string) => { if (el.textContent !== s) el.textContent = s; };
const zeroWins = () => Object.fromEntries(MODELS.map((m) => [m.id, 0])) as Record<ModelId, number>;
/** Fallback faces for the winner badge: drop public/avatars/<id>.png in to override. */
const WIN_EMOJI: Record<ModelId, string> = { gpt: '🦸', claude: '🧘', deepseek: '🐋', gemini: '🐱', grok: '🚀' };
const newSeed = () => (Math.random() * 2 ** 31) >>> 0;
const pan = (x: number) => ((x / world.w) * 2 - 1) * 0.7;

function fmtTime(t: number): string {
  const tenths = Math.max(0, Math.floor(t * 10));
  const m = Math.floor(tenths / 600), s = Math.floor((tenths % 600) / 10), d = tenths % 10;
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}

let fireHintShown = false;
try { fireHintShown = localStorage.getItem('ata.fire-hint.v1') === '1'; } catch { /* Session only. */ }
let toastTimer = 0;
function toast(msg: string, who?: string, accent?: string) {
  const el = $('toast');
  if (who && accent) {
    const [name, rest] = [msg.split(' got ')[0], msg.slice(msg.indexOf(' got ') + 5)];
    const [power, desc] = rest.split(' — ');
    el.innerHTML = '';
    const b = document.createElement('b'); b.textContent = tr(name); b.style.color = who;
    const p = document.createElement('b'); p.textContent = tr(power); p.style.color = accent;
    const d = document.createElement('small'); d.textContent = tr(desc);
    el.append(b, locale==='en'?' got ':' · ', p, d);
    el.style.borderColor = accent;
  } else {
    el.textContent = msg;
    el.style.borderColor = '';
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2200);
}

// ───────────────────────── state ─────────────────────────
const settings = loadSettings();
const demoTank = import.meta.env.DEV
  ? MODELS.find(m => m.id === new URLSearchParams(location.search).get('firstWin')) : undefined;
let stats = demoTank ? defaultStats() : loadStats();
const sfx = new Sfx(settings.volume, settings.muted, settings.musicVolume, settings.musicOn);
const input = new Input(settings.fireKeys);
const renderer = new Renderer($<HTMLCanvasElement>('game'));
const reviveClientId = getReviveClientId();
/** Arena shape for the current round: landscape 7×5, or portrait 5×7 on tall phones. */
let world: World = LANDSCAPE;
const pickWorld = (): World => (isPortraitPhone() ? PORTRAIT : LANDSCAPE);

// The on-screen pad is a fixed overlay, so it has to be hidden whenever the board
// is not on screen: tank select, after the round ends, or scrolled down to the
// How-to / Comments section.
const touchRoot = $('touch');
let boardInView = true;
const isLiveNow = () => game !== undefined && (game.phase === 'countdown' || game.phase === 'playing' || game.phase === 'ending');
function syncTouch() {
  const dead = !!game?.player && !game.player.alive;
  touchRoot.classList.toggle('hidden', !(screen === 'play' && boardInView && isLiveNow() && !dead && !paused));
}

interface Series {
  reportId?: string;
  player: ModelId;
  round: number;
  wins: Record<ModelId, number>;
  draws: number;
  youWins: number;
  youKills: number;
  seed: number; // base seed: round N uses a seed derived from it → challenge links replay the same maps
  done: number; // rounds finished
}

type Screen = 'select' | 'play';
let screen: Screen = 'select';
let selIndex = Math.max(0, MODELS.findIndex((m) => m.id === settings.lastModel));
let series: Series | null = null;
let reportingResume = 0;
let game!: Game;
let paused = false;
let pausedByModal = false;
let pausedByOrientation = false;
/** Skip is dead for 2 s after the spectator bar appears, so a FIRE tap that lands
 *  where the button pops up cannot end the round. */
let skipArmedAt = 0;
let skipBarShown = false;
let speedMult = 1;
let skipping = false;
let resultVisible = false;
let resultTimer = -1;
let attractTimer = -1;
let lastCount = 0;
let rebind: { index: number; btn: HTMLButtonElement } | null = null;
let revivePollTimer = -1;
let revivePollBusy = false;
let pendingRevives = 0;
let lastRevivePending = 0;

const isLive = () => game.phase === 'countdown' || game.phase === 'playing' || game.phase === 'ending';

/**
 * Touch screens freeze the page during a round (a stray swipe used to leave the
 * board half off-screen). Desktop keeps scrolling: mouse users can read the
 * How-to mid-series without leaving the game.
 */
let scrollLocked = false;
function lockScroll(on: boolean) {
  if (on === scrollLocked) return;
  scrollLocked = on;
  document.body.classList.toggle('is-playing', on);
  const touch = window.matchMedia('(pointer: coarse)').matches;
  document.documentElement.style.overflow = on && touch ? 'hidden' : '';
}

const roundSeed = (base: number, round: number) => (Math.imul(base ^ 0x5bd1e995, 2654435761) + round * 0x9e3779b1) >>> 0;
let challengeSeed = readChallengeSeed();
const newSeries = (player: ModelId): Series => {
  const seed = challengeSeed ?? newSeed();
  challengeSeed = null; // only the first series after opening a challenge link replays it
  const reportId = !IS_PORTAL && import.meta.env.VITE_RANKINGS === 'true' ? globalThis.crypto?.randomUUID?.() : undefined;
  return { reportId, player, round: 1, wins: zeroWins(), draws: 0, youWins: 0, youKills: 0, seed, done: 0 };
};

let recorder = new Recorder();
let latest: Replay | undefined;
let best: Replay | undefined;

let watching: HTMLDialogElement | undefined;
function viewClip(clip: Replay) {
  if (watching) return;
  input.clear();
  input.enabled = false;
  watching = watch(clip, () => { watching = undefined; input.enabled = true; input.clear(); });
}
function saveClip(c: Replay) {
  latest = c;
  if (c.v === 2) {
    best = c;
    void keepVictory(c).catch(() => toast(tr('Could not save this round. Watch it before the next round.')));
    return;
  }
  if (!keep(c)) toast(tr('Storage full. Watch this replay before the next round.'));
  if (!death(c) && (!best || c.multi || (best.v === 1 && !best.multi && c.via))) best = c;
  $('clipNow').textContent = '▶ ' + (death(c) ? tr('Kill cam') : tr('Replay'));
}
$('clipNow').onclick = () => { if (latest) viewClip(latest); };
$('resultClip').onclick = () => {
  const clip = game.player?.alive ? best : latest;
  if (clip) viewClip(clip);
};

function makeGame(player: ModelId | null, attract: boolean) {
  recorder = new Recorder();
  latest = best = undefined;
  world = pickWorld();
  game = new Game({
    seed: series && !attract ? roundSeed(series.seed, series.round) : newSeed(),
    playerModel: player,
    bulletSpeed: BULLET_SPEEDS[settings.bulletSpeed],
    difficulty: settings.difficulty,
    world,
  });
  if (attract) game.beginImmediately();
  layout();
}

// ───────────────────────── flow ─────────────────────────
let returnedToSelect = false;
function openSelect() {
  screen = 'select';
  if (import.meta.env.DEV && demoTank && returnedToSelect) { location.replace(location.pathname); return; }
  if (returnedToSelect) ranks.refresh();
  returnedToSelect = true;
  series = null;
  if (revivePollTimer >= 0) { clearTimeout(revivePollTimer); revivePollTimer = -1; }
  pendingRevives = 0;
  lastRevivePending = 0;
  paused = false;
  skipping = false;
  speedMult = 1;
  resultVisible = false;
  resultTimer = -1;
  for (const id of ['ovResult', 'ovPause', 'spectateBar']) $(id).classList.add('hidden');
  sfx.track('menu');
  $('selectScreen').classList.remove('hidden');
  syncTouch();
  makeGame(null, true);
  renderCards();
  $('selectScreen').removeAttribute('inert');
  updateTopbar();
  platform.gameplayStop();
}

function deploy(model: ModelId) {
  sfx.unlock();
  sfx.click();
  settings.lastModel = model;
  saveSettings(settings);
  series = newSeries(model);
  screen = 'play';
  $('selectScreen').classList.add('hidden');
  window.scrollTo(0, 0);
  rearmFullscreen();
  autoFullscreen(layout);
  newRound();
  ranks.reveal();
}

/** Every round (including the first) goes straight into the 3-2-1 countdown. */
function newRound() {
  if (!series) return;
  window.scrollTo(0, 0);
  makeGame(series.player, false);
  paused = false;
  speedMult = 1;
  skipping = false;
  resultVisible = false;
  resultTimer = -1;
  lastCount = 0;
  setSpeedButtons(1);
  for (const id of ['ovResult', 'ovPause', 'spectateBar']) $(id).classList.add('hidden');
  const p = game.player;
  sfx.track('battle');
  updateTopbar();
  startRound();
  if (hasReviveActivity()) startRevivePolling();
}

function startRound() {
  if (game.phase !== 'preview') return;
  sfx.unlock();
  game.begin();
  if (series?.round === 1 && screen === 'play') {
    if (stats.you.rounds === 0 && !fireHintShown) {
      fireHintShown = true;
      const [primary, secondary] = settings.fireKeys.map(keyLabel);
      toast(matchMedia('(pointer: coarse)').matches ? tr('Tap FIRE to shoot') : phrase('fireHint',`Press ${primary} or ${secondary} to fire`,primary,secondary));
      try { localStorage.setItem('ata.fire-hint.v1', '1'); } catch { /* Session only. */ }
    }
    trackEvent('game_start', { tank: series.player, difficulty: game.opts.difficulty });
  }
  lastCount = 99;
  platform.gameplayStart();
}

function handleRoundEnd(winner: number) {
  if (screen === 'select') { attractTimer = 2.5; return; }
  if (!series) return;
  platform.gameplayStop();
  skipping = false;
  speedMult = 1;
  const p = game.player;
  const w = winner >= 0 ? game.tanks[winner] : null;

  stats.rounds++;
  if (!IS_PORTAL && import.meta.env.VITE_RANKINGS === 'true' && p && series.reportId && Date.now() >= reportingResume) {
    void fetch('/api/rankings', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        series: series.reportId, round: series.round, player: p.model.id, winner: w?.model.id ?? null,
        difficulty: game.opts.difficulty, speed: game.opts.bulletSpeed, version: __ARENA_VERSION__,
        tanks: game.tanks.map(tank => [tank.model.id, tank.kills, Math.round((tank.alive ? game.elapsed : tank.deathTime) * 1000)]),
      }),
    }).then(response => {
      if (response.status === 429) {
        const delay = response.headers.get('Retry-After') ?? '60';
        reportingResume = Math.max(reportingResume, Date.now() + 60000, Number.isFinite(+delay) ? Date.now() + Number(delay) * 1000 : Date.parse(delay) || 0);
      }
    }).catch(() => undefined);
  }
  series.done++;
  if (w) { stats.modelWins[w.model.id]++; series.wins[w.model.id]++; }
  else { stats.draws++; series.draws++; }
  if (p) {
    series.youKills += p.kills;
    if (w === p) series.youWins++;
    {
      const y = stats.you;
      y.rounds++;
      y.kills += p.kills;
      if (!p.alive) y.deaths++;
      if (w === p) {
        y.wins++; y.streak++; y.bestStreak = Math.max(y.bestStreak, y.streak);
        const now = Date.now();
        const day = new Date(now).toISOString().slice(0, 10);
        stats.winDays = recentWins(stats.winDays, now);
        stats.winDays[day] = (stats.winDays[day] ?? 0) + 1;
      } else y.streak = 0;
    }
  }
  if (p && w === p && stats.you.wins === 1) {
    stats.firstWin = { round: stats.you.rounds, tank: p.model.id };
    updateWinRecord();
  }
  if (p) {
    const context = { tank: p.model.id, difficulty: game.opts.difficulty };
    trackEvent('round_end', { ...context, round_number: series.round, kills: p.kills,
      outcome: !w ? 'draw' : w === p ? 'win' : 'loss' });
    if (series.round === ROUNDS_PER_SERIES) {
      trackEvent('series_complete', { ...context, wins: series.youWins });
    }
  }
  saveStats(stats);
  if (p && w === p) ranks.publish();

  if (p && w === p) { sfx.win(true); platform.happytime(); }
  else if (!w) sfx.draw();
  else sfx.win(false);
  resultTimer = 0.8;
}

function showResult() {
  if (!series) return;
  const p = game.player;
  const w = game.winner >= 0 ? game.tanks[game.winner] : null;
  const first = !IS_PORTAL && !!p && w === p && stats.firstWin?.round === stats.you.rounds;
  $('resultBanner').classList.toggle('hidden', first);
  $('winCard').classList.toggle('hidden', !first);
  $('shareWin').classList.toggle('hidden', !first);
  $('ovResult').classList.toggle('first-win', first);
  $('btnNext').classList.toggle('btn-secondary', first);
  if (!first) renderRoundBanner(p, w, series.round);
  $('btnNext').innerHTML = series.round >= ROUNDS_PER_SERIES ? tr('Series Results')+' <kbd>Enter</kbd>' : tr('Next Round')+' <kbd>Enter</kbd>';
  const clip = p?.alive ? best : latest;
  $('resultClip').classList.toggle('hidden', !clip);
  if (clip) $('resultClip').textContent = clip.v === 2 ? tr('▶ Full round') : death(clip) ? tr('▶ Kill cam') : tr('▶ Best kill');
  $('ovResult').classList.remove('hidden');
  resultVisible = true;
}

function renderRoundBanner(p: Game['player'], w: Game['player'] | null, round: number) {
  const banner = $('resultBanner');
  banner.style.setProperty('--c', w ? w.model.color : '#5d6a8c');
  const kicker = $('resultKicker');
  kicker.className = 'result-kicker';
  if (p && w === p) { kicker.textContent = tr('Victory!'); kicker.classList.add('victory'); }
  else if (p && w) { kicker.textContent = tr('Defeated'); kicker.classList.add('defeat'); }
  else kicker.textContent = `${tr('ROUND')} ${round} / ${ROUNDS_PER_SERIES}`;
  $('resultTitle').textContent = w ? phrase('winner',`${w.model.name} wins`,w.model.name) : tr('Draw');
  $('resultSub').textContent = w
    ? `${phrase('eliminations',`${w.kills} kill${w.kills === 1 ? '' : 's'}`,w.kills)} · ${fmtTime(game.elapsed)}`
    : game.timeLeft <= 0 ? tr("Time's up — more than one tank survived") : tr('No tank survived');
  const badge = $('winBadge');
  badge.classList.toggle('hidden', !w);
  if (w) {
    badge.style.setProperty('--c', w.model.color);
    badge.textContent = WIN_EMOJI[w.model.id]; // until a photo exists
    const img = new Image();
    img.alt = w.model.name;
    img.onload = () => { badge.textContent = ''; badge.append(img); };
    img.src = `/avatars/${w.model.id}.png`;
  }
}

async function nextRound() {
  if (import.meta.env.DEV && demoTank) { location.replace(location.pathname); return; }
  if (!series || !resultVisible) return;
  sfx.click();
  resultVisible = false;
  $('ovResult').classList.add('hidden');
  if (series.round >= ROUNDS_PER_SERIES) { showSeriesResults(); return; }
  series.round++;
  await platform.midgameBreak();
  newRound();
}

function showSeriesResults() {
  if (!series) return;
  const s = series;
  const ranked = [...MODELS].sort((a, b) => s.wins[b.id] - s.wins[a.id]);
  const top = s.wins[ranked[0].id];
  const champs = ranked.filter((m) => s.wins[m.id] === top && top > 0);
  const youChamp = !!s.player && champs.length === 1 && champs[0].id === s.player;
  stats.series++;
  if (youChamp) stats.seriesWon++;
  saveStats(stats);
  if (youChamp) sfx.win(true);
  sfx.track('menu');

  const body = document.createElement('div');
  body.className = 'modal-b-inner';
  const hero = youChamp ? tr('Champion!') : champs.length === 1 ? phrase('champ',`${champs[0].name} takes the series`,champs[0].name) : champs.length ? tr('Shared crown') : tr('No winner');
  let rank = 0, prev = -1;
  const rows = ranked.map((m, i) => {
    if (s.wins[m.id] !== prev) { rank = i + 1; prev = s.wins[m.id]; }
    const first = rank === 1 && top > 0;
    return `<div class="pod-row ${first ? 'first' : ''} ${m.id === s.player ? 'you' : ''}">
      <span class="pod-rank">${first ? ICONS.crown : `#${rank}`}</span>${tankIcon(m, 26)}
      <span class="pod-name" style="color:${m.light}">${m.name}</span>
      <span class="pod-wins">${s.wins[m.id]}<small>${tr('Wins')}</small></span></div>`;
  }).join('');
  body.innerHTML = `
    <div class="series-hero ${youChamp ? 'win' : ''}">${hero}</div>
    <div class="podium">${rows}</div>
    <div class="series-you">${phrase('seriesSummary',`You won <b>${s.youWins}</b> of ${ROUNDS_PER_SERIES} rounds · <b>${s.youKills}</b> kills · ${s.draws} draws`,s.youWins,ROUNDS_PER_SERIES,s.youKills,s.draws)}</div>`;
  openModal({
    title: tr('Series Complete'),
    body,
    dismissable: false,
    actions: [
      { label: tr('Play Again')+' <kbd>Enter</kbd>', primary: true, onClick: (close) => { close(); series = newSeries(s.player); newRound(); } },
      { label: tr('Change Tank'), cls: 'btn-secondary', onClick: (close) => { close(); openSelect(); } },
    ],
  });
}

function togglePause(force?: boolean) {
  if (screen !== 'play' || modalStack.length) return;
  const next = force ?? !paused;
  if (next === paused) return;
  if (next && !isLive()) return;
  paused = next;
  pausedByModal = false;
  $('ovPause').classList.toggle('hidden', !paused);
  if (paused) input.clear();
  sfx.click();
  updateTopbar();
}

// ───────────────────────── events from the simulation ─────────────────────────
function processEvents(silent: boolean) {
  const muteAll = silent || screen === 'select';
  const pid = game.player?.id ?? -1;
  if (!IS_PORTAL && pid >= 0 && screen === 'play') recorder.step(game, pid, saveClip);
  for (const e of game.events) {
    switch (e.type) {
      case 'fire':
        if (e.tank === pid) input.consumeFire();
        if (!muteAll) sfx.fire(pan(e.x), e.tank === pid);
        break;
      case 'blocked':
        if (e.tank === pid) { input.consumeFire(); if (!muteAll) sfx.blocked(); }
        break;
      case 'bounce':
        if (!muteAll) sfx.bounce(pan(e.x));
        break;
      case 'fizzle':
        if (!muteAll) sfx.fizzle(pan(e.x));
        break;
      case 'explode':
        if (!muteAll) sfx.explode(pan(e.x), e.tank === pid);
        break;
      case 'powerup':
        if (!muteAll) sfx.powerup(e.tank === pid);
        {
          const who = game.tanks[e.tank];
          if (screen === 'play') toast(`${e.tank === pid ? 'You' : who.model.name} got ${POWERS[e.kind].name} — ${POWERS[e.kind].desc}`, e.tank === pid ? '#FFC93C' : who.model.light, POWERS[e.kind].color);
        }
        break;
      case 'absorb':
        if (!muteAll) sfx.absorb(pan(e.x));
        break;
      case 'pickupSpawn':
        if (!muteAll) sfx.pickupSpawn(pan(e.x));
        break;
      case 'roundEnd':
        handleRoundEnd(e.winner);
        break;
    }
  }
  game.events.length = 0;
}

// ───────────────────────── modals ─────────────────────────
interface ModalAction { label: string; cls?: string; primary?: boolean; onClick: (close: () => void) => void }
interface ModalOpts { title: string; body: HTMLElement; actions?: ModalAction[]; wide?: boolean; sheet?: boolean; dismissable?: boolean; onClose?: () => void }
const modalStack: { close: () => void; primary?: () => void; dismissable: boolean }[] = [];

function openModal(o: ModalOpts): () => void {
  if (screen === 'play' && isLive() && !paused) { paused = true; pausedByModal = true; input.clear(); }
  const dismissable = o.dismissable ?? true;
  const back = document.createElement('div');
  back.className = `modal-backdrop${o.sheet ? ' sheet' : ''}`;
  const m = document.createElement('div');
  m.className = `modal ${o.wide ? 'modal-wide' : ''}${o.sheet ? ' sheet' : ''}`;
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  const head = document.createElement('div');
  head.className = 'modal-h';
  head.innerHTML = `<h2>${o.title}</h2>`;
  const b = document.createElement('div');
  b.className = 'modal-b';
  b.append(o.body);
  m.append(head, b);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    void dismissPopup(back);
    const i = modalStack.indexOf(entry);
    if (i >= 0) modalStack.splice(i, 1);
    rebind = null;
    o.onClose?.();
    if (!modalStack.length && pausedByModal) { paused = false; pausedByModal = false; }
    updateTopbar();
  };
  if (dismissable) {
    const x = document.createElement('button');
    x.className = 'modal-x';
    x.innerHTML = ICONS.close;
    x.setAttribute('aria-label', tr('Close'));
    x.onclick = () => { sfx.click(); close(); };
    head.append(x);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  }
  const entry: { close: () => void; primary?: () => void; dismissable: boolean } = { close, dismissable };
  if (o.actions?.length) {
    const f = document.createElement('div');
    f.className = 'modal-f';
    for (const a of o.actions) {
      const btn = document.createElement('button');
      btn.className = `btn ${a.cls ?? ''}`;
      btn.innerHTML = a.label;
      btn.onclick = () => a.onClick(close);
      if (a.primary) entry.primary = () => a.onClick(close);
      f.append(btn);
    }
    m.append(f);
  }
  back.append(m);
  $('modalRoot').append(back);
  modalStack.push(entry);
  return close;
}

function startRevivePolling() {
  if (IS_PORTAL || revivePollTimer >= 0) return;
  void pollRevives();
}

async function pollRevives() {
  revivePollTimer = -1;
  if (IS_PORTAL || screen !== 'play' || !series) return;
  const activeGame = game;
  if (revivePollBusy) {
    revivePollTimer = window.setTimeout(() => void pollRevives(), 10000);
    return;
  }
  revivePollBusy = true;
  try {
    const status = await getReviveStatus(reviveClientId);
    if (game !== activeGame) return;
    if (status) {
      pendingRevives = status.pending;
      const p = game.player;
      if (pendingRevives > lastRevivePending && p?.alive) {
        toast(pendingRevives === 1
          ? tr('A friend answered — a revive is ready for your next knock-out!')
          : phrase('revives',`${pendingRevives} revives ready — your friends have your back!`,pendingRevives));
      }
      lastRevivePending = pendingRevives;
      // A friend's click revives you while the round is still live. Once the
      // round is over the credit is kept and spent on the next knock-out.
      if (pendingRevives > 0 && p && !p.alive && (game.phase === 'playing' || game.phase === 'ending')) {
        // Freeze the sim across the async spend. Otherwise the round could end
        // while "use" is in flight, consuming the credit with no revive.
        const wasPaused = paused;
        paused = true;
        let revived = false;
        try {
          const spent = await useReviveCredit(reviveClientId);
          if (spent) {
            pendingRevives = spent.pending;
            lastRevivePending = spent.pending;
          }
          revived = game === activeGame && !!spent?.used && game.revivePlayer(p.id);
        } finally {
          if (game === activeGame) paused = wasPaused;
        }
        if (revived) {
          if (watching) void dismissPopup(watching);
          latest = undefined;
          resultVisible = false;
          resultTimer = -1;
          $('ovResult').classList.add('hidden');
          skipping = false;
          setSpeedButtons(1);
          syncTouch();
          toast(tr('A friend got you back in! 🔥'));
        }
      }
    }
  } finally {
    revivePollBusy = false;
    revivePollTimer = window.setTimeout(() => void pollRevives(), 10000);
  }
}

function modelName(id: ModelId): string {
  return MODELS.find((m) => m.id === id)?.name ?? 'An AI tank';
}

function landingNotice(title: string, description = '') {
  const notice = document.createElement('div');
  notice.className = 'landing-notice';
  notice.setAttribute('role','status');
  const heading = document.createElement('strong');
  heading.textContent = title;
  notice.append(heading, description);
  document.querySelector('.select-head')?.after(notice);
}

/** What the friend who opened a revive link sees once the claim is resolved. */
function showReviveLanding(result: ReviveClaimResult) {
  const killer = result.meta ? modelName(result.meta.killer) : 'An AI tank';
  const player = result.meta ? modelName(result.meta.player) : 'tank';
  switch (result.status) {
    case 'claimed':
      landingNotice(
        tr('Revive delivered!'),
        phrase('reviveSent',`You just revived your friend's ${player} after ${killer} knocked it out. Now try the same maze — only 1 of 5 tanks gets out alive. Can you do better?`,player),
      );
      break;
    case 'already':
      landingNotice(
        tr('This revive link was already used'),
        tr('The maze is still open. Only 1 of 5 tanks gets out alive — think you can do better?'),
      );
      break;
    case 'self':
      landingNotice(
        tr('That\'s your own revive link'),
        tr('Send it to a friend — their click brings you back into the arena.'),
      );
      break;
    case 'invalid':
      landingNotice(tr('This revive link is invalid or has expired.'));
      break;
    case 'rate_limited':
      landingNotice(tr('Too many revive links opened — try again in a minute.'));
      break;
    case 'offline':
      landingNotice(tr('Couldn\'t reach the revive service. Reload to try again.'));
      break;
  }
}

function seg<T extends string>(opts: [T, string, string?][], value: T, onChange: (v: T) => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'seg';
  for (const [v, label, sub] of opts) {
    const b = document.createElement('button');
    b.innerHTML = sub ? `${label}<small>${sub}</small>` : label;
    b.classList.toggle('on', v === value);
    b.onclick = () => {
      sfx.click();
      wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onChange(v);
    };
    wrap.append(b);
  }
  return wrap;
}

function row(label: string, hint: string, ...controls: HTMLElement[]): HTMLElement {
  const r = document.createElement('div');
  r.className = 'set-row';
  const l = document.createElement('label');
  l.innerHTML = hint ? `${label}<small>${hint}</small>` : label;
  const c = document.createElement('div');
  c.className = 'keybind';
  c.append(...controls);
  r.append(l, c);
  return r;
}

function hr() { const h = document.createElement('hr'); h.className = 'set-sep'; return h; }

function button(label: string, cls: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = cls;
  b.innerHTML = label;
  b.onclick = () => { sfx.click(); onClick(b); };
  return b;
}

function openSettings() {
  trackEvent('settings_open');
  sfx.click();
  const body = document.createElement('div');
  body.style.display = 'contents';
  const keyBtns: HTMLButtonElement[] = [];
  const refreshKeys = () => keyBtns.forEach((b, i) => {
    b.classList.remove('listening');
    b.innerHTML = `${keyLabel(settings.fireKeys[i])}<small>${i === 0 ? tr('PRIMARY') : tr('SECONDARY')}</small>`;
  });
  for (let i = 0; i < 2; i++) {
    keyBtns.push(button('', 'key-btn', (b) => {
      refreshKeys();
      b.classList.add('listening');
      b.innerHTML = `…<small>${tr('PRESS KEY')}</small>`;
      rebind = { index: i, btn: b };
    }));
  }
  refreshKeys();
  rebindRefresh.fn = refreshKeys;

  let confirmClear = false;
  body.append(
    row(tr('Bullet speed'), tr('Applies from the next round'),
      seg<BulletSpeedKey>([['slow', tr('Slow'), '185'], ['fast', tr('Fast'), '275'], ['ultra', tr('Ultra'), '390']], settings.bulletSpeed, (v) => { settings.bulletSpeed = v; saveSettings(settings); renderSelectInfo(); })),
    row(tr('Bot difficulty'), tr('Applies from the next round'),
      seg<Difficulty>([['easy', tr('Easy')], ['normal', tr('Normal')], ['hard', tr('Hard')]], settings.difficulty, (v) => { settings.difficulty = v; saveSettings(settings); updateTopbar(); renderSelectInfo(); })),
    row(tr('Movement'), tr('Direct: drive where you press · Classic: W/S drive, A/D rotate'),
      seg<MoveMode>([['direct', tr('Direct')], ['classic', tr('Classic')]], settings.moveMode, (v) => setMoveMode(v))),
    hr(),
    row(tr('Fire keys'), tr('Click a key, then press the new key'),
      keyBtns[0], keyBtns[1],
      button(tr('Reset'), 'btn btn-ghost btn-sm', () => { settings.fireKeys = [...DEFAULT_FIRE_KEYS]; input.fireKeys = settings.fireKeys; saveSettings(settings); refreshKeys(); updatePadHint(); })),
    hr(),
    (() => {
      const slider = (value: number, onInput: (v: number) => void) => {
        const r = document.createElement('input');
        r.type = 'range'; r.min = '0'; r.max = '1'; r.step = '0.05'; r.value = String(value); r.className = 'vol';
        r.oninput = () => onInput(Number(r.value));
        return r;
      };
      const sfxVol = slider(settings.volume, (v) => { settings.volume = v; sfx.setVolume(v); saveSettings(settings); });
      sfxVol.onchange = () => { sfx.unlock(); sfx.fire(0, true); };
      const musicVol = slider(settings.musicVolume, (v) => { settings.musicVolume = v; sfx.setMusicVolume(v); saveSettings(settings); });
      const frag = document.createElement('div');
      frag.style.display = 'contents';
      frag.append(
        row(tr('Sound'), tr('Master switch for all audio'),
          seg<'on' | 'off'>([['on', tr('On')], ['off', tr('Off')]], settings.muted ? 'off' : 'on', (v) => setMuted(v === 'off'))),
        row(tr('Music'), tr('Menu theme & battle theme'),
          seg<'on' | 'off'>([['on', tr('On')], ['off', tr('Off')]], settings.musicOn ? 'on' : 'off', (v) => { settings.musicOn = v === 'on'; sfx.unlock(); sfx.setMusicOn(settings.musicOn); saveSettings(settings); }), musicVol),
        row(tr('Effects'), tr('Shots, explosions, victory jingles'), sfxVol),
      );
      return frag;
    })(),
    hr(),
    row(tr('Data'), tr('Saved in this browser'),
      button(tr('Reset series'), 'btn btn-secondary btn-sm', () => {
        if (!series) { toast(tr('Start a series first')); return; }
        series.wins = zeroWins(); series.round = 1; series.draws = 0; series.youWins = 0; series.youKills = 0;
        toast(tr('Series score reset'));
        closeSettings();
        newRound();
      }),
      button(tr('Clear records'), 'btn btn-danger btn-sm', (b) => {
        if (!confirmClear) { confirmClear = true; b.textContent = tr('Confirm?'); return; }
        stats = defaultStats();
        updateWinRecord();
        if (!demoTank) saveStats(stats);
        renderCards();
        ranks.clear();
        if (!IS_PORTAL) clearOneShot();
        toast(tr('All records cleared'));
        b.textContent = tr('Cleared');
      })),
  );
  const closeSettings = openModal({ title: tr('Settings'), body, wide: true });
}
const rebindRefresh: { fn: () => void } = { fn: () => {} };

function openRecords() {
  sfx.click();
  const y = stats.you;
  const body = document.createElement('div');
  body.style.display = 'contents';
  const max = Math.max(1, ...MODELS.map((m) => stats.modelWins[m.id]));
  const rate = y.rounds ? Math.round((y.wins / y.rounds) * 100) : 0;
  body.innerHTML = `
    <div class="sec-title">${tr('Your record')}</div>
    <div class="rec-grid">
      <div class="rec"><b>${y.rounds}</b><span>${tr('Rounds')}</span></div>
      <div class="rec"><b>${y.wins}</b><span>${tr('Wins')}</span></div>
      <div class="rec"><b>${rate}%</b><span>${tr('Win rate')}</span></div>
      <div class="rec"><b>${y.kills}</b><span>${tr('Kills')}</span></div>
      <div class="rec"><b>${y.bestStreak}</b><span>${tr('Best streak')}</span></div>
      <div class="rec"><b>${stats.seriesWon}/${stats.series}</b><span>${tr('Series won')}</span></div>
    </div>
    <div class="sec-title">${tr('All-time wins by tank')}</div>
    <div class="bars">${MODELS.map((m) => `
      <div class="bar-row">${tankIcon(m, 24)}<span class="bn" style="color:${m.light}">${m.name}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(stats.modelWins[m.id] / max) * 100}%;background:${m.color}"></div></div>
        <span class="bv">${stats.modelWins[m.id]}</span></div>`).join('')}
    </div>
    <div class="series-you">${phrase('recordSummary',`${stats.rounds} rounds played · ${stats.draws} draws · saved in this browser`,stats.rounds,stats.draws)}</div>`;
  if (stats.firstWin && !IS_PORTAL) {
    const button = $('winRecord').cloneNode(true) as HTMLElement;
    button.removeAttribute('id');
    button.onclick = openWinShare;
    body.append(button);
  }
  if (!IS_PORTAL) {
    body.prepend(button(tr('View ranks'), 'btn btn-sm btn-secondary', () => {
      window.open('./ai-tank-rankings', '_blank', 'noopener');
    }));
  }
  openModal({ title: tr('Records'), body });
}

// ───────────────────────── top bar / settings actions ─────────────────────────
function setMoveMode(v: MoveMode) {
  settings.moveMode = v;
  saveSettings(settings);
  updateTopbar();
  updatePadHint();
}

function setMuted(m: boolean) {
  settings.muted = m;
  sfx.setMuted(m);
  saveSettings(settings);
  updateTopbar();
}

function updateTopbar() {
  const inPlay = screen === 'play';
  $('btnMove').innerHTML = `${tr('Move:')} <b>${settings.moveMode === 'direct' ? tr('Direct') : tr('Classic')}</b>`;
  $('btnSound').innerHTML = settings.muted ? ICONS.soundOff : ICONS.soundOn;
  $('btnPause').innerHTML = paused ? ICONS.play : ICONS.pause;
  $('btnPause').classList.toggle('hidden', !inPlay);
  $('btnRecords').innerHTML = ICONS.trophy;
  $('btnShare').innerHTML = ICONS.share;
  $('btnSettings').innerHTML = ICONS.gear;
  setText($('roundLabel'), inPlay && series ? `${tr('ROUND')} ${series.round} / ${ROUNDS_PER_SERIES}` : tr('TANK SELECT'));
}

function updatePadHint() {
  const [a, b] = settings.fireKeys.map(keyLabel);
  $('padHint').innerHTML = `${a} / ${b} · ${tr('FIRE')}<br>${settings.moveMode === 'direct' ? tr('Direct') : tr('Classic')}`;
}

// ───────────────────────── select screen ─────────────────────────
function renderCards() {
  document.querySelectorAll<HTMLElement>('#cards .card').forEach((card, i) => {
    card.classList.toggle('sel', i === selIndex);
    card.querySelector('.card-wins b')!.textContent = String(stats.modelWins[MODELS[i].id]);
  });
  renderSelectInfo();
}

function selectCard(i: number) {
  selIndex = (i + MODELS.length) % MODELS.length;
  trackEvent('tank_select', { tank: MODELS[selIndex].id });
  document.querySelectorAll<HTMLElement>('#cards .card').forEach((c, j) => c.classList.toggle('sel', j === selIndex));
  sfx.click();
}

function renderSelectInfo() {
  $('selectDiff').innerHTML = `${tr('Bots')} <b>${tr(settings.difficulty)}</b> ${tr('· Bullets')} <b>${tr(settings.bulletSpeed)}</b> ${tr('· 10-round series')}`;
}

// ───────────────────────── HUD ─────────────────────────
function renderScorebar() {
  $('scorebar').innerHTML = MODELS.map((m) => `
    <div class="sb-slot" data-id="${m.id}" style="--c:${m.color}" title="${tr('Series wins')}">${tankIcon(m, 22)}<span class="sb-name" style="--name-color:${m.light}">${m.name}</span><span class="sb-num">0</span></div>`).join('');
}

function hud() {
  syncTouch();
  // Touch screens freeze the page only while a round is running; the result
  // banner hands scrolling back so you can read the How-to / comments.
  lockScroll(screen === 'play' && isLive());
  const p = game.player;
  const live = game.phase === 'playing' || game.phase === 'ending';
  const tl = fmtTime(game.timeLeft);
  const tEl = $('timeLeft');
  const showClock = screen === 'play' && live;
  tEl.hidden = !showClock;
  if (showClock) setText(tEl, tl);
  tEl.classList.toggle('low', showClock && game.timeLeft < 10);
  setText($('miniTime'), tl);

  const wins = series ? series.wins : stats.modelWins;
  const top = Math.max(...MODELS.map((m) => wins[m.id]));
  document.querySelectorAll<HTMLElement>('#scorebar .sb-slot').forEach((el) => {
    const id = el.dataset.id as ModelId;
    const t = game.tanks.find((x) => x.model.id === id);
    el.classList.toggle('out', !!t && !t.alive);
    el.classList.toggle('you', series?.player === id);
    el.classList.toggle('lead', top > 0 && wins[id] === top);
    setText(el.querySelector('.sb-num') as HTMLElement, String(wins[id]));
  });

  // spectate bar
  const bar = $('spectateBar');
  $('clipNow').classList.toggle('hidden', !latest || !live || paused || skipping || screen !== 'play');
  const showBar = screen === 'play' && live && !skipping && !paused && (!p || !p.alive);
  bar.classList.toggle('hidden', !showBar);
  // Phones ignore Skip for 2 s so a stray tap cannot end the round. A mouse click is immediate.
  const guardSkip = window.matchMedia('(pointer: coarse)').matches;
  if (showBar !== skipBarShown) {
    skipBarShown = showBar;
    if (showBar && guardSkip) skipArmedAt = performance.now() + 2000;
  }
  if (!guardSkip) skipArmedAt = 0;
  const skipBtn = $('btnSkip');
  const armed = guardSkip && showBar && performance.now() < skipArmedAt;
  skipBtn.classList.toggle('arming', armed);
  if (showBar) {
    let html = tr('Watching 4 AIs');
    if (p) {
      const k = game.tanks[p.killedBy];
      html = k ? `${tr('Destroyed by')} <b style="color:${k.model.light}">${k.model.name}</b>` : tr('You were destroyed');
    }
    const st = $('spectateText');
    if (st.innerHTML !== html) st.innerHTML = html;
  }

  // virtual pad highlight
  const map: Record<string, boolean> = { ArrowUp: input.up, ArrowDown: input.downK, ArrowLeft: input.left, ArrowRight: input.right };
  document.querySelectorAll<HTMLElement>('.pad-key').forEach((k) => k.classList.toggle('on', !!map[k.dataset.codes!]));
  $('padFire').classList.toggle('on', input.fireHeld || padFireDown);
}

function setSpeedButtons(v: number) {
  speedMult = v;
  document.querySelectorAll<HTMLElement>('#speedBtns button').forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === v));
}

// ───────────────────────── layout ─────────────────────────
function layout() {
  const wrap = $('arenaWrap');
  const app = $('app');
  const cs = getComputedStyle(app);
  const side = parseFloat(cs.getPropertyValue('--sw')) || 0;
  const gap = parseFloat(cs.getPropertyValue('--gap')) || 0;
  const inner = app.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const aw = inner - side - gap - 18, ah = wrap.clientHeight - 18;
  const cssW = Math.max(200, Math.floor(Math.min(aw, (ah * world.w) / world.h)));
  app.style.setProperty('--aw', `${cssW + 18}px`);
  renderer.resize(cssW, world);
  $('arenaFrame').style.setProperty('--fw', `${cssW + 18}px`);
  $('scorebar').classList.toggle('narrow', cssW < 900);
  // Shell width = arena frame + gap + side panel; the How-to / Comments section inherits it.
  document.documentElement.style.setProperty('--shell-w', `${cssW + 18 + gap + side}px`);
}
new ResizeObserver(layout).observe($('arenaWrap'));
new ResizeObserver(layout).observe($('app'));
window.addEventListener('resize', () => { layout(); syncOrientation(); });

// Rotating to portrait hides the arena behind the "rotate" hint, so freeze the
// round instead of letting the player die to bots they cannot see.
function syncOrientation() {
  const want = pickWorld();
  if (screen === 'select') {
    // The attract-mode arena follows the device, so the preview is the real shape.
    if (want !== world) { makeGame(null, true); layout(); }
    pausedByOrientation = false;
    return;
  }
  // A round keeps the arena it started with. Freeze it while the viewport reflows,
  // then let the next round pick up the new orientation.
  if (want !== world && !paused && isLive()) { togglePause(true); pausedByOrientation = true; }
  else if (want === world && pausedByOrientation) { pausedByOrientation = false; if (paused) togglePause(false); }
}
new IntersectionObserver(([e]) => {
  boardInView = e.isIntersecting;
  syncTouch();
}, { threshold: 0.4 }).observe($('arenaWrap'));
watchFullscreen(layout);
window.addEventListener('orientationchange', () => window.setTimeout(() => { layout(); syncOrientation(); }, 220));

// ───────────────────────── input wiring ─────────────────────────
let padFireDown = false;
document.querySelectorAll<HTMLElement>('.pad-key').forEach((k) => {
  const code = k.dataset.codes!;
  k.addEventListener('pointerdown', (e) => { e.preventDefault(); k.setPointerCapture(e.pointerId); input.virtual.add(code); });
  const up = () => input.virtual.delete(code);
  k.addEventListener('pointerup', up);
  k.addEventListener('pointercancel', up);
  k.addEventListener('lostpointercapture', up);
});
$('padFire').addEventListener('pointerdown', (e) => { e.preventDefault(); input.queueFire(); input.fireHeld = true; padFireDown = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('padFire').addEventListener(ev, () => { input.fireHeld = false; padFireDown = false; });

// touch joystick
const joy = $('joy'), knob = $('joyKnob');
function joyMove(e: PointerEvent) {
  const r = joy.getBoundingClientRect();
  const rad = r.width / 2;
  let dx = (e.clientX - (r.left + rad)) / rad, dy = (e.clientY - (r.top + rad)) / rad;
  const m = Math.hypot(dx, dy);
  if (m > 1) { dx /= m; dy /= m; }
  input.joyX = dx; input.joyY = dy; input.joyActive = true;
  knob.style.transform = `translate(${dx * rad * 0.55}px, ${dy * rad * 0.55}px)`;
}
function joyEnd() { input.joyActive = false; input.joyX = input.joyY = 0; knob.style.transform = ''; }
joy.addEventListener('pointerdown', (e) => { e.preventDefault(); joy.setPointerCapture(e.pointerId); sfx.unlock(); autoFullscreen(layout); joyMove(e); });
joy.addEventListener('pointermove', (e) => { if (input.joyActive) joyMove(e); });
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);
const tf = $('touchFire');
tf.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  tf.setPointerCapture(e.pointerId);
  sfx.unlock();
  autoFullscreen(layout);
  input.fireHeld = true; // hold to fire at the cooldown rate
  input.queueFire();
  tf.classList.add('on');
});
const touchFireEnd = () => { input.fireHeld = false; tf.classList.remove('on'); };
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) tf.addEventListener(ev, touchFireEnd);

// buttons
$('btnNext').onclick = () => void nextRound();
$('btnResume').onclick = () => togglePause(false);
$('btnPauseSettings').onclick = () => openSettings();
$('btnQuit').onclick = () => { paused = false; openSelect(); };
$('btnSkip').onclick = () => {
  if (performance.now() < skipArmedAt) return; // arming window: ignore stray taps
  sfx.click();
  skipping = true;
};
document.querySelectorAll<HTMLElement>('#speedBtns button').forEach((b) => (b.onclick = () => { sfx.click(); setSpeedButtons(Number(b.dataset.speed)); }));
$('btnMove').onclick = () => { sfx.click(); setMoveMode(settings.moveMode === 'direct' ? 'classic' : 'direct'); toast(settings.moveMode === 'direct' ? tr('Direct move: tank drives the way you press') : tr('Classic move: W/S drive · A/D rotate')); };
$('btnSound').onclick = () => { sfx.unlock(); setMuted(!settings.muted); sfx.click(); };
$('btnPause').onclick = () => togglePause();
$('btnSettings').onclick = () => openSettings();
$('btnRecords').onclick = () => openRecords();
$('btnShare').onclick = () => openShare();
$('btnHome').onclick = () => { if (screen === 'play') { sfx.click(); openSelect(); } };
$('btnDeploy').onclick = () => deploy(MODELS[selIndex].id);
if (IS_PORTAL) $('btnSelRecords').textContent = tr('Records');
$('btnSelRecords').onclick = () => {
  if (IS_PORTAL) return openRecords();
  trackEvent('my_stats_click');
  location.assign('./my-stats');
};
$('btnSelSettings').onclick = () => openSettings();
$('cards').addEventListener('click', (e) => {
  const c = (e.target as HTMLElement).closest<HTMLElement>('.card');
  if (c && e.detail < 2) selectCard(Number(c.dataset.i));
});
$('cards').addEventListener('dblclick', (e) => {
  const c = (e.target as HTMLElement).closest<HTMLElement>('.card');
  if (c) deploy(MODELS[Number(c.dataset.i)].id);
});
// keep keyboard focus off buttons so Enter/Space stay game keys
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b && !b.closest('#below,dialog')) b.blur();
});
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest?.('.languages') || watching || (e.code === 'Enter' && (e.target as HTMLElement).closest?.('#clipNow,#resultClip,.arena-menu a,#btnSelRecords,#howPlay'))) return;
  sfx.unlock();
  if (rebind) {
    e.preventDefault();
    const { index } = rebind;
    if (e.code === 'Escape') { rebind = null; rebindRefresh.fn(); return; }
    if (MOVE_CODES.has(e.code) || ['Enter', 'Space', 'Escape', 'Tab'].includes(e.code)) { toast(tr('That key is reserved for movement/menus')); return; }
    const other = settings.fireKeys[1 - index];
    if (other === e.code) settings.fireKeys[1 - index] = settings.fireKeys[index];
    settings.fireKeys[index] = e.code;
    input.fireKeys = settings.fireKeys;
    saveSettings(settings);
    rebind = null;
    rebindRefresh.fn();
    updatePadHint();
    return;
  }
  if (isFormTarget(e.target)) return;
  if ((e.target as HTMLElement).closest?.('#below')) return;
  if ((e.code === 'Enter' || e.code === 'Space') &&
      (e.target as HTMLElement).closest?.('#shareWin, .win-record, .modal button, .lb-periods button')) return;
  if (modalStack.length) {
    const top = modalStack[modalStack.length - 1];
    if (e.code === 'Escape' && top.dismissable) top.close();
    else if (e.code === 'Enter' && top.primary) { e.preventDefault(); top.primary(); }
    return;
  }
  if (screen === 'select') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') selectCard(selIndex - 1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') selectCard(selIndex + 1);
    else if (e.code === 'Enter') { e.preventDefault(); deploy(MODELS[selIndex].id); }
    return;
  }
  if (e.code === 'Enter') {
    e.preventDefault();
    if (paused) return;
    if (game.phase === 'preview') startRound();
    else if (resultVisible) void nextRound();
  } else if (e.code === 'Space') {
    e.preventDefault();
    togglePause();
  } else if (e.code === 'Escape') {
    togglePause();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'play' && isLive() && !paused && !modalStack.length) togglePause(true);
  sfx.setHidden(document.hidden);
});

// ───────────────────────── main loop ─────────────────────────
let last = performance.now();
let acc = 0;
let visualTime = performance.now() / 1000;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused && !watching) {
    if (skipping && screen === 'play') {
      const t0 = performance.now();
      while (game.phase !== 'over' && performance.now() - t0 < 10) {
        game.step(DT, EMPTY_INPUT);
        processEvents(true);
      }
      acc = 0;
    } else {
      acc += dt * speedMult;
      const pin = screen === 'play' ? input.read(settings.moveMode) : EMPTY_INPUT;
      let n = 0;
      while (acc >= DT && n < 12) {
        game.step(DT, pin);
        processEvents(false);
        acc -= DT;
        n++;
      }
      if (n >= 12) acc = 0;
    }
    // countdown beeps
    if (screen === 'play') {
      if (game.phase === 'countdown') {
        const c = Math.max(1, Math.ceil(game.countdownT / (COUNTDOWN / 3)));
        if (c !== lastCount) { sfx.beep(false); lastCount = c; }
      } else if (game.phase === 'playing' && lastCount > 0 && lastCount < 99) {
        sfx.beep(true);
        lastCount = 0;
      }
    }
    if (resultTimer > 0) { resultTimer -= dt; if (resultTimer <= 0) showResult(); }
    if (attractTimer > 0) { attractTimer -= dt; if (attractTimer <= 0 && screen === 'select') makeGame(null, true); }
  }
  sfx.duck(paused || !!watching);
  if (watching) { requestAnimationFrame(frame); return; }
  // Pause also freezes the canvas clock: explosions, pickups and the death
  // shake must not keep animating (or vibrating) behind a paused modal.
  if (!paused) visualTime = now / 1000;
  renderer.draw(game, { playerId: game.player?.id ?? -1, time: visualTime });
  hud();
  requestAnimationFrame(frame);
}

// ───────────────────────── share ─────────────────────────
const winCanvas = $<HTMLCanvasElement>('winCard');
let winImage: Promise<Blob | null> | undefined;
function updateWinRecord() {
  const win = stats.firstWin;
  const record = $('winRecord');
  record.classList.toggle('hidden', IS_PORTAL || !win);
  winImage = undefined;
  if (!win || IS_PORTAL) return;
  record.innerHTML = ICONS.trophy + `<span>${tr('First win')}<small></small></span>` + ICONS.share;
  record.querySelector('small')!.textContent = MODELS.find(m => m.id === win.tank)!.name + ' · '+tr('ROUND')+' ' + win.round;
  winImage = drawWin(winCanvas, win);
}

async function openWinShare() {
  const win = stats.firstWin;
  if (!win || !winImage) return;
  const dialog = shareWin(winCanvas, win, await winImage);
  openModal({ title: tr('Share my win'), wide: true, ...dialog });
}
$('shareWin').insertAdjacentHTML('afterbegin', ICONS.share);
$('shareWin').onclick = $('winRecord').onclick = openWinShare;

function openShare() {
  sfx.click();
  const s = series;
  const data: ShareData = {
    series: s ? { player: s.player, round: s.round, done: s.done, wins: s.wins, youWins: s.youWins, youKills: s.youKills, seed: s.seed } : null,
    stats,
    favourite: MODELS.find((m) => m.id === settings.lastModel) ?? MODELS[0],
  };
  const link = challengeUrl(s ? s.seed : null);
  const text = shareText(data);
  const body = document.createElement('div');
  body.className = 'share';
  const canvas = document.createElement('canvas');
  canvas.className = 'share-card';
  drawCard(canvas, data);
  void document.fonts?.ready.then(() => drawCard(canvas, data)); // redraw once fonts are certainly in
  const msg = document.createElement('p');
  msg.className = 'share-msg';
  msg.textContent = text;
  const linkRow = document.createElement('div');
  linkRow.className = 'share-link';
  const input = document.createElement('input');
  input.className = 'g-input';
  input.readOnly = true;
  input.value = link;
  const copy = button(tr('Copy link'), 'btn btn-sm', async () => {
    try { await navigator.clipboard.writeText(`${text} ${link}`); toast(tr('Link copied — paste it anywhere')); }
    catch { input.select(); document.execCommand('copy'); toast(tr('Link copied')); }
  });
  linkRow.append(input, copy);
  const hint = document.createElement('p');
  hint.className = 'share-hint';
  hint.textContent = s
    ? tr('Challenge friends with the same 10 maze seeds. Match screen orientation for the same layouts.')
    : tr('Start a series to share your maze seeds.');
  const socials = socialLinks(text, link);
  body.append(canvas, msg, linkRow, hint, socials);

  const actions = [
    { label: tr('Download image'), cls: 'btn-secondary', onClick: async () => {
      const blob = await cardBlob(canvas);
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ai-tank-arena.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } },
  ];
  if (typeof navigator.share === 'function') {
    actions.unshift({ label: tr('Share…'), cls: '', onClick: async () => {
      const blob = await cardBlob(canvas);
      const file = blob ? new File([blob], 'ai-tank-arena.png', { type: 'image/png' }) : null;
      try {
        if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text, url: link });
        else await navigator.share({ text, url: link });
      } catch { /* user cancelled */ }
    } });
  }
  openModal({ title: tr('Share'), body, wide: true, actions });
}

// ───────────────────────── boot ─────────────────────────
initSmoothAnchors();
const ranks = mountLeaderboard({
  showRenameHint: false,
  preview: !!demoTank,
  list: $('rankList'),
  status: $('rankStatus'),
  refreshBtn: $('rankRefresh'),
  periods: $('rankPeriods'),
  wins: () => stats.you.wins,
  winDays: () => stats.winDays,
  streak: () => stats.you.bestStreak,
  enabled: !IS_PORTAL,
});
renderScorebar();
updatePadHint();
if (IS_PORTAL) { $('myClips').remove(); $('commentsPanel').remove(); $('btnShare').remove(); }
if (IS_PORTAL) document.querySelectorAll('.website-only').forEach(section => section.remove());
else mountComments($('commentsPanel'), new LocalCommentStore());
openSelect();
if (import.meta.env.DEV && demoTank) {
  screen = 'play';
  series = newSeries(demoTank.id);
  series.round = ROUNDS_PER_SERIES;
  series.wins[demoTank.id] = 1;
  $('selectScreen').classList.add('hidden');
  makeGame(demoTank.id, false);
  game.phase = 'over';
  game.winner = game.player!.id;
  for (const tank of game.tanks) tank.alive = tank === game.player;
  stats.you.rounds = 30;
  stats.you.wins = 1;
  stats.firstWin = { round: 30, tank: demoTank.id };
  updateTopbar();
  showResult();
  $('btnNext').textContent = tr('Play now');
}
updateWinRecord();
const incomingReviveToken = readReviveToken();
if (incomingReviveToken) {
  void claimReviveLink(incomingReviveToken, reviveClientId).then((result) => {
    // Keep the token in the URL after a network / rate-limit failure so a
    // reload can retry instead of silently losing the friend's credit.
    if (result.status !== 'offline' && result.status !== 'rate_limited') {
      const clean = new URL(location.href);
      clean.searchParams.delete('revive');
      history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`);
    }
    showReviveLanding(result);
  });
}
// Dev-only handle for local testing; stripped from production builds.
if (import.meta.env.DEV) (window as unknown as { __arena: unknown }).__arena = { game: () => game, input };
bindArenaGuide();
if (!IS_PORTAL) {
  const legacyPuzzle = () => {
    if (location.hash === '#one-shot' && screen === 'select') location.replace('./one-shot');
  };
  window.addEventListener('hashchange', legacyPuzzle);
  legacyPuzzle();
}
if (challengeSeed !== null) landingNotice(tr('Challenge accepted! Your next series uses your friend\'s maze seeds.'));
layout();
requestAnimationFrame(frame);
