import { generateMaze } from '../../../src/maze.ts';
import { writeFileSync } from 'node:fs';

const P = {
  bg: '#0b1020', card: '#10172b', panel: '#161e33', line: '#2b3759',
  text: '#e8edf8', muted: '#8d9abb', accent: '#ffc93c', danger: '#ff5a4e', ok: '#3ddc84', blue: '#38BDF8',
};
const MODELS = [
  { short: 'GPT', color: '#D93829', dark: '#7A1A12', light: '#F3A097' },
  { short: 'CLD', color: '#2E8B57', dark: '#14482B', light: '#8FD3AC' },
  { short: 'DSK', color: '#2563EB', dark: '#11307A', light: '#9DB9F7' },
  { short: 'GEM', color: '#7C3AED', dark: '#3E1A7D', light: '#C4A6F8' },
  { short: 'GRK', color: '#E8730C', dark: '#7A3A04', light: '#F9B776' },
];
const DISPLAY = `font-family="Russo One, Impact, Arial Black, sans-serif"`;
const BODY = `font-family="Rajdhani, Arial Narrow, system-ui, sans-serif"`;
const CN = `font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"`;
const n1 = (n: number) => Math.round(n);
const r2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
type Rect = { x: number; y: number; w: number; h: number };

/* ── primitives ─────────────────────────────────────────── */
function floor(w: number, h: number, walls: Rect[], grid = 30) {
  let s = `<rect width="${w}" height="${h}" fill="#EEF1F6"/>`;
  for (let gx = 0; gx <= w; gx += grid) s += `<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="${gx % 120 === 0 ? '#DCE2EC' : '#E7EBF2'}" stroke-width="1"/>`;
  for (let gy = 0; gy <= h; gy += grid) s += `<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="${gy % 120 === 0 ? '#DCE2EC' : '#E7EBF2'}" stroke-width="1"/>`;
  for (const q of walls) s += `<rect x="${r2(q.x)}" y="${r2(q.y)}" width="${r2(q.w)}" height="${r2(q.h)}" fill="#283043" stroke="#46516B" stroke-width="1"/>`;
  return s;
}

function tank(x: number, y: number, angle: number, m: typeof MODELS[0], ring?: { color: string; dash: string }) {
  const deg = (angle * 180) / Math.PI;
  let s = `<g transform="translate(${r2(x)} ${r2(y)}) rotate(${r2(deg)})">`;
  if (ring) s += `<circle r="19" fill="none" stroke="${ring.color}" stroke-width="2.8" stroke-dasharray="${ring.dash}" stroke-linecap="round" opacity="0.95"/>`;
  s += `<rect x="-13" y="-10" width="5" height="20" rx="1.8" fill="#1D2230"/><rect x="8" y="-10" width="5" height="20" rx="1.8" fill="#1D2230"/>`;
  s += `<rect x="-8" y="-11" width="16" height="22" rx="3" fill="${m.color}" stroke="${m.dark}" stroke-width="1.7"/>`;
  s += `<rect x="-2" y="-18" width="4" height="15" rx="1" fill="${m.dark}"/>`;
  s += `<circle r="5.2" fill="${m.color}" stroke="${m.dark}" stroke-width="1.7"/>`;
  s += `<circle cx="-1.4" cy="-1.6" r="1.5" fill="${m.light}" opacity="0.9"/>`;
  return s + '</g>';
}

function pill(x: number, y: number, text: string, o: { color?: string; border?: string; size?: number; pad?: number; fill?: string; family?: string; anchor?: 'start' | 'end' } = {}) {
  const size = o.size ?? 15, pad = o.pad ?? 11, h = size + 14;
  const w = text.length * size * (o.family === DISPLAY ? 0.66 : 0.59) + pad * 2;
  const bx = o.anchor === 'end' ? -w : 0;
  return `<g transform="translate(${r2(x)} ${r2(y)})">
    <rect x="${bx}" width="${r2(w)}" height="${h}" rx="${h / 2}" fill="${o.fill ?? '#131a2e'}" stroke="${o.border ?? P.line}" stroke-width="2"/>
    <text x="${r2(bx + w / 2)}" y="${r2(h / 2 + size * 0.35)}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${o.color ?? P.text}" ${o.family ?? BODY} letter-spacing="0.04em">${esc(text)}</text>
  </g>`;
}

