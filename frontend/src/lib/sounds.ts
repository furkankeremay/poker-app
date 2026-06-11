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

  // ── Chip bet — stacked ceramic chip clicks (bet / call / raise) ──────────
  // chipCount 1–5 controls how many chips clack onto the pile
  chipBet(chipCount = 2): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;

    const count = Math.max(1, Math.min(5, Math.round(chipCount)));

    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.042; // stagger each chip 42 ms apart

      // ── Sharp attack transient (ceramic contact noise) ──
      const atk = this.noise(ctx, 0.016);
      const hp  = ctx.createBiquadFilter();
      hp.type          = 'highpass';
      hp.frequency.value = 4200;
      const atkG = ctx.createGain();
      atkG.gain.setValueAtTime(0.30, t);
      atkG.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
      atk.connect(hp).connect(atkG).connect(ctx.destination);
      atk.start(t);
      atk.stop(t + 0.018);

      // ── Ceramic ring — fundamental ──
      const baseFreq = 1180 + (Math.random() - 0.5) * 160;
      const ring = ctx.createOscillator();
      const ringG = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(baseFreq, t);
      ring.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, t + 0.20);
      ringG.gain.setValueAtTime(0.0001, t);
      ringG.gain.linearRampToValueAtTime(0.24, t + 0.005);
      ringG.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
      ring.connect(ringG).connect(ctx.destination);
      ring.start(t);
      ring.stop(t + 0.22);

      // ── Second partial (adds ceramic brightness) ──
      const ring2 = ctx.createOscillator();
      const ring2G = ctx.createGain();
      ring2.type = 'sine';
      ring2.frequency.setValueAtTime(baseFreq * 1.72, t);
      ring2.frequency.exponentialRampToValueAtTime(baseFreq * 1.72 * 0.70, t + 0.10);
      ring2G.gain.setValueAtTime(0.0001, t);
      ring2G.gain.linearRampToValueAtTime(0.08, t + 0.004);
      ring2G.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      ring2.connect(ring2G).connect(ctx.destination);
      ring2.start(t);
      ring2.stop(t + 0.12);
    }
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

  // ── Fold — card slide across felt then soft thud ─────────────────────────
  fold(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Initial rustle — brief high-mid noise burst as fingers release cards
    const rustle = this.noise(ctx, 0.028);
    const rustleBp = ctx.createBiquadFilter();
    rustleBp.type = 'bandpass';
    rustleBp.frequency.setValueAtTime(3200, now);
    rustleBp.Q.value = 0.6;
    const rustleG = ctx.createGain();
    rustleG.gain.setValueAtTime(0.0001, now);
    rustleG.gain.linearRampToValueAtTime(0.18, now + 0.006);
    rustleG.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    rustle.connect(rustleBp).connect(rustleG).connect(ctx.destination);
    rustle.start(now);
    rustle.stop(now + 0.03);

    // Long slide — bandpass noise sweeping from mid down to low (card on felt)
    const slideDur = 0.21;
    const slide = this.noise(ctx, slideDur);
    const slideBp = ctx.createBiquadFilter();
    slideBp.type = 'bandpass';
    slideBp.Q.value = 0.9;
    slideBp.frequency.setValueAtTime(1600, now + 0.010);
    slideBp.frequency.exponentialRampToValueAtTime(240, now + 0.010 + slideDur);
    const slideG = ctx.createGain();
    slideG.gain.setValueAtTime(0.0001, now + 0.010);
    slideG.gain.linearRampToValueAtTime(0.15, now + 0.022);
    slideG.gain.exponentialRampToValueAtTime(0.0001, now + 0.010 + slideDur);
    slide.connect(slideBp).connect(slideG).connect(ctx.destination);
    slide.start(now + 0.010);
    slide.stop(now + 0.010 + slideDur + 0.01);

    // Felt thud — short lowpass thump as cards land face-down
    const thudT = now + 0.165;
    const thud = this.noise(ctx, 0.045);
    const thudLp = ctx.createBiquadFilter();
    thudLp.type = 'lowpass';
    thudLp.frequency.value = 190;
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.22, thudT);
    thudG.gain.exponentialRampToValueAtTime(0.0001, thudT + 0.045);
    thud.connect(thudLp).connect(thudG).connect(ctx.destination);
    thud.start(thudT);
    thud.stop(thudT + 0.05);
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

  // ── Timer warning — urgent ticks when ~10 s remain to act ───────────────
  timerWarning(): void {
    if (this._muted) return;
    const ctx = this.ac();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Three ascending urgent ticks
    [0, 0.18, 0.36].forEach((delay, i) => {
      const t = now + delay;
      const freq = 660 + i * 110;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.10);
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
