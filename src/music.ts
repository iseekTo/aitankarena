// Procedural background music — original compositions synthesised with WebAudio.
// Style: competitive / esports anthem — wide detuned pads, brass-like leads,
// big drums with crash & tom fills, all through a generated hall reverb.

type Ev = [step: number, midi: number, len: number];

interface Chord { root: number; tones: number[] }

interface TrackDef {
  bpm: number;
  chords: Chord[]; // one per bar
  bass: (number | null)[]; // 16 steps, semitone offset from root
  bassLen: number;
  arp: number[] | null; // 16 steps, index into chord tones (+octave), -1 = rest
  arpBars: number[]; // bars where the arp plays
  lead: Ev[][]; // per bar (brass)
  kick: number[];
  snare: number[];
  hat: number[];
  crashBars: number[];
  fillBar: number; // tom fill on the last beat of this bar
  stabs: number[] | null; // brass chord stabs (steps)
  mix: { pad: number; bass: number; arp: number; lead: number; stab: number; kick: number; snare: number; hat: number; crash: number; tom: number; reverb: number };
}

const c = (root: number, ...tones: number[]): Chord => ({ root, tones });

// ── Menu: "Arena Anthem" — 92 BPM, D major, I–V–vi–IV. Wide, bright, triumphant. ──
const MENU: TrackDef = {
  bpm: 92,
  chords: [
    c(38, 62, 66, 69), c(45, 61, 64, 69), c(47, 62, 66, 71), c(43, 62, 67, 71),
    c(38, 62, 66, 69), c(45, 61, 64, 69), c(43, 62, 67, 71), c(45, 61, 64, 69),
  ],
  bass: [0, null, null, null, null, null, null, null, 0, null, null, null, 12, null, null, null],
  bassLen: 6,
  arp: [0, 1, 2, 3, 2, 1, 0, 1, 0, 1, 2, 3, 2, 1, 2, 3],
  arpBars: [4, 5, 6, 7],
  lead: [
    [[0, 74, 4], [4, 76, 4], [8, 78, 8]],
    [[0, 76, 4], [4, 74, 2], [6, 73, 2], [8, 69, 8]],
    [[0, 71, 4], [4, 74, 4], [8, 78, 6], [14, 76, 2]],
    [[0, 74, 8], [8, 71, 4], [12, 74, 4]],
    [[0, 78, 4], [4, 81, 4], [8, 83, 8]],
    [[0, 81, 4], [4, 78, 4], [8, 76, 8]],
    [[0, 79, 4], [4, 78, 4], [8, 74, 4], [12, 71, 4]],
    [[0, 73, 4], [4, 76, 4], [8, 81, 8]],
  ],
  kick: [0, 8],
  snare: [8],
  hat: [],
  crashBars: [0, 4],
  fillBar: 7,
  stabs: null,
  mix: { pad: 0.05, bass: 0.16, arp: 0.022, lead: 0.06, stab: 0, kick: 0.42, snare: 0.18, hat: 0, crash: 0.06, tom: 0.3, reverb: 0.32 },
};

// ── Battle: "Last Tank Standing" — 128 BPM, C major, I–V–vi–IV drive. Big, open, competitive. ──
const BATTLE: TrackDef = {
  bpm: 128,
  chords: [
    c(36, 60, 64, 67), c(43, 59, 62, 67), c(45, 60, 64, 69), c(41, 60, 65, 69),
    c(36, 60, 64, 67), c(43, 59, 62, 67), c(41, 60, 65, 69), c(43, 59, 62, 67),
  ],
  bass: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, null, 12, 7],
  bassLen: 1.7,
  arp: [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3],
  arpBars: [0, 1, 2, 3, 4, 5, 6, 7],
  lead: [
    [], [], [], [],
    [[0, 72, 3], [3, 76, 3], [6, 79, 2], [8, 84, 6], [14, 83, 2]],
    [[0, 79, 4], [4, 74, 4], [8, 79, 4], [12, 83, 4]],
    [[0, 81, 3], [3, 77, 3], [6, 72, 2], [8, 77, 4], [12, 81, 4]],
    [[0, 79, 6], [6, 83, 2], [8, 86, 8]],
  ],
  kick: [0, 4, 8, 12],
  snare: [4, 12],
  hat: [2, 6, 10, 14],
  crashBars: [0, 4],
  fillBar: 7,
  stabs: [0, 3, 6],
  mix: { pad: 0.032, bass: 0.13, arp: 0.016, lead: 0.05, stab: 0.03, kick: 0.45, snare: 0.2, hat: 0.03, crash: 0.05, tom: 0.28, reverb: 0.22 },
};

export type TrackName = 'menu' | 'battle';
const TRACKS: Record<TrackName, TrackDef> = { menu: MENU, battle: BATTLE };

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Playing { name: TrackName; def: TrackDef; gain: GainNode; dry: GainNode; wet: GainNode; step: number; next: number; timer: number }

export class Music {
  private cur: Playing | null = null;
  private readonly reverb: ConvolverNode;

  constructor(private readonly ctx: AudioContext, private readonly dest: AudioNode, private readonly noise: AudioBuffer) {
    // generated hall impulse response — gives the "big arena" space
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb.buffer = ir;
    this.reverb.connect(dest);
  }

  get current(): TrackName | null { return this.cur?.name ?? null; }

