import {t} from './i18n';
import { LANDSCAPE, PORTRAIT, MODELS, POWER_KINDS } from './config';
import { Tank } from './game';
import { generateMaze } from './maze';
import { Renderer, type Scene } from './render';
import { title, type Replay } from './replay';

// A private scene is only drawn, never stepped. The same clock drives seeking and export.
export class ReplayScene {
  readonly canvas = document.createElement('canvas');
  private renderer = new Renderer(this.canvas);
  private scene: Scene;
  readonly duration: number;
  constructor(
    readonly clip: Replay,
    thumbnail = false,
  ) {
    const world = clip.portrait ? PORTRAIT : LANDSCAPE;
    const maze = generateMaze(clip.seed, world);
    this.scene = {
      world,
      maze,
      walls: maze.walls,
      phase: 'ending',
      elapsed: 0,
      countdownT: 0,
      shake: 0,
      tanks: MODELS.map((m, i) => new Tank(i, m)),
      particles: [],
      decals: [],
      bullets: [],
      pickups: [],
      floaters: [],
    };
    this.renderer.resize(
      thumbnail ? (clip.portrait ? 214 : 420) / Math.min(window.devicePixelRatio || 1, 2) : world.w,
      world,
    );
    this.duration = Math.max(1, clip.frames.at(-1)!.t - clip.frames[0].t);
  }

  draw(progress: number) {
    const c = this.clip,
      g = this.scene;
    // Reserve the last third for the final half second, then hold the impact.
    const slow = Math.min(500, this.duration / 2);
    const time =
      c.v === 2
        ? c.frames[0].t + progress * this.duration
        : c.frames[0].t +
          (progress < 0.56
            ? (progress / 0.56) * (this.duration - slow)
            : this.duration - slow + Math.min(1, (progress - 0.56) / 0.3) * slow);
    let index = 0,
      end = c.frames.length;
    while (index + 1 < end) {
      const mid = (index + end) >>> 1;
      if (c.frames[mid].t <= time + 0.01) index = mid;
      else end = mid;
    }
    const frame = c.frames[index];
    frame.tanks.forEach(([x, y, a, alive, s, p, b, h], i) => {
      Object.assign(g.tanks[i], {
        x,
        y,
        angle: a / 1000,
        alive: !!alive,
        stealthT: s / 1000,
        phaseT: p / 1000,
        berserkT: b / 1000,
        reviveT: h / 1000,
      });
    });
    g.pickups = frame.items.map(([kind, x, y], id) => ({ id, x, y, kind: POWER_KINDS[kind], age: 0 }));
    g.bullets = frame.shots.map(([, owner, x, y, a, phase]) => {
      const m = MODELS[owner];
      return {
        x,
        y,
        dx: Math.cos(a / 1000),
        dy: Math.sin(a / 1000),
        color: m.color,
        dark: m.dark,
        phase: !!(phase & 1),
      };
    });
    this.renderer.draw(g, { time: time / 1000, playerId: c.player });
    if (c.v === 2) return;
    const ctx = this.canvas.getContext('2d')!;
    ctx.save();
    ctx.fillStyle = 'rgba(8,15,35,.32)';
    ctx.fillRect(0, 0, g.world.w, g.world.h);
    const ring = (x: number, y: number, r: number, color: string) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.lineWidth = 3;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    const source = g.tanks[c.killer],
      target = g.tanks[c.victim];
    ring(source.x, source.y, 21, '#ffda48');
    ring(target.x, target.y, 21, '#ff4949');
    const shot = frame.shots.find((b) => b[0] === c.bullet);
    const impact = frame === c.frames.at(-1);
    if (shot || impact) {
      const [x, y] = shot ? [shot[2], shot[3]] : c.hit;
      const bounced = impact || (shot && shot[5] >= 2);
      if (c.via && bounced) ring(...c.via, 10, '#fff');
      ctx.beginPath();
      ctx.moveTo(...c.from);
      if (c.via && bounced) ctx.lineTo(...c.via);
      ctx.lineTo(x, y);
      ctx.strokeStyle = '#612b00';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.setLineDash([10, 4]);
      ctx.strokeStyle = '#ffdb38';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 16;
      ctx.shadowColor = '#ff7600';
      ctx.fillStyle = '#fff6af';
      ctx.beginPath();
      ctx.arc(x, y, impact ? 12 : 6, 0, Math.PI * 2);
      ctx.fill();
      if (impact) ring(x, y, 16 + Math.max(0, progress - 0.86) * 155, '#fff1a3');
    }
    ctx.restore();
  }
}

export function videoType() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return;
  return ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
}

// Wins play once at game speed. Short clips play twice. Stop if hidden so throttled tabs
// cannot silently produce a long frozen recording.
export async function exportVideo(scene: ReplayScene, signal: AbortSignal, updatePosition: (p: number) => void) {
  const mimeType = videoType();
  if (!mimeType) throw Error('Video export unavailable');
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d')!;
  const stream = canvas.captureStream(30);
  try {
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4500000 });
    const parts: Blob[] = [];
    const finished = new Promise<void>((resolve, reject) => {
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      rec.onerror = () => reject(Error('Recording failed'));
      rec.onstop = () => resolve();
    });
    const c = scene.clip,
      h = (720 * scene.canvas.height) / scene.canvas.width;
    const duration = c.v === 2 ? scene.duration : 7000;
    function draw(ms: number) {
      const progress = c.v === 2 ? ms / duration : ms < 3000 ? ms / 3000 : (ms - 3000) / 4000;
      scene.draw(progress);
      updatePosition(progress);
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, 720, 1280);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffc93c';
      ctx.font = '46px "Russo One", sans-serif';
      ctx.fillText(t(title(c)).toUpperCase(), 360, 590 - h / 2, 690);
      ctx.drawImage(scene.canvas, 0, 640 - h / 2, 720, h);
      // Watermark disabled for everyone. Restore the matchup import if this becomes a Premium option.
      /*
      ctx.fillStyle = '#fff';
      ctx.font = '36px "Russo One", sans-serif';
      ctx.fillText(matchup(c), 360, 700 + h / 2);
      ctx.fillStyle = '#ffc93c';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText('aitankarena.com', 360, 750 + h / 2);
      */
    }
    draw(0);
    rec.start();
    const start = performance.now();
    const stop = () => {
      if (rec.state !== 'inactive') rec.stop();
    };
    const timer = setInterval(() => {
      const ms = performance.now() - start;
      if (ms >= duration) stop();
      else draw(ms);
    }, 1000 / 30);
    document.addEventListener('visibilitychange', stop);
    signal.addEventListener('abort', stop);
    try {
      await finished;
    } finally {
      clearInterval(timer);
      signal.removeEventListener('abort', stop);
      document.removeEventListener('visibilitychange', stop);
    }
    if (signal.aborted || !parts.length || performance.now() - start < duration - 100) throw Error('Interrupted');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(parts, { type: mimeType }));
    a.download = (c.v === 2 ? 'ai-tank-arena-win.' : 'ai-tank-arena.') + (mimeType.includes('mp4') ? 'mp4' : 'webm');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
