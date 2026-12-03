// All sound effects and music are synthesised with WebAudio — no third-party audio assets.
import { Music, type TrackName } from './music';

export class Sfx {
  private ctx: AudioContext | null = null;
  private root: GainNode | null = null; // global mute
  private master: GainNode | null = null; // sfx bus
  private musicBus: GainNode | null = null;
  private music: Music | null = null;
  private noise: AudioBuffer | null = null;
  private wantTrack: TrackName | null = null;
  private ducked = false;

  constructor(private volume: number, private muted: boolean, private musicVolume: number, private musicOn: boolean) {}

  /** Must be called from a user gesture to unlock audio. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.root = this.ctx.createGain();
      this.root.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.connect(this.root);
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.root);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.music = new Music(this.ctx, this.musicBus, this.noise);
      this.applyVolume();
      this.music.play(this.musicOn ? this.wantTrack : null);
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
  }

  setMuted(m: boolean) { this.muted = m; this.applyVolume(); }
  setVolume(v: number) { this.volume = v; this.applyVolume(); }
  setMusicVolume(v: number) { this.musicVolume = v; this.applyVolume(); }
  setMusicOn(on: boolean) { this.musicOn = on; this.music?.play(on ? this.wantTrack : null); }
  get isMuted() { return this.muted; }

  /** Select the background track (starts once audio is unlocked). */
  track(name: TrackName | null) {
    this.wantTrack = name;
    if (this.music && this.musicOn) this.music.play(name);
  }

  /** Lower music while paused / in menus over gameplay. */
  duck(on: boolean) {
    if (this.ducked === on) return;
    this.ducked = on;
    this.applyVolume();
  }

  /** Suspend everything while the tab is hidden. */
  setHidden(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  private applyVolume() {
    if (!this.ctx || !this.master || !this.root || !this.musicBus) return;
    const t = this.ctx.currentTime;
    this.root.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.02);
    this.master.gain.setTargetAtTime(this.volume * 0.9, t, 0.02);
    this.musicBus.gain.setTargetAtTime(this.musicVolume * 0.55 * (this.ducked ? 0.35 : 1), t, 0.08);
  }

  private ready() { return !!this.ctx && !this.muted && this.ctx.state === 'running'; }

  private out(pan = 0): AudioNode {
    const ctx = this.ctx!;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(this.master!);
      return p;
    }
    return this.master!;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    this.env(g, t, peak, 0.004, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(t: number, dur: number, peak: number, filter: BiquadFilterType, f0: number, f1: number, dest: AudioNode, q = 0.8) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bq = ctx.createBiquadFilter();
    bq.type = filter;
    bq.Q.value = q;
    bq.frequency.setValueAtTime(f0, t);
    bq.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.003, dur);
    src.connect(bq).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  fire(pan: number, loud: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out(pan), v = loud ? 1 : 0.6;
    this.tone('square', 920, 240, t, 0.085, 0.13 * v, o);
    this.tone('triangle', 520, 140, t, 0.1, 0.12 * v, o);
    this.burst(t, 0.04, 0.12 * v, 'highpass', 2600, 1800, o);
  }

  bounce(pan: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone('sine', 1500, 900, t, 0.04, 0.05, this.out(pan));
  }

  fizzle(pan: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.burst(t, 0.09, 0.07, 'bandpass', 3800, 1500, this.out(pan), 2);
  }

  blocked() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone('square', 150, 120, t, 0.07, 0.07, this.master!);
  }

  explode(pan: number, big: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out(pan * 0.7), v = big ? 1 : 0.75;
    this.burst(t, 0.75, 0.75 * v, 'lowpass', 2600, 90, o, 0.6);
    this.tone('sine', 120, 32, t, 0.55, 0.7 * v, o);
    this.burst(t + 0.02, 0.18, 0.25 * v, 'highpass', 3000, 1200, o);
    this.burst(t + 0.12, 0.35, 0.18 * v, 'bandpass', 900, 200, o, 1.5);
  }

  beep(go: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone('square', go ? 1046 : 660, go ? 1046 : 660, t, go ? 0.28 : 0.12, 0.08, this.master!);
    this.tone('sine', go ? 1568 : 990, go ? 1568 : 990, t, go ? 0.28 : 0.1, 0.05, this.master!);
  }

  /** Round won by someone — short rising jingle; `hero` = the player won. */
  win(hero: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, m = this.master!;
    const notes = hero ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [392, 523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      const last = i === notes.length - 1;
      this.tone('square', f, f, t + i * 0.09, last ? 0.45 : 0.1, 0.07, m);
      this.tone('triangle', f / 2, f / 2, t + i * 0.09, last ? 0.5 : 0.12, 0.1, m);
    });
    if (hero) this.burst(t + notes.length * 0.09, 0.5, 0.06, 'highpass', 6000, 4000, m);
  }

  lose() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, m = this.master!;
    [392, 330, 262].forEach((f, i) => this.tone('triangle', f, f * 0.97, t + i * 0.14, i === 2 ? 0.4 : 0.13, 0.12, m));
  }

  draw() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, m = this.master!;
    this.tone('triangle', 440, 440, t, 0.15, 0.1, m);
    this.tone('triangle', 440, 330, t + 0.16, 0.3, 0.1, m);
  }

  /** Power-up collected: bright rising sparkle. */
  powerup(loud: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, m = this.master!, v = loud ? 1 : 0.45;
    [659.25, 987.77, 1318.5, 1975.5].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.05, 0.12, 0.09 * v, m));
    this.tone('square', 330, 1320, t, 0.22, 0.04 * v, m);
  }

  /** Berserk shield eats a bullet. */
  absorb(pan: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out(pan);
    this.tone('sine', 1800, 600, t, 0.12, 0.1, o);
    this.burst(t, 0.06, 0.06, 'highpass', 5000, 3000, o);
  }

  /** A new power-up crate appears. */
  pickupSpawn(pan: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out(pan);
    this.tone('sine', 880, 880, t, 0.1, 0.05, o);
    this.tone('sine', 1320, 1320, t + 0.08, 0.16, 0.05, o);
  }

  click() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone('square', 700, 500, t, 0.03, 0.04, this.master!);
  }
}
