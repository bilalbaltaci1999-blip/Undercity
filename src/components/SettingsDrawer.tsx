import { useEffect, useState } from 'react';
import { X, Volume2, VolumeX, RefreshCw } from 'lucide-react';
import { checkForPWAUpdate } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';
import {
  GRAPHICS_PROFILES,
  GraphicsQuality,
  HudSnapshot,
  TimePreset,
  WeatherMode,
} from '../game/types';
import type { GraphicsSettings } from '../game/rendering/graphicsSettings';

interface SettingsDrawerProps {
  hud: HudSnapshot;
  showTouchControls: boolean;
  onToggleTouchControls: () => void;
  onClose: () => void;
  onSetQuality: (q: GraphicsQuality) => void;
  onSetGraphics: (patch: Partial<GraphicsSettings>) => void;
  onSetWeather: (w: WeatherMode) => void;
  onSetTimePreset: (t: TimePreset) => void;
  onSetTimeOfDay: (h: number) => void;
  onSetAutoTime: (enabled: boolean) => void;
  onToggleMute: () => void;
  onSetVolumes: (master: number, sfx: number, ambience: number) => void;
  onSetVoiceEnabled: (enabled: boolean) => void;
  onSetSubtitlesEnabled: (enabled: boolean) => void;
  onSetVoiceVolume: (volume: number) => void;
  onManualSave: () => void;
  onTrimCache: () => void;
  onSetSkipIntroAuto: (skip: boolean) => void;
  onReplayIntro: () => void;
  onExitToMenu: () => void;
}

