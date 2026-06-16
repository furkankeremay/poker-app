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
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;
  private _ambientOn = false;

  private _volume: number;
  private _effectsVolume: number;
  private _uiVolume: number;
  private _gameSoundsOn: boolean;
  private _voiceCuesOn: boolean;
  private _musicOn: boolean;

  // ── HTML5 Audio file layer ────────────────────────────────────────────────
  private audioPools = new Map<string, HTMLAudioElement[]>();
  private audioFailed = new Set<string>();

  private static readonly FILE_MAP: Record<string, string> = {
    'card-deal':    '/sounds/card-deal.mp3',
    'card-flip':    '/sounds/card-flip.mp3',
    'chip-bet':     '/sounds/chip-bet.mp3',
    'chip-raise':   '/sounds/chip-raise.mp3',
    'chip-allin':   '/sounds/chip-allin.mp3',
    'chip-collect': '/sounds/chip-collect.mp3',
    'fold':         '/sounds/fold.mp3',
    'check':        '/sounds/check.mp3',
    'win':          '/sounds/win.mp3',
    'your-turn':    '/sounds/your-turn.mp3',
    'timer-tick':   '/sounds/timer-tick.mp3',
  };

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
  get ambientOn()     { return this._ambientOn; }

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

  toggleMute(): boolean { return !this.toggleGameSounds(); }

  toggleAmbient(): boolean {
    this._ambientOn = !this._ambientOn;
    if (this._ambientOn) this.startAmbient();
    else this.stopAmbient();
    return this._ambientOn;
  }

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

  // ── File preloading ───────────────────────────────────────────────────────
  preload(): void {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    for (const [name, src] of Object.entries(SoundManager.FILE_MAP)) {
      if (this.audioPools.has(name)) continue;
      const pool: HTMLAudioElement[] = [];
      for (let i = 0; i < 3; i++) {
        try {
          const audio = new Audio(src);
          audio.preload = 'auto';
          audio.onerror = () => this.audioFailed.add(name);
          pool.push(audio);
        } catch { /* ignore */ }
      }
      if (pool.length > 0) this.audioPools.set(name, pool);
    }
  }

  private hasFile(name: string): boolean {
    return this.audioPools.has(name) && !this.audioFailed.has(name);
  }

  private playFile(name: string, volScale = 1.0, pan = 0): boolean {
    if (!this._gameSoundsOn) return true;
    if (typeof Audio === 'undefined') return false;
    if (this.audioFailed.has(name)) return false;
    const pool = this.audioPools.get(name);
    if (!pool || pool.length === 0) return false;
    const effectiveVol = Math.min(1, Math.max(0, this._volume * this._effectsVolume * volScale));
    try {
      if (Math.abs(pan) > 0.05) {
        const ctx = this.ac();
        if (ctx) {
          const audio = new Audio(pool[0].src);
          const mediaSource = ctx.createMediaElementSource(audio);
          const panner = ctx.createStereoPanner();
          panner.pan.value = Math.max(-1, Math.min(1, pan));
          const gainNode = ctx.createGain();
          gainNode.gain.value = effectiveVol;
          mediaSource.connect(panner).connect(gainNode).connect(ctx.destination);
          void audio.play().catch(() => {});
          return true;
        }
      }
      let el = pool.find(a => a.paused || a.ended);
      if (!el) {
        if (pool.length < 6) { el = new Audio(pool[0].src); pool.push(el); }
        else el = pool[0];
      }
      el.volume = effectiveVol;
      el.currentTime = 0;
      void el.play().catch(() => {});
      return true;
    } catch {
      this.audioFailed.add(name);
      return false;
    }
  }

  // ── Card deal: very short 0.08s, 1200→400hz sweep + noise per card ───────
  dealCard(): void {
    if (this.playFile('card-deal')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const dur = 0.08;
    // Frequency sweep noise: 1200→400hz
    const src = this.noise(ctx, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(400, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + dur + 0.01);
    // Sharp high click transient
    const click = this.noise(ctx, 0.006);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 6000;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.18, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);
    click.connect(hp).connect(cg).connect(d);
    click.start(now); click.stop(now + 0.008);
  }

  // ── Deal n cards, 150ms between each ──────────────────────────────────────
  dealCards(n: number): void {
    for (let i = 0; i < n; i++) {
      setTimeout(() => this.dealCard(), i * 150);
    }
  }

  // ── Card flip/reveal: tick (800hz 0.03s) + thud (200hz 0.05s) ────────────
  flipCard(): void {
    if (this.playFile('card-flip')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // High tick: 800hz, 0.03s
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine'; o1.frequency.value = 800;
    g1.gain.setValueAtTime(0.22, now);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    o1.connect(g1).connect(d); o1.start(now); o1.stop(now + 0.035);
    // Low thud: 200hz, 0.05s
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine'; o2.frequency.value = 200;
    o2.frequency.exponentialRampToValueAtTime(80, now + 0.05);
    g2.gain.setValueAtTime(0.28, now);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    o2.connect(g2).connect(d); o2.start(now); o2.stop(now + 0.055);
    // Noise texture
    const src = this.noise(ctx, 0.025);
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass'; nf.frequency.value = 2000; nf.Q.value = 1.0;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.12, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    src.connect(nf).connect(ng).connect(d);
    src.start(now); src.stop(now + 0.03);
  }

  // ── Chip bet: ceramic/clay — attack 0.01s@1000hz + body 0.08s@300hz ──────
  chipBet(chipCount = 1): void {
    const count = Math.max(1, Math.min(5, Math.round(chipCount)));
    if (this.hasFile('chip-bet')) {
      for (let i = 0; i < count; i++) setTimeout(() => this.playFile('chip-bet'), i * 40);
      return;
    }
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.04;
      // Attack: 1000hz click, 0.01s
      const o1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000;
      g1.gain.setValueAtTime(0.30, t);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      // Body: 300hz, 0.08s
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = 300;
      o2.frequency.exponentialRampToValueAtTime(180, t + 0.08);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.24, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
      // Noise transient
      const click = this.noise(ctx, 0.008);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.010);
    }
  }

  // ── Chip call: same as bet but 0.8 gain ───────────────────────────────────
  call(): void {
    if (this.playFile('chip-bet', 0.8)) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const t = ctx.currentTime;
    const gain = 0.8;
    // Attack: 1000hz click
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine'; o1.frequency.value = 1000;
    g1.gain.setValueAtTime(0.30 * gain, t);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
    o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
    // Body: 300hz
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine'; o2.frequency.value = 300;
    o2.frequency.exponentialRampToValueAtTime(180, t + 0.08);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(0.24 * gain, t + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
    // Noise
    const click = this.noise(ctx, 0.008);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 5000;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.22 * gain, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
    click.connect(hp).connect(cg).connect(d);
    click.start(t); click.stop(t + 0.010);
  }

  // ── Chip raise: 3 chips 40ms apart, slightly rising pitch each ───────────
  raise(): void {
    if (this.hasFile('chip-raise')) {
      for (let i = 0; i < 3; i++) setTimeout(() => this.playFile('chip-raise'), i * 40);
      return;
    }
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const bodies = [280, 320, 370]; // rising pitch each chip
    for (let i = 0; i < 3; i++) {
      const t = ctx.currentTime + i * 0.04; // 40ms apart
      const freq = bodies[i];
      // Attack
      const o1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000 + i * 40;
      g1.gain.setValueAtTime(0.28 + i * 0.02, t);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      // Body
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = freq;
      o2.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.08);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.24 + i * 0.02, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
      // Noise
      const click = this.noise(ctx, 0.008);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.010);
    }
  }

  // ── Chip all-in: 10 chips 25ms apart, crescendo effect + drama ───────────
  allIn(): void {
    if (this.playFile('chip-allin')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const count = 10;
    let tEnd = ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.025; // 25ms apart
      // Crescendo: rise then fall
      const half = count / 2;
      const crescGain = i < half
        ? 0.15 + (i / half) * 0.20
        : 0.35 - ((i - half) / half) * 0.12;
      const freq = 280 + i * 18;
      // Attack
      const o1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000 + i * 20;
      g1.gain.setValueAtTime(crescGain * 0.9, t);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      // Body
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = freq;
      o2.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.07);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(crescGain, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.08);
      // Noise
      const click = this.noise(ctx, 0.006);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(crescGain * 0.7, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.008);
      tEnd = t + 0.025;
    }
    // All-in drama: low 60hz rumble + rising tone
    const tDrama = tEnd + 0.04;
    const rumble = this.noise(ctx, 0.3);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 60;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, tDrama);
    rg.gain.linearRampToValueAtTime(0.18, tDrama + 0.05);
    rg.gain.exponentialRampToValueAtTime(0.0001, tDrama + 0.3);
    rumble.connect(lp).connect(rg).connect(d);
    rumble.start(tDrama); rumble.stop(tDrama + 0.35);
    // Rising tone
    const ro = ctx.createOscillator();
    const rog = ctx.createGain();
    ro.type = 'sine';
    ro.frequency.setValueAtTime(80, tDrama);
    ro.frequency.exponentialRampToValueAtTime(400, tDrama + 0.3);
    rog.gain.setValueAtTime(0.0001, tDrama);
    rog.gain.linearRampToValueAtTime(0.12, tDrama + 0.04);
    rog.gain.exponentialRampToValueAtTime(0.0001, tDrama + 0.3);
    ro.connect(rog).connect(d); ro.start(tDrama); ro.stop(tDrama + 0.32);
  }

  // ── Check: single soft tap — 400hz, 0.04s, very low gain 0.3 ─────────────
  check(): void {
    if (this.playFile('check')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 400;
    og.gain.setValueAtTime(0.30, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    o.connect(og).connect(d); o.start(now); o.stop(now + 0.045);
    // Very soft surface texture
    const src = this.noise(ctx, 0.015);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.02);
  }

  // ── Fold: soft whoosh 300→100hz (0.12s) + soft thud ──────────────────────
  fold(): void {
    if (this.playFile('fold')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // Whoosh: bandpass noise sweeping 300→100hz
    const src = this.noise(ctx, 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(300, now);
    bp.frequency.exponentialRampToValueAtTime(100, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    src.connect(bp).connect(g).connect(d);
    src.start(now); src.stop(now + 0.14);
    // Soft thud: arrives ~40ms in
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 80;
    o.frequency.exponentialRampToValueAtTime(40, now + 0.10);
    og.gain.setValueAtTime(0.0001, now + 0.04);
    og.gain.linearRampToValueAtTime(0.22, now + 0.05);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    o.connect(og).connect(d); o.start(now + 0.04); o.stop(now + 0.14);
  }

  // ── Your turn chime: E5 (659hz) then G5 (784hz), each 0.15s, gentle sine ─
  yourTurn(): void {
    if (this.playFile('your-turn')) return;
    const ctx = this.ac();
    if (!ctx) return;
    const d = this.dest(ctx, 'ui');
    if (!d) return;
    [659, 784].forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.15;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.015);
      g.gain.setValueAtTime(0.22, t + 0.10);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.17);
    });
  }

  // ── Timer tick: 600hz 0.03s click — call once per second ──────────────────
  timerWarning(): void {
    if (this.playFile('timer-tick', 0.7)) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 600;
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.035);
    // Click component
    const src = this.noise(ctx, 0.006);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 4000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.07, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);
    src.connect(hp).connect(ng).connect(d);
    src.start(now); src.stop(now + 0.008);
  }

  // ── Timer critical: 900hz, slightly louder — last 2 seconds ──────────────
  timerCritical(): void {
    if (this.playFile('timer-tick', 1.0)) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 900;
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    o.connect(g).connect(d); o.start(now); o.stop(now + 0.035);
    // Sharper noise click
    const src = this.noise(ctx, 0.006);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 5000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.10, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);
    src.connect(hp).connect(ng).connect(d);
    src.start(now); src.stop(now + 0.008);
  }

  // ── Pot win: C5 E5 G5 C6 arpeggio each 0.1s + brief noise burst ──────────
  winner(): void {
    if (this.playFile('win')) return;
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
      g.gain.linearRampToValueAtTime(0.28, t + 0.010);
      g.gain.setValueAtTime(0.28, t + 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.12);
      // Overtone shimmer
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f * 2;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.06, t + 0.010);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.08);
    });
    // Brief noise burst (chip cascade sound)
    const tBurst = now + notes.length * 0.10 + 0.02;
    const burst = this.noise(ctx, 0.15);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 2000; bp.Q.value = 0.5;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.22, tBurst);
    bg.gain.exponentialRampToValueAtTime(0.0001, tBurst + 0.15);
    burst.connect(bp).connect(bg).connect(d);
    burst.start(tBurst); burst.stop(tBurst + 0.17);
    setTimeout(() => this.chipWin(), 550);
  }

  // ── Chip win (pot chips flying to winner) ─────────────────────────────────
  chipWin(): void {
    if (this.playFile('chip-collect')) return;
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const freqs  = [1100, 1350, 1050, 1500, 1200];
    const delays = [0, 0.06, 0.11, 0.17, 0.23];
    freqs.forEach((f, i) => {
      const t = ctx.currentTime + delays[i];
      const o1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000;
      g1.gain.setValueAtTime(0.26, t);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f;
      o2.frequency.exponentialRampToValueAtTime(f * 0.65, t + 0.09);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.20, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.10);
      const click = this.noise(ctx, 0.006);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.18, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
      click.connect(hp).connect(cg).connect(d);
      click.start(t); click.stop(t + 0.008);
    });
  }

  // ── Card shuffle (new hand): 12 rapid cards 25ms each, ±100hz variation ──
  newHandShuffle(): void {
    if (this.hasFile('card-deal')) {
      for (let i = 0; i < 6; i++) setTimeout(() => this.playFile('card-deal', 0.6), i * 60);
      return;
    }
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    for (let i = 0; i < 12; i++) {
      const t = ctx.currentTime + i * 0.025; // 25ms apart
      const dur = 0.03;
      const src = this.noise(ctx, dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 1.2;
      const baseFreq = 800 + (Math.random() * 200 - 100); // random ±100hz
      bp.frequency.setValueAtTime(baseFreq, t);
      bp.frequency.exponentialRampToValueAtTime(baseFreq * 0.35, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp).connect(g).connect(d);
      src.start(t); src.stop(t + dur + 0.005);
    }
  }

  // ── New hand: subtle ready ping ───────────────────────────────────────────
  newHand(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'ui');
    if (!ctx || !d) return;
    this.osc(ctx, 'sine', 660, 0.10, 0.16, 880, d);
    setTimeout(() => this.osc(ctx, 'sine', 880, 0.07, 0.12, undefined, d), 90);
  }

  // ── Tournament elimination ─────────────────────────────────────────────────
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

  // ── Achievement unlock ─────────────────────────────────────────────────────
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
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f * 1.5;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.06, t + 0.010);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.12);
    });
  }

  // ── Player join/leave ──────────────────────────────────────────────────────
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

  // ── Countdown tick ────────────────────────────────────────────────────────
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

  // ── Spatial audio: route sound through stereo panner ─────────────────────
  // pan: -1.0 (full left) to +1.0 (full right), 0 = center
  private withPan(ctx: AudioContext, pan: number, dest: AudioNode): AudioNode {
    if (Math.abs(pan) < 0.05) return dest;
    try {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      p.connect(dest);
      return p;
    } catch { return dest; }
  }

  // ── Casino ambient: continuous bandpass noise at very low gain ────────────
  startAmbient(): void {
    const ctx = this.ac();
    if (!ctx || !this.masterGain || this.ambientSource) return;
    const bufLen = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.4;
    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.035;
    this.ambientGain.connect(this.masterGain);
    src.connect(bp).connect(this.ambientGain);
    src.start();
    this.ambientSource = src;
    this._ambientOn = true;
  }

  stopAmbient(): void {
    if (this.ambientSource) { try { this.ambientSource.stop(); } catch {} this.ambientSource = null; }
    if (this.ambientGain) { this.ambientGain.disconnect(); this.ambientGain = null; }
    this._ambientOn = false;
  }

  // ── Big pot tension: low string sting (>50BB pot) ─────────────────────────
  bigPotTension(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [110, 138, 165].forEach((f, i) => {
      const t = now + i * 0.08;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      o.connect(g).connect(d); o.start(t); o.stop(t + 1.2);
    });
    // Low noise undertone
    const rumble = this.noise(ctx, 1.0);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 120;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(0.04, now + 0.3);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
    rumble.connect(lp).connect(rg).connect(d);
    rumble.start(now); rumble.stop(now + 1.05);
  }

  // ── All-in buildup: 2-second rising rumble crescendo ─────────────────────
  allInBuildup(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    const dur = 2.0;
    const rumble = this.noise(ctx, dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 80;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(0.22, now + dur);
    rumble.connect(lp).connect(rg).connect(d);
    rumble.start(now); rumble.stop(now + dur + 0.05);
    // Rising tone
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(50, now);
    o.frequency.exponentialRampToValueAtTime(180, now + dur);
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(0.12, now + dur);
    o.connect(og).connect(d); o.start(now); o.stop(now + dur + 0.05);
  }

  // ── Bad beat: descending sorrowful tone ───────────────────────────────────
  badBeat(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [440, 415, 370, 294].forEach((f, i) => {
      const t = now + i * 0.22;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      o.frequency.exponentialRampToValueAtTime(f * 0.85, t + 0.22);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.10, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.3);
    });
  }

  // ── Suck-out win: triumphant ascending arpeggio (came from behind) ────────
  suckOutWin(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    [392, 523, 659, 784, 1047, 1319].forEach((f, i) => {
      const t = now + i * 0.08;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.26, t + 0.012);
      g.gain.setValueAtTime(0.26, t + 0.065);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(d); o.start(t); o.stop(t + 0.14);
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = f * 2;
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.07, t + 0.012);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
    });
  }

  // ── River dramatic: silence pause then reveal ─────────────────────────────
  riverDramatic(): void {
    const ctx = this.ac();
    const d = this.dest(ctx!, 'effects');
    if (!ctx || !d) return;
    const now = ctx.currentTime;
    // Dramatic low swell
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 65;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.10, now + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    o.connect(g).connect(d); o.start(now); o.stop(now + 1.0);
    // Silence gap then card flip sound
    setTimeout(() => this.flipCard(), 900);
  }

  // ── Chip bet with spatial panning ─────────────────────────────────────────
  chipBetPan(chipCount = 1, pan = 0): void {
    const count = Math.max(1, Math.min(5, Math.round(chipCount)));
    if (this.hasFile('chip-bet')) {
      for (let i = 0; i < count; i++) setTimeout(() => this.playFile('chip-bet', 1.0, pan), i * 40);
      return;
    }
    const ctx = this.ac();
    const base = this.dest(ctx!, 'effects');
    if (!ctx || !base) return;
    const d = this.withPan(ctx, pan, base);
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.04;
      const o1 = ctx.createOscillator(); const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000;
      g1.gain.setValueAtTime(0.30, t); g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      const o2 = ctx.createOscillator(); const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = 300;
      o2.frequency.exponentialRampToValueAtTime(180, t + 0.08);
      g2.gain.setValueAtTime(0.0001, t); g2.gain.linearRampToValueAtTime(0.24, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
      const click = this.noise(ctx, 0.008); const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000; const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
      click.connect(hp).connect(cg).connect(d); click.start(t); click.stop(t + 0.010);
    }
  }

  callPan(pan = 0): void {
    if (this.playFile('chip-bet', 0.8, pan)) return;
    const ctx = this.ac(); const base = this.dest(ctx!, 'effects');
    if (!ctx || !base) return;
    const d = this.withPan(ctx, pan, base); const t = ctx.currentTime; const gain = 0.8;
    const o1 = ctx.createOscillator(); const g1 = ctx.createGain();
    o1.type = 'sine'; o1.frequency.value = 1000;
    g1.gain.setValueAtTime(0.30 * gain, t); g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
    o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
    const o2 = ctx.createOscillator(); const g2 = ctx.createGain();
    o2.type = 'sine'; o2.frequency.value = 300;
    o2.frequency.exponentialRampToValueAtTime(180, t + 0.08);
    g2.gain.setValueAtTime(0.0001, t); g2.gain.linearRampToValueAtTime(0.24 * gain, t + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
    const click = this.noise(ctx, 0.008); const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 5000; const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.22 * gain, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
    click.connect(hp).connect(cg).connect(d); click.start(t); click.stop(t + 0.010);
  }

  foldPan(pan = 0): void {
    if (this.playFile('fold', 1.0, pan)) return;
    const ctx = this.ac(); const base = this.dest(ctx!, 'effects');
    if (!ctx || !base) return;
    const d = this.withPan(ctx, pan, base); const now = ctx.currentTime;
    const src = this.noise(ctx, 0.12); const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(300, now); bp.frequency.exponentialRampToValueAtTime(100, now + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.18, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    src.connect(bp).connect(g).connect(d); src.start(now); src.stop(now + 0.14);
    const o = ctx.createOscillator(); const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 80; o.frequency.exponentialRampToValueAtTime(40, now + 0.10);
    og.gain.setValueAtTime(0.0001, now + 0.04); og.gain.linearRampToValueAtTime(0.22, now + 0.05);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    o.connect(og).connect(d); o.start(now + 0.04); o.stop(now + 0.14);
  }

  checkPan(pan = 0): void {
    if (this.playFile('check', 1.0, pan)) return;
    const ctx = this.ac(); const base = this.dest(ctx!, 'effects');
    if (!ctx || !base) return;
    const d = this.withPan(ctx, pan, base); const now = ctx.currentTime;
    const o = ctx.createOscillator(); const og = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 400;
    og.gain.setValueAtTime(0.30, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    o.connect(og).connect(d); o.start(now); o.stop(now + 0.045);
    const src = this.noise(ctx, 0.015); const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.07, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    src.connect(bp).connect(g).connect(d); src.start(now); src.stop(now + 0.02);
  }

  raisePan(pan = 0): void {
    if (this.hasFile('chip-raise')) {
      for (let i = 0; i < 3; i++) setTimeout(() => this.playFile('chip-raise', 1.0, pan), i * 40);
      return;
    }
    const ctx = this.ac(); const base = this.dest(ctx!, 'effects');
    if (!ctx || !base) return;
    const d = this.withPan(ctx, pan, base);
    const bodies = [280, 320, 370];
    for (let i = 0; i < 3; i++) {
      const t = ctx.currentTime + i * 0.04; const freq = bodies[i];
      const o1 = ctx.createOscillator(); const g1 = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1000 + i * 40;
      g1.gain.setValueAtTime(0.28 + i * 0.02, t); g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
      o1.connect(g1).connect(d); o1.start(t); o1.stop(t + 0.012);
      const o2 = ctx.createOscillator(); const g2 = ctx.createGain();
      o2.type = 'sine'; o2.frequency.value = freq; o2.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.08);
      g2.gain.setValueAtTime(0.0001, t); g2.gain.linearRampToValueAtTime(0.24 + i * 0.02, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o2.connect(g2).connect(d); o2.start(t); o2.stop(t + 0.09);
      const click = this.noise(ctx, 0.008); const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5000; const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
      click.connect(hp).connect(cg).connect(d); click.start(t); click.stop(t + 0.010);
    }
  }
}

export const sounds = new SoundManager();
