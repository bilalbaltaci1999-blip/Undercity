import { VehicleKind, WeatherMode } from '../types';

/**
 * Lightweight zero-dependency Web Audio synthesizer for UNDERCITY.
 * Produces city ambience, pitch-reactive car/moto engines, rain hiss, footsteps, horn,
 * plus a procedural cinematic intro score (ambient pad, engine pass-by, quote pulses,
 * logo sub-bass impact) and tactile UI hover/click micro-ticks.
 * Unlocks safely on first user gesture and complies with browser autoplay policies.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private cityGain: GainNode | null = null;

  // Cinematic intro score nodes
  private scoreGain: GainNode | null = null;
  private scoreFilter: BiquadFilterNode | null = null;
  private scoreOscs: OscillatorNode[] = [];
  private introEngineGain: GainNode | null = null;
  private introEngineOsc: OscillatorNode | null = null;
  private introActive = false;
  private logoHitFired = false;
  private lastQuoteFired = -1;

  private muted = false;
  private masterVolume = 0.8;
  private sfxVolume = 0.85;
  private ambienceVolume = 0.65;
  private unlocked = false;
  private lastStepAt = 0;
  private lastHoverAt = 0;
  private lastSirenAt = 0;
  private lastCollisionAt = 0;

  // Spatial continuous police siren rig (Turkish/European hi-lo -> wail/yelp on high wanted)
  private sirenOscA: OscillatorNode | null = null;
  private sirenOscB: OscillatorNode | null = null;
  private sirenFilter: BiquadFilterNode | null = null;
  private sirenPanner: StereoPannerNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private sirenActive = false;

  // Lightweight procedural in-phone radio / music player (zero external MP3 assets)
  private radioPlaying = false;
  private radioStation = 0; // 0: UNDER FM 98.4, 1: Gece Synth, 2: Sahil Chill
  private radioVolume = 0.45;
  private radioStep = 0;
  private radioTimer: number | null = null;
  private radioGain: GainNode | null = null;

  public unlock(): boolean {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx.state === 'running';
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      // Engine continuous dual oscillator (gameplay)
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      this.engineGain.connect(engineFilter);
      engineFilter.connect(this.masterGain);

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc.connect(this.engineGain);
      this.engineOsc.start();

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 30;
      this.engineSubOsc.connect(this.engineGain);
      this.engineSubOsc.start();

      // Shared white noise buffer for city hum & rain (1s looped cuts startup allocation in half)
      const bufferSize = this.ctx.sampleRate;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Rain hiss
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1800;
      rainFilter.Q.value = 0.6;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      // Distant city rumble
      const citySrc = this.ctx.createBufferSource();
      citySrc.buffer = noiseBuf;
      citySrc.loop = true;
      const cityFilter = this.ctx.createBiquadFilter();
      cityFilter.type = 'lowpass';
      cityFilter.frequency.value = 150;
      this.cityGain = this.ctx.createGain();
      this.cityGain.gain.value = 0.055;
      citySrc.connect(cityFilter);
      cityFilter.connect(this.cityGain);
      this.cityGain.connect(this.masterGain);
      citySrc.start();

      // Cinematic dark urban synth pad (D minor 9 tension: D2, A2, F3, E3)
      this.scoreFilter = this.ctx.createBiquadFilter();
      this.scoreFilter.type = 'lowpass';
      this.scoreFilter.frequency.value = 280;
      this.scoreFilter.Q.value = 1.4;
      this.scoreGain = this.ctx.createGain();
      this.scoreGain.gain.value = 0;
      this.scoreFilter.connect(this.scoreGain);
      this.scoreGain.connect(this.masterGain);

      const chord: Array<{ freq: number; type: OscillatorType; detune: number }> = [
        { freq: 73.42, type: 'sawtooth', detune: -6 }, // D2
        { freq: 73.42, type: 'triangle', detune: 5 }, // D2 warm sub
        { freq: 110.0, type: 'sawtooth', detune: 4 }, // A2
        { freq: 174.61, type: 'triangle', detune: -3 }, // F3
        { freq: 164.81, type: 'sine', detune: 2 }, // E3 shimmer
      ];
      this.scoreOscs = chord.map((c) => {
        const osc = this.ctx!.createOscillator();
        osc.type = c.type;
        osc.frequency.value = c.freq;
        osc.detune.value = c.detune;
        const voiceGain = this.ctx!.createGain();
        voiceGain.gain.value = c.freq < 90 ? 0.22 : 0.09;
        osc.connect(voiceGain);
        voiceGain.connect(this.scoreFilter!);
        osc.start();
        return osc;
      });

      // Subtle distant intro engine rumble (independent of gameplay vehicle engine)
      this.introEngineGain = this.ctx.createGain();
      this.introEngineGain.gain.value = 0;
      const introEngFilter = this.ctx.createBiquadFilter();
      introEngFilter.type = 'lowpass';
      introEngFilter.frequency.value = 210;
      this.introEngineOsc = this.ctx.createOscillator();
      this.introEngineOsc.type = 'sawtooth';
      this.introEngineOsc.frequency.value = 46;
      this.introEngineOsc.connect(introEngFilter);
      introEngFilter.connect(this.introEngineGain);
      this.introEngineGain.connect(this.masterGain);
      this.introEngineOsc.start();

      // Smooth horn-filtered stereo police siren rig (silent until active pursuit)
      this.sirenFilter = this.ctx.createBiquadFilter();
      this.sirenFilter.type = 'bandpass';
      this.sirenFilter.frequency.value = 1080;
      this.sirenFilter.Q.value = 1.05;

      const sirenWarmLp = this.ctx.createBiquadFilter();
      sirenWarmLp.type = 'lowpass';
      sirenWarmLp.frequency.value = 2150;

      this.sirenPanner = typeof this.ctx.createStereoPanner === 'function'
        ? this.ctx.createStereoPanner()
        : null;

      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;

      this.sirenOscA = this.ctx.createOscillator();
      this.sirenOscA.type = 'sine';
      this.sirenOscA.frequency.value = 660;
      const sirenSubGainA = this.ctx.createGain();
      sirenSubGainA.gain.value = 0.72;
      this.sirenOscA.connect(sirenSubGainA);
      sirenSubGainA.connect(this.sirenFilter);

      this.sirenOscB = this.ctx.createOscillator();
      this.sirenOscB.type = 'triangle';
      this.sirenOscB.frequency.value = 663;
      const sirenSubGainB = this.ctx.createGain();
      sirenSubGainB.gain.value = 0.24;
      this.sirenOscB.connect(sirenSubGainB);
      sirenSubGainB.connect(this.sirenFilter);

      this.sirenFilter.connect(sirenWarmLp);
      if (this.sirenPanner) {
        sirenWarmLp.connect(this.sirenPanner);
        this.sirenPanner.connect(this.sirenGain);
      } else {
        sirenWarmLp.connect(this.sirenGain);
      }
      this.sirenGain.connect(this.masterGain);
      this.sirenOscA.start();
      this.sirenOscB.start();

      this.unlocked = true;
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  public isBlocked(): boolean {
    if (this.muted) return false;
    if (!this.ctx) return true;
    return this.ctx.state === 'suspended';
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && !this.unlocked) {
      this.unlock();
    } else if (!muted && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume * 0.56, this.ctx.currentTime, 0.06);
    }
    if (muted) {
      this.silencePoliceSiren();
    }
  }

  public setVolumes(master: number, sfx: number, ambience: number): void {
    this.masterVolume = Math.max(0, Math.min(1, master));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.ambienceVolume = Math.max(0, Math.min(1, ambience));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume * 0.56, this.ctx.currentTime, 0.05);
    }
  }

  public getVolumes(): { master: number; sfx: number; ambience: number } {
    return { master: this.masterVolume, sfx: this.sfxVolume, ambience: this.ambienceVolume };
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public resetIntroCues(): void {
    this.logoHitFired = false;
    this.lastQuoteFired = -1;
  }

  /**
   * Drives the real-time cinematic intro / main menu musical atmosphere.
   * Synchronizes pad cutoff swell, distant engine rev pass-by, quote pulses, and logo sub-impact.
   */
  public updateCinematicScore(
    phase: 'loading' | 'intro' | 'menu' | 'playing',
    introTime: number
  ): void {
    if (!this.ctx || !this.scoreGain || !this.scoreFilter || !this.cityGain || !this.introEngineGain || !this.introEngineOsc) {
      return;
    }
    const now = this.ctx.currentTime;

    if (phase === 'intro') {
      this.introActive = true;
      // City ambience swells softly out of silence
      const cityAmp = Math.min(0.11, 0.03 + introTime * 0.008);
      this.cityGain.gain.setTargetAtTime(cityAmp, now, 0.25);

      // Pad filter breathes open as quotes progress toward logo reveal (17.4s)
      const build = Math.min(1, Math.max(0, (introTime - 1.2) / 16.0));
      const padAmp = Math.min(0.24, Math.max(0.02, build * 0.22 + (introTime > 17.2 ? 0.05 : 0)));
      const cutoff = 180 + build * 620 + Math.sin(introTime * 0.55) * 65;
      this.scoreGain.gain.setTargetAtTime(padAmp, now, 0.28);
      this.scoreFilter.frequency.setTargetAtTime(cutoff, now, 0.22);

      // Distant subtle engine pass-by around 1.5s–13.5s
      let engAmp = 0;
      let engFreq = 46;
      if (introTime < 15.5) {
        const wave = Math.max(0, Math.sin((introTime - 0.6) * 0.42));
        engAmp = 0.022 + wave * 0.038;
        engFreq = 42 + wave * 34;
      }
      this.introEngineGain.gain.setTargetAtTime(engAmp, now, 0.18);
      this.introEngineOsc.frequency.setTargetAtTime(engFreq, now, 0.18);

      // Subtle atmospheric pulse synced to each quote entrance
      const quoteThresholds = [2.2, 6.0, 9.8, 13.6];
      for (let i = 0; i < quoteThresholds.length; i++) {
        if (introTime >= quoteThresholds[i] && this.lastQuoteFired < i) {
          this.lastQuoteFired = i;
          this.playQuotePulse(i);
        }
      }

      // Dramatic deep sub-bass impact + metallic shimmer when UNDERCITY logo hits
      if (introTime >= 17.35 && !this.logoHitFired) {
        this.logoHitFired = true;
        this.playLogoImpact();
      }
    } else if (phase === 'menu') {
      // Hold quiet moody ambient city & filtered pad bed on the live Main Menu
      this.cityGain.gain.setTargetAtTime(0.075, now, 0.4);
      this.scoreGain.gain.setTargetAtTime(this.introActive ? 0.11 : 0.09, now, 0.45);
      this.scoreFilter.frequency.setTargetAtTime(240 + Math.sin(performance.now() * 0.0005) * 40, now, 0.35);
      this.introEngineGain.gain.setTargetAtTime(0, now, 0.3);
    } else if (phase === 'loading') {
      this.cityGain.gain.setTargetAtTime(0.045, now, 0.3);
      this.scoreGain.gain.setTargetAtTime(0.06, now, 0.3);
      this.scoreFilter.frequency.setTargetAtTime(190, now, 0.3);
      this.introEngineGain.gain.setTargetAtTime(0.015, now, 0.3);
    } else {
      // Smoothly fade score completely out during active gameplay
      this.introActive = false;
      this.cityGain.gain.setTargetAtTime(0.055, now, 0.35);
      this.scoreGain.gain.setTargetAtTime(0, now, 0.55);
      this.introEngineGain.gain.setTargetAtTime(0, now, 0.25);
    }
  }

  private playQuotePulse(idx: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const notes = [146.83, 164.81, 174.61, 220.0]; // D3, E3, F3, A3
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[idx] ?? 146.83, t);
    osc.frequency.exponentialRampToValueAtTime((notes[idx] ?? 146.83) * 0.99, t + 1.4);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.085, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.55);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 1.6);
  }

  private playLogoImpact(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // Deep cinematic sub drop
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(118, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 1.15);
    subG.gain.setValueAtTime(0.32, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    sub.connect(subG);
    subG.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 2.3);

    // Metallic brushed-steel chord ring
    [293.66, 440.0, 587.33].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const flt = this.ctx!.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = freq * 2.1;
      flt.Q.value = 2.2;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 2.5);
    });
  }

  public playUiHover(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastHoverAt < 55) return;
    this.lastHoverAt = nowMs;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.035);
    g.gain.setValueAtTime(0.028 * this.sfxVolume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  public playUiClick(confirm = false): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = confirm ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(confirm ? 220 : 420, t);
    osc.frequency.exponentialRampToValueAtTime(confirm ? 95 : 190, t + (confirm ? 0.14 : 0.065));
    g.gain.setValueAtTime((confirm ? 0.14 : 0.06) * this.sfxVolume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (confirm ? 0.18 : 0.075));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + (confirm ? 0.2 : 0.085));
  }

  public update(
    inVehicle: boolean,
    vehicleKind: VehicleKind | null,
    speedAbs: number,
    weather: WeatherMode
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc || !this.rainGain) return;
    const now = this.ctx.currentTime;

    if (inVehicle && vehicleKind) {
      const isMoto = vehicleKind === 'moto';
      const baseFreq = isMoto ? 88 : vehicleKind === 'coupe' ? 62 : 48;
      const maxFreq = isMoto ? 290 : vehicleKind === 'coupe' ? 195 : 145;
      const ratio = Math.min(1, speedAbs / 55);
      const gearMod = (speedAbs % 14) / 14;
      const freq = baseFreq + (maxFreq - baseFreq) * ratio * 0.72 + gearMod * (isMoto ? 42 : 24);
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.06 + ratio * 0.14, now, 0.08);
    } else {
      this.engineGain.gain.setTargetAtTime(0, now, 0.1);
    }

    this.rainGain.gain.setTargetAtTime(
      weather === 'storm'
        ? 0.22 * this.ambienceVolume
        : weather === 'rain'
          ? 0.14 * this.ambienceVolume
          : 0,
      now,
      0.3
    );
  }

  public playFootstep(sprinting: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = performance.now();
    const interval = sprinting ? 270 : 420;
    if (now - this.lastStepAt < interval) return;
    this.lastStepAt = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(sprinting ? 105 : 85, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(38, this.ctx.currentTime + 0.07);
    g.gain.setValueAtTime(0.055 * this.sfxVolume, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.075);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.08);
  }

  public playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 1080;
    flt.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11 * this.sfxVolume, t + 0.02);
    g.gain.setValueAtTime(0.095 * this.sfxVolume, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    flt.connect(g);
    g.connect(this.masterGain);

    for (const freq of [392, 493.88]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(flt);
      osc.start(t);
      osc.stop(t + 0.32);
    }
  }

  public playCollision(intensity = 0.7): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastCollisionAt < 180) return;
    this.lastCollisionAt = nowMs;
    const t = this.ctx.currentTime;
    const amp = Math.min(0.28, Math.max(0.05, intensity * 0.22)) * this.sfxVolume;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.16);
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  public playPurchase(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = t + i * 0.06;
      g.gain.setValueAtTime(0.09 * this.sfxVolume, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.21);
    });
  }

  public playMissionChime(success = true): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = success ? [392, 523.25, 659.25, 783.99] : [261.63, 220, 174.61];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      const flt = this.ctx!.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = success ? 2200 : 720;
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = t + i * 0.09;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime((success ? 0.1 : 0.075) * this.sfxVolume, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  }

  public playErrorTone(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 620;
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.linearRampToValueAtTime(118, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.08 * this.sfxVolume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  public playThunder(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 140;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(64, t);
    osc.frequency.exponentialRampToValueAtTime(24, t + 1.8);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.24 * this.ambienceVolume, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 2.2);
  }

  /**
   * Continuous smooth spatial police siren:
   * - Wanted 1–2: authentic Turkish/European two-tone Hi-Lo horn (~670 Hz / 890 Hz)
   * - Wanted 3–5 (active chase): dynamic wail/yelp modulation with distance rolloff & stereo pan
   */
  public updatePoliceSiren(
    active: boolean,
    nearestDistM: number,
    panX: number,
    wantedLevel: number,
    chasing: boolean,
    dt: number
  ): void {
    if (!this.ctx || !this.sirenGain || !this.sirenOscA || !this.sirenOscB || !this.sirenFilter) return;
    const now = this.ctx.currentTime;

    if (!active || this.muted || this.ctx.state !== 'running' || nearestDistM > 300) {
      this.sirenActive = false;
      this.sirenGain.gain.setTargetAtTime(0, now, 0.16);
      return;
    }

    this.sirenActive = true;
    const safeDt = Math.max(0.004, Math.min(0.1, dt));
    const urgent = wantedLevel >= 3 && chasing;

    // Realistic distance rolloff + slight boost when actively pursued nearby
    const distNorm = Math.max(0, Math.min(1, 1 - (Math.max(8, nearestDistM) - 8) / 260));
    const atten = distNorm * distNorm;
    const baseAmp = (chasing ? 0.082 : 0.048) * this.sfxVolume * atten;

    let targetFreq = 670;
    if (urgent) {
      // Smooth urgent yelp/wail sweep
      this.sirenPhase += safeDt * 1.15;
      const sweep = Math.sin(this.sirenPhase * Math.PI * 2) * 0.5 + 0.5;
      targetFreq = 640 + sweep * 460;
      this.sirenOscA.frequency.setTargetAtTime(targetFreq, now, 0.025);
      this.sirenOscB.frequency.setTargetAtTime(targetFreq * 1.004 + 2, now, 0.025);
    } else {
      // Crisp European/Turkish Hi-Lo two-tone police siren (~0.52s per tone with soft glide)
      this.sirenPhase += safeDt * 1.9;
      const hi = Math.floor(this.sirenPhase) % 2 === 1;
      targetFreq = hi ? 892 : 668;
      this.sirenOscA.frequency.setTargetAtTime(targetFreq, now, 0.022);
      this.sirenOscB.frequency.setTargetAtTime(targetFreq * 1.0035, now, 0.022);
    }

    // Track horn resonance center smoothly with pitch so distant siren stays warm & muffled
    const filterCenter = 900 + atten * 460 + (targetFreq - 660) * 0.35;
    this.sirenFilter.frequency.setTargetAtTime(filterCenter, now, 0.06);
    if (this.sirenPanner) {
      const clampedPan = Math.max(-0.85, Math.min(0.85, Number.isFinite(panX) ? panX : 0));
      this.sirenPanner.pan.setTargetAtTime(clampedPan, now, 0.06);
    }
    this.sirenGain.gain.setTargetAtTime(baseAmp, now, 0.09);
  }

  public silencePoliceSiren(): void {
    this.sirenActive = false;
    if (this.ctx && this.sirenGain) {
      this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  public isPoliceSirenActive(): boolean {
    return this.sirenActive;
  }

  /** Crisp VHF police dispatch radio squelch cue triggered on pursuit start / escalation */
  public playPoliceRadioBeep(escalate = false): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastSirenAt < 1800) return;
    this.lastSirenAt = nowMs;
    const t = this.ctx.currentTime;
    const freqs = escalate ? [1240, 1680, 1240] : [1320, 1560];
    freqs.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const flt = this.ctx!.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 1480;
      flt.Q.value = 2.0;
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const start = t + i * 0.075;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.048 * this.sfxVolume, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.062);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.068);
    });
  }

  /** Legacy shim kept safe if invoked directly */
  public playPoliceSirenPulse(): void {
    this.playPoliceRadioBeep(false);
  }

  public playLapChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + i * 0.065;
      g.gain.setValueAtTime(0.09 * this.sfxVolume, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }

  public playPhoneOpen(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.06);
    g.gain.setValueAtTime(0.055 * this.sfxVolume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.085);
  }

  public playPhoneClose(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.055);
    g.gain.setValueAtTime(0.045 * this.sfxVolume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  public playPhoneRing(style: 'klasik' | 'modern' | 'sessiz' = 'modern'): void {
    if (!this.ctx || !this.masterGain || this.muted || style === 'sessiz') return;
    const t = this.ctx.currentTime;
    const pattern =
      style === 'klasik'
        ? [
            { f: 440, d: 0.11, o: 0 },
            { f: 554, d: 0.11, o: 0.12 },
            { f: 440, d: 0.11, o: 0.24 },
            { f: 554, d: 0.16, o: 0.36 },
          ]
        : [
            { f: 659.25, d: 0.08, o: 0 },
            { f: 783.99, d: 0.08, o: 0.09 },
            { f: 987.77, d: 0.14, o: 0.18 },
            { f: 783.99, d: 0.08, o: 0.36 },
            { f: 1046.5, d: 0.18, o: 0.45 },
          ];
    pattern.forEach((n) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = style === 'klasik' ? 'triangle' : 'sine';
      osc.frequency.value = n.f;
      const start = t + n.o;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.075 * this.sfxVolume, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, start + n.d);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + n.d + 0.02);
    });
  }

  public playMessagePing(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [880, 1174.66].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const s = t + i * 0.06;
      g.gain.setValueAtTime(0.055 * this.sfxVolume, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.14);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(s);
      osc.stop(s + 0.16);
    });
  }

  public playCameraShutter(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.065);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * this.sfxVolume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.07);
  }

  public getRadioState(): { playing: boolean; station: number; volume: number } {
    return {
      playing: this.radioPlaying,
      station: this.radioStation,
      volume: this.radioVolume,
    };
  }

  public setRadioState(playing: boolean, station: number, volume?: number): void {
    // Persisted or external settings can be malformed; keep station indices integral
    // and prevent NaN/Infinity from poisoning Web Audio gain automation.
    const safeStation = Number.isFinite(station) ? Math.trunc(station) : 0;
    this.radioStation = ((safeStation % 3) + 3) % 3;
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      this.radioVolume = Math.max(0, Math.min(1, volume));
    }
    this.radioPlaying = playing;
    if (this.radioGain && this.ctx) {
      this.radioGain.gain.setTargetAtTime(
        playing && !this.muted ? this.radioVolume * 0.22 : 0,
        this.ctx.currentTime,
        0.08
      );
    }
    if (playing) {
      this.unlock();
      if (this.ctx && !this.radioGain) {
        this.radioGain = this.ctx.createGain();
        this.radioGain.gain.value = this.muted ? 0 : this.radioVolume * 0.22;
        this.radioGain.connect(this.masterGain!);
      }
      this.startRadioLoop();
    } else {
      this.stopRadioLoop();
    }
  }

  private startRadioLoop(): void {
    this.stopRadioLoop();
    const tempos = [420, 290, 560];
    const tickMs = tempos[this.radioStation] ?? 420;
    this.playRadioBeat();
    this.radioTimer = window.setInterval(() => {
      if (!this.radioPlaying || this.muted || !this.ctx || !this.radioGain) return;
      this.playRadioBeat();
    }, tickMs);
  }

  private stopRadioLoop(): void {
    if (this.radioTimer !== null) {
      window.clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
  }

  private playRadioBeat(): void {
    if (!this.ctx || !this.radioGain || this.muted) return;
    const t = this.ctx.currentTime;
    const s = this.radioStep % 8;
    this.radioStep++;

    if (this.radioStation === 0) {
      // UNDER FM 98.4 — urban hip-hop / bass pulse
      const bass = [73.42, 73.42, 87.31, 65.41, 73.42, 73.42, 98.0, 82.41][s];
      const lead = [293.66, 0, 349.23, 0, 329.63, 293.66, 0, 261.63][s];
      this.emitRadioNote(bass, 'triangle', 0.26, 0.34, t);
      if (lead > 0) this.emitRadioNote(lead, 'sine', 0.16, 0.16, t);
    } else if (this.radioStation === 1) {
      // Gece Synth — nocturnal synthwave arpeggio
      const arp = [110, 164.81, 220, 261.63, 196, 146.83, 220, 164.81][s];
      this.emitRadioNote(arp, 'sawtooth', 0.18, 0.14, t, 780);
      if (s % 4 === 0) this.emitRadioNote(55, 'triangle', 0.42, 0.32, t);
    } else {
      // Sahil Chill — soft warm electric chord notes
      const notes = [261.63, 329.63, 392.0, 493.88, 220.0, 261.63, 329.63, 392.0][s];
      this.emitRadioNote(notes, 'sine', 0.48, 0.18, t);
      if (s % 4 === 0) this.emitRadioNote(notes * 0.5, 'triangle', 0.65, 0.14, t);
    }
  }

  private emitRadioNote(
    freq: number,
    type: OscillatorType,
    dur: number,
    level: number,
    startTime: number,
    lpFreq?: number
  ): void {
    if (!this.ctx || !this.radioGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.001, startTime);
    g.gain.linearRampToValueAtTime(level, startTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    if (lpFreq) {
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = lpFreq;
      osc.connect(flt);
      flt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this.radioGain);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.03);
  }

  public dispose(): void {
    this.stopRadioLoop();
    this.silencePoliceSiren();
    if (this.ctx) {
      this.scoreOscs = [];
      this.radioGain = null;
      this.sirenOscA = null;
      this.sirenOscB = null;
      this.sirenFilter = null;
      this.sirenPanner = null;
      this.sirenGain = null;
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
