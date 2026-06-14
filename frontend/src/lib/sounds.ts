// Web Audio API procedural sound system — GGPoker faithful.
// All sounds generated mathematically — no audio files required.

type SoundCategory = 'effects' | 'ui' | 'voice' | 'music';

class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private effectsGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicOscillators: OscillatorNode[] = [];
  private musicPlaying = false;
  private musicScheduleId: ReturnType<typeof setTimeout> | null = null;

  private _volume: number;
  private _effectsVolume: number;
  private _uiVolume: number;
  private _gameSoundsOn: boolean;
  private _voiceCuesOn: boolean;
  private _musicOn: boolean;

  constructor() {
    if (typeof window === 'undefined') {
      this._volume = 0.7;
      this._effectsVolume = 0.8;
      this._uiVolume = 0.7;
      this._gameSoundsOn = true;
      this._voiceCuesOn = true;
      this._musicOn = false;
      return;
    }
    this._volume       = parseFloat(localStorage.getItem('poker-volume')       ?? '0.7');
    this._effectsVolume = parseFloat(localStorage.getItem('poker-effects-vol') ?? '0.8');
    this._uiVolume     = parseFloat(localStorage.getItem('poker-ui-vol')       ?? '0.7');
    this._gameSoundsOn = localStorage.getItem('poker-game-sounds') !== 'false';
    this._voiceCuesOn  = localStorage.getItem('poker-voice-cues')  !== 'false';
    this._musicOn      = localStorage.getItem('poker-music')        === 'true';
  }

  get volume()        { return this._volume; }
  get effectsVolume() { return this._effectsVolume; }
  get uiVolume()      { return this._uiVolume; }
  get gameSoundsOn()  { return this._gameSoundsOn; }
  get voiceCuesOn()   { return this._voiceCuesOn; }
  get musicOn()       { return this._musicOn; }
  get isMuted()       { return !this._gameSoundsOn; }

  private save(key: string, val: string) {
    if (typeof window !== 'undefined') localStorage.setItem(key, val);
  }

  setVolume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    this.save('poker-volume', String(this._volume));
    if (this.masterGain) this.masterGain.gain.value = this._volume;
  }

  setEffectsVolume(v: number) {
    this._effectsVolume = Math.max(0, Math.min(1, v));
    this.save('poker-effects-vol', String(this._effectsVolume));
    if (this.effectsGain) this.effectsGain.gain.value = this._effectsVolume;
  }

  setUiVolume(v: number) {
    this._uiVolume = Math.max(0, Math.min(1, v));
    this.save('poker-ui-vol', String(this._uiVolume));
    if (this.uiGain) this.uiGain.gain.value = this._uiVolume;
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
  toggleMute(): boolean { return !this.toggleGameSounds(); }

  private ac(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this._volume;
        this.masterGain.connect(this.ctx.destination);

        this.effectsGain = this.ctx.createGain();
        this.effectsGain.gain.value = this._effectsVolume;
        this.effectsGain.connect(this.masterGain);

        this.uiGain = this.ctx.createGain();
        this.uiGain.gain.value = this._uiVolume;
        this.uiGain.connect(this.masterGain);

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
    if (!this._gameSoundsOn && cat !== 'music') return null;
    if (cat === 'effects') return this.effectsGain;
    if (cat === 'ui')      return this.uiGain;
    if (cat === 'voice')   return this._voiceCuesOn ? this.uiGain : null;
    if (cat === 'music')   return this.musicGain;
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
    const target = dest ?? this.effectsGain;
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
    o.start(now); o.stop(now + dur + 0.01);
  }

  // ── Card deal: swoosh, frequency sweep 800→200hz, 0.15s ──────────────────
  dealCard(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const dur = 0.15;
    const src = this.noise(ctx, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(800, now);
    bp.frequency.exponentialRampToValueAtTime(200, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + dur + 0.01);
    // Leading click
    const click = this.noise(ctx, 0.008);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 5000;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.16, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);
    click.connect(hp).connect(cg).connect(d);
    click.start(now); click.stop(now + 0.012);
  }

  // ── Card flip: crisp snap (white noise burst 0.05s + click) ───────────────
  flipCard(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // White noise burst
    const src = this.noise(ctx, 0.05);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 3000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    src.connect(hp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.06);
    // Sharp click
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 700;
    og.gain.setValueAtTime(0.16, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    o.connect(og).connect(d); o.start(now); o.stop(now + 0.03);
  }

  // ── Chip bet: coin tap (sine ~440hz, 0.1s, quick decay) ──────────────────
  chipBet(chipCount = 1): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const count = Math.max(1, Math.min(5, Math.round(chipCount)));
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.042;
      // Noise transient
      const click = this.noise(ctx, 0.012);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 4000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.28, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.015);
      // Coin ring
      const freq = 440 + (Math.random() - 0.5) * 80;
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.10);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.22, t + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o.connect(og).connect(d); o.start(t); o.stop(t + 0.12);
    }
  }

  // ── Chip call: slightly longer coin sound (0.15s) ─────────────────────────
  call(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const t = ctx.currentTime;
    // Click transient
    const click = this.noise(ctx, 0.012);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 4000;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.28, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
    click.connect(hp).connect(cg).connect(d);
    click.start(t); click.stop(t + 0.015);
    // Longer coin ring (0.15s)
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 460;
    o.frequency.exponentialRampToValueAtTime(280, t + 0.15);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.24, t + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    o.connect(og).connect(d); o.start(t); o.stop(t + 0.17);
    // Second harmonic
    const o2 = ctx.createOscillator();
    const og2 = ctx.createGain();
    o2.type = 'sine'; o2.frequency.value = 920;
    og2.gain.setValueAtTime(0.0001, t);
    og2.gain.linearRampToValueAtTime(0.06, t + 0.005);
    og2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o2.connect(og2).connect(d); o2.start(t); o2.stop(t + 0.10);
  }

  // ── Chip raise: 3 taps, 0.05s apart, ascending pitch ─────────────────────
  raise(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const pitches = [380, 440, 520];
    for (let i = 0; i < 3; i++) {
      const t = ctx.currentTime + i * 0.05;
      const click = this.noise(ctx, 0.012);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 4000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.28, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.015);
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = 'sine'; o.frequency.value = pitches[i];
      o.frequency.exponentialRampToValueAtTime(pitches[i] * 0.6, t + 0.10);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.22, t + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o.connect(og).connect(d); o.start(t); o.stop(t + 0.12);
    }
  }

  // ── Chip all-in: cascading 8 taps, accelerating ──────────────────────────
  allIn(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    let t = ctx.currentTime;
    for (let i = 0; i < 8; i++) {
      const gap = 0.08 - i * 0.006; // 0.08s → 0.032s
      const freq = 340 + i * 30;
      const click = this.noise(ctx, 0.012);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 4000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.30, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.015);
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.10);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.24, t + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o.connect(og).connect(d); o.start(t); o.stop(t + 0.12);
      t += gap;
    }
    // Dramatic low rumble finale
    const rumble = this.noise(ctx, 0.30);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 100;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.linearRampToValueAtTime(0.20, t + 0.05);
    rg.gain.exponentialRampToValueAtTime(0.0001, t + 0.30);
    rumble.connect(lp).connect(rg).connect(d);
    rumble.start(t); rumble.stop(t + 0.35);
  }

  // ── Fold: soft thud (80hz, 0.1s) + card slide ────────────────────────────
  fold(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // 80hz thud
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 80;
    og.gain.setValueAtTime(0.25, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);
    o.connect(og).connect(d); o.start(now); o.stop(now + 0.12);
    // Card slide whoosh
    const src = this.noise(ctx, 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(300, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.14);
  }

  // ── Check: soft tap (200hz, 0.05s) ────────────────────────────────────────
  check(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 200;
    og.gain.setValueAtTime(0.18, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    o.connect(og).connect(d); o.start(now); o.stop(now + 0.07);
    // Texture click
    const src = this.noise(ctx, 0.025);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    src.connect(hp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.03);
  }

  // ── Pot win: rising arpeggio C-E-G-C (0.1s each) + cash register ─────────
  winner(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const notes = [523, 659, 784, 1047]; // C5 E5 G5 C6
    notes.forEach((f, i) => {
      const t = now + i * 0.10;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.30);
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f * 2;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.05, t + 0.012);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.16);
    });
    // Cash register "ching"
    const tCash = now + 0.46;
    [2000, 1500, 2500].forEach((f, i) => {
      const ft = tCash + i * 0.030;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ft);
      g.gain.linearRampToValueAtTime(0.14, ft + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, ft + 0.06);
      o.connect(g).connect(d); o.start(ft); o.stop(ft + 0.08);
    });
    setTimeout(() => this.chipWin(), 550);
  }

  // ── Chip win (pot chips flying to winner) ─────────────────────────────────
  chipWin(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const freqs  = [1100, 1350, 1050, 1500, 1200];
    const delays = [0, 0.07, 0.13, 0.19, 0.25];
    freqs.forEach((f, i) => {
      const t = ctx.currentTime + delays[i];
      const click = this.noise(ctx, 0.010);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 4000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.010);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.012);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.16);
    });
  }

  // ── Your turn: gentle two-tone chime (E then G, 0.15s each) ─────────────
  yourTurn(): void {
    const ctx = this.ac();
    if (!ctx) return;
    const d = this.dest(ctx, 'ui');
    if (!d) return;
    // E5 (659hz) then G5 (784hz), 0.15s apart
    [659, 784].forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.15;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.20, t + 0.010);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.22);
      // Overtone shimmer
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = freq * 2;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.05, t + 0.010);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.12);
    });
  }

  // ── Timer warning: single tick (600hz, 0.03s) — call once per second ──────
  timerWarning(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 600;
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.035);
    // Click component
    const src = this.noise(ctx, 0.008);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 3000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.08, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);
    src.connect(hp).connect(ng).connect(d);
    src.start(now); src.stop(now + 0.010);
  }

  // ── Timer critical: faster higher tick (800hz) — last 2s ─────────────────
  timerCritical(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square'; o.frequency.value = 800;
    g.gain.setValueAtTime(0.10, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.03);
  }

  // ── New hand shuffle: 10 quick swooshes, 0.03s apart ─────────────────────
  newHandShuffle(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    for (let i = 0; i < 10; i++) {
      const t = ctx.currentTime + i * 0.03;
      const dur = 0.08;
      const src = this.noise(ctx, dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 0.9;
      const startFreq = 600 + Math.random() * 400;
      bp.frequency.setValueAtTime(startFreq, t);
      bp.frequency.exponentialRampToValueAtTime(startFreq * 0.3, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(i % 2 === 0 ? 0.12 : 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp).connect(g).connect(d);
      src.start(t); src.stop(t + dur + 0.01);
    }
  }

  // ── New hand: subtle "ready" ping ─────────────────────────────────────────
  newHand(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    this.osc(ctx, 'sine', 660, 0.10, 0.16, 880, d);
    setTimeout(() => this.osc(ctx, 'sine', 880, 0.07, 0.12, undefined, d), 90);
  }

  // ── Tournament elimination: dramatic descending tone ─────────────────────
  tournamentElimination(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [440, 370, 294, 220].forEach((f, i) => {
      const t = now + i * 0.18;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = f;
      o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.24);
    });
    // Low rumble
    const rumble = this.noise(ctx, 0.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 80;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, now + 0.2);
    rg.gain.linearRampToValueAtTime(0.18, now + 0.4);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    rumble.connect(lp).connect(rg).connect(d);
    rumble.start(now + 0.2); rumble.stop(now + 0.95);
  }

  // ── Achievement unlock: celebratory ascending arpeggio ────────────────────
  achievementUnlock(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      const t = now + i * 0.08;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.20, t + 0.010);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.22);
      // Shimmer
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f * 1.5;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.06, t + 0.010);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.12);
    });
  }

  // ── Player join ───────────────────────────────────────────────────────────
  playerJoin(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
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

  // ── Player leave ──────────────────────────────────────────────────────────
  playerLeave(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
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

  // ── Showdown reveal ───────────────────────────────────────────────────────
  showdownReveal(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, now);
    o.frequency.exponentialRampToValueAtTime(220, now + 0.3);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.10, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.37);
    setTimeout(() => this.flipCard(), 250);
  }

  // ── Countdown tick (next hand) ────────────────────────────────────────────
  countdown(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    this.osc(ctx, 'sine', 820, 0.11, 0.055, 600, d);
  }

  // ── Ambient music ─────────────────────────────────────────────────────────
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
    const chords: number[][] = [
      [220, 261, 329, 392],
      [146, 220, 261, 311],
      [196, 246, 293, 370],
      [261, 329, 392, 493],
    ];
    const chordDur = 2.0;
    const now = ctx.currentTime;
    chords.forEach((chord, ci) => {
      chord.forEach(freq => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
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