function cn(x: number, y: number, text: string, color = P.muted, size = 15, anchor: 'start' | 'middle' | 'end' = 'start', weight = 600) {
  return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" ${CN}>${esc(text)}</text>`;
}

function zoneBox(x: number, y: number, w: number, h: number, W: number, H: number, id: string) {
  const t = 11;
  let s = `<defs><pattern id="${id}" width="14" height="14" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
      <rect width="14" height="14" fill="${P.danger}" fill-opacity="0.07"/>
      <line x1="0" y1="0" x2="0" y2="14" stroke="${P.danger}" stroke-opacity="0.26" stroke-width="2"/></pattern></defs>`;
  s += `<path fill="url(#${id})" fill-rule="evenodd" d="M0 0H${W}V${H}H0Z M${r2(x)} ${r2(y)}H${r2(x + w)}V${r2(y + h)}H${r2(x)}Z"/>`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="#0b1020" fill-opacity="0.10" mask="url(#m${id})"/>`;
  s += `<mask id="m${id}"><rect width="${W}" height="${H}" fill="#fff"/><rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="#000"/></mask>`;
  s += `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="none" stroke="${P.danger}" stroke-width="3"/>`;
  s += `<rect x="${r2(x - 5)}" y="${r2(y - 5)}" width="${r2(w + 10)}" height="${r2(h + 10)}" fill="none" stroke="${P.danger}" stroke-opacity="0.20" stroke-width="10"/>`;
  for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
    s += `<path d="M${r2(cx + sx * t)} ${r2(cy)}H${r2(cx)}V${r2(cy + sy * t)}" fill="none" stroke="${P.danger}" stroke-width="6"/>`;
  }
  return s;
}

function zonePreview(x: number, y: number, w: number, h: number) {
  return `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="${P.danger}" fill-opacity="0.05" stroke="${P.danger}" stroke-opacity="0.75" stroke-width="3" stroke-dasharray="14 10"/>
    <text x="${r2(x + w / 2)}" y="${r2(y - 12)}" text-anchor="middle" font-size="13" font-weight="700" fill="${P.danger}" ${BODY}>NEXT ZONE · 虚线预告</text>`;
}

/* ═══════════════ Figure 1 · portrait ═══════════════ */
function figurePortrait(): string {
  const maze = generateMaze(777);
  const W = 390, H = 844, oy0 = 62;
  const aw = 356;
  const landH = (aw * 600) / 840;   // 261.4
  const portH = (aw * 840) / 600;   // 512.4
  let s = '';

  const frame = (ox: number) => `<rect x="${ox - 9}" y="${oy0 - 9}" width="${W + 18}" height="${H + 18}" rx="40" fill="#05070d" stroke="#2b3759" stroke-width="2"/>
    <rect x="${ox}" y="${oy0}" width="${W}" height="${H}" rx="30" fill="#0b1020"/>`;

  const controls = (ox: number, cy: number) =>
    `<circle cx="${ox + 78}" cy="${cy}" r="54" fill="rgba(20,28,50,0.55)" stroke="rgba(20,28,50,0.7)" stroke-width="3"/>
     <circle cx="${ox + 78}" cy="${cy}" r="23" fill="#2b3962" stroke="#0a0f1d" stroke-width="3"/>
     <circle cx="${ox + W - 66}" cy="${cy}" r="44" fill="#f5a800" stroke="#0a0f1d" stroke-width="4"/>
     <text x="${ox + W - 66}" y="${cy + 8}" text-anchor="middle" font-size="16" fill="#2a1a00" ${DISPLAY}>FIRE</text>`;

  /* A — landscape world letterboxed */
  {
    const ox = 60;
    s += frame(ox);
    s += pill(ox + 14, oy0 + 22, 'ROUND 3 / 10', { size: 13, pad: 10, family: DISPLAY });
    s += pill(ox + W - 14, oy0 + 22, '2:00.0', { size: 13, pad: 12, family: DISPLAY, color: P.accent, border: '#5b4400', anchor: 'end' });
    const ay = oy0 + (H - landH) / 2 + 6;
    s += `<rect x="${ox + 12}" y="${r2(ay - 6)}" width="${aw + 12}" height="${r2(landH + 12)}" rx="10" fill="#1d2643" stroke="#0a0f1d" stroke-width="3"/>`;
    s += `<g transform="translate(${ox + 18} ${r2(ay)}) scale(${aw / 840})">${floor(840, 600, maze.walls)}`;
    s += tank(120, 120, 0.6, MODELS[0]) + tank(700, 130, 2.6, MODELS[1]) + tank(300, 470, -0.8, MODELS[3]) + tank(560, 430, 3.2, MODELS[4]) + tank(420, 300, 1.5, MODELS[2]);
    s += `</g>`;
    s += controls(ox, oy0 + H - 92);
    s += cn(ox + W / 2, oy0 - 26, 'A · 把横版战场塞进竖屏', P.danger, 17, 'middle', 700);
    s += cn(ox + W / 2, oy0 + H + 34, `战场 ${aw}×${n1(landH)} · 坦克直径 10.2px`, P.danger, 15, 'middle');
    s += cn(ox + W / 2, oy0 + H + 56, `上下空 ${n1((H - landH) / 2)}px · 屏幕利用率 27%`, P.muted, 13, 'middle');
  }

  /* B — transposed 5×7 world */
  {
    const ox = 560;
    s += frame(ox);
    s += pill(ox + 14, oy0 + 22, 'ROUND 3 / 10', { size: 13, pad: 10, family: DISPLAY });
    s += `<circle cx="${ox + W - 40}" cy="${oy0 + 35}" r="16" fill="#131a2e" stroke="${P.line}" stroke-width="2"/>`;
    s += `<path d="M${ox + W - 45} ${oy0 + 29}v12M${ox + W - 39} ${oy0 + 29}v12" stroke="#e8edf8" stroke-width="2.4" stroke-linecap="round"/>`;
    s += `<circle cx="${ox + W - 80}" cy="${oy0 + 35}" r="16" fill="#131a2e" stroke="${P.line}" stroke-width="2"/>`;
    s += `<circle cx="${ox + W - 80}" cy="${oy0 + 35}" r="5" fill="none" stroke="#e8edf8" stroke-width="2.4"/><circle cx="${ox + W - 80}" cy="${oy0 + 35}" r="1.6" fill="#e8edf8"/>`;
    s += `<text x="${ox + 16}" y="${oy0 + 88}" font-size="30" fill="${P.text}" ${DISPLAY}>1:32.4</text>`;
    s += pill(ox + W - 14, oy0 + 64, 'ZONE 2 · 0:12', { size: 13, pad: 10, color: P.danger, border: '#5b201c', anchor: 'end' });
    for (let i = 0; i < 5; i++) {
      const cx = ox + 16 + i * 72, cy = oy0 + 106, m = MODELS[i], alive = i !== 1;
      s += `<rect x="${cx}" y="${cy}" width="64" height="30" rx="8" fill="${i === 4 ? '#1c2541' : '#131a2e'}" stroke="${i === 4 ? P.accent : P.line}" stroke-width="2" opacity="${alive ? 1 : 0.45}"/>`;
      s += `<circle cx="${cx + 13}" cy="${cy + 15}" r="5" fill="${alive ? m.color : '#585E6E'}"/>`;
      s += `<text x="${cx + 22}" y="${cy + 20}" font-size="11" fill="${alive ? P.text : P.muted}" ${BODY} font-weight="700">${m.short}</text>`;
      s += `<text x="${cx + 56}" y="${cy + 20}" font-size="11" fill="${P.muted}" text-anchor="end" ${BODY} font-weight="700">K${i === 4 ? 2 : i % 2}</text>`;
    }
    const ay = oy0 + 146;
    s += `<rect x="${ox + 12}" y="${ay - 6}" width="${aw + 12}" height="${r2(portH + 12)}" rx="12" fill="#1d2643" stroke="#0a0f1d" stroke-width="3"/>`;
    s += `<g transform="translate(${ox + 18} ${ay}) scale(${aw / 600})">${floor(600, 840, maze.walls.map((q) => ({ x: q.y, y: q.x, w: q.h, h: q.w })))}`;
    s += tank(90, 120, 1.2, MODELS[4], { color: P.accent, dash: '7 5' });
    s += tank(140, 620, 0.2, MODELS[0]) + tank(470, 700, 2.8, MODELS[1]) + tank(300, 300, -0.9, MODELS[2]) + tank(460, 380, 3.3, MODELS[3]);
    s += `</g>`;
    s += controls(ox, oy0 + H - 78);
    s += cn(ox + W / 2, oy0 - 26, 'B · 竖屏专用战场（推荐）', P.ok, 17, 'middle', 700);
    s += cn(ox + W / 2, oy0 + H + 34, `战场 ${aw}×${n1(portH)} · 坦克直径 14.2px（横屏 12.5px）`, P.ok, 15, 'middle');
    s += cn(ox + W / 2, oy0 + H + 56, '触控区在战场下方 · 不遮挡地图', P.muted, 13, 'middle');
  }

  /* annotations */
  const ax = 1000, aw2 = 380;
  let a = `<text x="${ax}" y="86" font-size="20" fill="${P.text}" ${DISPLAY} letter-spacing="0.04em">PORTRAIT · 竖屏怎么放</text>`;
  a += cn(ax, 114, '同一块 390×844 屏幕，两种排法', P.muted, 14);
  const note = (i: number, y: number, k: string, title: string, lines: string[], color: string) => {
    let g = `<circle cx="${ax + 12}" cy="${y - 6}" r="13" fill="${i ? '#13361f' : '#3a1414'}" stroke="${color}" stroke-width="2"/>`;
    g += `<text x="${ax + 12}" y="${y - 1}" text-anchor="middle" font-size="14" fill="${color}" ${DISPLAY}>${k}</text>`;
    g += cn(ax + 36, y, title, P.text, 15);
    lines.forEach((ln, j) => (g += cn(ax + 36, y + 24 + j * 21, ln, P.muted, 13)));
    return g;
  };
  a += note(0, 180, 'A', '横版等比塞进去：拥挤', [
    '356×254 的战场里，坦克直径只有 10.2px，',
    '比横屏还小 12%；上下各空 295px，',
    '手指和视线都被拉远。',
  ], P.danger);
  a += note(1, 330, 'B', '战场转置成 600×840（5×7 格）', [
    '格子仍是 120，战场变成 356×498，',
    '坦克 14.2px（比横屏 +14%），格子 71px，',
    '摇杆和 FIRE 落在战场下方，不压地图。',
  ], P.ok);

  a += `<rect x="${ax}" y="470" width="${aw2}" height="214" rx="14" fill="${P.card}" stroke="${P.line}" stroke-width="2"/>`;
  a += cn(ax + 18, 500, '代价与建议', P.accent, 15, 'start', 700);
  [
    '· 出生点分区、缩圈参数、AI 目标已按长宽比重算',
    '· 迷宫生成器已参数化（5×7 / 7×5 都走同一套）',
    '· 已实现：竖屏进入即用 5×7 战场，横竖可随时切换',
    '· 触控在战场下方；HUD 压缩成一行分数条',
  ].forEach((t, i) => (a += cn(ax + 18, 530 + i * 27, t, P.muted, 13)));

  a += `<rect x="${ax}" y="712" width="${aw2}" height="112" rx="14" fill="#13361f" stroke="#1d4a35" stroke-width="2"/>`;
  a += cn(ax + 18, 744, '结论：不会拥挤（已实现）', P.ok, 15, 'start', 700);
  a += cn(ax + 18, 772, '竖屏 356×498 实测，坦克 14.2px；', P.muted, 13);
  a += cn(ax + 18, 794, '横屏仍是 7×5，两边互不影响。', P.muted, 13);

  a += `<rect x="${ax}" y="852" width="${aw2}" height="70" rx="14" fill="${P.card}" stroke="${P.line}" stroke-width="2"/>`;
  a += cn(ax + 18, 882, '对战中途转屏：暂停，本局沿用原布局', P.text, 13);
  a += cn(ax + 18, 904, '下一局自动换成新方向的战场', P.muted, 13);

  const w = 1420, h = 1010;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${P.bg}"/>${s}${a}</svg>`;
}

