// Web Audio API procedural sound system.
// All sounds generated mathematically — no audio files required.

type SoundCategory = 'game' | 'voice' | 'music';

class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicNodes: AudioNode[] = [];
  private musicOscillators: OscillatorNode[] = [];
  private musicPlaying = false;
  private musicScheduleId: ReturnType<typeof setTimeout> | null = null;

  private _volume: number;
  private _gameSoundsOn: boolean;
  private _voiceCuesOn: boolean;
  private _musicOn: boolean;

  constructor() {
    if (typeof window === 'undefined') {
      this._volume = 0.7;
      this._gameSoundsOn = true;
      this._voiceCuesOn = true;
      this._musicOn = false;
      return;
    }
    this._volume = parseFloat(localStorage.getItem('poker-volume') ?? '0.7');
    this._gameSoundsOn = localStorage.getItem('poker-game-sounds') !== 'false';
    this._voiceCuesOn = localStorage.getItem('poker-voice-cues') !== 'false';
    this._musicOn = localStorage.getItem('poker-music') === 'true';
  }

  get volume() { return this._volume; }
  get gameSoundsOn() { return this._gameSoundsOn; }
  get voiceCuesOn() { return this._voiceCuesOn; }
  get musicOn() { return this._musicOn; }
  get isMuted() { return !this._gameSoundsOn; }

  private save(key: string, val: string) {
    if (typeof window !== 'undefined') localStorage.setItem(key, val);
  }

  setVolume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    this.save('poker-volume', String(this._volume));
    if (this.masterGain) this.masterGain.gain.value = this._volume;
  }

  toggleGameSounds(): boolean {
    this._gameSoundsOn = !this._gameSoundsOn;
    this.save('poker-game-sounds', String(this._gameSoundsOn));
    return this._gameSoundsOn;
  }

  toggleVoiceCues(): boolean {
    this._voiceCuesOn = !this._voiceCuesOn;
    this.save('poker-voice-cues', String(this._voiceCuesOn));
    return this._voiceCuesOn;
  }

  toggleMusic(): boolean {
    this._musicOn = !this._musicOn;
    this.save('poker-music', String(this._musicOn));
    if (this._musicOn) this.startMusic();
    else this.stopMusic();
    return this._musicOn;
  }

  // Legacy toggle for backward compat
  toggleMute(): boolean {
    return !this.toggleGameSounds();
  }

  private ac(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this._volume;
        this.masterGain.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.12;
        this.musicGain.connect(this.masterGain);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch { return null; }
  }

  private dest(ctx: AudioContext, cat: SoundCategory): AudioNode | null {
    if (!this.masterGain) return null;
    if (cat === 'game' && !this._gameSoundsOn) return null;
    if (cat === 'voice' && !this._voiceCuesOn) return null;
    if (cat === 'music') return this.musicGain;
    return this.masterGain;
  }

  private noise(ctx: AudioContext, dur: number): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  private osc(ctx: AudioContext, type: OscillatorType, freq: number, gainVal: number, dur: number, freqEnd?: number, dest?: AudioNode | null): void {
    const target = dest ?? this.masterGain;
    if (!target) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const now = ctx.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(target);
    o.start(now);
    o.stop(now + dur + 0.01);
  }

  // ── Card deal ─────────────────────────────────────────────────────────────
  dealCard(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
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
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + dur + 0.01);
  }

  // ── Card flip ─────────────────────────────────────────────────────────────
  flipCard(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const dur = 0.055;
    const src = this.noise(ctx, dur);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(hp).connect(g).connect(d);
    src.start(now); src.stop(now + dur + 0.01);
    this.osc(ctx, 'sine', 900, 0.08, 0.04, 500, d);
  }

  // ── Chip bet ──────────────────────────────────────────────────────────────
  chipBet(chipCount = 2): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const count = Math.max(1, Math.min(5, Math.round(chipCount)));
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.042;
      const atk = this.noise(ctx, 0.016);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 4200;
      const atkG = ctx.createGain();
      atkG.gain.setValueAtTime(0.30, t);
      atkG.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
      atk.connect(hp).connect(atkG).connect(d);
      atk.start(t); atk.stop(t + 0.018);
      const baseFreq = 1180 + (Math.random() - 0.5) * 160;
      const ring = ctx.createOscillator();
      const ringG = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(baseFreq, t);
      ring.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, t + 0.20);
      ringG.gain.setValueAtTime(0.0001, t);
      ringG.gain.linearRampToValueAtTime(0.24, t + 0.005);
      ringG.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
      ring.connect(ringG).connect(d);
      ring.start(t); ring.stop(t + 0.22);
    }
  }

  // ── Chip win ──────────────────────────────────────────────────────────────
  chipWin(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const freqs = [1100, 1350, 1050, 1500, 1200];
    const delays = [0, 0.09, 0.17, 0.24, 0.31];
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
      o.connect(g).connect(d);
      o.start(t); o.stop(t + 0.16);
    });
  }

  // ── Check ─────────────────────────────────────────────────────────────────
  check(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    [0, 0.12].forEach(delay => {
      const t = ctx.currentTime + delay;
      const src = this.noise(ctx, 0.06);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 350;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.20, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      src.connect(lp).connect(g).connect(d);
      src.start(t); src.stop(t + 0.07);
    });
  }

  // ── Fold ──────────────────────────────────────────────────────────────────
  fold(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const rustle = this.noise(ctx, 0.028);
    const rBp = ctx.createBiquadFilter();
    rBp.type = 'bandpass'; rBp.frequency.setValueAtTime(3200, now); rBp.Q.value = 0.6;
    const rG = ctx.createGain();
    rG.gain.setValueAtTime(0.0001, now);
    rG.gain.linearRampToValueAtTime(0.18, now + 0.006);
    rG.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    rustle.connect(rBp).connect(rG).connect(d);
    rustle.start(now); rustle.stop(now + 0.03);
    const slide = this.noise(ctx, 0.21);
    const sBp = ctx.createBiquadFilter();
    sBp.type = 'bandpass'; sBp.Q.value = 0.9;
    sBp.frequency.setValueAtTime(1600, now + 0.010);
    sBp.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    const sG = ctx.createGain();
    sG.gain.setValueAtTime(0.0001, now + 0.010);
    sG.gain.linearRampToValueAtTime(0.15, now + 0.022);
    sG.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    slide.connect(sBp).connect(sG).connect(d);
    slide.start(now + 0.010); slide.stop(now + 0.24);
    const thudT = now + 0.165;
    const thud = this.noise(ctx, 0.045);
    const tLp = ctx.createBiquadFilter();
    tLp.type = 'lowpass'; tLp.frequency.value = 190;
    const tG = ctx.createGain();
    tG.gain.setValueAtTime(0.22, thudT);
    tG.gain.exponentialRampToValueAtTime(0.0001, thudT + 0.045);
    thud.connect(tLp).connect(tG).connect(d);
    thud.start(thudT); thud.stop(thudT + 0.05);
  }

  // ── Raise — ascending chip stack with higher pitch ────────────────────────
  raise(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // Extra chip clicks + ascending pitch sweep
    this.chipBet(3);
    // Rising sweep tone
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(440, now + 0.12);
    o.frequency.exponentialRampToValueAtTime(880, now + 0.35);
    g.gain.setValueAtTime(0.0001, now + 0.12);
    g.gain.linearRampToValueAtTime(0.10, now + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.40);
    o.connect(g).connect(d);
    o.start(now + 0.12); o.stop(now + 0.42);
  }

  // ── All-in — dramatic stacked chips + chord ───────────────────────────────
  allIn(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    this.chipBet(5);
    // Dramatic low rumble
    const rumble = this.noise(ctx, 0.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 120;
    const rG = ctx.createGain();
    rG.gain.setValueAtTime(0.0001, now + 0.2);
    rG.gain.linearRampToValueAtTime(0.25, now + 0.3);
    rG.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    rumble.connect(lp).connect(rG).connect(d);
    rumble.start(now + 0.2); rumble.stop(now + 0.65);
    // Power chord
    [130, 196, 260].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + 0.22 + i * 0.02);
      g.gain.linearRampToValueAtTime(0.06, now + 0.28 + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      o.connect(g).connect(d);
      o.start(now + 0.22 + i * 0.02); o.stop(now + 0.60);
    });
  }

  // ── Winner — triumphant ascending arpeggio ────────────────────────────────
  winner(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const notes = [523, 659, 784, 1047]; // C5 E5 G5 C6
    const delays = [0, 0.12, 0.24, 0.40];
    notes.forEach((f, i) => {
      const t = now + delays[i];
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.30);
      o.connect(g).connect(d);
      o.start(t); o.stop(t + 0.32);
      // Second harmonic
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine';
      o2.frequency.value = f * 2;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.05, t + 0.015);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o2.connect(g2).connect(d);
      o2.start(t); o2.stop(t + 0.18);
    });
    // Chip cascade
    setTimeout(() => this.chipWin(), 500);
  }

  // ── New hand — subtle "ready" ping ────────────────────────────────────────
  newHand(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    this.osc(ctx, 'sine', 660, 0.12, 0.18, 880, d);
    setTimeout(() => this.osc(ctx, 'sine', 880, 0.08, 0.14, undefined, d), 90);
  }

  // ── Player join — welcoming chime ─────────────────────────────────────────
  playerJoin(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    [523, 659].forEach((f, i) => {
      const t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.10, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.24);
    });
  }

  // ── Player leave — soft descending chime ──────────────────────────────────
  playerLeave(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    [659, 523].forEach((f, i) => {
      const t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.20);
    });
  }

  // ── Showdown reveal — dramatic card reveal sound ──────────────────────────
  showdownReveal(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // Tension build
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, now);
    o.frequency.exponentialRampToValueAtTime(220, now + 0.3);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.37);
    // Card whoosh
    setTimeout(() => this.flipCard(), 250);
  }

  // ── Your turn ─────────────────────────────────────────────────────────────
  yourTurn(): void {
    const ctx = this.ac();
    if (!ctx) return;
    // Game sound bell
    const dGame = this.dest(ctx, 'game');
    if (dGame) {
      const partials: [number, number, number][] = [[880, 0.20, 0.55], [1760, 0.09, 0.35], [2640, 0.04, 0.20]];
      partials.forEach(([freq, gain, decay]) => {
        const now = ctx.currentTime;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(gain, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
        o.connect(g).connect(dGame); o.start(now); o.stop(now + decay + 0.02);
      });
    }
    // Voice cue — synthetic "ding ding" as voice alert
    const dVoice = this.dest(ctx, 'voice');
    if (dVoice) {
      [0, 0.15].forEach(delay => {
        const t = ctx.currentTime + delay;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 1200;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g).connect(dVoice); o.start(t); o.stop(t + 0.20);
      });
    }
  }

  // ── Timer warning ─────────────────────────────────────────────────────────
  timerWarning(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [0, 0.18, 0.36].forEach((delay, i) => {
      const t = now + delay;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 660 + i * 110;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.10);
    });
  }

  // ── Countdown ─────────────────────────────────────────────────────────────
  countdown(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'game');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    this.osc(ctx, 'sine', 820, 0.13, 0.055, 600, d);
    const src = this.noise(ctx, 0.015);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.10, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    src.connect(hp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.02);
  }

  // ── Ambient music ─────────────────────────────────────────────────────────
  // Simple jazz-ish chord loop using oscillators only
  startMusic(): void {
    const ctx = this.ac();
    if (!ctx || !this.musicGain || this.musicPlaying) return;
    this.musicPlaying = true;
    this._scheduleMusic(ctx);
  }

  stopMusic(): void {
    this.musicPlaying = false;
    if (this.musicScheduleId) { clearTimeout(this.musicScheduleId); this.musicScheduleId = null; }
    this.musicOscillators.forEach(o => { try { o.stop(); } catch {} });
    this.musicOscillators = [];
  }

  private _scheduleMusic(ctx: AudioContext): void {
    if (!this.musicPlaying || !this._musicOn || !this.musicGain) return;
    // Chord progression: Am7 - Dm7 - G7 - Cmaj7 (each 2 seconds)
    const chords: number[][] = [
      [220, 261, 329, 392],   // Am7
      [146, 220, 261, 311],   // Dm7
      [196, 246, 293, 370],   // G7
      [261, 329, 392, 493],   // Cmaj7
    ];
    const chordDur = 2.0;
    const now = ctx.currentTime;
    chords.forEach((chord, ci) => {
      chord.forEach(freq => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        const t = now + ci * chordDur;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.3, t + 0.3);
        g.gain.setValueAtTime(0.3, t + chordDur - 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + chordDur);
        o.connect(g).connect(this.musicGain!);
        o.start(t); o.stop(t + chordDur + 0.02);
        this.musicOscillators.push(o);
      });
    });
    // Schedule next loop
    this.musicScheduleId = setTimeout(() => {
      this.musicOscillators = [];
      this._scheduleMusic(ctx);
    }, chords.length * chordDur * 1000 - 200);
  }

  ensureMusic(): void {
    if (this._musicOn && !this.musicPlaying) {
      const ctx = this.ac();
      if (ctx) this.startMusic();
    }
  }
}

export const sounds = new SoundManager();
