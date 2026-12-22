import { t as tr, homePath, locale } from './i18n';
// Share: result card image + challenge link + ready-made invite text.
import { MODELS, ROUNDS_PER_SERIES, type ModelDef, type ModelId } from './config';
import type { Tank } from './game';
import { drawTank, roundRect } from './render';
import type { Stats } from './storage';

export const SITE_URL = 'https://aitankarena.com'+homePath;
export const CARD_W = 1200;
export const CARD_H = 630; // Open Graph ratio — previews nicely on X / Facebook / Discord

export interface ShareSeries {
  player: ModelId;
  round: number; // current round number (1-based)
  done: number; // rounds finished
  wins: Record<ModelId, number>;
  youWins: number;
  youKills: number;
  seed: number;
}

export interface ShareData {
  series: ShareSeries | null;
  stats: Stats;
  favourite: ModelDef; // last picked / current tank
}

export function challengeUrl(seed: number | null): string {
  return seed === null ? SITE_URL : `${SITE_URL}?challenge=${seed.toString(36)}`;
}

/** Read `?challenge=` from the current URL (base-36 seed), or null. */
export function readChallengeSeed(): number | null {
  const raw = new URLSearchParams(location.search).get('challenge');
  if (!raw || !/^[0-9a-z]{1,8}$/i.test(raw)) return null;
  const n = parseInt(raw, 36);
  return Number.isFinite(n) ? n >>> 0 : null;
}

export function shareText(d: ShareData): string {
  const s = d.series;
  if (locale !== 'en') {
    if (s?.done) return s.youWins ? tr('inviteWin',s.youWins,s.done,MODELS.find(m=>m.id===s.player)!.name) : tr('inviteLoss',s.done);
    const y = d.stats.you;
    return y.rounds ? tr('inviteStats',Math.round(y.wins*100/y.rounds),y.kills) : tr('invite');
  }
  if (s && s.done > 0 && s.youWins === 0) {
    return `I got wiped out in ${s.done} straight rounds 💥 AI Tank Arena is brutal — can you survive my maze?`;
  }
  if (s && s.done > 0) {
    return `I survived ${s.youWins}/${s.done} rounds as ${MODELS.find((m) => m.id === s.player)!.name} 💥 Can you beat my AI Tank Arena run?`;
  }
  const y = d.stats.you;
  if (y.rounds > 0) {
    const rate = Math.round((y.wins / y.rounds) * 100);
    return `Only ${rate}% win rate and ${y.kills} kills so far 💥 Can you beat GPT, Claude, DeepSeek, Gemini & Grok?`;
  }
  return 'I just entered AI Tank Arena 💥 Five AI tanks, ricochet bullets, one hit kills — can you save my run?';
}

export function reviveShareText(killer: string): string {
  return `${killer} got me again! 💥 Only 1 of 5 tanks survives this maze — click to revive me, then try it yourself.`;
}

