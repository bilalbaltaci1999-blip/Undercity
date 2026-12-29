import { WallpaperId } from '../../game/systems/phoneStorage';
import { WeatherMode } from '../../game/types';

export type PhoneAppId =
  | 'home'
  | 'contacts'
  | 'messages'
  | 'calls'
  | 'map'
  | 'gps'
  | 'internet'
  | 'bank'
  | 'vehicles'
  | 'gallery'
  | 'camera'
  | 'settings'
  | 'jobs'
  | 'social'
  | 'music'
  | 'weather'
  | 'notes';

export const APP_TITLES: Record<PhoneAppId, string> = {
  home: 'UC-OS',
  contacts: 'Kişiler',
  messages: 'Mesajlar',
  calls: 'Aramalar',
  map: 'Harita',
  gps: 'GPS',
  internet: 'İnternet',
  bank: 'Banka',
  vehicles: 'Araçlar',
  gallery: 'Galeri',
  camera: 'Kamera',
  settings: 'Ayarlar',
  jobs: 'İşler',
  social: 'Sokak',
  music: 'Müzik',
  weather: 'Hava',
  notes: 'Notlar',
};

export interface WallpaperTheme {
  id: WallpaperId;
  label: string;
  background: string;
}

export const WALLPAPERS: WallpaperTheme[] = [
  {
    id: 'obsidian',
    label: 'Obsidyen',
    background:
      'radial-gradient(circle at 22% 18%, rgba(229,57,69,0.28), transparent 48%), radial-gradient(circle at 80% 78%, rgba(56,189,248,0.16), transparent 52%), linear-gradient(165deg, #0b0d13 0%, #141923 55%, #090b10 100%)',
  },
  {
    id: 'crimson',
    label: 'Kızıl Gece',
    background:
      'radial-gradient(circle at 75% 22%, rgba(229,57,69,0.42), transparent 50%), radial-gradient(circle at 20% 85%, rgba(127,29,29,0.38), transparent 55%), linear-gradient(160deg, #160a0d 0%, #1d1016 55%, #0b080b 100%)',
  },
  {
    id: 'coast',
    label: 'Sahil',
    background:
      'radial-gradient(circle at 28% 20%, rgba(56,189,248,0.32), transparent 50%), radial-gradient(circle at 75% 80%, rgba(16,185,129,0.22), transparent 55%), linear-gradient(165deg, #09131c 0%, #0f1f2b 58%, #071017 100%)',
  },
  {
    id: 'midnight',
    label: 'Geceyarısı',
    background:
      'radial-gradient(circle at 60% 18%, rgba(99,102,241,0.30), transparent 52%), radial-gradient(circle at 20% 80%, rgba(15,23,42,0.5), transparent 55%), linear-gradient(165deg, #0b0d18 0%, #13182d 55%, #080a12 100%)',
  },
  {
    id: 'asphalt',
    label: 'Asfalt',
    background:
      'radial-gradient(circle at 50% 0%, rgba(245,158,11,0.18), transparent 46%), linear-gradient(170deg, #14171c 0%, #1c2026 52%, #0e1014 100%)',
  },
];

export interface RadioStationDef {
  id: number;
  name: string;
  freq: string;
  genre: string;
  accent: string;
}

export const RADIO_STATIONS: RadioStationDef[] = [
  {
    id: 0,
    name: 'UNDER FM',
    freq: '98.4',
    genre: 'Şehir · Bas & Ritm',
    accent: '#e53945',
  },
  {
    id: 1,
    name: 'Gece Synth',
    freq: '101.2',
    genre: 'Synthwave · Gece Sürüşü',
    accent: '#38bdf8',
  },
  {
    id: 2,
    name: 'Sahil Chill',
    freq: '94.6',
    genre: 'Lo-Fi · Akustik Pad',
    accent: '#10b981',
  },
];

export const WEATHER_META: Record<WeatherMode, { label: string; desc: string; tempC: number }> = {
  clear: { label: 'Açık', desc: 'Görüş mesafesi yüksek, sürüş için ideal.', tempC: 24 },
  cloudy: { label: 'Bulutlu', desc: 'Parçalı bulutlu gökyüzü, ılıman hava.', tempC: 19 },
  rain: { label: 'Yağmurlu', desc: 'Islak asfalt; fren mesafesini uzun tut.', tempC: 15 },
  fog: { label: 'Sisli', desc: 'Yoğun sis etkili, far ve GPS kullan.', tempC: 13 },
  storm: { label: 'Fırtınalı', desc: 'Şiddetli rüzgâr ve sağanak bekleniyor.', tempC: 11 },
};

export function formatClock(h: number): string {
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.floor((norm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatTimeAgo(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return 'Az önce';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} dk`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} sa`;
  return `${Math.floor(hr / 24)} g`;
}

export function formatMoney(amount: number): string {
  return `$${amount.toLocaleString('tr-TR')}`;
}

export function formatDist(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