export function SettingsDrawer({
  hud,
  showTouchControls,
  onToggleTouchControls,
  onClose,
  onSetQuality,
  onSetGraphics,
  onSetWeather,
  onSetTimePreset,
  onSetTimeOfDay,
  onSetAutoTime,
  onToggleMute,
  onSetVolumes,
  onSetVoiceEnabled,
  onSetSubtitlesEnabled,
  onSetVoiceVolume,
  onManualSave,
  onTrimCache,
  onSetSkipIntroAuto,
  onReplayIntro,
  onExitToMenu,
}: SettingsDrawerProps) {
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'latest' | 'updating' | 'offline' | 'unsupported'>('idle');

  // Keep the settings drawer dismissible on keyboard, without leaking listeners.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCheckUpdate = async () => {
    setUpdateState('checking');
    try {
      const result = await checkForPWAUpdate();
      setUpdateState(result);
      if (result !== 'updating') {
        window.setTimeout(() => setUpdateState('idle'), 3000);
      }
    } catch (error) {
      // A failed service-worker/network check must not leave the settings UI
      // stuck on "Denetleniyor..." forever.
      console.warn('UNDERCITY update check failed:', error);
      setUpdateState('offline');
      window.setTimeout(() => setUpdateState('idle'), 3000);
    }
  };

  const updateLabel =
    updateState === 'checking'
      ? 'Denetleniyor...'
      : updateState === 'updating'
        ? 'Yenileniyor...'
        : updateState === 'latest'
          ? 'Güncel'
          : updateState === 'offline'
            ? 'Çevrimdışı'
            : updateState === 'unsupported'
              ? 'Hazır'
              : 'Denetle';

  const formatClock = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/60 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="undercity-settings-title"
        className="hud-panel-solid w-full max-w-sm h-full flex flex-col border-l border-white/10 shadow-2xl animate-in slide-in-from-right duration-200"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 id="undercity-settings-title" className="font-display text-lg font-semibold text-white">Ayarlar</h2>
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-white rounded hover:bg-white/10 cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Graphics Quality */}
          <section>
            <div className="text-xs font-medium text-zinc-400 mb-2">Grafik Kalitesi</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  onClick={() => onSetQuality(q)}
                  className={`py-2.5 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                    hud.quality === q
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {GRAPHICS_PROFILES[q].label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500 mt-2">
              Çözünürlük, gölge kalitesi, yüklenen bölge yarıçapı, trafik yoğunluğu ve görüş mesafesini gerçekten değiştirir.
            </p>
            <div className="mt-3 space-y-2">
              {(
                [
                  ['renderScale', 'Render Çözünürlüğü', [[0.6, '%60'], [0.8, '%80'], [1, '%100']]],
                  ['shadows', 'Gölge', [['off', 'Kapalı'], ['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek']]],
                  ['reflections', 'Yansıma', [['off', 'Kapalı'], ['studio', 'Standart'], ['sky', 'Dinamik (deneysel)']]],
                  ['textureFiltering', 'Doku Keskinliği', [[1, 'Düşük'], [4, 'Orta'], [8, 'Yüksek']]],
                  ['viewDistance', 'Görüş Mesafesi', [[0.7, 'Kısa'], [1, 'Normal'], [1.25, 'Uzun']]],
                  ['postProcessing', 'Efektler', [[false, 'Kapalı'], [true, 'Açık']]],
                  ['msaa', 'Kenar Yumuşatma', [[0, 'Kapalı'], [2, '2x'], [4, '4x']]],
                  ['bloom', 'Işık Parlaması', [[false, 'Kapalı'], [true, 'Açık']]],
                  ['lensEffect', 'Mercek Efekti', [[false, 'Kapalı'], [true, 'Açık']]],
                ] as Array<[keyof GraphicsSettings, string, Array<[GraphicsSettings[keyof GraphicsSettings], string]>]>
              ).map(([key, title, options]) => (
                <label key={key} className="flex items-center justify-between text-xs text-zinc-300">
                  <span>{title}</span>
                  <select
                    value={String(hud.graphics[key])}
                    disabled={(key === 'msaa' || key === 'bloom' || key === 'lensEffect') && !hud.graphics.postProcessing}
                    onChange={(e) => {
                      const picked = options.find(([value]) => String(value) === e.target.value);
                      if (picked) onSetGraphics({ [key]: picked[0] } as Partial<GraphicsSettings>);
                    }}
                    className="bg-zinc-900 border border-white/10 rounded px-2 py-1 text-zinc-200 disabled:opacity-40"
                  >
                    {options.map(([value, label]) => (
                      <option key={String(value)} value={String(value)}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </section>

          {/* Weather */}
          <section>
            <div className="text-xs font-medium text-zinc-400 mb-2">Hava Durumu</div>
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  ['clear', 'Açık'],
                  ['cloudy', 'Bulutlu'],
                  ['rain', 'Yağmur'],
                  ['fog', 'Sis'],
                  ['storm', 'Fırtına'],
                ] as Array<[WeatherMode, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => onSetWeather(id)}
                  className={`py-2 px-1 text-[10px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    hud.weather === id
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Time of Day */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-zinc-400">Saat</span>
              <span className="text-xs font-mono-num text-white">{formatClock(hud.timeOfDay)}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {(
                [
                  ['dawn', 'Şafak'],
                  ['day', 'Gündüz'],
                  ['sunset', 'Gün B.'],
                  ['night', 'Gece'],
                ] as Array<[TimePreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  onClick={() => onSetTimePreset(preset)}
                  className="py-2 text-xs font-medium bg-white/5 border border-white/10 hover:bg-white/10 text-zinc-200 rounded cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={23.95}
              step={0.05}
              value={hud.timeOfDay}
              onChange={(e) => onSetTimeOfDay(parseFloat(e.target.value))}
              className="uc-range w-full"
            />
            <label className="flex items-center justify-between mt-3 text-xs text-zinc-300 cursor-pointer">
              <span>Otomatik Gündüz / Gece</span>
              <input
                type="checkbox"
                checked={hud.autoTime}
                onChange={(e) => onSetAutoTime(e.target.checked)}
                className="accent-red-600 w-4 h-4"
              />
            </label>
          </section>

          {/* Controls & Audio */}
          <section className="space-y-3 border-t border-white/10 pt-5">
            <button
              onClick={onToggleMute}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <span>Ses Durumu</span>
              <span className="flex items-center gap-1.5">
                {hud.muted ? <VolumeX className="w-4 h-4 text-zinc-500" /> : <Volume2 className="w-4 h-4 text-red-400" />}
                {hud.muted ? 'Kapalı' : 'Açık'}
              </span>
            </button>

            <div className="space-y-2.5 px-3 py-3 bg-white/[0.03] border border-white/10 rounded">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Ana Ses</span>
                  <span className="font-mono-num text-zinc-200">{Math.round(hud.masterVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={hud.masterVolume}
                  onChange={(e) =>
                    onSetVolumes(parseFloat(e.target.value), hud.sfxVolume, hud.ambienceVolume)
                  }
                  className="uc-range w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Efektler</span>
                  <span className="font-mono-num text-zinc-200">{Math.round(hud.sfxVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={hud.sfxVolume}
                  onChange={(e) =>
                    onSetVolumes(hud.masterVolume, parseFloat(e.target.value), hud.ambienceVolume)
                  }
                  className="uc-range w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Ortam & Yağmur</span>
                  <span className="font-mono-num text-zinc-200">{Math.round(hud.ambienceVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={hud.ambienceVolume}
                  onChange={(e) =>
                    onSetVolumes(hud.masterVolume, hud.sfxVolume, parseFloat(e.target.value))
                  }
                  className="uc-range w-full"
                />
              </div>
              <div className="space-y-1 pt-1 border-t border-white/10">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Dublaj Sesi</span>
                  <span className="font-mono-num text-zinc-200">{Math.round(hud.voiceVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={hud.voiceVolume}
                  onChange={(e) => onSetVoiceVolume(parseFloat(e.target.value))}
                  className="uc-range w-full"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <label className="flex items-center justify-between px-2.5 py-2 bg-white/5 border border-white/10 rounded text-[11px] text-zinc-200 cursor-pointer">
                  <span>Dublaj</span>
                  <input
                    type="checkbox"
                    checked={hud.voiceEnabled}
                    onChange={(e) => onSetVoiceEnabled(e.target.checked)}
                    className="accent-red-600 w-3.5 h-3.5"
                  />
                </label>
                <label className="flex items-center justify-between px-2.5 py-2 bg-white/5 border border-white/10 rounded text-[11px] text-zinc-200 cursor-pointer">
                  <span>Altyazı</span>
                  <input
                    type="checkbox"
                    checked={hud.subtitlesEnabled}
                    onChange={(e) => onSetSubtitlesEnabled(e.target.checked)}
                    className="accent-red-600 w-3.5 h-3.5"
                  />
                </label>
              </div>
            </div>

            <button
              onClick={onManualSave}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <span>İlerlemeyi Kaydet</span>
              <span className={hud.saveOk ? 'text-emerald-400 text-[11px]' : 'text-red-400 text-[11px]'}>
                {hud.saveOk ? 'Hazır / Doğrulandı' : 'Hata'}
              </span>
            </button>

            <button
              onClick={onToggleTouchControls}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <span>Dokunmatik Kontroller</span>
              <span className={showTouchControls ? 'text-red-400' : 'text-zinc-500'}>
                {showTouchControls ? 'Açık' : 'Otomatik / Kapalı'}
              </span>
            </button>

            <PWAInstallButton variant="settings" />

            <button
              onClick={() => void handleCheckUpdate()}
              disabled={updateState === 'checking' || updateState === 'updating'}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-60 cursor-pointer"
            >
              <span>Güncellemeleri Denetle</span>
              <span className="flex items-center gap-1.5 text-zinc-400">
                <RefreshCw className={`w-3.5 h-3.5 ${updateState === 'checking' || updateState === 'updating' ? 'animate-spin text-red-400' : ''}`} />
                {updateLabel}
              </span>
            </button>

            <label className="flex items-center justify-between px-3.5 py-2.5 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 cursor-pointer">
              <span>Açılışı Otomatik Atla</span>
              <input
                type="checkbox"
                checked={hud.skipIntroAuto}
                onChange={(e) => onSetSkipIntroAuto(e.target.checked)}
                className="accent-[#E53945] w-4 h-4"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  onClose();
                  onReplayIntro();
                }}
                className="py-2.5 px-3 bg-white/5 border border-white/10 rounded text-xs font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                Açılışı İzle
              </button>
              {hud.started && (
                <button
                  onClick={() => {
                    onClose();
                    onExitToMenu();
                  }}
                  className="py-2.5 px-3 bg-[#E53945]/18 border border-[#E53945]/45 rounded text-xs font-semibold text-[#F2F2EE] hover:bg-[#E53945]/30 cursor-pointer whitespace-nowrap"
                >
                  Ana Menü
                </button>
              )}
            </div>
          </section>

          {/* Real Measured Performance Metrics */}
          <section className="border-t border-white/10 pt-5">
            <div className="text-xs font-medium text-zinc-400 mb-2.5">Anlık Performans Ölçümü</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs font-mono-num">
              <div className="flex justify-between text-zinc-400">
                <span>FPS</span>
                <span className="text-white">{hud.fps}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Kare</span>
                <span className="text-white">{hud.frameMs} ms</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Bölüm</span>
                <span className="text-white">{hud.activeChunks} hücre</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Çizim</span>
                <span className="text-white">{hud.drawCalls}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Geometri</span>
                <span className="text-white">{hud.geometries}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Doku</span>
                <span className="text-white">{hud.textures}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Trafik</span>
                <span className="text-white">{hud.trafficActive} araç</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Yaya</span>
                <span className="text-white">{hud.npcActive} NPC</span>
              </div>
              {hud.jsHeapMb !== null && (
                <div className="flex justify-between text-zinc-400 col-span-2">
                  <span>JS Bellek</span>
                  <span className="text-white">{hud.jsHeapMb} MB</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-400 col-span-2">
                <span>Koordinat</span>
                <span className="text-white">
                  X:{Math.round(hud.x)} · Y:{Math.round(hud.y)} · Z:{Math.round(hud.z)}
                </span>
              </div>
            </div>
            <button
              onClick={onTrimCache}
              className="mt-3 w-full py-2 text-xs font-medium text-zinc-200 bg-white/5 border border-white/10 hover:bg-white/10 rounded cursor-pointer"
            >
              Bölge Önbelleğini Yenile
            </button>
          </section>

          {/* Keyboard reference */}
          <section className="border-t border-white/10 pt-4 text-[11px] text-zinc-500 space-y-1">
            <div>WASD / Oklar: Hareket ve sürüş</div>
            <div>Shift: Koşma · Boşluk: Zıplama / El freni</div>
            <div>E: Araca bin / in / Atölye · C: Kamera</div>
            <div>H: Korna · M: Harita · P: Telefon · Fare: Kamera</div>
          </section>
        </div>
      </div>
    </div>
  );
}