/** Draws the share card. */
export function drawCard(canvas: HTMLCanvasElement, d: ShareData) {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  const m = d.series ? MODELS.find((x) => x.id === d.series!.player)! : d.favourite;

  // background
  const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, '#1b2750');
  bg.addColorStop(1, '#0b1020');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 2;
  for (let x = -CARD_H; x < CARD_W; x += 16) { ctx.beginPath(); ctx.moveTo(x, CARD_H); ctx.lineTo(x + CARD_H, 0); ctx.stroke(); }
  const glow = ctx.createRadialGradient(330, 360, 20, 330, 360, 330);
  glow.addColorStop(0, hexA(m.color, 0.55));
  glow.addColorStop(1, hexA(m.color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // logo
  ctx.save();
  ctx.translate(60, 52);
  ctx.rotate(-0.07);
  ctx.fillStyle = '#9a6b00';
  roundRect(ctx, 0, 6, 74, 54, 10); ctx.fill();
  ctx.fillStyle = '#ffc93c';
  roundRect(ctx, 0, 0, 74, 54, 10); ctx.fill();
  ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#2a1a00';
  ctx.font = '38px "Russo One", Impact, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('AI', 37, 29);
  ctx.restore();
  text(ctx, 'TANK ARENA', 150, 92, 46, '#ffffff', 'left', 6);

  // hero tank
  ctx.save();
  ctx.translate(330, 370);
  ctx.scale(7.2, 7.2);
  const fake = { x: 0, y: 0, angle: -Math.PI / 2 - 0.35, model: m, tread: 0, recoil: 0 } as unknown as Tank;
  drawTank(ctx, fake, false);
  ctx.restore();
  text(ctx, m.name, 330, 560, 44, m.light, 'center', 5);

  // right column: headline + stats
  const x0 = 620;
  const s = d.series;
  let kicker: string, headline: string, stats: [string, string][];
  if (s && s.done > 0) {
    const finished = s.done >= ROUNDS_PER_SERIES;
    kicker = finished ? tr('Series Complete').toUpperCase() : `${tr('ROUND')} ${s.done} / ${ROUNDS_PER_SERIES}`;
    headline = locale!=='en' ? `${s.youWins} ${tr('Wins')}` : `${s.youWins} WIN${s.youWins === 1 ? '' : 'S'}`;
    const best = Math.max(...MODELS.map((x) => s.wins[x.id]));
    const champ = finished && s.youWins === best && MODELS.filter((x) => s.wins[x.id] === best).length === 1;
    stats = [[tr('Kills'), String(s.youKills)], [tr('Rounds'), `${s.done}`], [champ ? tr('Champion') : tr('Bot wins'), champ ? '★' : String(s.done - s.youWins)]];
  } else {
    const y = d.stats.you;
    kicker = tr('MY RECORD');
    headline = y.rounds ? `${Math.round((y.wins / y.rounds) * 100)}% ${tr('Wins')}` : tr('READY TO ROLL');
    stats = [[tr('Kills'), String(y.kills)], [tr('Rounds'), String(y.rounds)], [tr('Best streak'), String(y.bestStreak)]];
  }
  text(ctx, kicker, x0, 200, 24, '#ffc93c', 'left', 0, '700 24px Rajdhani, sans-serif', 4);
  text(ctx, headline, x0, 290, 86, '#ffffff', 'left', 8);
  stats.forEach(([label, value], i) => {
    const bx = x0 + i * 182, by = 330;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(ctx, bx, by, 166, 112, 16); ctx.fill();
    ctx.strokeStyle = '#2b3759'; ctx.lineWidth = 3; ctx.stroke();
    text(ctx, value, bx + 83, by + 64, 46, '#ffc93c', 'center', 4);
    text(ctx, label.toUpperCase(), bx + 83, by + 96, 18, '#8d9abb', 'center', 0, '700 18px Rajdhani, sans-serif', 2);
  });
  text(ctx, tr('Can you beat the bots?'), x0, 520, 34, '#e8edf8', 'left', 4);
  text(ctx, 'aitankarena.com', x0, 566, 26, '#ffc93c', 'left', 0, '700 28px Rajdhani, sans-serif', 1);
}

function text(
  ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string,
  align: CanvasTextAlign, shadow = 0, font = `${size}px "Russo One", Impact, sans-serif`, spacing = 0,
) {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx && spacing) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${spacing}px`;
  if (shadow) { ctx.fillStyle = '#000'; ctx.fillText(s, x, y + shadow, align === 'center' ? 165 : 550); }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y, align === 'center' ? 165 : 550);
  ctx.restore();
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function cardBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((r) => canvas.toBlob((b) => r(b), 'image/png'));
}

const SOCIAL: { id: string; label: string; url: (text: string, link: string) => string }[] = [
  { id: 'x', label: 'X', url: (t, l) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(l)}` + (t ? '&text=' + encodeURIComponent(t) : '') },
  { id: 'reddit', label: 'Reddit', url: (t, l) => `https://www.reddit.com/submit?url=${encodeURIComponent(l)}` + (t ? '&title=' + encodeURIComponent(t) : '') },
  { id: 'whatsapp', label: 'WhatsApp', url: (t, l) => `https://wa.me/?text=${encodeURIComponent(t ? `${t} ${l}` : l)}` },
  { id: 'facebook', label: 'Facebook', url: (_t, l) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(l)}` },
];

const socialMarks: Record<string, string> = {
  x: '<path d="M3 3h5.5L21 21h-5.5zM3 21l7.6-8.7M13.4 9.7 20 3" stroke="currentColor" stroke-width="1.6" fill="none"/>',
  facebook: '<path d="M14 23V13h3.4l.6-4H14V6.6c0-1.2.4-1.9 2.1-1.9H18V1.2C17.5 1.1 16.3 1 15 1c-3.3 0-5.4 2-5.4 5.5V9H6v4h3.6v10z"/>',
  whatsapp: '<path d="M3 21l1.4-4.7a9.3 9.3 0 1 1 3.4 3.4Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 6.8c.5-.3 1.1-.2 1.3.3l1 2.3c.2.5-.4 1-.9 1.6.8 1.7 2.1 2.9 3.9 3.5l1.2-1.4c.3-.3 2.9 1 3 1.4.3 1.3-1 2.7-2.6 2.6-3.7-.3-8.4-4.6-8.3-8.1 0-.9.7-1.8 1.4-2.2"/>',
  reddit: '<path d="m12 9 1.6-6 4.5 1" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="19" cy="4" r="2"/><circle cx="3.5" cy="12" r="2.6"/><circle cx="20.5" cy="12" r="2.6"/><ellipse cx="12" cy="14.5" rx="9" ry="6.4"/><g fill="#ff4500"><circle cx="8.5" cy="13.5" r="1.5"/><circle cx="15.5" cy="13.5" r="1.5"/></g><path d="M9 17q3 2 6 0" stroke="#ff4500" stroke-width="1.3" fill="none"/>',
};

export function channelButtons(onShare: (destination: (url: string) => string, method: string) => void) {
  const channels = document.createElement('div');
  channels.className = 'share-socials';
  for (const sc of SOCIAL) {
    const button = document.createElement('button');
    button.className = 'soc-' + sc.id;
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${socialMarks[sc.id]}</svg>`;
    button.append(sc.label);
    button.onclick = () => onShare(url => sc.url('', url), sc.id);
    channels.append(button);
  }
  return channels;
}

export function socialLinks(text: string, link: string, icons = false) {
  const socials = document.createElement('div');
  socials.className = 'share-socials';
  for (const sc of SOCIAL) {
    const a = document.createElement('a');
    a.className = `soc soc-${sc.id}`;
    a.href = sc.url(text, link);
    a.target = '_blank';
    a.rel = 'noopener';
    if (icons) a.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${socialMarks[sc.id]}</svg>`;
    a.append(sc.label);
    socials.append(a);
  }
  return socials;
}
