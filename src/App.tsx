import { useEffect, useRef, useState } from 'react';
import { Map, Settings, Camera, Volume2, VolumeX, Navigation, Smartphone, Star, ShieldCheck, Target, RotateCcw } from 'lucide-react';
import { UndercityEngine } from './game/engine';
import { DEFAULT_APPEARANCE, HudSnapshot } from './game/types';
import { Minimap } from './components/Minimap';
import { FullMapModal } from './components/FullMapModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { resolveGraphicsSettings } from './game/rendering/graphicsSettings';
import { GarageModal } from './components/GarageModal';
import { PhoneModal } from './components/PhoneModal';
import { ShopModal } from './components/ShopModal';
import { InteriorModal } from './components/InteriorModal';
import { TouchControls } from './components/TouchControls';
import { CinematicIntro } from './components/CinematicIntro';
import { StoryOverlay } from './components/StoryOverlay';
import { DialogueModal } from './components/DialogueModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { CityMapAtlas } from './game/world/mapRenderer';

const INITIAL_HUD: HudSnapshot = {
  started: false,
  phase: 'loading',
  loadProgress: 4,
  loadStatus: 'Şehir hazırlanıyor...',
  introTime: 0,
  introDuration: 22.0,
  audioBlocked: true,
  skipIntroAuto: false,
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
  graphics: resolveGraphicsSettings('medium', {}),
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
  cash: 1250,
  reputation: 0,
  health: 100,
  maxHealth: 100,
  wantedLevel: 0,
  wantedHeat: 0,
  policeChasing: false,
  policeUnitCount: 0,
  policeUnitPositions: [],
  inSafeZone: false,
  activeInterior: null,
  activeMission: null,
  missionsSummary: [],
  activeEvent: null,
  notifications: [],
  ownedItems: [],
  ownedProperties: [],
  saveOk: true,
  lastSavedAt: null,
  masterVolume: 0.8,
  sfxVolume: 0.85,
  ambienceVolume: 0.65,
  discoveredCountPct: 5,
  completedMissionCount: 0,
  completedEventCount: 0,
  crimeCount: 0,
  ledger: [],
  worldVehicles: [],
  radioPlaying: false,
  radioStation: 0,
  radioVolume: 0.45,
  appearance: { ...DEFAULT_APPEARANCE },
  voiceEnabled: true,
  subtitlesEnabled: true,
  voiceVolume: 0.92,
  voiceState: {
    status: 'idle',
    speaker: '',
    role: 'narrator',
    emotion: 'neutral',
    text: '',
    channel: 'ambient',
    source: 'text',
    level: 0,
    progress: 0,
  },
  dialogue: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<UndercityEngine | null>(null);
  const [mapAtlas, setMapAtlas] = useState<CityMapAtlas | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const phaseRef = useRef(hud.phase);
  phaseRef.current = hud.phase;
  const [lowPower, setLowPower] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [garageTitle, setGarageTitle] = useState<string | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneClosing, setPhoneClosing] = useState(false);
  const [phoneBackSignal, setPhoneBackSignal] = useState(0);
  const phoneOpenRef = useRef(false);
  phoneOpenRef.current = phoneOpen;
  const phoneCloseTimerRef = useRef<number | null>(null);
  const otherModalOpenRef = useRef(false);
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const [activePropertyId, setActivePropertyId] = useState<string | null>(null);
  otherModalOpenRef.current = Boolean(
    mapOpen || settingsOpen || garageTitle || activeShopId || activePropertyId || hud.activeInterior
  );
  const [nowClock, setNowClock] = useState(() => Date.now());
  const [storyActive, setStoryActive] = useState(false);
  const storySeenRef = useRef(false);
  const [touchOverride, setTouchOverride] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768;
  });

  const openPhone = () => {
    if (phoneCloseTimerRef.current !== null) {
      window.clearTimeout(phoneCloseTimerRef.current);
      phoneCloseTimerRef.current = null;
    }
    setPhoneClosing(false);
    setPhoneOpen(true);
  };

  const closePhone = () => {
    if (!phoneOpenRef.current) return;
    setPhoneClosing(true);
    if (phoneCloseTimerRef.current !== null) {
      window.clearTimeout(phoneCloseTimerRef.current);
    }
    phoneCloseTimerRef.current = window.setTimeout(() => {
      setPhoneOpen(false);
      setPhoneClosing(false);
      phoneCloseTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let disposed = false;
    let engine: UndercityEngine | null = null;

    try {
      engine = new UndercityEngine(
        el,
        (snap) => {
          if (!disposed) setHud(snap);
        },
        (poiLabel) => {
          if (!disposed) setGarageTitle(poiLabel);
        },
        (shopId) => {
          if (!disposed) setActiveShopId(shopId);
        },
        (propertyId) => {
          if (!disposed) setActivePropertyId(propertyId);
        },
        (lost) => {
          if (!disposed) setContextLost(lost);
        }
      );
      engineRef.current = engine;
      setLowPower(engine.isSoftwareRendering());
      setBootError(null);

      // Real progressive async world boot (defers heavy satellite atlas until after intro)
      void engine.boot().catch((err: unknown) => {
        if (disposed) return;
        const msg = err instanceof Error ? err.message : 'Oyun dünyası yüklenirken hata oluştu.';
        console.error('UNDERCITY boot error:', err);
        setBootError(msg);
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'WebGL grafik motoru başlatılamadı. Tarayıcı donanım hızlandırmasını kontrol et.';
      console.error('UNDERCITY init error:', err);
      setBootError(msg);
    }

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        Boolean(target?.isContentEditable);

      if (e.code === 'Escape') {
        if (phoneOpenRef.current && !otherModalOpenRef.current) {
          setPhoneBackSignal((n) => n + 1);
          return;
        }
        setMapOpen(false);
        setSettingsOpen(false);
        setGarageTitle(null);
        closePhone();
        setActiveShopId(null);
        setActivePropertyId(null);
        engineRef.current?.exitInterior();
        return;
      }

      if (isTyping) return;

      if (e.code === 'KeyM') {
        if (phaseRef.current === 'playing') {
          setMapOpen((prev) => !prev);
        }
      } else if (e.code === 'KeyP') {
        if (phaseRef.current === 'playing') {
          if (phoneOpenRef.current) {
            closePhone();
          } else {
            openPhone();
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      disposed = true;
      window.removeEventListener('keydown', onKey);
      if (phoneCloseTimerRef.current !== null) {
        window.clearTimeout(phoneCloseTimerRef.current);
      }
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Trigger 3D character right-arm phone-raise animation & SFX when smartphone toggles
  useEffect(() => {
    engineRef.current?.setPhoneOpen(phoneOpen && hud.phase === 'playing');
  }, [phoneOpen, hud.phase]);

  // Lock driving/walking inputs cleanly whenever any modal or interior panel is open
  useEffect(() => {
    const anyModal = Boolean(
      mapOpen ||
        settingsOpen ||
        garageTitle ||
        phoneOpen ||
        activeShopId ||
        activePropertyId ||
        hud.activeInterior
    );
    engineRef.current?.setModalOpen(anyModal);
  }, [mapOpen, settingsOpen, garageTitle, phoneOpen, activeShopId, activePropertyId, hud.activeInterior]);

  // Lightweight toast expiry tick (only active during gameplay when notifications exist)
  useEffect(() => {
    if (hud.phase !== 'playing' || hud.notifications.length === 0) return;
    const t = window.setInterval(() => setNowClock(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [hud.phase, hud.notifications.length]);

  // Lazily bake satellite map atlas when user opens the map or during quiet menu/play idle time
  useEffect(() => {
    if (mapAtlas || bootError) return;
    if (hud.phase === 'loading' || hud.phase === 'intro') return;
    const engine = engineRef.current;
    if (!engine) return;
    const buildAtlas = () => {
      try {
        setMapAtlas(engine.world.getMapAtlas());
      } catch (err) {
        console.error('Map atlas build failed:', err);
      }
    };
    if (mapOpen) {
      buildAtlas();
      return;
    }
    const timer = window.setTimeout(() => {
      if (engineRef.current === engine && !engine.world.hasMapAtlas()) {
        buildAtlas();
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [hud.phase, mapOpen, mapAtlas, bootError]);

  const formatClock = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  const weatherLabel =
    hud.weather === 'clear'
      ? 'Açık'
      : hud.weather === 'cloudy'
        ? 'Bulutlu'
        : hud.weather === 'rain'
          ? 'Yağmur'
          : hud.weather === 'fog'
            ? 'Sis'
            : 'Fırtına';

  const unreadNotifs = hud.notifications.filter((n) => !n.read).length;
  const liveToasts = hud.notifications
    .filter((n) => nowClock - n.createdAt < 4500)
    .slice(0, 3);

  const hasSavedProgress =
    hud.discoveredCount > 1 ||
    hud.cash !== 1250 ||
    hud.completedMissionCount > 0 ||
    hud.completedEventCount > 0 ||
    hud.ownedProperties.length > 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0a0b0e]">
      {/* Dedicated isolated WebGL Canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Safe Boot / WebGL Initialization Recovery Overlay */}
      {bootError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0b0e] p-6">
          <div className="hud-panel-solid w-full max-w-md rounded-[4px] p-6 sm:p-8 text-center">
            <h1 className="uc-metallic-text font-display text-3xl font-bold tracking-[0.14em]">
              UNDERCITY
            </h1>
            <div className="mx-auto mt-3 h-[2px] w-16 bg-[#E53945]" />
            <h2 className="mt-5 font-display text-base sm:text-lg font-semibold text-[#f2f2ee]">
              Şehir başlatılamadı
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-[#aeb5be] leading-relaxed">
              Grafik motoru yüklenirken beklenmeyen bir sorun oluştu. Sayfayı yenileyerek tekrar deneyebilirsin.
            </p>
            <p className="mt-3 text-[11px] font-mono-num text-[#aeb5be]/75 break-words border-t border-white/10 pt-3">
              {bootError}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-[3px] bg-[#E53945] px-6 font-display text-sm font-semibold tracking-[0.08em] text-[#f2f2ee] transition-colors hover:bg-[#c82b36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2f2ee] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Yeniden Dene</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-destructive WebGL Context Lost Notice */}
      {!bootError && contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0b0e]/85 p-6">
          <div className="hud-panel-solid w-full max-w-sm rounded-[4px] p-6 text-center">
            <h2 className="font-display text-base font-semibold text-[#f2f2ee]">
              Grafik bağlantısı yenileniyor
            </h2>
            <p className="mt-2 text-xs text-[#aeb5be] leading-relaxed">
              Tarayıcı grafik belleğini geri yüklediğinde oyun kaldığı yerden devam eder.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-[3px] bg-[#252b35] px-4 text-xs font-medium text-[#f2f2ee] hover:bg-[#323a47] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Sayfayı Yenile</span>
            </button>
          </div>
        </div>
      )}

      {/* GTA-Inspired Key-Art Loading, Intro Sequence & Pure Main Menu */}
      {!bootError && hud.phase !== 'playing' && (
        <CinematicIntro
          hud={hud}
          lowPower={lowPower}
          hasProgress={hasSavedProgress}
          onRegisterIntroTick={(cb) => engineRef.current?.setIntroTickListener(cb)}
          onStartGame={(spawn) => {
            setMapOpen(false);
            setSettingsOpen(false);
            setGarageTitle(null);
            engineRef.current?.startGame(spawn);
            if (!storySeenRef.current) {
              storySeenRef.current = true;
              setStoryActive(true);
            }
          }}
          onSkipIntro={() => engineRef.current?.skipIntro()}
          onHover={() => engineRef.current?.playUiHover()}
        />
      )}

      {/* Active Gameplay Minimal HUD (Zero center viewport occlusion) */}
      {hud.started && hud.phase === 'playing' && (
        <>
          {/* Top-Left: Real Minimap + District & Clock */}
          <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] sm:top-4 sm:left-4 z-20 flex flex-col items-start gap-1.5 sm:gap-2 pointer-events-auto">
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

            {hud.activeMission && (
              <button
                onClick={() => setPhoneOpen(true)}
                className="hud-panel px-2.5 py-1.5 rounded max-w-[216px] text-left border-l-2 border-l-amber-400 hover:bg-white/5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-amber-300">
                  <span className="flex items-center gap-1">
                    <Target className="w-3 h-3" />
                    {hud.activeMission.stepIndex + 1}/{hud.activeMission.stepCount}
                  </span>
                  <span className="font-mono-num">
                    {hud.activeMission.timeLeftSec !== null
                      ? `${hud.activeMission.timeLeftSec}s · `
                      : ''}
                    {hud.activeMission.distanceM >= 1000
                      ? `${(hud.activeMission.distanceM / 1000).toFixed(1)} km`
                      : `${hud.activeMission.distanceM} m`}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-white truncate mt-0.5">
                  {hud.activeMission.stepLabel}
                </div>
              </button>
            )}
          </div>

          {/* Top-Right: Compact Functional Actions + Cash / Health / Wanted Stars */}
          <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] sm:top-4 sm:right-4 z-20 flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => (phoneOpen ? closePhone() : openPhone())}
                title="Akıllı Telefon (P)"
                className="relative w-10 h-10 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
                aria-label="Telefon"
              >
                <Smartphone className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500" />
                )}
              </button>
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

            <div className="hud-panel px-2.5 py-1.5 rounded flex items-center gap-2.5">
              <div className="text-xs font-mono-num font-bold text-emerald-400 leading-none">
                ${hud.cash.toLocaleString('tr-TR')}
              </div>
              <div className="w-14 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    hud.health < 35 ? 'bg-red-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100))}%` }}
                />
              </div>
              {hud.inSafeZone && (
                <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              )}
            </div>

            {hud.wantedLevel > 0 && (
              <div className="hud-panel px-2.5 py-1 rounded flex items-center gap-1 border border-red-500/45">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${
                      star <= hud.wantedLevel
                        ? hud.policeChasing
                          ? 'text-red-500 fill-red-500'
                          : 'text-amber-400 fill-amber-400'
                        : 'text-zinc-700'
                    }`}
                  />
                ))}
              </div>
            )}

            {liveToasts.length > 0 && (
              <div className="flex flex-col items-end gap-1.5 mt-1 pointer-events-none max-w-[230px] sm:max-w-[260px]">
                {liveToasts.map((n) => {
                  const accent =
                    n.tone === 'success'
                      ? 'border-r-emerald-500'
                      : n.tone === 'warning'
                        ? 'border-r-amber-500'
                        : n.tone === 'danger'
                          ? 'border-r-red-500'
                          : 'border-r-sky-500';
                  return (
                    <div
                      key={n.id}
                      className={`hud-panel px-3 py-2 rounded border-r-2 ${accent} text-right`}
                    >
                      <div className="text-[11px] font-semibold text-white">{n.title}</div>
                      <div className="text-[10px] text-zinc-300 mt-0.5 leading-snug">{n.message}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Contextual Interaction Prompt (Bottom Center) */}
          {hud.prompt && !touchOverride && !hud.dialogue?.active && (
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
            <div className="fixed bottom-[max(0.85rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-20 hud-panel px-3 py-1.5 rounded flex items-baseline gap-2 pointer-events-none">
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

          {/* Mobile / Tablet Touch Controls (hidden cleanly during NPC dialogue) */}
          {touchOverride && !hud.dialogue?.active && (
            <TouchControls
              engine={engineRef.current}
              inVehicle={hud.inVehicle}
              hasPrompt={hud.prompt !== null}
              promptAction={hud.prompt?.action ?? null}
            />
          )}

          {/* Smart Voiced GTA-Style NPC Dialogue Panel */}
          {hud.dialogue?.active && (
            <DialogueModal
              dialogue={hud.dialogue}
              voiceEnabled={hud.voiceEnabled}
              muted={hud.muted}
              subtitlesEnabled={hud.subtitlesEnabled}
              onSelectChoice={(id) => engineRef.current?.selectDialogueChoice(id)}
              onToggleVoice={() => engineRef.current?.setVoiceEnabled(!hud.voiceEnabled)}
              onClose={() => engineRef.current?.closeDialogue('user')}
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
          onTeleport={(x, z) => {
            if (hud.phase === 'menu') {
              engineRef.current?.startGame();
            }
            engineRef.current?.teleportTo(x, z);
          }}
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
          onSetGraphics={(patch) => engineRef.current?.setGraphics(patch)}
          onSetWeather={(w) => engineRef.current?.setWeather(w)}
          onSetTimePreset={(t) => engineRef.current?.setTimePreset(t)}
          onSetTimeOfDay={(h) => engineRef.current?.setTimeOfDay(h)}
          onSetAutoTime={(en) => engineRef.current?.setAutoTime(en)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onSetVolumes={(m, s, a) => engineRef.current?.setVolumes(m, s, a)}
          onSetVoiceEnabled={(en) => engineRef.current?.setVoiceEnabled(en)}
          onSetSubtitlesEnabled={(en) => engineRef.current?.setSubtitlesEnabled(en)}
          onSetVoiceVolume={(v) => engineRef.current?.setVoiceVolume(v)}
          onManualSave={() => engineRef.current?.manualSave()}
          onTrimCache={() => engineRef.current?.trimMemoryCache()}
          onSetSkipIntroAuto={(skip) => engineRef.current?.setSkipIntroAuto(skip)}
          onReplayIntro={() => engineRef.current?.replayIntro()}
          onExitToMenu={() => engineRef.current?.exitToMenu()}
        />
      )}

      {/* Dealership & Tuning Garage Modal */}
      {garageTitle && (
        <GarageModal
          title={garageTitle}
          currentKind={hud.vehicleKind}
          onClose={() => setGarageTitle(null)}
          onApply={(kind, hex) => {
            if (hud.phase === 'menu') {
              engineRef.current?.startGame();
            }
            engineRef.current?.spawnOrCustomizeVehicle(kind, hex);
          }}
        />
      )}

      {/* In-Game UC-OS Mobile Smartphone UI */}
      {phoneOpen && hud.phase === 'playing' && (
        <PhoneModal
          hud={hud}
          roads={engineRef.current?.world.roads ?? null}
          closing={phoneClosing}
          backSignal={phoneBackSignal}
          onClose={closePhone}
          onStartMission={(id) => {
            engineRef.current?.startMission(id);
            closePhone();
          }}
          onCancelMission={() => engineRef.current?.cancelMission()}
          onSetGps={(x, z, label) => engineRef.current?.setGpsDestination(x, z, label)}
          onClearGps={() => engineRef.current?.clearGps()}
          onOpenMap={() => setMapOpen(true)}
          onOpenGarage={(label) => setGarageTitle(label)}
          onMarkAlertsRead={() => engineRef.current?.markAllNotificationsRead()}
          onManualSave={() => engineRef.current?.manualSave()}
          onSetWeather={(w) => engineRef.current?.setWeather(w)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onSetRadio={(playing, station, vol) => engineRef.current?.setRadioState(playing, station, vol)}
          onCapturePhoto={() => engineRef.current?.capturePhotoDataUrl() ?? null}
          onPlayRing={(style) => engineRef.current?.playPhoneRing(style)}
          onPlayMessagePing={() => engineRef.current?.playMessagePing()}
        />
      )}

      {/* Interactive Shop Modal */}
      {activeShopId && (
        <ShopModal
          shopId={activeShopId}
          hud={hud}
          onClose={() => setActiveShopId(null)}
          onBuyItem={(itemId) =>
            engineRef.current?.buyShopItem(itemId) ?? { ok: false, message: 'Oyun hazır değil.' }
          }
        />
      )}

      {/* Ownable Safe-Zone Property & Interior Overlay */}
      {(activePropertyId || hud.activeInterior) && (
        <InteriorModal
          hud={hud}
          propertyId={hud.activeInterior?.propertyId ?? activePropertyId!}
          onClose={() => setActivePropertyId(null)}
          onBuyProperty={(id) =>
            engineRef.current?.buyProperty(id) ?? { ok: false, message: 'Oyun hazır değil.' }
          }
          onEnterProperty={(id) => engineRef.current?.enterProperty(id)}
          onRest={() => engineRef.current?.restInInterior()}
          onSave={() => engineRef.current?.manualSave()}
          onOpenGarage={(label) => setGarageTitle(label)}
          onExitInterior={() => engineRef.current?.exitInterior()}
          onSetAppearance={(patch) => engineRef.current?.setAppearance(patch)}
        />
      )}

      {storyActive && hud.phase === 'playing' && !hud.dialogue?.active && (
        <StoryOverlay
          muted={hud.muted}
          voiceEnabled={hud.voiceEnabled}
          subtitlesEnabled={hud.subtitlesEnabled}
          voiceState={hud.voiceState}
          onSpeakBeat={(text, speaker, role, emotion, onDone) =>
            engineRef.current?.speakStoryBeat(text, speaker, role, emotion, onDone)
          }
          onStopVoice={() => engineRef.current?.stopVoiceover()}
          onFinish={() => setStoryActive(false)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
