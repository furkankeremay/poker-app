// Web Audio API procedural sound effects for the poker game.
// All sounds are generated mathematically — no audio files required.
// Volumes are deliberately subtle (poker-room ambient level).

class SoundManager {
  private ctx: AudioContext | null = null;
  private _muted: boolean;

  constructor() {
    // Read saved preference; default to unmuted
    this._muted =
      typeof window !== 'undefined' &&
      localStorage.getItem('poker-muted') === 'true';
  }

  get isMuted() { return this._muted; }

  toggleMute(): boolean {
    this._muted = !this._muted;
    if (typeof window !== 'undefined') {
      localStorage.setItem('poker-muted', String(this._muted));
    }
    return this._muted;
  }

  private ac(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch { return null; }
  }

  // White-noise buffer source helper
  private noise(ctx: AudioContext, dur: number): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  // Oscillator helper that auto-connects and auto-stops
  private osc(
    ctx: AudioContext,
    type: OscillatorType,
    freq: number,
    gainVal: number,
    dur: number,
    freqEnd?: number,
  ): void {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const now = ctx.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(ctx.destination);
    o.start(now);
    o.stop(now + dur + 0.01);
  }

  // ── Card deal — soft swoosh (plays when a hole card flips open) ───────────
  dealCard(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.14;

    const src = this.noise(ctx, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(2400, now);
    bp.frequency.exponentialRampToValueAtTime(600, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  // ── Card flip — crisp snap (community card flipping face-up) ─────────────
  flipCard(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.055;

    const src = this.noise(ctx, dur);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3500;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(hp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);

    // Second harmonic for body
    this.osc(ctx, 'sine', 900, 0.08, 0.04, 500);
  }

  // ── Chip bet — ceramic clink (bet / call / raise) ─────────────────────────
  chipBet(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Primary clink tone
    this.osc(ctx, 'sine', 1250, 0.18, 0.13, 750);
    // Softer second partial for realism
    this.osc(ctx, 'sine', 2100, 0.07, 0.08, 1200);
    // Subtle noise attack
    const src = this.noise(ctx, 0.03);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 4000;
    bp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.04);
  }

  // ── Chip win — cascading clinks (pot awarded to winner) ───────────────────
  chipWin(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;

    const freqs  = [1100, 1350, 1050, 1500, 1200];
    const delays = [0,    0.09, 0.17, 0.24, 0.31];
    freqs.forEach((f, i) => {
      const t = ctx.currentTime + delays[i];
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setValueAtTime(0.16, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.16);
    });
  }

  // ── Check — two quiet table knocks ───────────────────────────────────────
  check(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;

    [0, 0.12].forEach(delay => {
      const t = ctx.currentTime + delay;
      const src = this.noise(ctx, 0.06);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 350;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.20, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.07);
    });
  }

  // ── Fold — quiet descending paper slide ───────────────────────────────────
  fold(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.22;

    const src = this.noise(ctx, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(180, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  // ── Your turn — soft bell ding ────────────────────────────────────────────
  yourTurn(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;

    // Three harmonics for a bell-like timbre
    const partials: [number, number, number][] = [
      [880,  0.20, 0.55],  // [freq, gain, decay]
      [1760, 0.09, 0.35],
      [2640, 0.04, 0.20],
    ];
    partials.forEach(([freq, gain, decay]) => {
      const now = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      o.connect(g).connect(ctx.destination);
      o.start(now);
      o.stop(now + decay + 0.02);
    });
  }

  // ── Countdown tick — neutral click (3…2…1) ────────────────────────────────
  countdown(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.osc(ctx, 'sine', 820, 0.13, 0.055, 600);

    // Tiny noise transient for click definition
    const src = this.noise(ctx, 0.015);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.10, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    src.connect(hp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.02);
  }
}

// Singleton exported for use anywhere in the app
export const sounds = new SoundManager();