/* ═══════════════ Figure 2 · zone ═══════════════ */
function figureZone(): string {
  const maze = generateMaze(20261213);
  const W = 840, H = 600, S = 0.62, PW = W * S, PH = H * S;
  const phases = [
    { t: '0:18', title: '预警 · 下一环虚线预告', hud: 'ZONE 1 IN 0:03', hc: P.ok, hb: '#1d4a35', z: null as null | [number, number, number, number], preview: [160, 114, 520, 372] as [number, number, number, number] },
    { t: '0:21–1:01', title: '第一环 · 收至 62%', hud: 'SHRINK → 62%', hc: P.accent, hb: '#5b4400', z: [160, 114, 520, 372] as [number, number, number, number] },
    { t: '1:16–1:46', title: '第二环 · 收至 32%', hud: 'ZONE 2 · 32%', hc: P.danger, hb: '#5b201c', z: [285, 204, 270, 192] as [number, number, number, number] },
    { t: '2:01–2:21', title: '决赛圈 · 最后 13%', hud: 'FINAL · 13%', hc: P.danger, hb: '#5b201c', z: [345, 246, 150, 108] as [number, number, number, number] },
  ];
  const spots: [number, number, number, number][][] = [
    [[120, 120, 0.6, 0], [700, 130, 2.6, 1], [300, 470, -0.8, 2], [560, 470, 3.2, 3], [420, 300, 1.5, 4]],
    [[200, 150, 0.5, 0], [640, 150, 2.6, 1], [320, 450, -0.8, 2], [560, 430, 3.2, 3], [420, 300, 1.5, 4]],
    [[330, 250, 0.4, 0], [520, 260, 2.7, 1], [300, 440, -0.7, 2], [560, 380, 3.1, 3], [420, 320, 1.5, 4]],
    [[375, 285, 0.3, 0], [470, 300, 2.8, 1], [360, 350, -0.6, 2], [520, 330, 3.0, 3], [420, 320, 1.5, 4]],
  ];
  const colX = [46, 46 + PW + 46];
  const rowY = [152, 152 + PH + 128];
  let s = '';

  phases.forEach((ph, i) => {
    const x = colX[i % 2], y = rowY[Math.floor(i / 2)];
    s += `<g transform="translate(${x} ${y})">`;
    s += `<rect x="-12" y="-56" width="${r2(PW + 24)}" height="${r2(PH + 94)}" rx="16" fill="${P.card}" stroke="${P.line}" stroke-width="2"/>`;
    s += `<text x="0" y="-28" font-size="16" fill="${P.text}" ${DISPLAY} letter-spacing="0.03em">${ph.title}</text>`;
    s += `<text x="${r2(PW)}" y="-28" text-anchor="end" font-size="14" fill="${P.muted}" ${BODY} letter-spacing="0.1em">${ph.t}</text>`;
    s += `<g transform="scale(${S})">`;
    s += `<clipPath id="zc${i}"><rect width="${W}" height="${H}"/></clipPath><g clip-path="url(#zc${i})">`;
    s += floor(W, H, []);
    for (const q of maze.walls) s += `<rect x="${r2(q.x)}" y="${r2(q.y)}" width="${r2(q.w)}" height="${r2(q.h)}" fill="#283043" stroke="#46516B" stroke-width="1"/>`;
    if (ph.z) s += zoneBox(ph.z[0], ph.z[1], ph.z[2], ph.z[3], W, H, `zg${i}`);
    if ((ph as any).preview) s += zonePreview(...(ph as any).preview);
    for (const [tx, ty, a, mi] of spots[i]) {
      const out = ph.z ? (tx < ph.z[0] || tx > ph.z[0] + ph.z[2] || ty < ph.z[1] || ty > ph.z[1] + ph.z[3]) : false;
      s += tank(tx, ty, a, MODELS[mi]);
      if (out && mi === 3) {
        s += `<circle cx="${tx}" cy="${ty}" r="19" fill="none" stroke="${P.danger}" stroke-width="3" stroke-dasharray="9 7" stroke-linecap="round"/>`;
        s += `<g transform="translate(${tx} ${ty - 40})"><rect x="-52" y="-13" width="104" height="22" rx="11" fill="#2a0d0c" stroke="${P.danger}" stroke-width="1.5"/><text x="0" y="3" text-anchor="middle" font-size="13" font-weight="700" fill="${P.danger}" ${BODY}>OVERHEAT 1.7s</text></g>`;
      }
    }
    s += `</g></g>`;
    s += `<rect width="${r2(PW)}" height="${r2(PH)}" fill="none" stroke="#0a0f1d" stroke-width="4"/>`;
    s += pill(8, 8, ph.hud, { size: 12, pad: 9, color: ph.hc, border: ph.hb });
    s += `</g>`;
  });

  const lx = 46, ly = rowY[1] + PH + 92;
  let legend = `<g transform="translate(${lx} ${ly})">`;
  legend += `<text x="0" y="-26" font-size="15" fill="${P.text}" ${DISPLAY} letter-spacing="0.04em">RULES</text>`;
  const items: [string, string, string][] = [
    [P.danger, '圈外过热 2.5s 淘汰', '不记入任何坦克击杀'],
    [P.accent, '强化包自动迁移', '圈外的包 3s 内重刷到圈内'],
    [P.blue, '子弹不受影响', '仍按 2 次撞墙消散'],
    [P.ok, '最后一环后再收一次', '全图毒，按存活时长排名'],
  ];
  items.forEach(([c, t1, t2], i) => {
    const x = i * 292;
    legend += `<rect x="${x}" y="0" width="6" height="40" rx="3" fill="${c}"/>`;
    legend += cn(x + 16, 17, t1, P.text, 14, 'start', 700);
    legend += cn(x + 16, 38, t2, P.muted, 12);
  });
  legend += `</g>`;

  const w = 46 + PW + 46 + PW + 46, h = ly + 76;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(w)}" height="${r2(h)}" viewBox="0 0 ${r2(w)} ${r2(h)}">
    <rect width="100%" height="100%" fill="${P.bg}"/>
    ${s}${legend}
    <text x="46" y="46" font-size="20" fill="${P.text}" ${DISPLAY} letter-spacing="0.04em">SHRINKING ZONE · 缩圈四阶段</text>
    <text x="46" y="74" font-size="14" fill="${P.muted}" ${CN}>一局 2:30：18s 安全 → 3s 虚线预警 → 40s 收至 62% → 15s 喘息 → 30s 收至 32% → 15s 喘息 → 20s 决赛圈 → 9s 全图毒</text></svg>`;
}

/* ═══════════════ Figure 3 · fullscreen ═══════════════ */
function figureFullscreen(): string {
  const maze = generateMaze(4242);
  const S = 0.6, VIS_W = 844, DEV_H = 446;
  let s = '';
  const draw = (ox: number, oy: number, chrome: number, label: string, color: string, note: string) => {
    const vh = DEV_H - chrome;
    let g = `<rect x="${ox - 10}" y="${oy - 10}" width="${r2(VIS_W * S + 20)}" height="${r2(DEV_H * S + 20)}" rx="26" fill="#05070d" stroke="#2b3759" stroke-width="2"/>`;
    g += `<rect x="${ox}" y="${oy}" width="${r2(VIS_W * S)}" height="${r2(DEV_H * S)}" rx="16" fill="#0b1020"/>`;
    if (chrome) {
      g += `<rect x="${ox}" y="${oy}" width="${r2(VIS_W * S)}" height="${r2(chrome * S)}" fill="#1a2338"/>`;
      g += `<text x="${ox + 14}" y="${oy + chrome * S * 0.64}" font-size="10" fill="#8d9abb" ${BODY}>aitankarena.com</text>`;
      g += `<circle cx="${ox + VIS_W * S - 26}" cy="${oy + chrome * S * 0.34}" r="2" fill="#8d9abb"/><circle cx="${ox + VIS_W * S - 26}" cy="${oy + chrome * S * 0.34 + 5}" r="2" fill="#8d9abb"/><circle cx="${ox + VIS_W * S - 26}" cy="${oy + chrome * S * 0.34 + 10}" r="2" fill="#8d9abb"/>`;
      g += `<g stroke="${P.danger}" stroke-width="1.4"><path d="M${r2(ox - 16)} ${r2(oy)}h6M${r2(ox - 16)} ${r2(oy + chrome * S)}h6"/></g>`;
      g += `<text x="${r2(ox - 24)}" y="${r2(oy + chrome * S * 0.5 + 4)}" text-anchor="end" font-size="11" font-weight="700" fill="${P.danger}" ${BODY}>${chrome}px</text>`;
    }
    const topbarH = 40, pad = 6;
    g += `<rect x="${ox}" y="${r2(oy + chrome * S)}" width="${r2(VIS_W * S)}" height="${r2(vh * S)}" fill="#0b1020"/>`;
    g += `<rect x="${ox + 4}" y="${r2(oy + (chrome + pad) * S)}" width="${r2(VIS_W * S - 8)}" height="${r2(topbarH * S)}" rx="4" fill="#10172b" stroke="#2b3759" stroke-width="1"/>`;
    g += `<text x="${ox + 10}" y="${r2(oy + (chrome + pad + 26) * S)}" font-size="7" fill="#e8edf8" ${DISPLAY} letter-spacing="0.04em">ROUND 3 / 10</text>`;
    const availH = vh - topbarH - pad * 2 - 8 - 18;
    const cssW = Math.min(VIS_W - pad * 2 - 8 - 18, (availH * 840) / 600);
    const awS = cssW * S, ahS = ((cssW * 600) / 840) * S;
    const ax = ox + (VIS_W * S - awS) / 2, ay = oy + (chrome + topbarH + pad + 8) * S + 2;
    g += `<rect x="${r2(ax)}" y="${r2(ay)}" width="${r2(awS)}" height="${r2(ahS)}" rx="3" fill="#eef1f6"/>`;
    g += `<g transform="translate(${r2(ax)} ${r2(ay)}) scale(${awS / 840})">${floor(840, 600, maze.walls)}`;
    g += tank(120, 120, 0.6, MODELS[0]) + tank(700, 130, 2.6, MODELS[1]) + tank(300, 470, -0.8, MODELS[3]) + tank(560, 430, 3.2, MODELS[4]);
    g += `</g><rect x="${r2(ax)}" y="${r2(ay)}" width="${r2(awS)}" height="${r2(ahS)}" rx="3" fill="none" stroke="#0a0f1d" stroke-width="2"/>`;
    g += `<circle cx="${r2(ox + 74)}" cy="${r2(oy + DEV_H * S - 34)}" r="${r2(24 * S)}" fill="rgba(20,28,50,0.55)" stroke="rgba(20,28,50,0.7)" stroke-width="2"/>`;
    g += `<circle cx="${r2(ox + VIS_W * S - 62)}" cy="${r2(oy + DEV_H * S - 32)}" r="${r2(20 * S)}" fill="#f5a800" stroke="#0a0f1d" stroke-width="2.4"/>`;
    g += `<g stroke="${color}" stroke-width="1.5" stroke-dasharray="4 3"><path d="M${r2(ax)} ${r2(ay + ahS + 9)}H${r2(ax + awS)}"/><path d="M${r2(ax)} ${r2(ay + ahS + 5)}v8M${r2(ax + awS)} ${r2(ay + ahS + 5)}v8"/></g>`;
    g += `<text x="${r2(ax + awS / 2)}" y="${r2(ay + ahS + 24)}" text-anchor="middle" font-size="12" font-weight="700" fill="${color}" ${CN}>${label}</text>`;
    g += `<text x="${r2(ox + VIS_W * S / 2)}" y="${r2(oy + DEV_H * S + 30)}" text-anchor="middle" font-size="13" fill="${P.muted}" ${CN}>${note}</text>`;
    return g;
  };
  s += draw(90, 70, 56, '战场 436×311', P.muted, '现在：地址栏 / 导航栏吃掉 56px');
  s += draw(720, 70, 0, '战场 515×368', P.ok, '全屏后：同一块屏幕，战场面积 +40%（iOS 需 PWA，增益取决于工具栏高度）');
  s += `<text x="90" y="46" font-size="16" fill="${P.muted}" ${DISPLAY} letter-spacing="0.04em">BEFORE</text>`;
  s += `<text x="720" y="46" font-size="16" fill="${P.ok}" ${DISPLAY} letter-spacing="0.04em">AFTER · 已实现</text>`;
  s += cn(90, 402, '触发方式：进入对局后的任意一次触摸（DEPLOY / 战场 / 摇杆 / FIRE）。Fullscreen API 必须由用户手势启动，无法在旋转瞬间自动调用。', P.muted, 13);
  s += cn(90, 424, 'iOS Safari 不支持元素级全屏，需要 PWA（添加到主屏）才能获得同样效果；Android Chrome / 各家国产浏览器可直接生效。', P.muted, 13);

  const w = 1260, h = 450;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${P.bg}"/>${s}</svg>`;
}

writeFileSync(new URL('./portrait.svg', import.meta.url), figurePortrait());
writeFileSync(new URL('./zone.svg', import.meta.url), figureZone());
writeFileSync(new URL('./fullscreen.svg', import.meta.url), figureFullscreen());
console.log('wrote 3 figures');
