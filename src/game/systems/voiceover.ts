import { AcousticEnv, VoiceChannel, VoiceEmotion, VoiceRole, VoiceStateHud } from '../types';

/**
 * Multi-layered Turkish Dubbing & Spatial Voiceover System.
 * Primary engine: server-side neural Turkish TTS via POST /api/tts (Gemini 3.8 Flash-Lite TTS, tr-TR WAV).
 * Playback graph: Web Audio BufferSource -> Analyser (lip-sync level) -> Acoustic BiquadFilter
 *                 -> Distance/Volume GainNode -> StereoPannerNode (spatial L/R) -> Destination.
 * Secondary fallback: enhanced sentence-paced Turkish browser SpeechSynthesis.
 * Tertiary fallback: clean subtitle-timed silent mode (zero crashes, gameplay never blocks).
 */
export interface StoryBeat {
  title: string;
  speaker: string;
  role: VoiceRole;
  emotion: VoiceEmotion;
  text: string;
  durationMs: number;
}

export const OPENING_STORY_BEATS: StoryBeat[] = [
  {
    title: 'Bölüm 1 · Küllerden Doğan Şehir',
    speaker: 'Anlatıcı',
    role: 'narrator',
    emotion: 'calm',
    text: 'UNDERCITY. Liman ışıklarıyla gökdelen gölgeleri arasında, kuralların değil sokakların konuştuğu bir şehir.',
    durationMs: 8200,
  },
  {
    title: 'Bölüm 2 · Yeni Bir Başlangıç',
    speaker: 'Kerem',
    role: 'kerem',
    emotion: 'serious',
    text: 'Geçmişi geride bırakmaya hazırsan anahtarlar merkezde seni bekliyor. Gaza bas, görevleri al ve bu şehirde adını duyur.',
    durationMs: 8800,
  },
  {
    title: 'Bölüm 3 · Dikkatli Ol',
    speaker: 'Selin',
    role: 'selin',
    emotion: 'serious',
    text: 'Polis devriyeleri her köşe başında. Aracına iyi bak, kazalardan kaçın ve sıkışırsan güvenli evine çekil.',
    durationMs: 8200,
  },
];

interface VoiceProfile {
  geminiVoice: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  baseRate: number;
  basePitch: number;
  label: string;
}

const VOICE_PROFILES: Record<VoiceRole, VoiceProfile> = {
  narrator: { geminiVoice: 'Charon', baseRate: 0.92, basePitch: 0.86, label: 'Anlatıcı' },
  protagonist: { geminiVoice: 'Puck', baseRate: 1.0, basePitch: 0.96, label: 'Sen' },
  kerem: { geminiVoice: 'Fenrir', baseRate: 0.95, basePitch: 0.84, label: 'Kerem' },
  selin: { geminiVoice: 'Kore', baseRate: 1.02, basePitch: 1.06, label: 'Selin' },
  police: { geminiVoice: 'Fenrir', baseRate: 1.03, basePitch: 0.82, label: 'Polis' },
  shopkeeper: { geminiVoice: 'Charon', baseRate: 0.99, basePitch: 0.94, label: 'Esnaf' },
  mechanic: { geminiVoice: 'Fenrir', baseRate: 0.96, basePitch: 0.88, label: 'Tamirci' },
  informant: { geminiVoice: 'Puck', baseRate: 1.04, basePitch: 0.92, label: 'İstihbarat' },
  citizen_m: { geminiVoice: 'Puck', baseRate: 1.0, basePitch: 0.98, label: 'Vatandaş' },
  citizen_f: { geminiVoice: 'Zephyr', baseRate: 1.02, basePitch: 1.12, label: 'Vatandaş' },
};

const EMOTION_MODS: Record<VoiceEmotion, { rate: number; pitch: number }> = {
  neutral: { rate: 1.0, pitch: 1.0 },
  calm: { rate: 0.93, pitch: 0.96 },
  happy: { rate: 1.05, pitch: 1.06 },
  excited: { rate: 1.11, pitch: 1.1 },
  angry: { rate: 1.08, pitch: 0.91 },
  surprised: { rate: 1.09, pitch: 1.14 },
  fear: { rate: 1.12, pitch: 1.09 },
  sad: { rate: 0.88, pitch: 0.9 },
  serious: { rate: 0.95, pitch: 0.92 },
  sarcastic: { rate: 0.94, pitch: 1.02 },
};