  play(name: TrackName | null) {
    if (this.cur?.name === name) return;
    const now = this.ctx.currentTime;
    if (this.cur) {
      const old = this.cur;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + 0.8);
      window.setTimeout(() => { clearInterval(old.timer); old.gain.disconnect(); }, 1100);
      this.cur = null;
    }
    if (!name) return;
    const def = TRACKS[name];
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 1.2);
    const dry = this.ctx.createGain();
    const wet = this.ctx.createGain();
    wet.gain.value = def.mix.reverb;
    dry.connect(gain);
    wet.connect(this.reverb);
    gain.connect(this.dest);
    // the reverb send is post-fader so fades also fade the tail
    const send = this.ctx.createGain();
    gain.connect(send);
    send.connect(wet);
    const p: Playing = { name, def, gain, dry, wet, step: 0, next: now + 0.08, timer: 0 };
    p.timer = window.setInterval(() => this.tick(p), 25);
    this.cur = p;
    this.tick(p);
  }

  private tick(p: Playing) {
    const stepDur = 60 / p.def.bpm / 4;
    const horizon = this.ctx.currentTime + 0.15;
    if (p.next < this.ctx.currentTime - 0.2) p.next = this.ctx.currentTime + 0.02; // resumed after a stall
    while (p.next < horizon) {
      this.schedule(p, p.step, p.next, stepDur);
      p.next += stepDur;
      p.step = (p.step + 1) % (p.def.chords.length * 16);
    }
  }

  private schedule(p: Playing, step: number, t: number, sd: number) {
    const d = p.def, out = p.dry, mix = d.mix;
    const bar = Math.floor(step / 16), s = step % 16;
    const ch = d.chords[bar];
    const barDur = sd * 16;

    if (s === 0) {
      for (const tone of ch.tones) this.pad(tone - 12, t, barDur * 1.02, mix.pad, out);
      this.pad(ch.root + 24, t, barDur * 1.02, mix.pad * 0.6, out);
      if (d.crashBars.includes(bar)) this.crash(t, mix.crash, out);
    }
    const b = d.bass[s];
    if (b !== null && b !== undefined) this.bass(ch.root + b, t, sd * d.bassLen, mix.bass, out);
    if (d.arp && d.arpBars.includes(bar)) {
      const ai = d.arp[s];
      if (ai >= 0) {
        const tone = ch.tones[ai % ch.tones.length] + 12 * (1 + Math.floor(ai / ch.tones.length));
        this.pluck(tone, t, sd * 1.6, mix.arp, out);
      }
    }
    if (d.stabs && d.stabs.includes(s) && bar < 4) {
      for (const tone of ch.tones) this.brass(tone, t, sd * 1.2, mix.stab, out, 0.004);
    }
    for (const [es, m, len] of d.lead[bar]) {
      if (es === s) {
        this.brass(m, t, sd * len * 0.96, mix.lead, out, 0.03);
        this.brass(m - 12, t, sd * len * 0.96, mix.lead * 0.55, out, 0.03);
      }
    }
    if (d.kick.includes(s)) this.kick(t, mix.kick, out);
    if (d.snare.includes(s)) this.snare(t, mix.snare, out);
    if (d.hat.includes(s)) this.hat(t, mix.hat, out);
    if (bar === d.fillBar && s >= 12) this.tom(t, 150 - (s - 12) * 22, mix.tom, out);
  }

  /** Wide detuned saw pad with slow swell. */
  private pad(midi: number, t: number, dur: number, peak: number, out: AudioNode) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(2200, t + dur * 0.5);
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.35, dur * 0.3));
    g.gain.setValueAtTime(peak, t + dur - 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(out);
    for (const det of [-9, 9]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(midiHz(midi), t);
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  /** Brass-like lead: saw + square through an opening filter envelope. */
  private brass(midi: number, t: number, dur: number, peak: number, out: AudioNode, attack: number) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(3200, t + 0.08);
    f.frequency.exponentialRampToValueAtTime(1600, t + Math.max(0.12, dur));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack + 0.005);
    g.gain.setValueAtTime(peak * 0.85, t + Math.max(attack + 0.01, dur - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
    f.connect(g).connect(out);
    const types: OscillatorType[] = ['sawtooth', 'square'];
    types.forEach((type, i) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(midiHz(midi), t);
      o.detune.value = i ? -6 : 6;
      const og = ctx.createGain();
      og.gain.value = i ? 0.45 : 1;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  private pluck(midi: number, t: number, dur: number, peak: number, out: AudioNode) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(midiHz(midi), t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private bass(midi: number, t: number, dur: number, peak: number, out: AudioNode) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 480;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
    g.gain.setValueAtTime(peak * 0.8, t + Math.max(0.02, dur - 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(out);
    for (const [type, k] of [['sawtooth', 1], ['sine', 1.4]] as [OscillatorType, number][]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(midiHz(midi), t);
      const og = ctx.createGain();
      og.gain.value = k * 0.6;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  private kick(t: number, peak: number, out: AudioNode) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.3);
    this.noiseHit(t, peak * 0.15, 0.015, 'highpass', 3000, out);
  }

  private noiseHit(t: number, peak: number, dur: number, type: BiquadFilterType, freq: number, out: AudioNode) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Big arena snare: noise crack + tonal body (the reverb send does the rest). */
  private snare(t: number, peak: number, out: AudioNode) {
    this.noiseHit(t, peak, 0.22, 'bandpass', 1700, out);
    this.noiseHit(t, peak * 0.5, 0.08, 'highpass', 5000, out);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak * 0.8, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.14);
  }

  private hat(t: number, peak: number, out: AudioNode) {
    this.noiseHit(t, peak, 0.04, 'highpass', 8000, out);
  }

  private crash(t: number, peak: number, out: AudioNode) {
    this.noiseHit(t, peak, 1.6, 'highpass', 4500, out);
    this.noiseHit(t, peak * 0.6, 0.9, 'bandpass', 9000, out);
  }

  private tom(t: number, freq: number, peak: number, out: AudioNode) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.35);
  }
}
