export type RingtoneStyle = 'klasik' | 'modern' | 'sessiz';
export type WallpaperId = 'obsidian' | 'crimson' | 'coast' | 'midnight' | 'asphalt';

export interface PhoneNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

export interface PhoneMessage {
  id: string;
  contactId: string;
  sender: 'npc' | 'player' | 'system';
  text: string;
  timestamp: number;
  read: boolean;
}

export interface PhoneCallRecord {
  id: string;
  contactId: string;
  contactName: string;
  direction: 'outgoing' | 'incoming';
  durationSec: number;
  timestamp: number;
}

export interface PhonePhoto {
  id: string;
  dataUrl: string;
  caption: string;
  districtName: string;
  timeOfDayLabel: string;
  createdAt: number;
}

export interface SocialPost {
  id: string;
  author: string;
  handle: string;
  district: string;
  text: string;
  timestamp: number;
  likes: number;
  likedByMe: boolean;
  isUser?: boolean;
}

export interface PhoneSettings {
  wallpaper: WallpaperId;
  brightness: number; // 0.45..1.0
  ringtoneStyle: RingtoneStyle;
  notificationsEnabled: boolean;
  radioStation: number; // 0..2
  radioVolume: number; // 0..1
}

export interface PhonePersistData {
  version: 1;
  settings: PhoneSettings;
  notes: PhoneNote[];
  messages: PhoneMessage[];
  callLog: PhoneCallRecord[];
  gallery: PhonePhoto[];
  socialPosts: SocialPost[];
}

const STORAGE_KEY = 'undercity_phone_v1';
const MAX_GALLERY = 12;
const MAX_MESSAGES = 120;
const MAX_CALLS = 30;
const MAX_POSTS = 35;

export const DEFAULT_PHONE_SETTINGS: PhoneSettings = {
  wallpaper: 'obsidian',
  brightness: 1.0,
  ringtoneStyle: 'modern',
  notificationsEnabled: true,
  radioStation: 0,
  radioVolume: 0.45,
};

const WALLPAPERS: WallpaperId[] = ['obsidian', 'crimson', 'coast', 'midnight', 'asphalt'];
const RINGTONES: RingtoneStyle[] = ['klasik', 'modern', 'sessiz'];

