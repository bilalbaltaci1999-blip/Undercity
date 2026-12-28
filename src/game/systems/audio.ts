import { VehicleKind, WeatherMode } from '../types';

/**
 * Lightweight zero-dependency Web Audio synthesizer for UNDERCITY.
 * Produces city ambience, pitch-reactive car/moto engines, rain hiss, footsteps, and horn.
 * Unlocks safely on first user gesture and avoids stacking duplicate voices.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private cityGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;
  private lastStepAt = 0;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      // Engine continuous dual oscillator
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

      // Shared white noise buffer for city hum & rain
      const bufferSize = this.ctx.sampleRate * 2;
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
      cityFilter.frequency.value = 160;
      this.cityGain = this.ctx.createGain();
      this.cityGain.gain.value = 0.05;
      citySrc.connect(cityFilter);
      cityFilter.connect(this.cityGain);
      this.cityGain.connect(this.masterGain);
      citySrc.start();

      this.unlocked = true;
    } catch {
      // Fail gracefully if audio API blocked
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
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

    this.rainGain.gain.setTargetAtTime(weather === 'rain' ? 0.14 : 0, now, 0.3);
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
    g.gain.setValueAtTime(0.055, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.075);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.08);
  }

  public playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    g.connect(this.masterGain);

    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(g);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  }

  public playCollision(intensity = 0.7): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const amp = Math.min(0.28, Math.max(0.05, intensity * 0.22));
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

  public playLapChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + i * 0.065;
      g.gain.setValueAtTime(0.09, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
