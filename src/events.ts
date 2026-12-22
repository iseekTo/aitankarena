import type { Difficulty, ModelId } from './config';

export const events = [
  'arena_guide_open', 'one_shot_guide_open', 'one_shot_open', 'one_shot_fire', 'one_shot_complete', 'one_shot_share',
  'tank_select', 'game_start', 'round_end', 'series_complete',
  'highlights_click', 'highlights_open', 'my_stats_click', 'kill_cam_play', 'kill_replay_play', 'victory_play',
  'replay_share', 'replay_download', 'shared_replay_view',
  'revive_invite', 'revive_claim', 'leaderboard_open', 'settings_open',
] as const;
type EventName = typeof events[number];
type Fields = {
  attempt?: number;
  tank?: ModelId;
  difficulty?: Difficulty;
  round_number?: number;
  outcome?: 'win' | 'loss' | 'draw';
  clip_type?: 'kills' | 'deaths' | 'wins';
  method?: string;
  kills?: number;
  wins?: number;
};
type Sink = (name: EventName, fields: Fields) => void;

const storageKey = 'ata.events.v1';
export const consentKey = 'ata.analytics.v1';
let sink: Sink | undefined;
let stopped = false;

// Never spread caller data or persisted objects into a provider.
function clean(input: Fields) {
  const out: Record<string, string | number> = {};
  const labels = {
    tank: ['gpt', 'claude', 'deepseek', 'gemini', 'grok'],
    difficulty: ['easy', 'normal', 'hard'],
    outcome: ['win', 'loss', 'draw'],
    clip_type: ['kills', 'deaths', 'wins'],
    method: ['x', 'reddit', 'whatsapp', 'facebook', 'copy'],
  };
  for (const [key, allowed] of Object.entries(labels)) {
    const value = input[key as keyof Fields];
    if (typeof value === 'string' && allowed.includes(value)) out[key] = value;
  }
  for (const key of ['attempt', 'round_number', 'kills', 'wins'] as const) {
    const n = input[key];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= (key === 'attempt' ? 5 : 100)) out[key] = n;
  }
  return out;
}

function consented() {
  return !navigator.doNotTrack?.startsWith('1') && !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)
    && localStorage.getItem(consentKey) === 'yes';
}

function pending(): [EventName, Fields][] {
  try {
    const queue = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(queue) ? queue.slice(-40) : [];
  } catch { return []; }
}

export function stopEvents() {
  stopped = true;
  sink = undefined;
  try { sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
}

export function enableEvents(send: Sink) {
  stopped = false;
  sink = send;
  const queue = pending();
  try { sessionStorage.removeItem(storageKey); } catch { return; }
  for (const entry of queue) {
    if (Array.isArray(entry) && events.includes(entry[0]) && entry[1]) trackEvent(entry[0], entry[1]);
  }
}

export function trackEvent(name: EventName, fields: Fields = {}) {
  if (import.meta.env.MODE !== 'worker' || !import.meta.env.PROD) return;
  try {
    if (location.origin !== 'https://aitankarena.com' || window.top !== window) return;
    if (!consented()) return stopEvents();
    if (stopped || !events.includes(name)) return;
    const params = clean(fields);
    if (sink) sink(name, params);
    else {
      // No third-party scripts on replay/invite URLs. Discard on tab close.
      const queue = pending();
      queue.push([name, params]);
      sessionStorage.setItem(storageKey, JSON.stringify(queue.slice(-40)));
    }
  } catch { /* Analytics must never interrupt play. */ }
}