function clampSetting(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function sanitizePhoneSettings(value: unknown): PhoneSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<PhoneSettings>
    : {};
  return {
    wallpaper: WALLPAPERS.includes(raw.wallpaper as WallpaperId)
      ? raw.wallpaper as WallpaperId
      : DEFAULT_PHONE_SETTINGS.wallpaper,
    brightness: clampSetting(raw.brightness, 0.45, 1, DEFAULT_PHONE_SETTINGS.brightness),
    ringtoneStyle: RINGTONES.includes(raw.ringtoneStyle as RingtoneStyle)
      ? raw.ringtoneStyle as RingtoneStyle
      : DEFAULT_PHONE_SETTINGS.ringtoneStyle,
    notificationsEnabled: typeof raw.notificationsEnabled === 'boolean'
      ? raw.notificationsEnabled
      : DEFAULT_PHONE_SETTINGS.notificationsEnabled,
    radioStation: Math.round(clampSetting(raw.radioStation, 0, 2, DEFAULT_PHONE_SETTINGS.radioStation)),
    radioVolume: clampSetting(raw.radioVolume, 0, 1, DEFAULT_PHONE_SETTINGS.radioVolume),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createSeedMessages(): PhoneMessage[] {
  const now = Date.now();
  return [
    {
      id: 'msg-seed-1',
      contactId: 'contact-kerem',
      sender: 'npc',
      text: 'Hoş geldin. Şehir Merkezi civarında birkaç hızlı teslimat var, işlere göz atabilirsin.',
      timestamp: now - 1000 * 60 * 18,
      read: false,
    },
    {
      id: 'msg-seed-2',
      contactId: 'contact-mert',
      sender: 'npc',
      text: 'Garaj tarafında tuning ayarları hazır. Uğramadan önce GPS ile rota çiz.',
      timestamp: now - 1000 * 60 * 44,
      read: true,
    },
    {
      id: 'msg-seed-3',
      contactId: 'contact-ayse',
      sender: 'npc',
      text: 'Güvenli ev fiyatları güncellendi. Metropol Emlak sayfasından kontrol et.',
      timestamp: now - 1000 * 60 * 95,
      read: true,
    },
  ];
}

function createSeedPosts(): SocialPost[] {
  const now = Date.now();
  return [
    {
      id: 'post-seed-1',
      author: 'Deniz K.',
      handle: '@deniz_sahil',
      district: 'Güney Plajı',
      text: 'Akşamüstü sahil yolunda trafik açıldı, gün batımı harika görünüyor.',
      timestamp: now - 1000 * 60 * 24,
      likes: 18,
      likedByMe: false,
    },
    {
      id: 'post-seed-2',
      author: 'Kerem Garaj',
      handle: '@kerem_tuning',
      district: 'Modifiye Bölgesi',
      text: 'Yeni jant setleri ve süspansiyon kitleri geldi. Gece buluşması yarış pistinde.',
      timestamp: now - 1000 * 60 * 68,
      likes: 42,
      likedByMe: false,
    },
    {
      id: 'post-seed-3',
      author: 'Şehir Radyosu',
      handle: '@underfm984',
      district: 'Şehir Merkezi',
      text: 'UNDER FM 98.4 yayında. Şehir genelinde sakin sürüş, ana kavşaklarda yoğunluk var.',
      timestamp: now - 1000 * 60 * 140,
      likes: 64,
      likedByMe: false,
    },
  ];
}

export function createDefaultPhoneData(): PhonePersistData {
  return {
    version: 1,
    settings: { ...DEFAULT_PHONE_SETTINGS },
    notes: [
      {
        id: 'note-welcome',
        title: 'Şehir Notları',
        body: 'P tuşu telefonu açar, ESC önce açık uygulamadan çıkar. Kamera ile çektiğin kareler Galeriye kaydedilir.',
        updatedAt: Date.now() - 1000 * 60 * 30,
      },
    ],
    messages: createSeedMessages(),
    callLog: [],
    gallery: [],
    socialPosts: createSeedPosts(),
  };
}

export function loadPhoneData(): PhonePersistData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultPhoneData();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) return createDefaultPhoneData();
    return {
      version: 1,
      settings: sanitizePhoneSettings(parsed.settings),
      notes: Array.isArray(parsed.notes) ? parsed.notes.filter(isRecord).slice(0, 50) as unknown as PhoneNote[] : [],
      messages: Array.isArray(parsed.messages)
        ? parsed.messages.filter(isRecord).slice(-MAX_MESSAGES) as unknown as PhoneMessage[]
        : createSeedMessages(),
      callLog: Array.isArray(parsed.callLog) ? parsed.callLog.filter(isRecord).slice(0, MAX_CALLS) as unknown as PhoneCallRecord[] : [],
      gallery: Array.isArray(parsed.gallery) ? parsed.gallery.filter(isRecord).slice(0, MAX_GALLERY) as unknown as PhonePhoto[] : [],
      socialPosts: Array.isArray(parsed.socialPosts)
        ? parsed.socialPosts.filter(isRecord).slice(0, MAX_POSTS) as unknown as SocialPost[]
        : createSeedPosts(),
    };
  } catch {
    return createDefaultPhoneData();
  }
}

export function savePhoneData(data: PhonePersistData): { ok: boolean; trimmed?: boolean } {
  let safeData: PhonePersistData | null = null;
  try {
    if (!data || data.version !== 1 || !data.settings) return { ok: false };
    safeData = {
      version: 1,
      settings: sanitizePhoneSettings(data.settings),
      notes: Array.isArray(data.notes) ? data.notes.filter(isRecord).slice(0, 50) as unknown as PhoneNote[] : [],
      messages: Array.isArray(data.messages) ? data.messages.filter(isRecord).slice(-MAX_MESSAGES) as unknown as PhoneMessage[] : [],
      callLog: Array.isArray(data.callLog) ? data.callLog.filter(isRecord).slice(0, MAX_CALLS) as unknown as PhoneCallRecord[] : [],
      gallery: Array.isArray(data.gallery) ? data.gallery.filter(isRecord).slice(0, MAX_GALLERY) as unknown as PhonePhoto[] : [],
      socialPosts: Array.isArray(data.socialPosts) ? data.socialPosts.filter(isRecord).slice(0, MAX_POSTS) as unknown as SocialPost[] : [],
    };
    if (!safeData) return { ok: false };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safeData));
    return { ok: true };
  } catch {
    // Gracefully drop oldest gallery photos if storage quota is tight
    if (!safeData) return { ok: false };
    let workingGallery = [...safeData.gallery];
    while (workingGallery.length > 0) {
      workingGallery = workingGallery.slice(0, -1);
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...safeData, gallery: workingGallery })
        );
        return { ok: true, trimmed: true };
      } catch {
        // continue trimming
      }
    }
    return { ok: false };
  }
}
