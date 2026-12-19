/**
 * 16-bit Arcade Web Audio Synthesizer (SFX + Chiptune BGM)
 */
export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  public muted = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopBgm();
    }
    return this.muted;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume = 0.14,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  private playNoise(duration: number, volume = 0.16, filterFreq = 1200, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  public whoosh(heavy: boolean): void {
    this.playNoise(heavy ? 0.13 : 0.08, heavy ? 0.12 : 0.08, heavy ? 900 : 1800);
  }

  public hit(heavy: boolean): void {
    if (heavy) {
      this.playTone(170, 38, 0.18, 'sawtooth', 0.24);
      this.playNoise(0.16, 0.26, 700);
    } else {
      this.playTone(260, 75, 0.1, 'square', 0.18);
      this.playNoise(0.09, 0.18, 1400);
    }
  }

  public block(): void {
    this.playTone(620, 420, 0.07, 'square', 0.14);
    this.playTone(940, 680, 0.06, 'triangle', 0.1, 0.02);
  }

  public specialFireball(): void {
    this.playTone(220, 880, 0.18, 'sawtooth', 0.18);
    this.playTone(440, 140, 0.28, 'square', 0.16, 0.08);
    this.playNoise(0.24, 0.18, 1600, 0.06);
  }

  public specialThunder(): void {
    this.playTone(980, 220, 0.14, 'sawtooth', 0.2);
    this.playTone(1320, 320, 0.18, 'square', 0.16, 0.05);
    this.playNoise(0.26, 0.24, 2400, 0.02);
  }

  public specialKamehameha(): void {
    // Rising DBZ charge -> massive continuous beam roar
    this.playTone(180, 960, 0.25, 'sawtooth', 0.16, 0);
    this.playTone(320, 1280, 0.25, 'triangle', 0.14, 0.04);
    this.playTone(160, 90, 0.58, 'sawtooth', 0.24, 0.22);
    this.playNoise(0.55, 0.24, 1500, 0.22);
  }

  public cloroquinaThrow(): void {
    this.playTone(540, 880, 0.08, 'triangle', 0.14, 0);
    this.playTone(880, 620, 0.09, 'sine', 0.12, 0.05);
  }

  public airPressurePunch(): void {
    // Deep booming punch shockwave + slicing wind-shear hiss
    this.playTone(150, 42, 0.19, 'sawtooth', 0.24, 0);
    this.playNoise(0.22, 0.24, 1750, 0.02);
    this.playTone(420, 120, 0.14, 'triangle', 0.14, 0.03);
  }

  public specialOgreAura(): void {
    // Rising demonic red aura bass roar + crackling crimson thunder
    this.playTone(95, 210, 0.34, 'sawtooth', 0.22, 0);
    this.playTone(62, 145, 0.42, 'square', 0.15, 0.04);
    this.playNoise(0.32, 0.22, 1100, 0.02);
    this.playTone(1120, 260, 0.12, 'sawtooth', 0.16, 0.12);
    this.playNoise(0.18, 0.2, 2900, 0.16);
    this.playTone(980, 220, 0.14, 'square', 0.14, 0.28);
  }

  public standToggle(on: boolean): void {
    if (on) {
      this.playTone(180, 520, 0.16, 'triangle', 0.18, 0);
      this.playTone(360, 740, 0.14, 'sine', 0.12, 0.05);
      this.playNoise(0.12, 0.12, 1900, 0.02);
    } else {
      this.playTone(460, 140, 0.12, 'triangle', 0.12, 0);
    }
  }

  public starFinger(): void {
    // Sharp piercing energy lance zing!
    this.playTone(880, 1760, 0.09, 'sawtooth', 0.16, 0);
    this.playTone(1320, 420, 0.18, 'triangle', 0.15, 0.04);
    this.playNoise(0.14, 0.18, 2800, 0.02);
  }

  public specialTimeStop(): void {
    // Iconic JoJo ZA WARUDO bass BWOOOOM + slowing clock tick!
    this.playTone(280, 36, 0.55, 'sawtooth', 0.26, 0);
    this.playTone(140, 28, 0.65, 'square', 0.18, 0.02);
    this.playNoise(0.38, 0.22, 650, 0.02);
    this.playTone(920, 220, 0.08, 'triangle', 0.14, 0.28);
    this.playTone(640, 160, 0.1, 'triangle', 0.12, 0.44);
  }

  public oraPunch(idx: number): void {
    const pitch = (idx % 4) * 35;
    this.playTone(210 + pitch, 56, 0.075, 'sawtooth', 0.2);
    this.playNoise(0.06, 0.22, 1150 + pitch * 3);
  }

  public hollowPurpleCharge(): void {
    // Dual Blue + Red harmonic swirl rising into convergence!
    this.playTone(260, 620, 0.42, 'sine', 0.14, 0);
    this.playTone(195, 510, 0.42, 'triangle', 0.13, 0.03);
    this.playNoise(0.32, 0.1, 1400, 0.12);
  }

  public hollowPurpleLaunch(): void {
    // Spatial void tear + deep resonant bass blast!
    this.playTone(420, 48, 0.42, 'sawtooth', 0.25, 0);
    this.playTone(840, 120, 0.34, 'square', 0.14, 0.02);
    this.playNoise(0.38, 0.24, 900, 0.02);
  }

  public domainExpansion(): void {
    // Cosmic crystalline bell chime + shattering bass drop!
    this.playTone(1320, 990, 0.48, 'sine', 0.16, 0);
    this.playTone(1980, 1480, 0.56, 'triangle', 0.1, 0.04);
    this.playTone(240, 32, 0.72, 'sawtooth', 0.26, 0.18);
    this.playNoise(0.45, 0.22, 1800, 0.22);
  }

  public domainTick(idx: number): void {
    const base = 520 + (idx % 4) * 110;
    this.playTone(base, base * 1.35, 0.08, 'sine', 0.11, 0);
    this.playTone(180, 68, 0.07, 'triangle', 0.12, 0.01);
  }

  public fireArrowCharge(): void {
    this.playNoise(0.32, 0.16, 1050, 0);
    this.playTone(140, 480, 0.3, 'sawtooth', 0.14, 0);
    this.playTone(220, 660, 0.28, 'triangle', 0.1, 0.04);
  }

  public fireArrowLaunch(): void {
    this.playTone(540, 64, 0.36, 'sawtooth', 0.24, 0);
    this.playNoise(0.42, 0.26, 860, 0.02);
    this.playTone(180, 42, 0.42, 'square', 0.16, 0.04);
  }

  public malevolentShrine(): void {
    // Deep cursed Buddhist temple bell + ominous bass drop
    this.playTone(165, 110, 0.72, 'triangle', 0.24, 0);
    this.playTone(330, 290, 0.65, 'sine', 0.14, 0.02);
    this.playTone(92, 30, 0.82, 'sawtooth', 0.25, 0.16);
    this.playNoise(0.55, 0.22, 620, 0.18);
  }

  public dismantleSlash(idx: number): void {
    const pitch = (idx % 4) * 140;
    this.playNoise(0.065, 0.2, 2900 + pitch, 0);
    this.playTone(1400 + pitch, 320, 0.06, 'sawtooth', 0.14, 0);
  }

  public blackFlash(): void {
    // Thunderous spatial-distortion crack + deep bass punch!
    this.playTone(95, 24, 0.42, 'sawtooth', 0.28, 0);
    this.playTone(1680, 120, 0.16, 'square', 0.22, 0.01);
    this.playNoise(0.32, 0.3, 2100, 0);
    this.playTone(420, 52, 0.32, 'triangle', 0.2, 0.06);
  }

  public ryukSummon(): void {
    // Dark feathered wing swoosh + eerie Shinigami trill
    this.playNoise(0.28, 0.2, 720, 0);
    this.playTone(190, 88, 0.32, 'sawtooth', 0.18, 0);
    this.playTone(620, 290, 0.16, 'triangle', 0.14, 0.05);
    this.playTone(540, 210, 0.18, 'square', 0.09, 0.12);
  }

  public deathNoteChime(): void {
    // Gothic cathedral bell + chilling bass drop
    this.playTone(220, 147, 0.78, 'triangle', 0.24, 0);
    this.playTone(440, 392, 0.65, 'sine', 0.14, 0.03);
    this.playTone(88, 28, 0.85, 'sawtooth', 0.22, 0.14);
    this.playNoise(0.42, 0.16, 480, 0.16);
  }

  public penScratch(): void {
    this.playNoise(0.065, 0.15, 3400, 0);
    this.playTone(1850, 1200, 0.04, 'triangle', 0.07, 0.01);
  }

  public heartAttack(): void {
    // Heavy cinematic lub-dub thump + shock boom
    this.playTone(110, 36, 0.18, 'sine', 0.28, 0);
    this.playTone(92, 28, 0.22, 'sawtooth', 0.2, 0.14);
    this.playNoise(0.18, 0.16, 360, 0.14);
  }

  public lightLaugh(): void {
    // Unhinged arcade cackle burst (ha-ha-HA-HA-HA!)
    const pitches = [340, 410, 490, 580, 690, 520];
    pitches.forEach((p, i) => {
      this.playTone(p, p * 0.78, 0.075, 'sawtooth', 0.13, i * 0.085);
      this.playNoise(0.05, 0.09, 1900 + i * 180, i * 0.085);
    });
  }

  public sharinganToggle(on: boolean): void {
    if (on) {
      this.playTone(880, 1320, 0.11, 'sine', 0.18, 0);
      this.playTone(1320, 990, 0.18, 'triangle', 0.14, 0.06);
      this.playNoise(0.08, 0.09, 3200, 0.02);
    } else {
      this.playTone(620, 280, 0.12, 'triangle', 0.1, 0);
    }
  }

  public susanooAwaken(): void {
    // Colossal chakra armor manifestation roar + steel ring!
    this.playTone(110, 290, 0.45, 'sawtooth', 0.24, 0);
    this.playTone(55, 165, 0.62, 'square', 0.18, 0.04);
    this.playNoise(0.48, 0.24, 1400, 0.06);
    this.playTone(880, 660, 0.42, 'triangle', 0.15, 0.22);
  }

  public susanooSlash(): void {
    this.playNoise(0.16, 0.22, 1650, 0);
    this.playTone(520, 96, 0.18, 'sawtooth', 0.2, 0);
  }

  public meteorLaunch(): void {
    this.playTone(190, 38, 0.48, 'sawtooth', 0.26, 0);
    this.playNoise(0.45, 0.26, 680, 0.02);
  }

  public juubiRoar(): void {
    // Earth-shaking Ten-Tails Bijuu roar!
    this.playTone(145, 34, 0.65, 'sawtooth', 0.28, 0);
    this.playTone(72, 24, 0.72, 'square', 0.2, 0.03);
    this.playNoise(0.55, 0.26, 520, 0.02);
  }

  public m16Cock(): void {
    // Metallic bolt rack: clack-clack!
    this.playNoise(0.045, 0.2, 2600, 0);
    this.playTone(720, 320, 0.05, 'square', 0.12, 0.02);
    this.playNoise(0.05, 0.22, 2100, 0.085);
    this.playTone(520, 260, 0.06, 'sawtooth', 0.14, 0.09);
  }

  public m16Shot(shotIdx: number): void {
    const jitter = (shotIdx % 3 - 1) * 90;
    // Punchy arcade rifle crack + brass ping
    this.playNoise(0.055, 0.24, 1450 + jitter);
    this.playTone(230 + jitter * 0.25, 58, 0.055, 'sawtooth', 0.2);
    this.playTone(1800 + jitter, 900, 0.025, 'triangle', 0.05, 0.02);
  }

  public speak(text: string, fighterId?: string): void {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'pt-BR';
      utter.rate = fighterId === 'bolsonaro' ? 1.12 : 1.05;
      utter.pitch = fighterId === 'bolsonaro' ? 0.78 : 1.0;
      utter.volume = 0.85;
      const voices = synth.getVoices();
      const ptVoice = voices.find((v) => v.lang.toLowerCase().startsWith('pt-br'))
        || voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptVoice) utter.voice = ptVoice;
      synth.speak(utter);
    } catch {
      // Ignore speech synthesis restrictions
    }
  }

  public ko(): void {
    this.playTone(220, 45, 0.55, 'sawtooth', 0.28);
    this.playNoise(0.45, 0.28, 500);
    this.playTone(160, 32, 0.65, 'square', 0.2, 0.1);
  }

  public roundStart(): void {
    this.playTone(440, 440, 0.12, 'square', 0.14, 0);
    this.playTone(554, 554, 0.12, 'square', 0.14, 0.14);
    this.playTone(659, 880, 0.26, 'square', 0.16, 0.28);
  }

  public menuMove(): void {
    this.playTone(520, 660, 0.05, 'square', 0.1);
  }

  public menuConfirm(): void {
    this.playTone(523, 523, 0.07, 'square', 0.13, 0);
    this.playTone(784, 1046, 0.14, 'square', 0.14, 0.07);
  }

  public victory(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      this.playTone(n, n, i === 3 ? 0.38 : 0.13, 'square', 0.14, i * 0.14);
    });
  }

  public startBgm(): void {
    if (this.muted || this.bgmTimer !== null) return;
    // Fast 16-bit arcade bass & lead sequence (E minor pentatonic arcade groove)
    const lead = [
      330, 0, 392, 440, 494, 0, 440, 392,
      330, 0, 294, 330, 392, 0, 494, 587,
      659, 0, 587, 494, 440, 0, 392, 330,
      294, 330, 392, 440, 494, 440, 392, 0,
    ];
    const bass = [
      82, 82, 165, 82, 98, 98, 110, 110,
      82, 82, 165, 82, 123, 123, 110, 98,
    ];

    this.bgmStep = 0;
    this.bgmTimer = window.setInterval(() => {
      if (this.muted) return;
      const l = lead[this.bgmStep % lead.length];
      const b = bass[this.bgmStep % bass.length];
      if (l > 0) {
        this.playTone(l, l, 0.11, 'square', 0.042);
      }
      this.playTone(b, b * 0.98, 0.12, 'triangle', 0.065);
      if (this.bgmStep % 4 === 2) {
        this.playNoise(0.04, 0.035, 3200);
      }
      this.bgmStep++;
    }, 135);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}
