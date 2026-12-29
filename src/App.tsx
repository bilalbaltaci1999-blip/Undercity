import { useEffect, useRef, useState } from 'react';
import { Map, Settings, Camera, Volume2, VolumeX, Navigation } from 'lucide-react';
import { UndercityEngine } from './game/engine';
import { GRAPHICS_PROFILES, GraphicsQuality, HudSnapshot } from './game/types';
import { Minimap } from './components/Minimap';
import { FullMapModal } from './components/FullMapModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { GarageModal } from './components/GarageModal';
import { TouchControls } from './components/TouchControls';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { CityMapAtlas } from './game/world/mapRenderer';

const INITIAL_HUD: HudSnapshot = {
  started: false,
  x: 0,
  y: 0,
  z: 12,
  heading: Math.PI,
  speedKmh: 0,
  districtId: 'downtown',
  districtName: 'Şehir Merkezi',
  discoveredCount: 1,
  totalDistricts: 21,
  inVehicle: false,
  vehicleKind: null,
  vehicleName: null,
  gear: 'N',
  timeOfDay: 15.2,
  weather: 'clear',
  quality: 'medium',
  autoTime: true,
  muted: false,
  cameraMode: 'follow',
  fps: 60,
  frameMs: 16.6,
  activeChunks: 0,
  drawCalls: 0,
  triangles: 0,
  prompt: null,
  gpsTargetName: null,
  gpsTargetPos: null,
  gpsDistanceM: null,
  gpsEtaSec: null,
  totalRoadKm: 0,
  isNight: false,
  nearbyVehicles: [],
  gpsRoute: [],
  discoveredIds: ['downtown'],
  geometries: 0,
  textures: 0,
  jsHeapMb: null,
  trafficActive: 0,
  npcActive: 0,
  raceLapActive: false,
  raceLapTime: 0,
  raceBestLap: null,
  vehicleSurface: 'Yaya',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<UndercityEngine | null>(null);
  const [mapAtlas, setMapAtlas] = useState<CityMapAtlas | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [mapOpen, setMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [garageTitle, setGarageTitle] = useState<string | null>(null);
  const [touchOverride, setTouchOverride] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768;
  });

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new UndercityEngine(
      el,
      (snap) => setHud(snap),
      (poiLabel) => {
        setGarageTitle(poiLabel);
      }
    );
    engineRef.current = engine;
    setMapAtlas(engine.world.getMapAtlas());

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        setMapOpen((prev) => !prev);
      } else if (e.code === 'Escape') {
        setMapOpen(false);
        setSettingsOpen(false);
        setGarageTitle(null);
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const formatClock = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  const weatherLabel = hud.weather === 'clear' ? 'Açık' : hud.weather === 'cloudy' ? 'Bulutlu' : 'Yağmur';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0a0b0e]">
      {/* Dedicated isolated WebGL Canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Full-Viewport Launch Screen over Live Orbiting 3D Skyline */}
      {!hud.started && (
        <div className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10 bg-gradient-to-t from-[#0a0b0e]/95 via-[#0a0b0e]/35 to-[#0a0b0e]/60">
          <div className="flex items-center justify-between">
            <div className="text-xs text-zinc-300 font-mono-num tracking-wider">
              12 × 12 km · 21 Bölge · Açık Dünya
            </div>
            <div className="text-xs text-zinc-400 font-mono-num">
              {hud.activeChunks} aktif hücre
            </div>
          </div>

          <div className="max-w-xl">
            <h1 className="font-display text-5xl sm:text-7xl font-bold tracking-[0.06em] text-white leading-none">
              UNDERCITY
            </h1>
            <p className="text-sm sm:text-base text-zinc-300 mt-3 max-w-md leading-relaxed">
              Kesintisiz açık dünya metropolü. Şehir merkezinden dağ yollarına, havalimanına ve sahile kadar araç veya motosikletle keşfet.
            </p>

            {/* Real Graphics Quality Selection right on Launch */}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  onClick={() => engineRef.current?.setQuality(q)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                    hud.quality === q
                      ? 'bg-white/15 border-white/50 text-white'
                      : 'bg-black/45 border-white/15 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {GRAPHICS_PROFILES[q].label}
                </button>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                onClick={() => engineRef.current?.startGame()}
                className="px-8 py-3.5 bg-red-600 hover:bg-red-700 text-white font-display font-semibold text-base tracking-wide rounded transition-colors cursor-pointer"
              >
                Oyuna Başla
              </button>
              <button
                onClick={() => {
                  engineRef.current?.startGame();
                  setMapOpen(true);
                }}
                className="px-5 py-3.5 bg-black/60 hover:bg-black/80 border border-white/20 text-zinc-100 font-medium text-sm rounded transition-colors cursor-pointer"
              >
                Haritayı İncele
              </button>
              <PWAInstallButton variant="launch" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>WASD hareket / sürüş · E araca bin · C kamera · M harita · H korna</span>
            <span>Mobil: Sol joystick · Sağ kamera · Dokunmatik gaz / fren</span>
          </div>
        </div>
      )}

      {/* Active Gameplay Minimal HUD (Zero center viewport occlusion) */}
      {hud.started && (
        <>
          {/* Top-Left: Real Minimap + District & Clock */}
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-20 flex flex-col items-start gap-1.5 sm:gap-2 pointer-events-auto">
            <Minimap
              hud={hud}
              roads={engineRef.current?.world.roads ?? null}
              atlas={mapAtlas}
              onClick={() => setMapOpen(true)}
            />
            <div className="hud-panel px-2.5 py-1 sm:px-3 sm:py-1.5 rounded max-w-[196px] sm:max-w-[216px]">
              <div className="font-display text-[11px] sm:text-xs font-semibold text-white truncate">
                {hud.districtName}
              </div>
              <div className="text-[10px] font-mono-num text-zinc-400 flex items-center gap-1.5">
                <span>{formatClock(hud.timeOfDay)}</span>
                <span aria-hidden="true">·</span>
                <span>{weatherLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{hud.discoveredCount}/{hud.totalDistricts}</span>
              </div>
            </div>

            {hud.gpsTargetName && hud.gpsDistanceM !== null && (
              <div className="hud-panel px-2.5 py-1 sm:px-3 sm:py-1.5 rounded flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px]">
                <Navigation className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span className="text-zinc-200 truncate max-w-[105px] sm:max-w-[125px]">{hud.gpsTargetName}</span>
                <span className="font-mono-num text-red-400 shrink-0">
                  {hud.gpsDistanceM > 999
                    ? `${(hud.gpsDistanceM / 1000).toFixed(1)} km`
                    : `${hud.gpsDistanceM} m`}
                </span>
                {hud.gpsEtaSec !== null && (
                  <span className="font-mono-num text-zinc-400 shrink-0">
                    ~{hud.gpsEtaSec >= 60 ? `${Math.ceil(hud.gpsEtaSec / 60)} dk` : `${hud.gpsEtaSec} sn`}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Top-Right: Compact Functional Actions */}
          <div className="fixed top-3 right-3 sm:top-4 sm:right-4 z-20 flex items-center gap-1.5">
            <button
              onClick={() => engineRef.current?.cycleCamera()}
              title="Kamera Modu (C)"
              className="w-10 h-10 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
              aria-label="Kamera Modu"
            >
              <Camera className="w-4 h-4" />
            </button>
            <button
              onClick={() => engineRef.current?.toggleMute()}
              title="Ses Aç / Kapat"
              className="w-10 h-10 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
              aria-label="Ses"
            >
              {hud.muted ? <VolumeX className="w-4 h-4 text-zinc-500" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setMapOpen(true)}
              title="Harita ve GPS (M)"
              className="w-10 h-10 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
              aria-label="Harita"
            >
              <Map className="w-4 h-4" />
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Ayarlar"
              className="w-10 h-10 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
              aria-label="Ayarlar"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>

          {/* Contextual Interaction Prompt (Bottom Center) */}
          {hud.prompt && !touchOverride && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-20">
              <button
                onClick={() => engineRef.current?.pressInteract()}
                className="hud-panel px-4 py-2 rounded flex items-center gap-2.5 text-xs text-white hover:border-red-500/70 cursor-pointer"
              >
                <span className="px-1.5 py-0.5 bg-red-600 rounded font-mono-num font-semibold text-[11px]">
                  E
                </span>
                <span className="font-medium">{hud.prompt.action}</span>
                <span className="text-zinc-400">· {hud.prompt.label}</span>
              </button>
            </div>
          )}

          {/* Desktop Vehicle Speedometer (Bottom Right) */}
          {hud.inVehicle && !touchOverride && (
            <div className="fixed bottom-6 right-6 z-20 hud-panel px-4 py-3 rounded min-w-[156px]">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <span className="font-display text-4xl font-bold text-white font-mono-num leading-none">
                    {hud.speedKmh}
                  </span>
                  <span className="text-[11px] text-zinc-400 ml-1">km/s</span>
                </div>
                <div className="text-right">
                  <div className="font-display text-xl font-bold text-red-500 leading-none">
                    {hud.gear}
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">vites</div>
                </div>
              </div>
              <div className="text-[11px] text-zinc-400 mt-1.5 truncate">
                {hud.vehicleName} · {hud.vehicleSurface}
              </div>
            </div>
          )}

          {/* Mobile Landscape Compact Center Speedometer (avoids overlapping pedals & steering) */}
          {hud.inVehicle && touchOverride && (
            <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 hud-panel px-3 py-1.5 rounded flex items-baseline gap-2 pointer-events-none">
              <span className="font-display text-2xl font-bold text-white font-mono-num leading-none">
                {hud.speedKmh}
              </span>
              <span className="text-[10px] text-zinc-400">km/s</span>
              <span className="text-zinc-600">·</span>
              <span className="font-display text-sm font-bold text-red-500 leading-none">
                {hud.gear}
              </span>
            </div>
          )}

          {/* Raceway Live Lap Timer (only visible when driving the East Circuit) */}
          {hud.raceLapActive && (
            <div className="fixed top-4 left-1/2 -translate-x-1/2 z-20 hud-panel px-4 py-1.5 rounded flex items-center gap-3 text-xs font-mono-num">
              <span className="text-zinc-400">Tur</span>
              <span className="text-white font-semibold">{hud.raceLapTime.toFixed(1)}s</span>
              {hud.raceBestLap !== null && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-red-400">En iyi {hud.raceBestLap.toFixed(2)}s</span>
                </>
              )}
            </div>
          )}

          {/* Subtle Desktop Compact Controls Footer Hint (On-foot, no prompt) */}
          {!hud.inVehicle && !hud.prompt && !touchOverride && (
            <div className="fixed bottom-4 right-5 z-20 text-[11px] text-zinc-400 hud-panel px-3 py-1 rounded font-mono-num">
              WASD · Shift · Boşluk · E Bin · M Harita
            </div>
          )}

          {/* Mobile / Tablet Touch Controls */}
          {touchOverride && (
            <TouchControls
              engine={engineRef.current}
              inVehicle={hud.inVehicle}
              hasPrompt={hud.prompt !== null}
            />
          )}
        </>
      )}

      {/* Full Interactive 12 × 12 km GPS Map */}
      {mapOpen && (
        <FullMapModal
          hud={hud}
          roads={engineRef.current?.world.roads ?? null}
          atlas={mapAtlas}
          onClose={() => setMapOpen(false)}
          onSetGps={(x, z, label) => engineRef.current?.setGpsDestination(x, z, label)}
          onClearGps={() => engineRef.current?.clearGps()}
          onTeleport={(x, z) => engineRef.current?.teleportTo(x, z)}
        />
      )}

      {/* Settings & Live Performance Drawer */}
      {settingsOpen && (
        <SettingsDrawer
          hud={hud}
          showTouchControls={touchOverride}
          onToggleTouchControls={() => setTouchOverride((v) => !v)}
          onClose={() => setSettingsOpen(false)}
          onSetQuality={(q) => engineRef.current?.setQuality(q)}
          onSetWeather={(w) => engineRef.current?.setWeather(w)}
          onSetTimePreset={(t) => engineRef.current?.setTimePreset(t)}
          onSetTimeOfDay={(h) => engineRef.current?.setTimeOfDay(h)}
          onSetAutoTime={(en) => engineRef.current?.setAutoTime(en)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onTrimCache={() => engineRef.current?.trimMemoryCache()}
        />
      )}

      {/* Dealership & Tuning Garage Modal */}
      {garageTitle && (
        <GarageModal
          title={garageTitle}
          currentKind={hud.vehicleKind}
          onClose={() => setGarageTitle(null)}
          onApply={(kind, hex) => engineRef.current?.spawnOrCustomizeVehicle(kind, hex)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
