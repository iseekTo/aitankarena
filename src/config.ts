// ───────────────────────── Arena geometry ─────────────────────────
/**
 * A maze is generated on a cols × rows grid of `cell` squares. Landscape phones
 * play 7×5 (840×600); portrait phones play the transposed 5×7 (600×840) so the
 * tanks stay the same size instead of being shrunk to fit a letterbox.
 */
export interface World {
  readonly w: number;
  readonly h: number;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
}
export const LANDSCAPE: World = { w: 840, h: 600, cols: 7, rows: 5, cell: 120 };
export const PORTRAIT: World = { w: 600, h: 840, cols: 5, rows: 7, cell: 120 };
// Legacy aliases: the default (landscape) arena.
export const W = LANDSCAPE.w;
export const H = LANDSCAPE.h;
export const WALL_T = 6;
export const LOOP_RATIO = 0.34;

// ───────────────────────── Tanks ─────────────────────────
export const TANK_R = 12; // collision radius vs walls / tanks
export const TANK_HIT_R = 12; // radius used for bullet hits
export const TANK_SPEED = 100; // px/s
export const TANK_REVERSE_SPEED = 80;
export const TURN_RATE = 3.6; // rad/s (classic mode + AI)
export const DIRECT_TURN_RATE = 11; // rad/s (direct mode auto-turn)
export const MUZZLE_DIST = 19;

// ───────────────────────── Bullets ─────────────────────────
export const BULLET_R = 3.5;
export const BULLET_LIFE = 8;
export const BULLET_MAX_BOUNCES = 1; // bounce once, dissipate on 2nd wall contact
export const FIRE_COOLDOWN = 0.45; // no ammo cap; your own bullets never hurt you

export type BulletSpeedKey = 'slow' | 'fast' | 'ultra';
export const BULLET_SPEEDS: Record<BulletSpeedKey, number> = { slow: 185, fast: 275, ultra: 390 };

// ───────────────────────── Power-ups ─────────────────────────
export type PowerKind = 'stealth' | 'phase' | 'berserk';
export const POWER_KINDS: PowerKind[] = ['stealth', 'phase', 'berserk'];
export const POWER_SCHEDULE = [15, 30, 50]; // pickups drop at these round times (s)
export const POWER_DURATION = 5; // each effect lasts 5 s
export const POWER_MAX_ON_MAP = 3;
export const PICKUP_R = 12;
export const BERSERK_BULLET_MUL = 1.6;
export const POWERS: Record<PowerKind, { name: string; color: string; dark: string; desc: string }> = {
  stealth: { name: 'STEALTH', color: '#38BDF8', dark: '#0B4A6B', desc: 'Invisible to enemies' },
  phase: { name: 'PHASE', color: '#A3E635', dark: '#3F6212', desc: 'Bullets pass through walls' },
  berserk: { name: 'BERSERK', color: '#F43F5E', dark: '#7F1230', desc: 'Invincible + faster bullets' },
};

// ───────────────────────── Match flow ─────────────────────────
export const ROUND_TIME = 120;
export const ROUNDS_PER_SERIES = 10;
export const COUNTDOWN = 1.8;
export const END_DELAY = 1.3;
export const DT = 1 / 60;

export type Difficulty = 'easy' | 'normal' | 'hard';
export type MoveMode = 'direct' | 'classic';

// ───────────────────────── Roster ─────────────────────────
export type ModelId = 'gpt' | 'claude' | 'deepseek' | 'gemini' | 'grok';

export interface ModelDef {
  id: ModelId;
  name: string;
  color: string;
  dark: string;
  light: string;
  tag: string;
  desc: string;
}

// Names/colours are data so a platform build can swap them for code names.
export const MODELS: ModelDef[] = [
  {
    id: 'gpt', name: 'GPT', color: '#D93829', dark: '#7A1A12', light: '#F3A097',
    tag: 'BALANCED', desc: 'Patrols mid-range and trades shots evenly. Never overcommits.',
  },
  {
    id: 'claude', name: 'Claude', color: '#2E8B57', dark: '#14482B', light: '#8FD3AC',
    tag: 'TACTICIAN', desc: 'Elite dodging. Hugs cover and lands sneaky bank shots.',
  },
  {
    id: 'deepseek', name: 'DeepSeek', color: '#2563EB', dark: '#11307A', light: '#9DB9F7',
    tag: 'AGGRESSOR', desc: 'Closes in fast. Wide firing window, relentless pressure.',
  },
  {
    id: 'gemini', name: 'Gemini', color: '#7C3AED', dark: '#3E1A7D', light: '#C4A6F8',
    tag: 'SKIRMISHER', desc: 'Never stops moving. Flanks, kites and keeps its distance.',
  },
  {
    id: 'grok', name: 'Grok', color: '#E8730C', dark: '#7A3A04', light: '#F9B776',
    tag: 'MAVERICK', desc: 'Unpredictable. Loves risky ricochets and sudden flanks.',
  },
];

export const MODEL_BY_ID = Object.fromEntries(MODELS.map((m) => [m.id, m])) as Record<ModelId, ModelDef>;

// Display order only. The game and saved replays rely on the original MODELS order.
export const TABLE_ORDER: ModelId[] = ['gemini', 'gpt', 'deepseek', 'grok', 'claude'];
