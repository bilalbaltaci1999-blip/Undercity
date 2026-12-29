/**
 * Offline Turkish Voiceover & Dubbing System powered by browser SpeechSynthesis (tr-TR).
 * - Zero internet / API key / server required.
 * - Gracefully no-ops if SpeechSynthesis is unavailable or muted.
 * - Deduplicates rapid repeated lines via cooldown keys.
 */
export interface StoryBeat {
  title: string;
  speaker: string;
  text: string;
  durationMs: number;
}

export const OPENING_STORY_BEATS: StoryBeat[] = [
  {
    title: 'Bölüm 1 · Küllerden Doğan Şehir',
    speaker: 'Anlatıcı',
    text: 'UNDERCITY. Liman ışıklarıyla gökdelen gölgeleri arasında, kuralların değil sokakların konuştuğu bir şehir.',
    durationMs: 6200,
  },
  {
    title: 'Bölüm 2 · Yeni Bir Başlangıç',
    speaker: 'Kerem',
    text: 'Geçmişi geride bırakmaya hazırsan anahtarlar merkezde seni bekliyor. Gaza bas, görevleri al ve bu şehirde adını duyur.',
    durationMs: 6600,
  },
  {
    title: 'Bölüm 3 · Dikkatli Ol',
    speaker: 'Selin',
    text: 'Polis devriyeleri her köşe başında. Aracına iyi bak, kazalardan kaçın ve sıkışırsan güvenli evine çekil.',
    durationMs: 6000,
  },
];

export class VoiceoverSystem {
  private muted = false;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private lastSpokenAt = new Map<string, number>();
  private volume = 0.9;
  private supported = false;

  constructor() {
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (this.supported) {
      this.pickTurkishVoice();
      try {
        window.speechSynthesis.onvoiceschanged = () => this.pickTurkishVoice();
      } catch {
        // Ignore restricted browser environments
      }
    }
  }

  private pickTurkishVoice(): void {
    if (!this.supported) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return;
      this.preferredVoice =
        voices.find((v) => /^tr[-_]?TR$/i.test(v.lang)) ||
        voices.find((v) => /^tr/i.test(v.lang)) ||
        null;
    } catch {
      this.preferredVoice = null;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.9));
  }

  public isSupported(): boolean {
    return this.supported;
  }

  public speak(
    text: string,
    options?: { key?: string; cooldownMs?: number; rate?: number; pitch?: number; interrupt?: boolean }
  ): boolean {
    if (!this.supported || this.muted || !text.trim()) return false;
    const key = options?.key;
    const cooldownMs = options?.cooldownMs ?? 0;
    const now = Date.now();
    if (key && cooldownMs > 0) {
      const prev = this.lastSpokenAt.get(key);
      if (prev !== undefined && now - prev < cooldownMs) return false;
    }
    if (key) this.lastSpokenAt.set(key, now);

    try {
      if (options?.interrupt !== false) {
        window.speechSynthesis.cancel();
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = this.preferredVoice?.lang || 'tr-TR';
      if (this.preferredVoice) {
        utter.voice = this.preferredVoice;
      }
      utter.rate = options?.rate ?? 0.98;
      utter.pitch = options?.pitch ?? 0.95;
      utter.volume = this.volume;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  public stop(): void {
    if (!this.supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }

  public dispose(): void {
    this.stop();
    if (this.supported) {
      try {
        window.speechSynthesis.onvoiceschanged = null;
      } catch {
        // Ignore
      }
    }
  }
}