const CHANNEL_PRIORITY: Record<VoiceChannel, number> = {
  story: 100,
  dialogue: 90,
  police: 70,
  mission: 65,
  ambient: 30,
  ui: 20,
};

export interface SpeakOptions {
  key?: string;
  cooldownMs?: number;
  role?: VoiceRole;
  speaker?: string;
  emotion?: VoiceEmotion;
  channel?: VoiceChannel;
  acoustic?: AcousticEnv;
  worldPos?: { x: number; z: number } | null;
  maxDistance?: number;
  interrupt?: boolean;
  rate?: number;
  pitch?: number;
  onStart?: (source: 'gemini' | 'browser' | 'text', estimatedMs: number) => void;
  onEnd?: (completed: boolean) => void;
}

interface CacheNode {
  buffer: AudioBuffer;
  bytes: number;
  lastUsed: number;
}

const MAX_CLIENT_CACHE_ENTRIES = 40;
const MAX_CLIENT_CACHE_BYTES = 18 * 1024 * 1024;
const TTS_FETCH_TIMEOUT_MS = 16_000;

export function normalizeTurkishSpeechText(input: string): string {
  return input
    .replace(/\bUNDERCITY\b/g, 'Under City')
    .replace(/\bGPS\b/g, 'ci pi es')
    .replace(/\bkm\/h\b/gi, 'kilometre')
    .replace(/\bTL\b/g, 'lira')
    .replace(/\$/g, ' dolar ')
    .replace(/·/g, ', ')
    .replace(/[—–]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function estimateTurkishDurationMs(text: string, rate = 1.0): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const punctuationPauses = (text.match(/[.!?…]/g) || []).length * 420 + (text.match(/[,;:]/g) || []).length * 200;
  const baseMs = Math.max(1500, (words / Math.max(0.65, rate)) * 470 + punctuationPauses + 550);
  return Math.min(45_000, Math.round(baseMs));
}

/** Splits longer narrations into natural Turkish sentences so browser TTS never hits Chromium's ~15s cutoff. */
function splitSpeechSentences(text: string): string[] {
  const normalized = normalizeTurkishSpeechText(text);
  const parts = normalized.match(/[^.!?…]+[.!?…]*|.+$/g);
  if (!parts) return normalized ? [normalized] : [];
  const merged: string[] = [];
  for (const raw of parts) {
    const chunk = raw.trim();
    if (!chunk) continue;
    if (merged.length > 0 && merged[merged.length - 1].length + chunk.length + 1 <= 115) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${chunk}`;
    } else {
      merged.push(chunk);
    }
  }
  return merged;
}

export class VoiceoverSystem {
  private muted = false;
  private enabled = true;
  private paused = false;
  private volume = 0.92;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private browserVoices: SpeechSynthesisVoice[] = [];
  private supportedBrowserTts = false;

  // Server TTS availability circuit-breaker (avoids spamming /api/tts when GEMINI_API_KEY is unset)
  private serverTtsState: 'unknown' | 'available' | 'unavailable' = 'unknown';
  private serverTtsRetryAt = 0;

  // Web Audio spatial playback
  private audioCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeGain: GainNode | null = null;
  private activeFilter: BiquadFilterNode | null = null;
  private activePanner: StereoPannerNode | null = null;
  private activeAnalyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;

  // Bounded client-side decoded audio cache
  private bufferCache = new Map<string, CacheNode>();
  private cacheBytes = 0;

  // Request & playback tracking
  private activeToken = 0;
  private activeAbort: AbortController | null = null;
  private activeOnEnd: ((completed: boolean) => void) | null = null;
  private lastSpokenAt = new Map<string, number>();
  private fallbackTimer: number | null = null;
  private speechStartedAt = 0;
  private speechDurationMs = 0;
  private activeWorldPos: { x: number; z: number } | null = null;
  private activeMaxDistance = 42;
  private activeAcoustic: AcousticEnv = 'street';
  private listenerX = 0;
  private listenerZ = 0;
  private listenerYaw = 0;

  private state: VoiceStateHud = {
    status: 'idle',
    speaker: '',
    role: 'narrator',
    emotion: 'neutral',
    text: '',
    progress: 0,
    level: 0,
    channel: 'ambient',
    source: 'text',
  };

  private onStateChange: ((state: VoiceStateHud) => void) | null = null;

  constructor() {
    this.supportedBrowserTts = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (this.supportedBrowserTts) {
      this.pickTurkishVoice();
      try {
        window.speechSynthesis.onvoiceschanged = () => this.pickTurkishVoice();
      } catch {
        // Ignore restricted browser environments
      }
    }
    this.probeServerTts();
  }

  private async probeServerTts(): Promise<void> {
    if (typeof fetch === 'undefined') return;
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch('/api/health', { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) {
        this.serverTtsState = 'unavailable';
        this.serverTtsRetryAt = Date.now() + 60_000;
        return;
      }
      const data = (await res.json()) as { ttsConfigured?: boolean };
      this.serverTtsState = data.ttsConfigured ? 'available' : 'unavailable';
      if (!data.ttsConfigured) {
        this.serverTtsRetryAt = Date.now() + 120_000;
      }
    } catch {
      this.serverTtsState = 'unavailable';
      this.serverTtsRetryAt = Date.now() + 30_000;
    }
  }

  public setStateListener(cb: ((state: VoiceStateHud) => void) | null): void {
    this.onStateChange = cb;
  }

  public getState(): VoiceStateHud {
    return { ...this.state };
  }

  public getLipLevel(): number {
    if (this.state.status !== 'speaking' || this.paused) return 0;
    if (this.activeAnalyser && this.analyserData && this.activeSource) {
      this.activeAnalyser.getByteTimeDomainData(this.analyserData);
      let sumSq = 0;
      for (let i = 0; i < this.analyserData.length; i++) {
        const v = (this.analyserData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.analyserData.length);
      return Math.min(1, rms * 5.2);
    }
    // Natural syllable cadence envelope for browser SpeechSynthesis / subtitle-timed speech
    const elapsed = (performance.now() - this.speechStartedAt) / 1000;
    const syl = 0.5 + 0.5 * Math.sin(elapsed * 13.5) * Math.sin(elapsed * 4.3 + 0.7);
    return Math.max(0.08, Math.min(0.95, syl));
  }

  public updateListener(x: number, z: number, yaw: number, dt: number): void {
    this.listenerX = x;
    this.listenerZ = z;
    this.listenerYaw = yaw;

    // Auto-cancel distant spatial ambient line if player walked out of range
    if (this.state.status !== 'idle' && this.activeWorldPos && this.state.channel === 'ambient') {
      const dist = Math.hypot(x - this.activeWorldPos.x, z - this.activeWorldPos.z);
      if (dist > this.activeMaxDistance * 1.25) {
        this.stop();
        return;
      }
    }

    // Live spatial gain/pan/filter update for active Web Audio voice clip
    if (this.activeSource && this.activeGain && this.activePanner && this.activeFilter) {
      const { gain, pan, cutoff } = this.computeSpatialParams();
      const now = this.audioCtx?.currentTime ?? 0;
      this.activeGain.gain.setTargetAtTime(gain, now, 0.04);
      this.activePanner.pan.setTargetAtTime(pan, now, 0.04);
      this.activeFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    }

    if (this.state.status === 'speaking' && !this.paused && this.speechDurationMs > 0 && dt >= 0) {
      const elapsed = Math.max(0, performance.now() - this.speechStartedAt);
      this.state.progress = Math.min(1, elapsed / this.speechDurationMs);
      this.state.level = this.getLipLevel();
    }
  }

  private computeSpatialParams(): { gain: number; pan: number; cutoff: number } {
    const baseGain = this.muted || !this.enabled || this.paused ? 0 : this.volume;
    let distAtt = 1.0;
    let pan = 0;
    let dist = 0;

    if (this.activeWorldPos) {
      const dx = this.activeWorldPos.x - this.listenerX;
      const dz = this.activeWorldPos.z - this.listenerZ;
      dist = Math.hypot(dx, dz);
      const maxD = Math.max(10, this.activeMaxDistance);
      if (dist > 3.5) {
        const t = Math.min(1, (dist - 3.5) / (maxD - 3.5));
        distAtt = Math.max(0.06, 1 - t * t * 0.92);
      }
      // Project world delta onto listener right vector
      const rightX = Math.cos(this.listenerYaw);
      const rightZ = -Math.sin(this.listenerYaw);
      const dot = dx * rightX + dz * rightZ;
      pan = Math.max(-0.85, Math.min(0.85, dot / Math.max(5, dist)));
    }

    let cutoff = 11500;
    if (this.activeAcoustic === 'indoor') cutoff = 7200;
    else if (this.activeAcoustic === 'vehicle') cutoff = 4200;
    else if (this.activeAcoustic === 'distant' || dist > 22) cutoff = 2600;
    else if (dist > 10) cutoff = 6400;

    return { gain: baseGain * distAtt, pan, cutoff };
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.audioCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended' && !this.paused) {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private pickTurkishVoice(): void {
    if (!this.supportedBrowserTts) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return;
      this.browserVoices = voices;
      // Prefer high-quality natural/neural/Google Turkish voices when available
      const trVoices = voices.filter((v) => /^tr([-_]|$)/i.test(v.lang));
      this.preferredVoice =
        trVoices.find((v) => /natural|neural|google|microsoft.*(emel|ahmet)|yelda/i.test(v.name)) ||
        trVoices.find((v) => /^tr[-_]?TR$/i.test(v.lang)) ||
        trVoices[0] ||
        null;
    } catch {
      this.preferredVoice = null;
      this.browserVoices = [];
    }
  }

  private pickVoiceForRole(role: VoiceRole): SpeechSynthesisVoice | null {
    const trVoices = this.browserVoices.filter((v) => /^tr([-_]|$)/i.test(v.lang));
    if (trVoices.length <= 1) return this.preferredVoice;
    const wantFemale = role === 'selin' || role === 'citizen_f';
    const match = trVoices.find((v) =>
      wantFemale ? /emel|yelda|female|kadın|filiz|eda/i.test(v.name) : /ahmet|tolga|male|erkek|cem/i.test(v.name)
    );
    return match || this.preferredVoice;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.state.status !== 'idle') {
      this.stop();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.92));
    if (this.activeGain && this.audioCtx) {
      const { gain } = this.computeSpatialParams();
      this.activeGain.gain.setTargetAtTime(gain, this.audioCtx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    try {
      if (this.audioCtx) {
        if (paused && this.audioCtx.state === 'running') {
          this.audioCtx.suspend().catch(() => {});
        } else if (!paused && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      }
      if (this.supportedBrowserTts) {
        if (paused) window.speechSynthesis.pause();
        else window.speechSynthesis.resume();
      }
    } catch {
      // Ignore
    }
  }

  public isSupported(): boolean {
    return this.serverTtsState === 'available' || this.supportedBrowserTts;
  }

  private emitState(): void {
    if (this.onStateChange) this.onStateChange({ ...this.state });
  }

  private cacheGet(key: string): AudioBuffer | null {
    const node = this.bufferCache.get(key);
    if (!node) return null;
    node.lastUsed = Date.now();
    return node.buffer;
  }

  private cacheSet(key: string, buffer: AudioBuffer): void {
    const bytes = buffer.length * buffer.numberOfChannels * 4;
    if (bytes > MAX_CLIENT_CACHE_BYTES * 0.25) return;
    while (
      (this.bufferCache.size >= MAX_CLIENT_CACHE_ENTRIES || this.cacheBytes + bytes > MAX_CLIENT_CACHE_BYTES) &&
      this.bufferCache.size > 0
    ) {
      let oldestKey: string | null = null;
      let oldestAt = Infinity;
      for (const [k, v] of this.bufferCache.entries()) {
        if (v.lastUsed < oldestAt) {
          oldestAt = v.lastUsed;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const old = this.bufferCache.get(oldestKey);
      if (old) this.cacheBytes = Math.max(0, this.cacheBytes - old.bytes);
      this.bufferCache.delete(oldestKey);
    }
    this.bufferCache.set(key, { buffer, bytes, lastUsed: Date.now() });
    this.cacheBytes += bytes;
  }

  /**
   * Main speech entrypoint. Safely manages channel priority, deduplication,
   * server neural TTS fetch with timeout/abort, and automatic fallbacks.
   */
  public speak(text: string, options?: SpeakOptions): boolean {
    const clean = text.trim();
    if (!clean) return false;

    const channel: VoiceChannel = options?.channel ?? 'ambient';
    const role: VoiceRole = options?.role ?? 'citizen_m';
    const emotion: VoiceEmotion = options?.emotion ?? 'neutral';
    const speaker = options?.speaker || VOICE_PROFILES[role].label;

    // Channel priority guard: never let ambient lines cut off dialogue/story
    if (this.state.status !== 'idle') {
      const currentPrio = CHANNEL_PRIORITY[this.state.channel];
      const nextPrio = CHANNEL_PRIORITY[channel];
      if (options?.interrupt === false) return false;
      if (nextPrio < currentPrio) return false;
    }

    // Deduplication / cooldown guard
    const key = options?.key;
    const cooldownMs = options?.cooldownMs ?? 0;
    const now = Date.now();
    if (key && cooldownMs > 0) {
      const prev = this.lastSpokenAt.get(key);
      if (prev !== undefined && now - prev < cooldownMs) return false;
    }
    if (key) {
      if (this.lastSpokenAt.size > 200) this.lastSpokenAt.clear();
      this.lastSpokenAt.set(key, now);
    }

    // Cancel previous speech & in-flight fetch cleanly
    this.stop(false);
    const token = ++this.activeToken;
    this.activeOnEnd = options?.onEnd ?? null;
    this.activeWorldPos = options?.worldPos ?? null;
    this.activeMaxDistance = options?.maxDistance ?? 42;
    this.activeAcoustic = options?.acoustic ?? 'street';

    const profile = VOICE_PROFILES[role];
    const emoMod = EMOTION_MODS[emotion];
    const finalRate = options?.rate ?? profile.baseRate * emoMod.rate;
    const finalPitch = options?.pitch ?? profile.basePitch * emoMod.pitch;
    const estimatedMs = estimateTurkishDurationMs(clean, finalRate);

    // If voice dubbing is muted/disabled, run clean subtitle-timed text mode (still syncs UI/dialogue!)
    if (this.muted || !this.enabled || this.volume <= 0.01) {
      this.startTimedTextOnly(token, speaker, role, emotion, clean, channel, estimatedMs, options?.onStart);
      return true;
    }

    // Try server neural Turkish TTS when available or retry window passed
    const shouldTryServer =
      this.serverTtsState === 'available' ||
      (this.serverTtsState === 'unknown') ||
      (this.serverTtsState === 'unavailable' && now >= this.serverTtsRetryAt);

    if (shouldTryServer && typeof fetch !== 'undefined') {
      const cacheKey = `${profile.geminiVoice}|${role}|${emotion}|${clean}`;
      const cached = this.cacheGet(cacheKey);
      if (cached) {
        this.playBuffer(token, cached, speaker, role, emotion, clean, channel, options?.onStart);
        return true;
      }

      this.state = {
        status: 'loading',
        speaker,
        role,
        emotion,
        text: clean,
        progress: 0,
        level: 0,
        channel,
        source: 'gemini',
      };
      this.emitState();

      this.fetchAndPlayServerTts(
        token,
        cacheKey,
        clean,
        profile.geminiVoice,
        role,
        emotion,
        speaker,
        channel,
        finalRate,
        finalPitch,
        estimatedMs,
        options?.onStart
      );
      return true;
    }

    // Fallback to enhanced browser Turkish SpeechSynthesis
    this.playBrowserFallback(token, speaker, role, emotion, clean, channel, finalRate, finalPitch, estimatedMs, options?.onStart);
    return true;
  }

  private async fetchAndPlayServerTts(
    token: number,
    cacheKey: string,
    text: string,
    voice: VoiceProfile['geminiVoice'],
    role: VoiceRole,
    emotion: VoiceEmotion,
    speaker: string,
    channel: VoiceChannel,
    rate: number,
    pitch: number,
    estimatedMs: number,
    onStart?: SpeakOptions['onStart']
  ): Promise<void> {
    const controller = new AbortController();
    this.activeAbort = controller;
    const timeout = window.setTimeout(() => controller.abort(), TTS_FETCH_TIMEOUT_MS);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: normalizeTurkishSpeechText(text), voice, role, emotion }),
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (token !== this.activeToken) return;

      if (!res.ok) {
        if (res.status === 503) {
          this.serverTtsState = 'unavailable';
          this.serverTtsRetryAt = Date.now() + 120_000;
        }
        this.playBrowserFallback(token, speaker, role, emotion, text, channel, rate, pitch, estimatedMs, onStart);
        return;
      }

      this.serverTtsState = 'available';
      const arrayBuf = await res.arrayBuffer();
      if (token !== this.activeToken) return;

      const ctx = this.ensureAudioContext();
      if (!ctx) {
        this.playBrowserFallback(token, speaker, role, emotion, text, channel, rate, pitch, estimatedMs, onStart);
        return;
      }

      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (token !== this.activeToken) return;

      this.cacheSet(cacheKey, audioBuffer);
      this.playBuffer(token, audioBuffer, speaker, role, emotion, text, channel, onStart);
    } catch {
      window.clearTimeout(timeout);
      if (token !== this.activeToken) return;
      this.playBrowserFallback(token, speaker, role, emotion, text, channel, rate, pitch, estimatedMs, onStart);
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  private playBuffer(
    token: number,
    buffer: AudioBuffer,
    speaker: string,
    role: VoiceRole,
    emotion: VoiceEmotion,
    text: string,
    channel: VoiceChannel,
    onStart?: SpeakOptions['onStart']
  ): void {
    const ctx = this.ensureAudioContext();
    if (!ctx || token !== this.activeToken) {
      this.startTimedTextOnly(token, speaker, role, emotion, text, channel, buffer.duration * 1000, onStart);
      return;
    }

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.7;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      this.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner();

      const spatial = this.computeSpatialParams();
      filter.frequency.value = spatial.cutoff;
      gain.gain.value = spatial.gain;
      panner.pan.value = spatial.pan;

      source.connect(filter);
      filter.connect(analyser);
      analyser.connect(gain);
      gain.connect(panner);
      panner.connect(ctx.destination);

      this.activeSource = source;
      this.activeFilter = filter;
      this.activeAnalyser = analyser;
      this.activeGain = gain;
      this.activePanner = panner;

      const durationMs = Math.max(400, Math.round(buffer.duration * 1000));
      this.speechStartedAt = performance.now();
      this.speechDurationMs = durationMs;

      this.state = {
        status: 'speaking',
        speaker,
        role,
        emotion,
        text,
        progress: 0,
        level: 0.2,
        channel,
        source: 'gemini',
      };
      this.emitState();
      onStart?.('gemini', durationMs);

      source.onended = () => {
        if (token !== this.activeToken) return;
        this.finishActive(true);
      };
      source.start(0);

      // Safety completion timer in case AudioContext suspends silently on mobile; never cuts off while paused or playing
      const scheduleSafety = (delayMs: number) => {
        this.fallbackTimer = window.setTimeout(() => {
          if (token !== this.activeToken) return;
          if (this.paused || ctx.state === 'suspended') {
            scheduleSafety(2000);
            return;
          }
          this.finishActive(true);
        }, delayMs);
      };
      scheduleSafety(Math.max(3000, durationMs + 5000));
    } catch {
      this.startTimedTextOnly(token, speaker, role, emotion, text, channel, buffer.duration * 1000, onStart);
    }
  }

  private playBrowserFallback(
    token: number,
    speaker: string,
    role: VoiceRole,
    emotion: VoiceEmotion,
    text: string,
    channel: VoiceChannel,
    rate: number,
    pitch: number,
    estimatedMs: number,
    onStart?: SpeakOptions['onStart']
  ): void {
    if (!this.supportedBrowserTts || !this.enabled || this.muted) {
      this.startTimedTextOnly(token, speaker, role, emotion, text, channel, estimatedMs, onStart);
      return;
    }

    try {
      const sentences = splitSpeechSentences(text);
      if (sentences.length === 0) {
        this.startTimedTextOnly(token, speaker, role, emotion, text, channel, estimatedMs, onStart);
        return;
      }

      const voice = this.pickVoiceForRole(role);
      const safeRate = Math.max(0.75, Math.min(1.28, rate));
      const safePitch = Math.max(0.7, Math.min(1.32, pitch));
      const { gain } = this.computeSpatialParams();
      const safeGain = Math.max(0, Math.min(1, gain));

      this.speechStartedAt = performance.now();
      this.speechDurationMs = estimatedMs;

      this.state = {
        status: 'speaking',
        speaker,
        role,
        emotion,
        text,
        progress: 0,
        level: 0.25,
        channel,
        source: 'browser',
      };
      this.emitState();
      onStart?.('browser', estimatedMs);

      let settled = false;
      let idx = 0;
      const done = (ok: boolean) => {
        if (settled || token !== this.activeToken) return;
        settled = true;
        this.finishActive(ok);
      };

      const scheduleChunkWatchdog = (chunkEstMs: number, expectedIdx: number) => {
        if (this.fallbackTimer !== null) window.clearTimeout(this.fallbackTimer);
        const check = () => {
          if (settled || token !== this.activeToken || idx !== expectedIdx) return;
          if (this.paused || window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            this.fallbackTimer = window.setTimeout(check, 1500);
            return;
          }
          playNext();
        };
        this.fallbackTimer = window.setTimeout(check, Math.max(4000, chunkEstMs + 4500));
      };

      const playNext = () => {
        if (settled || token !== this.activeToken) return;
        if (idx >= sentences.length) {
          done(true);
          return;
        }
        const currentIdx = idx++;
        const chunk = sentences[currentIdx];
        const chunkEstMs = estimateTurkishDurationMs(chunk, safeRate);
        const utter = new SpeechSynthesisUtterance(chunk);
        utter.lang = voice?.lang || 'tr-TR';
        if (voice) utter.voice = voice;
        utter.rate = safeRate;
        utter.pitch = safePitch;
        utter.volume = safeGain;
        utter.onend = () => {
          if (settled || token !== this.activeToken) return;
          if (idx >= sentences.length) {
            done(true);
          } else {
            this.fallbackTimer = window.setTimeout(playNext, 160);
          }
        };
        utter.onerror = () => {
          if (settled || token !== this.activeToken) return;
          if (idx >= sentences.length) done(true);
          else playNext();
        };
        window.speechSynthesis.speak(utter);
        scheduleChunkWatchdog(chunkEstMs, idx);
      };

      window.speechSynthesis.cancel();
      playNext();
    } catch {
      this.startTimedTextOnly(token, speaker, role, emotion, text, channel, estimatedMs, onStart);
    }
  }

  private startTimedTextOnly(
    token: number,
    speaker: string,
    role: VoiceRole,
    emotion: VoiceEmotion,
    text: string,
    channel: VoiceChannel,
    durationMs: number,
    onStart?: SpeakOptions['onStart']
  ): void {
    const safeMs = Math.max(1500, Math.min(45_000, Math.round(durationMs)));
    this.speechStartedAt = performance.now();
    this.speechDurationMs = safeMs;
    this.state = {
      status: 'speaking',
      speaker,
      role,
      emotion,
      text,
      progress: 0,
      level: 0,
      channel,
      source: 'text',
    };
    this.emitState();
    onStart?.('text', safeMs);
    this.fallbackTimer = window.setTimeout(() => {
      if (token === this.activeToken) this.finishActive(true);
    }, safeMs);
  }

  private finishActive(completed: boolean): void {
    const cb = this.activeOnEnd;
    this.activeOnEnd = null;
    this.clearNodes();
    this.state = {
      status: 'idle',
      speaker: '',
      role: 'narrator',
      emotion: 'neutral',
      text: '',
      progress: 0,
      level: 0,
      channel: 'ambient',
      source: 'text',
    };
    this.activeWorldPos = null;
    this.emitState();
    cb?.(completed);
  }

  private clearNodes(): void {
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.activeSource = null;
    }
    this.activeFilter?.disconnect();
    this.activeAnalyser?.disconnect();
    this.activeGain?.disconnect();
    this.activePanner?.disconnect();
    this.activeFilter = null;
    this.activeAnalyser = null;
    this.activeGain = null;
    this.activePanner = null;
    if (this.supportedBrowserTts) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  public stop(notifyCallback = true): void {
    this.activeToken++;
    const cb = this.activeOnEnd;
    this.activeOnEnd = null;
    this.clearNodes();
    const wasActive = this.state.status !== 'idle';
    this.state = {
      status: 'idle',
      speaker: '',
      role: 'narrator',
      emotion: 'neutral',
      text: '',
      progress: 0,
      level: 0,
      channel: 'ambient',
      source: 'text',
    };
    this.activeWorldPos = null;
    if (wasActive) this.emitState();
    if (notifyCallback && cb) cb(false);
  }

  public dispose(): void {
    this.stop(false);
    this.bufferCache.clear();
    this.cacheBytes = 0;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.supportedBrowserTts) {
      try {
        window.speechSynthesis.onvoiceschanged = null;
      } catch {
        // Ignore
      }
    }
  }
}
