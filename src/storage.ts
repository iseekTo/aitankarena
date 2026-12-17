import { MODELS, type BulletSpeedKey, type Difficulty, type ModelId, type MoveMode } from './config';

export interface Settings {
  bulletSpeed: BulletSpeedKey;
  difficulty: Difficulty;
  moveMode: MoveMode;
  fireKeys: [string, string];
  muted: boolean;
  volume: number;
  musicOn: boolean;
  musicVolume: number;
  lastModel: ModelId;
}

export interface FirstWin { round: number; tank: ModelId }

export interface Stats {
  modelWins: Record<ModelId, number>;
  rounds: number;
  draws: number;
  you: { rounds: number; wins: number; kills: number; deaths: number; streak: number; bestStreak: number };
  firstWin?: FirstWin;
  series: number;
  seriesWon: number;
}

export const DEFAULT_FIRE_KEYS: [string, string] = ['KeyK', 'KeyC'];

const SETTINGS_KEY = 'ata.settings.v1';
const STATS_KEY = 'ata.stats.v1';

export const defaultSettings = (): Settings => ({
  bulletSpeed: 'slow', difficulty: 'normal', moveMode: 'direct', fireKeys: [...DEFAULT_FIRE_KEYS],
  muted: false, volume: 0.7, musicOn: true, musicVolume: 0.6, lastModel: 'claude',
});

export const defaultStats = (): Stats => ({
  modelWins: Object.fromEntries(MODELS.map((m) => [m.id, 0])) as Record<ModelId, number>,
  rounds: 0, draws: 0,
  you: { rounds: 0, wins: 0, kills: 0, deaths: 0, streak: 0, bestStreak: 0 },
  series: 0, seriesWon: 0,
});

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full / disabled */ }
}

export function loadSettings(): Settings {
  const s = { ...defaultSettings(), ...(read<Settings>(SETTINGS_KEY) ?? {}) };
  if (!Array.isArray(s.fireKeys) || s.fireKeys.length !== 2) s.fireKeys = [...DEFAULT_FIRE_KEYS];
  return s;
}
export const saveSettings = (s: Settings) => write(SETTINGS_KEY, s);

export function loadStats(): Stats {
  const d = defaultStats();
  const s = read<Stats>(STATS_KEY);
  if (!s) return d;
  return {
    ...d, ...s,
    firstWin: s.firstWin && Number.isSafeInteger(s.firstWin.round) && s.firstWin.round > 0 &&
      MODELS.some(m => m.id === s.firstWin?.tank) ? s.firstWin : undefined,
    modelWins: { ...d.modelWins, ...(s.modelWins ?? {}) },
    you: { ...d.you, ...(s.you ?? {}) },
  };
}
export const saveStats = (s: Stats) => write(STATS_KEY, s);
