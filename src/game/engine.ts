import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  CharacterAppearance,
  DEFAULT_APPEARANCE,
  DistrictId,
  GameNotification,
  GamePhase,
  GRAPHICS_PROFILES,
  GraphicsQuality,
  HudSnapshot,
  InputState,
  InteriorState,
  TimePreset,
  VEHICLE_SPECS,
  VehicleKind,
  VoiceEmotion,
  VoiceRole,
  VoiceStateHud,
  WeatherMode,
  WorldPoint,
} from './types';
import { MaterialLibrary } from './rendering/materials';
import {
  effectiveConfig,
  GraphicsSettings,
  loadGraphicsOverrides,
  resolveGraphicsSettings,
  saveGraphicsOverrides,
} from './rendering/graphicsSettings';
import { PostPipeline } from './rendering/postProcessing';
import { SkyReflection } from './rendering/skyReflection';
import { EnvironmentSystem } from './systems/environment';
import { AudioSystem } from './systems/audio';
import { WorldManager } from './world/worldManager';
import { DISTRICTS, INTERACTABLE_POIS, getDistrictAt } from './world/districts';
import { PlayerController } from './entities/player';
import { DrivableVehicle } from './entities/vehicles';
import { LivingCitySystem, NpcInfo } from './entities/traffic';
import { AerialTrafficSystem } from './entities/aircraft';
import { DriftEffectsSystem } from './systems/driftEffects';
import { CrashEffectsSystem } from './systems/crashEffects';
import { RuntimeGuard } from './systems/runtimeGuard';
import { VoiceoverSystem } from './systems/voiceover';
import { DialogueActionResult, DialogueSystem } from './systems/dialogueSystem';
import { EconomySystem, PROPERTIES, SHOPS } from './systems/economy';
import { MissionSystem } from './systems/missions';
import { CrimePoliceSystem } from './systems/crimePolice';
import { WorldEventsSystem } from './systems/worldEvents';
import { SaveDataV2, loadSaveData, persistSaveData, sanitizeAppearance } from './systems/saveSystem';
import { chunkKey } from './world/worldConfig';
import { groundHeightAt } from './world/terrain';

const STORAGE_KEY_INTRO_SEEN = 'undercity_intro_seen_v1';

const _camTarget = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _introPos = new THREE.Vector3();
const _introLook = new THREE.Vector3();
const _blendFromPos = new THREE.Vector3();
const _blendFromLook = new THREE.Vector3();
const _dlgCamGoal = new THREE.Vector3();
const _dlgCamTarget = new THREE.Vector3();
const EMPTY_VEHICLES: HudSnapshot['nearbyVehicles'] = [];
const EMPTY_DISTRICTS: DistrictId[] = [];
const EMPTY_ROUTE: WorldPoint[] = [];
const EMPTY_MISSIONS: HudSnapshot['missionsSummary'] = [];
const EMPTY_NOTIFS: GameNotification[] = [];
const EMPTY_STRINGS: string[] = [];
const EMPTY_POLICE: WorldPoint[] = [];
const EMPTY_LEDGER: HudSnapshot['ledger'] = [];
const EMPTY_WORLD_VEHICLES: HudSnapshot['worldVehicles'] = [];

function sstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function nextYield(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class UndercityEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private readonly mats: MaterialLibrary;
  private readonly env: EnvironmentSystem;
  private readonly audio: AudioSystem;
  public readonly world: WorldManager;
  private readonly player: PlayerController;
  private readonly livingCity: LivingCitySystem;
  private readonly aerial: AerialTrafficSystem;
  private readonly driftFx: DriftEffectsSystem;
  private readonly crashFx: CrashEffectsSystem;
  private readonly guard = new RuntimeGuard();
  private readonly voiceover = new VoiceoverSystem();
  private readonly dialogue = new DialogueSystem();
  private readonly economy: EconomySystem;
  private readonly missions: MissionSystem;
  private readonly crimePolice: CrimePoliceSystem;
  private readonly worldEvents: WorldEventsSystem;
  private readonly saveData: SaveDataV2;
  private readonly vehicles: DrivableVehicle[] = [];
  private voiceEnabled = true;
  private subtitlesEnabled = true;
  private voiceVolume = 0.92;
  private voiceState: VoiceStateHud = {
    status: 'idle',
    speaker: '',
    role: 'narrator',
    emotion: 'neutral',
    text: '',
    channel: 'ambient',
    source: 'text',
    level: 0,
    progress: 0,
  };
  private dialogueBlend = 0;
  private dialogueNpcPos = { x: 0, y: 0, z: 0 };
  private dialogueLastEmitAt = 0;
  private cameraShake = 0;
  private smokeTimer = 0;
  private hitstopTimer = 0;
  private raceLapActive = false;
  private raceLapTime = 0;
  private raceBestLap: number | null = null;
  private lastGatePassAt = 0;
  private health = 100;
  private readonly maxHealth = 100;
  private activeInterior: InteriorState | null = null;
  private notifications: GameNotification[] = [];
  private modalOpen = false;
  private saveOk = true;
  private lastSavedAt: number | null = null;
  private autosaveTimer = 0;
  private lastSpeedCrimeAt = 0;
  private lastNotifId = 0;
  private appearance: CharacterAppearance = { ...DEFAULT_APPEARANCE };

  private activeVehicle: DrivableVehicle | null = null;
  private started = false;
  private phase: GamePhase = 'loading';
  private loadProgress = 5;
  private loadStatus = 'Şehir hazırlanıyor...';
  private introTime = 0;
  private readonly introDuration = 22.0;
  private skipIntroAuto = false;
  private introSeen = false;
  private bootRunning = false;
  private playBlend = 1; // <1 blends smoothly from menu camera into gameplay camera
  private baseExposure = 1.16;

  private quality: GraphicsQuality;
  private gfxOverrides = loadGraphicsOverrides();
  private post: PostPipeline | null = null;
  private studioEnv: THREE.WebGLRenderTarget | null = null;
  private skyReflection: SkyReflection | null = null;
  private weather: WeatherMode = 'clear';
  private timeOfDay = 21.85; // Glowing nocturnal metropolis for cinematic intro & menu
  private autoTime = true;
  private cameraMode: CameraMode = 'follow';
  private cameraYaw = Math.PI; // looking down boulevard toward skyline
  private cameraPitch = 0.24;
  private introOrbit = 0.62;

  private readonly discovered = new Set<DistrictId>(['downtown']);
  private gpsTargetName: string | null = null;
  private gpsTargetPos: WorldPoint | null = null;
  private gpsRoute: WorldPoint[] = [];
  private gpsRerouteTimer = 0;
  private readonly totalRoadKm: number;

  private readonly input: InputState = {
    forward: 0,
    backward: 0,
    left: 0,
    right: 0,
    jump: false,
    sprint: false,
    handbrake: false,
    horn: false,
    joyX: 0,
    joyY: 0,
  };

  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private lastTime = 0;
  private hudTimer = 0;
  private fpsSamples = 0;
  private fpsAcc = 0;
  private currentFps = 60;
  private currentFrameMs = 16.6;
  private nightFactor = 0;
  private mouseDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private lastStreamKey = '';
  private lastFov = 60;
  private introTickCb: ((t: number, duration: number) => void) | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly onHudUpdate: (snap: HudSnapshot) => void,
    private readonly onOpenGarage: (poiLabel: string, poiKind: string) => void,
    private readonly onOpenShop?: (shopId: string) => void,
    private readonly onOpenProperty?: (propertyId: string) => void,
    private readonly onContextLostChange?: (lost: boolean) => void
  ) {
    this.isSoftwareGl = detectSoftwareWebGL();
    const loaded = loadSaveData();
    this.saveData = loaded.data;
    this.lastSavedAt = loaded.data.savedAt;
    this.quality = this.loadInitialQuality();
    this.health = loaded.data.health;
    this.autoTime = loaded.data.settings.autoTime;
    this.skipIntroAuto = loaded.data.settings.skipIntroAuto;
    this.raceBestLap = loaded.data.bestRaceLap;
    for (const id of loaded.data.discoveredDistricts) {
      this.discovered.add(id);
    }
    this.loadIntroPrefs();

    const cfg = this.graphicsConfig();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.22; // Opens smoothly out of darkness on intro reveal
    this.renderer.setPixelRatio(this.basePixelRatio());
    this.renderer.info.autoReset = false; // counted per frame across all post passes
    this.renderer.shadowMap.enabled = cfg.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // Enabled cleanly once boot finishes
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.55, cfg.cameraFar);

    const maxAniso = Math.min(
      this.quality === 'low' ? 2 : 4,
      this.renderer.capabilities.getMaxAnisotropy()
    );
    this.mats = new MaterialLibrary(maxAniso);
    this.env = new EnvironmentSystem(this.scene, cfg);
    this.applyReflections();
    this.rebuildPost();
    this.audio = new AudioSystem();
    this.world = new WorldManager(this.scene, this.mats);
    this.totalRoadKm = this.world.roads.getTotalRoadKm();
    this.player = new PlayerController(this.mats.contactShadowTex);
    this.scene.add(this.player.group);
    void this.player.loadCharacterModel(maxAniso);

    // Spawn player on open Central Plaza facing the skyline & parked vehicles
    this.player.resetAt(0, 12);
    this.player.heading = Math.PI;

    // Spawn starter drivable vehicles right nearby (Coupe, Sedan, Motorcycle)
    this.spawnStarterVehicles();

    // Lightweight system shells; heavy chunks/traffic populate progressively inside boot()
    this.livingCity = new LivingCitySystem(this.world.roads, this.scene);
    this.aerial = new AerialTrafficSystem(this.scene);
    this.driftFx = new DriftEffectsSystem(this.scene, this.isSoftwareGl ? 24 : 52);
    this.crashFx = new CrashEffectsSystem(this.scene, this.isSoftwareGl ? 36 : 72);
    this.guard.attach();

    // Core open-world gameplay systems wired directly onto the existing island world
    this.economy = new EconomySystem(
      this.saveData.cash,
      this.saveData.reputation,
      this.saveData.ownedItemIds,
      this.saveData.ownedPropertyIds,
      this.saveData.claimedRewardIds
    );
    this.missions = new MissionSystem(this.saveData.completedMissionIds);
    this.crimePolice = new CrimePoliceSystem(this.world.roads, this.scene, this.saveData.crimeCount);
    this.worldEvents = new WorldEventsSystem(
      this.world.roads,
      this.scene,
      this.saveData.completedEventCount
    );

    // Restore persisted audio preferences safely (AudioContext still waits for gesture)
    this.audio.setVolumes(
      this.saveData.settings.masterVolume,
      this.saveData.settings.sfxVolume,
      this.saveData.settings.ambienceVolume
    );
    this.audio.setMuted(this.saveData.settings.muted);
    this.voiceEnabled = this.saveData.settings.voiceEnabled;
    this.subtitlesEnabled = this.saveData.settings.subtitlesEnabled;
    this.voiceVolume = this.saveData.settings.voiceVolume;
    this.voiceover.setEnabled(this.voiceEnabled);
    this.voiceover.setVolume(this.voiceVolume * this.saveData.settings.masterVolume);
    this.voiceover.setMuted(this.saveData.settings.muted);
    this.voiceover.setStateListener((state) => {
      this.voiceState = state;
      if (this.dialogue.isActive()) {
        this.dialogue.syncVoiceState(state.status, state.source);
      }
      const nowMs = performance.now();
      if (state.status !== 'speaking' || nowMs - this.dialogueLastEmitAt > 120) {
        this.dialogueLastEmitAt = nowMs;
        if (!this.disposed) this.emitHud();
      }
    });
    this.appearance = sanitizeAppearance(this.saveData.appearance);
    this.player.applyAppearance(this.appearance);
    for (let i = 0; i < this.vehicles.length; i++) {
      this.vehicles[i].syncRiderAppearance(this.appearance);
    }

    if (loaded.recovered) {
      this.pushNotification(
        'Kayıt Kurtarıldı',
        'Önceki kayıt okunamadı ve güvenli varsayılanlarla yeniden oluşturuldu.',
        'warning'
      );
    } else if (loaded.migrated) {
      this.pushNotification(
        'İlerleme Aktarıldı',
        'Önceki keşifleriniz ve ayarlarınız yeni kayıt sistemine taşındı.',
        'info'
      );
    }

    // Defer AudioContext creation until user gesture so startup stays hitch-free
    this.bindEvents();
    this.emitHud();
    this.lastTime = performance.now();
    this.tick();
  }

  public setIntroTickListener(cb: ((t: number, duration: number) => void) | null): void {
    this.introTickCb = cb;
  }

  private setCameraFov(fov: number): void {
    if (Math.abs(fov - this.lastFov) > 0.02) {
      this.lastFov = fov;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private loadIntroPrefs(): void {
    try {
      this.introSeen = localStorage.getItem(STORAGE_KEY_INTRO_SEEN) === '1';
    } catch {
      this.introSeen = false;
    }
  }

  /**
   * Real progressive startup loader reporting authentic progress per built 3D chunk,
   * traffic fleet initialization, map atlas rasterization, and shader compilation.
   */
  public async boot(): Promise<void> {
    if (this.bootRunning || this.disposed) return;
    this.bootRunning = true;

    try {
      const cfg = this.graphicsConfig();
      this.loadProgress = 12;
      this.loadStatus = 'Atmosfer ve ışıklandırma hazırlanıyor...';
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      this.loadProgress = 22;
      this.loadStatus = 'Şehir yol ağı ve arazi taranıyor...';
      const pending = this.world.getPendingChunkCoords(this.player.x, this.player.z, cfg.chunkRadius);
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      const total = Math.max(1, pending.length);
      let failedChunks = 0;
      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        try {
          this.world.buildSingleChunk(item.cx, item.cz, cfg.treesPerChunkFactor);
        } catch (err) {
          // One malformed/over-budget chunk must not strand the whole game on its loading screen.
          failedChunks++;
          this.guard.recordError(
            `Chunk ${item.cx},${item.cz}: ${err instanceof Error ? err.message : String(err)}`
          );
          console.error('UNDERCITY chunk build failed:', item.cx, item.cz, err);
        }
        const frac = (i + 1) / total;
        this.loadProgress = Math.round(24 + frac * 54);
        this.loadStatus = failedChunks > 0
          ? `Şehir yükleniyor; bazı bölgeler yeniden denenecek (${i + 1}/${total})...`
          : `Şehir bölgeleri yükleniyor (${i + 1}/${total})...`;
        this.emitHud();
        await nextYield();
        if (this.disposed) return;
      }

      this.loadProgress = 80;
      this.loadStatus = 'Trafik filosu ve yayalar şehre yerleştiriliyor...';
      this.livingCity.setCounts(cfg.trafficCount, cfg.npcCount, this.player.x, this.player.z);
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      this.applyTextureFiltering();
      this.loadProgress = 90;
      this.loadStatus = 'Gölgelendiriciler ve aydınlatma hazırlanıyor...';
      // Prime environment, night materials, traffic lights & parked vehicles once before shader compile
      const envState = this.env.update(0.016, this.scene, this.timeOfDay, this.weather, this.player.x, this.player.y, this.player.z, 0);
      this.nightFactor = envState.nightFactor;
      this.mats.updateAtmosphere(envState.nightFactor, envState.wetness, 0);
      const lightPhase = this.livingCity.update(0.016, this.player.x, this.player.z, this.nightFactor, this.world);
      this.mats.updateTrafficLights(lightPhase);
      for (let i = 0; i < this.vehicles.length; i++) {
        this.vehicles[i].update(0.016, null, this.world, this.nightFactor, false);
      }
      this.camera.position.set(0, 132, 310);
      this.camera.lookAt(0, 30, -100);
      this.setCameraFov(52);
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      // Shader compilation is an optimization only: mobile/WebGL driver failures must not
      // prevent the already-created world, starter motorcycle, or controls from becoming usable.
      if (!this.isSoftwareGl && !this.contextLost) {
        try {
          this.renderer.compile(this.scene, this.camera);
        } catch (err) {
          this.guard.recordError(`Shader warmup: ${err instanceof Error ? err.message : String(err)}`);
          console.warn('UNDERCITY shader warmup skipped:', err);
        }
      }

      // Warm up GPU shadow map & render pipeline behind the loading veil when supported.
      this.loadProgress = 96;
      this.loadStatus = 'İlk kare hazırlanıyor...';
      if (!this.contextLost) {
        try {
          if (this.renderer.shadowMap.enabled) {
            this.renderer.shadowMap.needsUpdate = true;
          }
          this.drawFrame();
        } catch (err) {
          this.guard.recordError(`First frame warmup: ${err instanceof Error ? err.message : String(err)}`);
          console.warn('UNDERCITY first-frame warmup skipped:', err);
        }
      }
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      if (!this.contextLost) {
        try {
          this.drawFrame();
        } catch (err) {
          this.guard.recordError(`Second frame warmup: ${err instanceof Error ? err.message : String(err)}`);
          console.warn('UNDERCITY second-frame warmup skipped:', err);
        }
      }
      await nextYield();
      if (this.disposed) return;

      this.loadProgress = 100;
      this.loadStatus = 'Şehir hazır.';
      this.emitHud();
      await nextYield();
      if (this.disposed) return;

      this.renderer.shadowMap.autoUpdate = this.renderer.shadowMap.enabled;
      this.audio.resetIntroCues();
      this.lastTime = performance.now();
      this.hudTimer = 0;

      if (this.introSeen && this.skipIntroAuto) {
        this.phase = 'menu';
        this.renderer.toneMappingExposure = this.baseExposure;
      } else {
        this.phase = 'intro';
        this.introTime = 0;
        this.renderer.toneMappingExposure = 0.04;
        try {
          localStorage.setItem(STORAGE_KEY_INTRO_SEEN, '1');
          this.introSeen = true;
        } catch {
          // ignore storage errors
        }
      }
      this.emitHud();
    } catch (err) {
      // Last-resort startup recovery: don't leave the player trapped behind the loading veil.
      // Keep all entities and saved progress already created; report the original error for diagnosis.
      const message = err instanceof Error ? err.message : String(err);
      this.guard.recordError(`World boot: ${message}`);
      console.error('UNDERCITY boot recovered after startup error:', err);
      if (!this.disposed) {
        this.loadProgress = 100;
        this.loadStatus = 'Şehir kısmi yüklemeyle açıldı.';
        this.phase = 'menu';
        this.renderer.toneMappingExposure = this.baseExposure;
        this.audio.resetIntroCues();
        this.emitHud();
      }
    } finally {
      this.bootRunning = false;
    }
  }

  private loadInitialQuality(): GraphicsQuality {
    const saved = this.saveData.settings.quality;
    if (saved && saved in GRAPHICS_PROFILES) return saved;
    const isSmall = window.innerWidth < 768;
    if (this.isSoftwareGl || isSmall) return 'low';
    return 'medium';
  }

  private saveNow(): boolean {
    const vols = this.audio.getVolumes();
    const payload: SaveDataV2 = {
      version: 2,
      savedAt: Date.now(),
      cash: this.economy.cash,
      reputation: this.economy.reputation,
      health: Math.round(this.health),
      discoveredDistricts: Array.from(this.discovered),
      completedMissionIds: this.missions.getCompletedIds(),
      claimedRewardIds: this.economy.getClaimedRewardIds(),
      ownedItemIds: Array.from(this.economy.ownedItems),
      ownedPropertyIds: Array.from(this.economy.ownedProperties),
      completedEventCount: this.worldEvents.getCompletedCount(),
      crimeCount: this.crimePolice.crimeCount,
      bestRaceLap: this.raceBestLap,
      appearance: { ...this.appearance },
      settings: {
        quality: this.quality,
        muted: this.audio.isMuted(),
        masterVolume: vols.master,
        sfxVolume: vols.sfx,
        ambienceVolume: vols.ambience,
        autoTime: this.autoTime,
        skipIntroAuto: this.skipIntroAuto,
        voiceEnabled: this.voiceEnabled,
        subtitlesEnabled: this.subtitlesEnabled,
        voiceVolume: this.voiceVolume,
      },
    };
    const result = persistSaveData(payload);
    this.saveOk = result.ok;
    this.lastSavedAt = result.savedAt;
    return result.ok;
  }

  private zeroInputs(): void {
    this.input.forward = 0;
    this.input.backward = 0;
    this.input.left = 0;
    this.input.right = 0;
    this.input.jump = false;
    this.input.sprint = false;
    this.input.handbrake = false;
    this.input.horn = false;
    this.input.joyX = 0;
    this.input.joyY = 0;
    this.mouseDragging = false;
  }

  private spawnStarterVehicles(): void {
    const starter: Array<{ id: string; kind: VehicleKind; x: number; z: number; h: number; color: number }> = [
      { id: 'v-coupe-spawn', kind: 'coupe', x: -7, z: -2, h: Math.PI, color: 0xb91c1c },
      { id: 'v-moto-spawn', kind: 'moto', x: 7, z: -2, h: Math.PI, color: 0xdc2626 },
      { id: 'v-sedan-spawn', kind: 'sedan', x: -16, z: -18, h: Math.PI / 2, color: 0x3b4452 },
      // Extra parked vehicles across dealership, airport, SW harbor & east raceway
      { id: 'v-coupe-dealer', kind: 'coupe', x: -382, z: 912, h: 0.4, color: 0x1d2d4e },
      { id: 'v-moto-dealer', kind: 'moto', x: -362, z: 914, h: -0.3, color: 0xdc2626 },
      { id: 'v-coupe-race', kind: 'coupe', x: 3610, z: -15, h: Math.PI / 2, color: 0xb91c1c },
      { id: 'v-sedan-airport', kind: 'sedan', x: -3320, z: -492, h: Math.PI / 2, color: 0x8f98a6 },
      { id: 'v-moto-marina', kind: 'moto', x: -2520, z: 2220, h: 0, color: 0x9a4b26 },
    ];
    for (const s of starter) {
      const v = new DrivableVehicle(s.id, s.kind, s.x, s.z, s.h, s.color, this.mats.contactShadowTex);
      this.vehicles.push(v);
      this.scene.add(v.group);
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('undercity:sw-updating', this.onAppUpdating);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  // The PWA reloads the page right after this event; keep the latest progress.
  private onAppUpdating = (): void => {
    this.saveNow();
  };

  private onWindowBlur = (): void => {
    this.zeroInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.zeroInputs();
      this.voiceover.setPaused(true);
    } else {
      this.voiceover.setPaused(false);
      this.lastTime = performance.now();
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.onContextLostChange?.(true);
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.lastTime = performance.now();
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    // GPU-baked maps and render targets do not survive a context loss.
    this.applyReflections();
    this.rebuildPost();
    this.onContextLostChange?.(false);
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
      return;
    }
    if (!this.started || this.modalOpen || this.dialogue.isActive()) return;
    this.audio.unlock();
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = 1;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.backward = 1;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = 1;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = 1;
        break;
      case 'Space':
        e.preventDefault();
        if (!this.activeVehicle && !this.input.jump) {
          this.player.queueJump();
        }
        this.input.jump = true;
        this.input.handbrake = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.sprint = true;
        break;
      case 'KeyE':
        this.pressInteract();
        break;
      case 'KeyC':
        this.cycleCamera();
        break;
      case 'KeyH':
        this.triggerHorn();
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = 0;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.backward = 0;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = 0;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = 0;
        break;
      case 'Space':
        this.input.jump = false;
        this.input.handbrake = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.sprint = false;
        break;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.started || this.modalOpen || e.button !== 0) return;
    this.audio.unlock();
    this.mouseDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.mouseDragging || !this.started || this.modalOpen) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.addCameraDrag(dx, dy);
  };

  private onMouseUp = (): void => {
    this.mouseDragging = false;
  };

  // --- Public API for React UI ---

  public startGame(spawn?: { x: number; z: number; timeOfDay?: number }): void {
    if (this.disposed || this.phase === 'loading' || this.phase === 'playing') return;
    this.audio.unlock();
    this.audio.playUiClick(true);

    if (spawn) {
      if (typeof spawn.timeOfDay === 'number') {
        this.timeOfDay = spawn.timeOfDay;
        this.weather = 'clear';
      }
      const distFromCurrent = Math.hypot(spawn.x - this.player.x, spawn.z - this.player.z);
      const isCentralPlaza = Math.hypot(spawn.x, spawn.z - 12) < 20;
      if (!isCentralPlaza && distFromCurrent > 30) {
        this.teleportTo(spawn.x, spawn.z);
        // Snap camera straight behind the player when spawning far from Central Plaza
        this.playBlend = 1;
        this.camera.position.set(
          this.player.x - Math.sin(this.cameraYaw) * 9,
          this.player.y + 4.2,
          this.player.z - Math.cos(this.cameraYaw) * 9
        );
        this.camera.lookAt(this.player.x, this.player.y + 1.5, this.player.z);
      } else {
        _blendFromPos.copy(this.camera.position);
        _blendFromLook.set(0, 26, -42);
        this.playBlend = 0;
      }
    } else {
      _blendFromPos.copy(this.camera.position);
      _blendFromLook.set(0, 26, -42);
      this.playBlend = 0;
    }

    this.started = true;
    this.phase = 'playing';
    this.renderer.toneMappingExposure = this.baseExposure;
    this.emitHud();
  }

  public skipIntro(): void {
    if (this.disposed || this.phase !== 'intro') return;
    this.audio.unlock();
    this.audio.playUiClick(false);
    this.phase = 'menu';
    this.renderer.toneMappingExposure = this.baseExposure;
    this.emitHud();
  }

  public replayIntro(): void {
    if (this.disposed || this.phase === 'loading' || this.phase === 'intro') return;
    this.audio.unlock();
    this.audio.playUiClick(false);
    this.audio.resetIntroCues();
    this.started = false;
    this.phase = 'intro';
    this.introTime = 0;
    this.timeOfDay = 21.85;
    this.weather = 'clear';
    this.renderer.toneMappingExposure = 0.04;
    this.emitHud();
  }

  public exitToMenu(): void {
    if (this.disposed || this.phase === 'menu' || this.phase === 'loading') return;
    this.audio.playUiClick(false);
    this.closeDialogue('cancelled');
    this.voiceover.stop();
    if (this.activeVehicle) {
      this.activeVehicle.occupied = false;
      this.activeVehicle.speed = 0;
      this.activeVehicle = null;
      this.player.setVisible(true);
    }
    this.zeroInputs();
    this.audio.silencePoliceSiren();
    this.started = false;
    this.phase = 'menu';
    this.renderer.toneMappingExposure = this.baseExposure;
    this.emitHud();
  }

  public setSkipIntroAuto(skip: boolean): void {
    this.skipIntroAuto = skip;
    this.saveNow();
    this.emitHud();
  }

  public unlockAudioFromGesture(): void {
    if (this.audio.isMuted()) {
      this.audio.setMuted(false);
    } else {
      this.audio.unlock();
    }
    this.emitHud();
  }

  public playUiHover(): void {
    this.audio.playUiHover();
  }

  public playUiClick(confirm = false): void {
    this.audio.playUiClick(confirm);
  }

  public isSoftwareRendering(): boolean {
    return this.isSoftwareGl;
  }

  public addCameraDrag(dx: number, dy: number): void {
    this.cameraYaw -= dx * 0.0052;
    this.cameraPitch = Math.max(-0.08, Math.min(0.88, this.cameraPitch + dy * 0.0042));
  }

  public setJoystick(jx: number, jy: number): void {
    this.input.joyX = Math.max(-1, Math.min(1, jx));
    this.input.joyY = Math.max(-1, Math.min(1, jy));
  }

  public setTouchControl(control: 'jump' | 'sprint' | 'handbrake' | 'forward' | 'backward' | 'left' | 'right', active: boolean): void {
    this.audio.unlock();
    if (control === 'jump') {
      if (active && !this.activeVehicle) this.player.queueJump();
      this.input.jump = active;
    } else if (control === 'sprint') this.input.sprint = active;
    else if (control === 'handbrake') this.input.handbrake = active;
    else if (control === 'forward') this.input.forward = active ? 1 : 0;
    else if (control === 'backward') this.input.backward = active ? 1 : 0;
    else if (control === 'left') this.input.left = active ? 1 : 0;
    else if (control === 'right') this.input.right = active ? 1 : 0;
  }

  public triggerHorn(): void {
    this.audio.unlock();
    this.audio.playHorn();
  }

  public setQuality(q: GraphicsQuality): void {
    if (this.quality === q && Object.keys(this.gfxOverrides).length === 0) return;
    this.quality = q;
    // Picking a preset resets the individual options to that preset.
    this.gfxOverrides = {};
    saveGraphicsOverrides(this.gfxOverrides);
    this.applyGraphics(true);
    this.saveNow();
    this.emitHud();
  }

  public setGraphics(patch: Partial<GraphicsSettings>): void {
    this.gfxOverrides = { ...this.gfxOverrides, ...patch };
    saveGraphicsOverrides(this.gfxOverrides);
    this.applyGraphics(false);
    this.emitHud();
  }

  private graphicsSettings(): GraphicsSettings {
    return resolveGraphicsSettings(this.quality, this.gfxOverrides);
  }

  private graphicsConfig() {
    return effectiveConfig(this.quality, this.graphicsSettings());
  }

  private basePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const max = GRAPHICS_PROFILES[this.quality].pixelRatioMax;
    return Math.min(window.devicePixelRatio, max) * this.graphicsSettings().renderScale;
  }

  private setRenderRatio(ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    const size = this.renderer.getSize(new THREE.Vector2());
    this.post?.setSize(size.x, size.y, ratio);
  }

  private applyGraphics(rebuildWorld: boolean): void {
    const cfg = this.graphicsConfig();
    this.setRenderRatio(this.basePixelRatio());
    this.camera.far = cfg.cameraFar;
    this.camera.updateProjectionMatrix();
    this.env.applyGraphicsConfig(cfg, this.isSoftwareGl);

    const shadows = cfg.shadows && !this.isSoftwareGl;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      // Shadow support is compiled into each shader, so they must be rebuilt.
      this.scene.traverse((obj) => {
        const material = (obj as THREE.Mesh).material;
        if (Array.isArray(material)) material.forEach((m) => (m.needsUpdate = true));
        else if (material) material.needsUpdate = true;
      });
    }
    this.renderer.shadowMap.autoUpdate = shadows;
    this.renderer.shadowMap.needsUpdate = shadows;

    this.applyReflections();
    this.rebuildPost();
    this.applyTextureFiltering();

    if (rebuildWorld) {
      this.world.rebuildAllLoaded(cfg.chunkRadius, cfg.treesPerChunkFactor, this.focusX(), this.focusZ());
      this.livingCity.setCounts(cfg.trafficCount, cfg.npcCount, this.focusX(), this.focusZ());
    }
  }

  private applyTextureFiltering(): void {
    const level = Math.min(this.graphicsSettings().textureFiltering, this.renderer.capabilities.getMaxAnisotropy());
    this.scene.traverse((obj) => {
      const material = (obj as THREE.Mesh).material;
      if (!material) return;
      for (const m of Array.isArray(material) ? material : [material]) {
        const std = m as THREE.MeshStandardMaterial;
        for (const tex of [std.map, std.emissiveMap, std.roughnessMap, std.bumpMap]) {
          if (tex && tex.anisotropy !== level) {
            tex.anisotropy = level;
            tex.needsUpdate = true;
          }
        }
      }
    });
  }

  private applyReflections(): void {
    this.skyReflection?.dispose();
    this.skyReflection = null;
    this.studioEnv?.dispose();
    this.studioEnv = null;
    this.scene.environment = null;
    const level = this.graphicsSettings().reflections;
    if (this.isSoftwareGl || level === 'off') return;

    if (level === 'sky') {
      this.skyReflection = new SkyReflection(this.renderer, this.env.skyMaterial);
      this.scene.environment = this.skyReflection.update(this.timeOfDay, this.weather, performance.now() * 0.001);
      return;
    }
    // Studio environment map for crisp metallic & glass skyscraper reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.studioEnv = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.studioEnv.texture;
    room.dispose();
    pmrem.dispose();
  }

  private rebuildPost(): void {
    this.post?.dispose();
    this.post = null;
    this.env.setLinearSkyOutput(false);
    const s = this.graphicsSettings();
    if (this.isSoftwareGl || !s.postProcessing) return;
    try {
      this.post = new PostPipeline(this.renderer, this.scene, this.camera, s);
      this.env.setLinearSkyOutput(true);
    } catch (err) {
      this.guard.recordError(`Post-processing: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private drawFrame(): void {
    this.renderer.info.reset();
    if (this.post) this.post.render(this.timeOfDay, performance.now() * 0.001);
    else this.renderer.render(this.scene, this.camera);
  }

  public setWeather(w: WeatherMode): void {
    this.weather = w;
    this.emitHud();
  }

  public setTimeOfDay(hour: number): void {
    this.timeOfDay = ((hour % 24) + 24) % 24;
    this.emitHud();
  }

  public setTimePreset(preset: TimePreset): void {
    const map: Record<TimePreset, number> = {
      dawn: 6.4,
      day: 13.0,
      sunset: 18.2,
      night: 22.8,
    };
    this.timeOfDay = map[preset];
    this.emitHud();
  }

  public setAutoTime(enabled: boolean): void {
    this.autoTime = enabled;
    this.saveNow();
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.voiceover.setMuted(nextMuted);
    this.saveNow();
    this.emitHud();
  }

  public setVolumes(master: number, sfx: number, ambience: number): void {
    this.audio.unlock();
    this.audio.setVolumes(master, sfx, ambience);
    this.voiceover.setVolume(this.voiceVolume * master);
    this.saveNow();
    this.emitHud();
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    this.voiceover.setEnabled(enabled);
    if (!enabled && this.dialogue.isActive()) {
      this.dialogue.syncVoiceState('idle', 'text');
    }
    this.saveNow();
    this.emitHud();
  }

  public setSubtitlesEnabled(enabled: boolean): void {
    this.subtitlesEnabled = enabled;
    this.saveNow();
    this.emitHud();
  }

  public setVoiceVolume(volume: number): void {
    this.audio.unlock();
    this.voiceVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.92));
    this.voiceover.setVolume(this.voiceVolume * this.audio.getVolumes().master);
    this.saveNow();
    this.emitHud();
  }

  public speakStoryBeat(
    text: string,
    speaker: string,
    role?: VoiceRole,
    emotion?: VoiceEmotion,
    onDone?: () => void
  ): void {
    const resolvedRole: VoiceRole =
      role ?? (speaker === 'Selin' ? 'selin' : speaker === 'Kerem' ? 'kerem' : 'narrator');
    const resolvedEmotion: VoiceEmotion =
      emotion ?? (speaker === 'Selin' || speaker === 'Kerem' ? 'serious' : 'calm');
    this.voiceover.speak(text, {
      speaker,
      role: resolvedRole,
      emotion: resolvedEmotion,
      channel: 'story',
      acoustic: 'street',
      interrupt: true,
      onEnd: (completed) => {
        if (completed && onDone) onDone();
      },
    });
  }

  public stopVoiceover(): void {
    this.voiceover.stop();
  }

  private applyDialogueEffects(effect: DialogueActionResult['effect']): void {
    if (!effect) return;
    if (effect.cashDelta) {
      if (effect.cashDelta > 0) {
        this.economy.grantReward(effect.cashDelta, 0, 'Diyalog Kazancı', `dlg-cash-${Date.now()}`);
      } else {
        this.economy.cash = Math.max(0, this.economy.cash + effect.cashDelta);
      }
    }
    if (effect.repDelta) {
      this.economy.reputation = Math.max(0, this.economy.reputation + effect.repDelta);
    }
    if (effect.wantedDelta) {
      if (effect.wantedDelta < 0) {
        this.crimePolice.wantedHeat = Math.max(0, this.crimePolice.wantedHeat + effect.wantedDelta);
        if (this.crimePolice.wantedHeat <= 1) {
          this.crimePolice.clearWanted();
          this.audio.silencePoliceSiren();
        } else {
          this.crimePolice.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.crimePolice.wantedHeat / 100)));
        }
      } else {
        this.crimePolice.reportCrime('evasion', 1, this.focusX(), this.focusZ(), true, false);
      }
    }
    if (effect.gpsTarget) {
      this.setGpsDestination(effect.gpsTarget.x, effect.gpsTarget.z, effect.gpsTarget.name);
      this.pushNotification('GPS Güncellendi', effect.gpsTarget.name, 'info');
    }
  }

  private handleDialogueAction(res: DialogueActionResult | null): void {
    if (!res) return;
    if (res.effect) this.applyDialogueEffects(res.effect);
    if (res.endedReason) {
      this.voiceover.stop(false);
      this.player.setDialogueState(false, false, 'neutral', 0, 0, 0);
      this.livingCity.setDialogueTarget(null, false, 'neutral', 0);
      this.emitHud();
      return;
    }
    if (res.speak) {
      const seqAtStart = this.dialogue.getSessionSeq();
      const speakerInfo = res.speak;
      const npcId = this.dialogue.getActiveNpcId();
      const npcPos = npcId ? this.livingCity.getNpcById(npcId) : null;
      if (npcPos) {
        this.dialogueNpcPos.x = npcPos.x;
        this.dialogueNpcPos.y = npcPos.y;
        this.dialogueNpcPos.z = npcPos.z;
      }
      this.voiceover.speak(speakerInfo.text, {
        speaker: speakerInfo.speaker,
        role: speakerInfo.role,
        emotion: speakerInfo.emotion,
        channel: 'dialogue',
        acoustic: this.activeInterior ? 'indoor' : this.activeVehicle ? 'vehicle' : 'street',
        worldPos: speakerInfo.isPlayer ? null : { x: this.dialogueNpcPos.x, z: this.dialogueNpcPos.z },
        maxDistance: 24,
        interrupt: true,
        onEnd: (completed) => {
          if (!completed) return;
          if (!this.dialogue.isActive() || this.dialogue.getSessionSeq() !== seqAtStart) return;
          const next = this.dialogue.markSpeechFinished();
          this.handleDialogueAction(next);
        },
      });
    }
    this.emitHud();
  }

  public startNpcDialogue(npc: NpcInfo): void {
    if (this.dialogue.isActive()) return;
    this.audio.unlock();
    this.zeroInputs();
    this.audio.playUiClick(true);
    this.dialogueNpcPos = { x: npc.x, y: npc.y, z: npc.z };
    const distObj = getDistrictAt(this.focusX(), this.focusZ());
    const activeMission = this.missions.getActiveHud(this.focusX(), this.focusZ());
    const res = this.dialogue.startDialogue({
      npcId: npc.id,
      npcName: npc.name,
      npcRole: npc.role,
      npcVoiceRole: npc.voiceRole,
      districtName: distObj.name,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      wantedLevel: this.crimePolice.wantedLevel,
      activeMissionTitle: activeMission?.title ?? null,
      playerCash: this.economy.cash,
      playerInVehicle: this.activeVehicle !== null,
    });
    if (res) {
      this.handleDialogueAction(res);
    }
  }

  public selectDialogueChoice(choiceId: string): void {
    if (!this.dialogue.isActive()) return;
    this.audio.unlock();
    this.audio.playUiClick(true);
    const res = this.dialogue.selectChoice(choiceId);
    this.handleDialogueAction(res);
  }

  public closeDialogue(reason: 'user' | 'distance' | 'complete' | 'cancelled' = 'user'): void {
    if (!this.dialogue.isActive()) return;
    const res = this.dialogue.endDialogue(reason);
    this.handleDialogueAction(res);
  }

  public setModalOpen(open: boolean): void {
    this.modalOpen = open;
    if (open) {
      this.zeroInputs();
      if (this.dialogue.isActive()) {
        this.closeDialogue('cancelled');
      }
    }
  }

  public setPhoneOpen(open: boolean): void {
    this.player.setPhoneActive(open);
    this.audio.unlock();
    if (open) {
      this.audio.playPhoneOpen();
    } else {
      this.audio.playPhoneClose();
    }
  }

  public capturePhotoDataUrl(): string | null {
    try {
      this.audio.unlock();
      this.audio.playCameraShutter();
      this.drawFrame();
      // Downscale cleanly to keep localStorage fast & quota-safe while looking crisp inside the phone gallery
      const src = this.renderer.domElement;
      const maxW = 720;
      const scale = src.width > maxW ? maxW / src.width : 1;
      const out = document.createElement('canvas');
      out.width = Math.max(160, Math.round(src.width * scale));
      out.height = Math.max(90, Math.round(src.height * scale));
      const ctx = out.getContext('2d');
      if (!ctx) return src.toDataURL('image/jpeg', 0.72);
      ctx.drawImage(src, 0, 0, out.width, out.height);
      return out.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  }

  public setRadioState(playing: boolean, station: number, volume?: number): void {
    this.audio.unlock();
    this.audio.setRadioState(playing, station, volume);
    this.emitHud();
  }

  public playPhoneRing(style: 'klasik' | 'modern' | 'sessiz' = 'modern'): void {
    this.audio.unlock();
    this.audio.playPhoneRing(style);
  }

  public playMessagePing(): void {
    this.audio.unlock();
    this.audio.playMessagePing();
  }

  public manualSave(): boolean {
    const ok = this.saveNow();
    if (ok) {
      this.audio.playUiClick(true);
      this.pushNotification('Oyun Kaydedildi', 'İlerlemeniz cihazınıza güvenle kaydedildi.', 'success');
    } else {
      this.audio.playErrorTone();
      this.pushNotification('Kayıt Hatası', 'Tarayıcı depolama alanına yazılamadı.', 'danger');
    }
    this.emitHud();
    return ok;
  }

  public setAppearance(patch: Partial<CharacterAppearance>): CharacterAppearance {
    this.appearance = sanitizeAppearance({ ...this.appearance, ...patch });
    this.player.applyAppearance(this.appearance);
    for (let i = 0; i < this.vehicles.length; i++) {
      this.vehicles[i].syncRiderAppearance(this.appearance);
    }
    this.saveNow();
    this.audio.playUiClick(true);
    this.emitHud();
    return { ...this.appearance };
  }

  public pushNotification(
    title: string,
    message: string,
    tone: GameNotification['tone'] = 'info'
  ): void {
    this.lastNotifId++;
    this.notifications.unshift({
      id: `n-${Date.now()}-${this.lastNotifId}`,
      title,
      message,
      tone,
      createdAt: Date.now(),
      read: false,
    });
    if (this.notifications.length > 24) {
      this.notifications.length = 24;
    }
  }

  public markAllNotificationsRead(): void {
    for (let i = 0; i < this.notifications.length; i++) {
      this.notifications[i].read = true;
    }
    this.emitHud();
  }

  public startMission(id: string): { ok: boolean; message: string } {
    this.audio.unlock();
    const res = this.missions.startMission(id, this.discovered.size);
    if (!res.ok || !res.mission || !res.firstStep) {
      this.audio.playErrorTone();
      this.pushNotification('Görev Başlatılamadı', res.message, 'warning');
      this.emitHud();
      return { ok: false, message: res.message };
    }
    this.audio.playMissionChime(true);
    this.setGpsDestination(res.firstStep.x, res.firstStep.z, res.mission.title);
    this.world.setMissionMarker(res.firstStep.x, res.firstStep.z);
    this.pushNotification(`Görev: ${res.mission.title}`, res.firstStep.label, 'info');
    this.voiceover.speak(`Yeni görev başladı: ${res.mission.title}`, {
      key: 'mission_start',
      cooldownMs: 5000,
      role: 'kerem',
      emotion: 'serious',
      channel: 'mission',
      acoustic: this.activeVehicle ? 'vehicle' : 'street',
    });
    this.emitHud();
    return { ok: true, message: res.message };
  }

  public cancelMission(): void {
    const res = this.missions.cancelActiveMission();
    if (!res.ok) return;
    this.world.setMissionMarker(null, null);
    this.clearGps();
    this.audio.playUiClick(false);
    this.pushNotification(
      'Görev İptal Edildi',
      res.missionTitle ? `${res.missionTitle} iptal edildi.` : 'Aktif görev bırakıldı.',
      'warning'
    );
    this.emitHud();
  }

  public buyShopItem(itemId: string): { ok: boolean; message: string } {
    this.audio.unlock();
    const res = this.economy.purchaseItem(itemId);
    if (!res.ok || !res.item) {
      this.audio.playErrorTone();
      this.emitHud();
      return { ok: false, message: res.message };
    }
    if (res.item.healAmount) {
      this.health = Math.min(this.maxHealth, this.health + res.item.healAmount);
    }
    if (res.item.clearWanted) {
      this.crimePolice.clearWanted();
      this.audio.silencePoliceSiren();
      this.pushNotification('Aranma Temizlendi', 'Polis takibi başarıyla kırıldı.', 'success');
    }
    this.audio.playPurchase();
    this.pushNotification('Satın Alma Başarılı', res.message, 'success');
    this.saveNow();
    this.emitHud();
    return { ok: true, message: res.message };
  }

  public buyProperty(propertyId: string): { ok: boolean; message: string } {
    this.audio.unlock();
    const res = this.economy.purchaseProperty(propertyId);
    if (!res.ok || !res.property) {
      this.audio.playErrorTone();
      this.emitHud();
      return { ok: false, message: res.message };
    }
    this.audio.playMissionChime(true);
    this.pushNotification('Yeni Mülk', `${res.property.name} artık güvenli bölgeniz.`, 'success');
    this.saveNow();
    this.emitHud();
    return { ok: true, message: res.message };
  }

  public enterProperty(propertyId: string): boolean {
    const prop = PROPERTIES.find((p) => p.id === propertyId);
    if (!prop || !this.economy.ownedProperties.has(prop.id)) {
      return false;
    }
    this.zeroInputs();
    if (this.activeVehicle) {
      this.activeVehicle.speed = 0;
    }
    this.activeInterior = {
      propertyId: prop.id,
      name: prop.interiorLabel,
      exitX: this.player.x,
      exitZ: this.player.z,
      isOwned: true,
      safeZone: true,
    };
    this.audio.silencePoliceSiren();
    this.audio.playUiClick(true);
    this.emitHud();
    return true;
  }

  public exitInterior(): void {
    if (!this.activeInterior) return;
    const { exitX, exitZ } = this.activeInterior;
    this.activeInterior = null;
    if (!this.activeVehicle) {
      const safe = this.findSafeClearSpot(exitX, exitZ, this.player.heading, 0.65, 0);
      this.player.resetAt(safe.x, safe.z);
    }
    this.audio.playUiClick(false);
    this.emitHud();
  }

  /**
   * Probes candidate positions around an anchor to guarantee exiting a vehicle, spawning
   * a garage vehicle, or leaving an interior never drops entities inside a building wall.
   */
  private findSafeClearSpot(
    anchorX: number,
    anchorZ: number,
    heading: number,
    radius: number,
    offsetDist: number,
    excludeVehicleId?: string
  ): { x: number; z: number } {
    const baseY = groundHeightAt(anchorX, anchorZ) + 0.3;
    const candidates: Array<[number, number]> =
      offsetDist <= 0.1
        ? [
            [anchorX, anchorZ],
            [anchorX + 2.2, anchorZ],
            [anchorX - 2.2, anchorZ],
            [anchorX, anchorZ + 2.2],
            [anchorX, anchorZ - 2.2],
          ]
        : [
            // Driver side (left)
            [anchorX - Math.cos(heading) * offsetDist, anchorZ + Math.sin(heading) * offsetDist],
            // Passenger side (right)
            [anchorX + Math.cos(heading) * offsetDist, anchorZ - Math.sin(heading) * offsetDist],
            // Rear
            [anchorX - Math.sin(heading) * (offsetDist + 1.1), anchorZ - Math.cos(heading) * (offsetDist + 1.1)],
            // Front
            [anchorX + Math.sin(heading) * (offsetDist + 1.1), anchorZ + Math.cos(heading) * (offsetDist + 1.1)],
          ];

    for (const [cx, cz] of candidates) {
      const col = this.world.resolveCollisions(cx, cz, radius, baseY);
      if (col.collided) continue;
      let blockedByVehicle = false;
      for (let i = 0; i < this.vehicles.length; i++) {
        const veh = this.vehicles[i];
        if (veh.id === excludeVehicleId) continue;
        const vr = veh.kind === 'moto' ? 0.72 : 1.48;
        if (Math.hypot(cx - veh.x, cz - veh.z) < radius + vr) {
          blockedByVehicle = true;
          break;
        }
      }
      if (!blockedByVehicle) return { x: cx, z: cz };
    }

    const roadSafe = this.world.roads.findSafeRoadPoint(anchorX, anchorZ);
    const resolved = this.world.resolveCollisions(roadSafe.x, roadSafe.z, radius, baseY);
    return { x: resolved.x, z: resolved.z };
  }

  private checkDynamicForPlayer(x: number, z: number, radius: number): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const veh = this.vehicles[i];
      if (veh === this.activeVehicle) continue;
      const vr = veh.kind === 'moto' ? 0.75 : 1.55;
      const dx = x - veh.x;
      const dz = z - veh.z;
      const minDist = radius + vr;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
      }
    }
    const cityDyn = this.livingCity.checkPlayerCollision(x, z, radius);
    if (cityDyn.hit) {
      hit = true;
      pushX += cityDyn.pushX;
      pushZ += cityDyn.pushZ;
    }
    return { hit, pushX, pushZ };
  }

  private checkDynamicForVehicle(
    selfVeh: DrivableVehicle,
    x: number,
    z: number,
    radius: number
  ): { hit: boolean; pushX: number; pushZ: number } {
    const tCol = this.livingCity.checkVehicleCollision(x, z, radius);
    let hit = tCol.hit;
    let pushX = tCol.pushX;
    let pushZ = tCol.pushZ;

    for (let i = 0; i < this.vehicles.length; i++) {
      const other = this.vehicles[i];
      if (other === selfVeh) continue;
      const otherR = other.kind === 'moto' ? 0.72 : 1.48;
      const dx = x - other.x;
      const dz = z - other.z;
      const minDist = radius + otherR;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.65;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
        // Gently nudge parked vehicle out of overlap and keep it out of walls
        const nextOx = other.x - (dx / dist) * (minDist - dist) * 0.35;
        const nextOz = other.z - (dz / dist) * (minDist - dist) * 0.35;
        const resolvedOther = this.world.resolveCollisions(nextOx, nextOz, otherR, other.y);
        other.x = resolvedOther.x;
        other.z = resolvedOther.z;
        other.speed = (other.speed + selfVeh.speed * 0.25) * 0.5;
      }
    }
    return { hit, pushX, pushZ };
  }

  public restInInterior(): void {
    if (!this.activeInterior) return;
    this.health = this.maxHealth;
    const hadWanted = this.crimePolice.wantedLevel > 0;
    this.crimePolice.clearWanted();
    this.audio.silencePoliceSiren();
    this.audio.playMissionChime(true);
    this.pushNotification(
      'Dinlenme Tamamlandı',
      hadWanted
        ? 'Sağlığınız yenilendi ve aranma seviyeniz sıfırlandı.'
        : 'Sağlığınız tamamen yenilendi.',
      'success'
    );
    this.saveNow();
    this.emitHud();
  }

  public resolveNearbyEvent(): void {
    const res = this.worldEvents.resolveActiveEvent();
    if (!res.ok || !res.id) return;
    const mult = this.economy.getEventBonusMultiplier();
    const cash = Math.round((res.rewardCash ?? 300) * mult);
    const rep = Math.round((res.rewardRep ?? 30) * mult);
    const granted = this.economy.grantReward(cash, rep, `Olay: ${res.title ?? 'Şehir Olayı'}`, res.id);
    if (granted) {
      this.audio.playMissionChime(true);
      this.pushNotification(
        res.title ?? 'Olay Tamamlandı',
        `+$${cash.toLocaleString('tr-TR')} · +${rep} saygınlık kazanıldı.`,
        'success'
      );
      this.saveNow();
    }
    this.emitHud();
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['follow', 'far', 'hood'];
    this.cameraMode = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.emitHud();
  }

  public setGpsDestination(x: number, z: number, label: string): void {
    this.gpsTargetPos = { x, z };
    this.gpsTargetName = label;
    this.gpsRoute = this.world.roads.findRoute(this.focusX(), this.focusZ(), x, z);
    this.world.setGpsRoute(this.gpsRoute);
    this.emitHud();
  }

  public clearGps(): void {
    this.gpsTargetPos = null;
    this.gpsTargetName = null;
    this.gpsRoute = [];
    this.world.setGpsRoute([]);
    this.emitHud();
  }

  public teleportTo(x: number, z: number): void {
    const cfg = this.graphicsConfig();
    const safe = this.world.roads.findSafeRoadPoint(x, z);
    const tx = safe.x;
    const tz = safe.z;
    if (this.activeVehicle) {
      this.activeVehicle.x = tx;
      this.activeVehicle.z = tz;
      this.activeVehicle.heading = safe.heading;
      this.activeVehicle.speed = 0;
      this.activeVehicle.syncTransform();
      this.player.x = tx;
      this.player.z = tz;
      this.cameraYaw = safe.heading + Math.PI;
    } else {
      this.player.resetAt(tx, tz);
      this.player.heading = safe.heading;
      this.cameraYaw = safe.heading + Math.PI;
    }
    this.world.updateStreaming(tx, tz, cfg.chunkRadius, cfg.treesPerChunkFactor, true);
    this.livingCity.setCounts(cfg.trafficCount, cfg.npcCount, tx, tz);
    if (this.gpsTargetPos) {
      this.gpsRoute = this.world.roads.findRoute(tx, tz, this.gpsTargetPos.x, this.gpsTargetPos.z);
      this.world.setGpsRoute(this.gpsRoute);
    }
    this.emitHud();
  }

  public spawnOrCustomizeVehicle(kind: VehicleKind, colorHex: number): void {
    if (this.activeVehicle && this.activeVehicle.kind === kind) {
      this.activeVehicle.setPaint(colorHex);
      this.activeVehicle.repair();
      this.activeVehicle.syncRiderAppearance(this.appearance);
      this.emitHud();
      return;
    }
    const px = this.focusX();
    const pz = this.focusZ();
    const heading = this.activeVehicle ? this.activeVehicle.heading : this.player.heading;

    if (this.activeVehicle) {
      this.activeVehicle.occupied = false;
    }

    const spawnSpot = this.findSafeClearSpot(px, pz, heading, kind === 'moto' ? 0.8 : 1.55, 3.8);
    const sx = spawnSpot.x;
    const sz = spawnSpot.z;
    const v = new DrivableVehicle(
      `v-custom-${Date.now()}`,
      kind,
      sx,
      sz,
      heading,
      colorHex,
      this.mats.contactShadowTex
    );
    v.syncRiderAppearance(this.appearance);
    this.vehicles.push(v);
    this.scene.add(v.group);

    // Put player directly into the chosen vehicle
    this.activeVehicle = v;
    v.occupied = true;
    this.player.setVisible(false);
    this.cameraYaw = heading + Math.PI;
    this.emitHud();
  }

  public trimMemoryCache(): void {
    const cfg = this.graphicsConfig();
    this.world.rebuildAllLoaded(cfg.chunkRadius, cfg.treesPerChunkFactor, this.focusX(), this.focusZ());
    this.emitHud();
  }

  public pressInteract(): void {
    this.audio.unlock();
    if (this.activeInterior) {
      this.exitInterior();
      return;
    }
    if (this.activeVehicle) {
      // Exit vehicle safely (checks left -> right -> rear -> front -> road fallback)
      const v = this.activeVehicle;
      v.occupied = false;
      const exitDist = v.kind === 'moto' ? 1.55 : 2.35;
      const exitSpot = this.findSafeClearSpot(v.x, v.z, v.heading, 0.58, exitDist, v.id);
      this.player.resetAt(exitSpot.x, exitSpot.z);
      this.player.heading = v.heading;
      this.player.setVisible(true);
      this.activeVehicle = null;
      this.emitHud();
      return;
    }

    const fx = this.focusX();
    const fz = this.focusZ();

    // 1. Active random city event
    if (this.worldEvents.isNearActiveEvent(fx, fz, 18)) {
      this.resolveNearbyEvent();
      return;
    }

    // 2. Nearby shop
    const shop = this.getNearbyShop();
    if (shop && this.onOpenShop) {
      this.onOpenShop(shop.id);
      return;
    }

    // 3. Nearby ownable safe-zone property
    const prop = this.getNearbyProperty();
    if (prop && this.onOpenProperty) {
      this.onOpenProperty(prop.id);
      return;
    }

    // 4. Nearby vehicle or POI
    const poi = this.getNearbyPoi();
    const veh = this.getNearbyVehicle();
    if (poi && (!veh || Math.hypot(poi.x - this.player.x, poi.z - this.player.z) < 12)) {
      this.onOpenGarage(poi.label, poi.kind);
      return;
    }
    if (veh) {
      this.activeVehicle = veh;
      veh.occupied = true;
      veh.syncRiderAppearance(this.appearance);
      this.player.setVisible(false);
      this.cameraYaw = veh.heading + Math.PI;
      this.emitHud();
      return;
    }
    if (poi) {
      this.onOpenGarage(poi.label, poi.kind);
      return;
    }

    // 5. Smart voiced sidewalk NPC dialogue
    const npc = this.livingCity.getNearbyNpc(fx, fz, 4.4);
    if (npc) {
      this.startNpcDialogue(npc);
    }
  }

  private getNearbyVehicle(): DrivableVehicle | null {
    let best: DrivableVehicle | null = null;
    let bestD = 5.4;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const d = Math.hypot(v.x - this.player.x, v.z - this.player.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private getNearbyPoi() {
    const fx = this.focusX();
    const fz = this.focusZ();
    for (const poi of INTERACTABLE_POIS) {
      if (Math.hypot(poi.x - fx, poi.z - fz) < poi.radius) {
        return poi;
      }
    }
    return null;
  }

  private getNearbyShop() {
    const fx = this.focusX();
    const fz = this.focusZ();
    for (let i = 0; i < SHOPS.length; i++) {
      const s = SHOPS[i];
      if (Math.hypot(s.x - fx, s.z - fz) <= s.radius) return s;
    }
    return null;
  }

  private getNearbyProperty() {
    const fx = this.focusX();
    const fz = this.focusZ();
    for (let i = 0; i < PROPERTIES.length; i++) {
      const p = PROPERTIES[i];
      if (Math.hypot(p.x - fx, p.z - fz) <= p.radius) return p;
    }
    return null;
  }

  private isInsideSafeZone(x: number, z: number): boolean {
    if (this.activeInterior !== null) return true;
    for (let i = 0; i < PROPERTIES.length; i++) {
      const p = PROPERTIES[i];
      if (this.economy.ownedProperties.has(p.id) && Math.hypot(p.x - x, p.z - z) <= p.radius + 6) {
        return true;
      }
    }
    return false;
  }

  private focusX(): number {
    return this.activeVehicle ? this.activeVehicle.x : this.player.x;
  }

  private focusY(): number {
    return this.activeVehicle ? this.activeVehicle.y : this.player.y;
  }

  private focusZ(): number {
    return this.activeVehicle ? this.activeVehicle.z : this.player.z;
  }

  // --- Main Render Loop ---

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    // Do zero heavy rendering/simulation during staged loading or WebGL context loss
    if (this.phase === 'loading' || this.contextLost) {
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // FPS tracking
    this.fpsSamples++;
    this.fpsAcc += rawDt;
    if (this.fpsAcc >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAcc);
      this.currentFrameMs = (this.fpsAcc / this.fpsSamples) * 1000;
      this.fpsSamples = 0;
      this.fpsAcc = 0;
    }

    const cfg = this.graphicsConfig();

    // Advance intro timeline smoothly with tighter dt cap (prevents frame-1 jumps)
    if (this.phase === 'intro') {
      this.introTime += Math.min(dt, 0.033);
      if (this.introTickCb) {
        this.introTickCb(this.introTime, this.introDuration);
      }
      if (this.introTime >= this.introDuration) {
        this.phase = 'menu';
        this.renderer.toneMappingExposure = this.baseExposure;
        this.emitHud();
      }
    }

    // Advance day/night clock gently only during active gameplay (keep dramatic city lights during intro/menu)
    if (this.autoTime && this.phase === 'playing') {
      this.timeOfDay = (this.timeOfDay + dt * 0.065) % 24;
    }

    const dialogueOpen = this.dialogue.isActive();
    const controlsUnlocked =
      this.started && this.phase === 'playing' && !this.modalOpen && !this.activeInterior && !dialogueOpen;
    if (dialogueOpen) {
      const npcId = this.dialogue.getActiveNpcId();
      const liveNpc = npcId ? this.livingCity.getNpcById(npcId) : null;
      if (
        !liveNpc ||
        this.activeVehicle ||
        this.activeInterior ||
        Math.hypot(liveNpc.x - this.player.x, liveNpc.z - this.player.z) > 8.5
      ) {
        this.closeDialogue('distance');
      } else {
        this.dialogueNpcPos.x = liveNpc.x;
        this.dialogueNpcPos.y = liveNpc.y;
        this.dialogueNpcPos.z = liveNpc.z;
        const dHud = this.dialogue.getHudState();
        const lip = this.voiceover.getLipLevel();
        const isSpeaking = this.voiceState.status === 'speaking';
        const playerTalking = Boolean(dHud && dHud.speakerIsPlayer && dHud.phase === 'player_speaking' && isSpeaking);
        const npcTalking = Boolean(
          dHud &&
            !dHud.speakerIsPlayer &&
            (dHud.phase === 'npc_speaking' || dHud.phase === 'ending') &&
            isSpeaking
        );
        this.player.setDialogueState(
          true,
          playerTalking,
          dHud?.emotion ?? 'neutral',
          playerTalking ? lip : 0,
          liveNpc.x,
          liveNpc.z
        );
        this.livingCity.setDialogueTarget(
          liveNpc.id,
          npcTalking,
          dHud?.emotion ?? 'neutral',
          npcTalking ? lip : 0
        );
      }
    } else {
      this.player.setDialogueState(false, false, 'neutral', 0, 0, 0);
      this.livingCity.setDialogueTarget(null, false, 'neutral', 0);
    }

    if (controlsUnlocked) {
      if (this.activeVehicle) {
        this.player.x = this.activeVehicle.x;
        this.player.y = this.activeVehicle.y;
        this.player.z = this.activeVehicle.z;
      } else {
        const res = this.player.update(
          dt,
          this.input,
          this.cameraYaw,
          this.world,
          (x, z, r) => this.checkDynamicForPlayer(x, z, r)
        );
        if (res.moved) this.audio.playFootstep(res.sprinting);
      }
    } else if (!this.activeVehicle) {
      this.player.updateIdle(dt);
    }

    // Update all drivable vehicles
    const fx = this.focusX();
    const fy = this.focusY();
    const fz = this.focusZ();
    const inSafeZone = this.isInsideSafeZone(fx, fz);

    let activeDrift = false;
    let activeOffroad = false;
    const isPlaying = this.phase === 'playing';
    const isWet = this.weather === 'rain' || this.weather === 'storm';

    // Quiet self-healing watchdog: fix invalid coordinates / sinking / sustained mobile FPS drops
    if (isPlaying) {
      if (!Number.isFinite(this.player.x) || !Number.isFinite(this.player.y) || !Number.isFinite(this.player.z)) {
        this.player.resetAt(0, 12);
        this.guard.recordPositionRecovery();
      } else {
        const floorY = groundHeightAt(this.player.x, this.player.z);
        if (!this.activeVehicle && this.player.y < floorY - 3.5) {
          this.player.y = Math.max(0.4, floorY + 0.25);
          this.guard.recordFloorRecovery();
        }
      }
      if (!this.isSoftwareGl) {
        const nextScale = this.guard.tickPerf(dt, this.currentFps);
        if (nextScale !== null) {
          this.setRenderRatio(Math.max(0.6, this.basePixelRatio() * nextScale));
        }
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.crashFx.update(dt * 0.45);
    } else if (isPlaying) {
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        const isPlayerVeh = v === this.activeVehicle;
        const res = v.update(
          dt,
          isPlayerVeh && controlsUnlocked ? this.input : null,
          this.world,
          this.nightFactor,
          isWet,
          isPlayerVeh
            ? (x, z, r) => this.checkDynamicForVehicle(v, x, z, r)
            : undefined
        );
        if (isPlayerVeh) {
          activeDrift = res.isDrifting;
          activeOffroad = res.isOffroad;
          if (res.impact > 0.14) {
            this.cameraShake = Math.max(this.cameraShake, res.impact * (res.impact > 0.55 ? 0.68 : 0.45));
            this.audio.playCollision(res.impact);
            this.crashFx.spawnCrashBurst(
              v.x + Math.sin(v.heading) * (v.kind === 'moto' ? 0.7 : 1.5),
              v.y,
              v.z + Math.cos(v.heading) * (v.kind === 'moto' ? 0.7 : 1.5),
              res.impact,
              v.y
            );
            v.applyImpactDamage(res.impact);
            if (res.impact > 0.55) {
              this.hitstopTimer = 0.042;
              this.voiceover.speak('Sert çarpışma! Aracın hasar gördü.', {
                key: 'crash',
                cooldownMs: 8500,
                role: 'narrator',
                emotion: 'fear',
                channel: 'ambient',
                acoustic: 'vehicle',
              });
            }
            if (res.impact > 0.28) {
              const dmgScale = this.economy.hasDamageArmor() ? 0.5 : 1;
              this.health = Math.max(10, this.health - res.impact * 12 * dmgScale);
              const witnessed = this.livingCity.hasNearbyWitness(fx, fz, 72);
              const crime = this.crimePolice.reportCrime(
                'collision_traffic',
                res.impact > 0.65 ? 2 : 1,
                fx,
                fz,
                witnessed,
                inSafeZone
              );
              if (crime.escalated) {
                this.audio.playPoliceRadioBeep(true);
                this.pushNotification(
                  `Aranma Seviyesi ${crime.newLevel}`,
                  'Trafik kazası ihbar edildi. Polis birimleri yönlendiriliyor.',
                  'danger'
                );
                this.voiceover.speak('Dikkat, polis peşinde! Gözden kaybol veya güvenli eve geç.', {
                  key: 'police',
                  cooldownMs: 12000,
                  role: 'police',
                  emotion: 'angry',
                  channel: 'police',
                  acoustic: 'vehicle',
                });
              }
            }
          }
          // Extreme speeding near witnesses triggers minor wanted level
          if (
            Math.abs(v.speed) > 46 &&
            now - this.lastSpeedCrimeAt > 7500 &&
            this.livingCity.hasNearbyWitness(fx, fz, 55)
          ) {
            this.lastSpeedCrimeAt = now;
            const crime = this.crimePolice.reportCrime('speeding', 1, fx, fz, true, inSafeZone);
            if (crime.escalated) {
              this.audio.playPoliceRadioBeep(true);
              this.pushNotification(
                `Aranma Seviyesi ${crime.newLevel}`,
                'Aşırı hız radara takıldı.',
                'warning'
              );
            }
          }
        }
      }

      // Emit rising engine hood smoke & flickering fire on damaged vehicles
      this.smokeTimer += dt;
      if (this.smokeTimer >= 0.16) {
        this.smokeTimer = 0;
        for (let i = 0; i < this.vehicles.length; i++) {
          const v = this.vehicles[i];
          if (v.health < 68 && Math.hypot(v.x - fx, v.z - fz) < 120) {
            const hoodOff = v.kind === 'moto' ? 0.35 : 1.45;
            this.crashFx.spawnHoodSmoke(
              v.x + Math.sin(v.heading) * hoodOff,
              v.y + (v.kind === 'moto' ? 0.72 : 0.88),
              v.z + Math.cos(v.heading) * hoodOff,
              v.health < 30
            );
          }
        }
      }
      this.crashFx.update(dt);

      // Tire drift smoke & off-road dust FX
      if (this.activeVehicle) {
        this.driftFx.update(
          dt,
          activeDrift,
          this.activeVehicle.x,
          this.activeVehicle.y,
          this.activeVehicle.z,
          this.activeVehicle.heading,
          activeOffroad,
          this.activeVehicle.kind === 'moto'
        );
      } else {
        this.driftFx.update(dt, false, 0, 0, 0, 0, false, false);
      }

      // Raceway Start/Finish gate lap timer at (3610, -35)
      if (this.raceLapActive) {
        this.raceLapTime += dt;
        if (Math.hypot(fx - 3750, fz + 380) > 1050) {
          this.raceLapActive = false;
          this.raceLapTime = 0;
        }
      }
      if (
        this.activeVehicle &&
        Math.abs(fx - 3610) < 18 &&
        Math.abs(fz + 35) < 14 &&
        now - this.lastGatePassAt > 5000
      ) {
        this.lastGatePassAt = now;
        if (this.raceLapActive && this.raceLapTime > 6) {
          if (this.raceBestLap === null || this.raceLapTime < this.raceBestLap) {
            this.raceBestLap = Number(this.raceLapTime.toFixed(2));
            this.saveNow();
          }
          this.audio.playLapChime();
        } else {
          this.audio.playLapChime();
        }
        this.raceLapActive = true;
        this.raceLapTime = 0;
      }

      // Active Mission progression (real island coordinates + single-claim reward payout)
      const missionRes = this.missions.update(dt, fx, fz);
      if (missionRes.advancedStep) {
        const adv = missionRes.advancedStep;
        this.audio.playLapChime();
        this.setGpsDestination(adv.targetX, adv.targetZ, adv.mission.title);
        this.world.setMissionMarker(adv.targetX, adv.targetZ);
        this.pushNotification(adv.mission.title, adv.stepLabel, 'info');
      } else if (missionRes.completedMission) {
        const m = missionRes.completedMission;
        const rewardId = m.repeatable ? `mission-${m.id}-${Date.now()}` : `mission-${m.id}`;
        const mult = this.economy.getEventBonusMultiplier();
        const cash = Math.round(m.rewardCash * mult);
        const rep = Math.round(m.rewardRep * mult);
        const granted = this.economy.grantReward(cash, rep, `Görev: ${m.title}`, rewardId);
        this.world.setMissionMarker(null, null);
        this.clearGps();
        if (granted) {
          this.audio.playMissionChime(true);
          this.pushNotification(
            `Görev Tamamlandı: ${m.title}`,
            `+$${cash.toLocaleString('tr-TR')} · +${rep} saygınlık`,
            'success'
          );
          this.voiceover.speak(`Tebrikler, ${m.title} tamamlandı!`, {
            key: 'mission_done',
            cooldownMs: 4000,
            role: 'selin',
            emotion: 'excited',
            channel: 'mission',
            acoustic: this.activeVehicle ? 'vehicle' : 'street',
          });
          this.saveNow();
        }
      } else if (missionRes.failedMission) {
        this.audio.playMissionChime(false);
        this.world.setMissionMarker(null, null);
        this.clearGps();
        this.pushNotification(
          'Görev Başarısız',
          `${missionRes.failedMission.title} için süre doldu.`,
          'danger'
        );
      }

      // Controlled random city events
      const evtRes = this.worldEvents.update(dt, fx, fz, !this.activeInterior);
      if (evtRes.spawned) {
        this.pushNotification(
          `Şehir Olayı: ${evtRes.spawned.title}`,
          `${evtRes.spawned.description} (Haritada işaretli)`,
          'info'
        );
      } else if (evtRes.expiredTitle) {
        this.pushNotification('Olay Sona Erdi', `${evtRes.expiredTitle} zaman aşımına uğradı.`, 'warning');
      }

      // 3D police pursuit & wanted cooldown
      const maxPolice = this.quality === 'low' ? 1 : this.quality === 'medium' ? 2 : 3;
      const policeRes = this.crimePolice.update(
        dt,
        fx,
        fz,
        inSafeZone,
        maxPolice,
        (x, z, r, y) => this.world.resolveCollisions(x, z, r, y),
        this.cameraYaw
      );
      this.audio.updatePoliceSiren(
        this.crimePolice.wantedLevel > 0 && !this.activeInterior && Number.isFinite(policeRes.nearestUnitDist),
        policeRes.nearestUnitDist,
        policeRes.nearestUnitPan,
        this.crimePolice.wantedLevel,
        this.crimePolice.policeChasing,
        dt
      );
      if (policeRes.playerHitIntensity > 0) {
        const dmgScale = this.economy.hasDamageArmor() ? 0.5 : 1;
        this.health = Math.max(10, this.health - policeRes.playerHitIntensity * 8 * dmgScale);
        this.cameraShake = Math.max(this.cameraShake, policeRes.playerHitIntensity * 0.35);
      }
      if (policeRes.clearedWanted) {
        this.audio.silencePoliceSiren();
        this.audio.playMissionChime(true);
        this.pushNotification('Aranma Temizlendi', 'Polis takibinden başarıyla kurtuldunuz.', 'success');
      }

      // Periodic safe autosave every 25s
      this.autosaveTimer += dt;
      if (this.autosaveTimer >= 25) {
        this.autosaveTimer = 0;
        this.saveNow();
      }
    }

    // Ambient aerial traffic (helicopter + jet)
    this.aerial.update(dt);

    // Update living city traffic & sidewalk NPCs (with real world collision checks)
    const lightPhase = this.livingCity.update(dt, fx, fz, this.nightFactor, this.world);
    this.mats.updateTrafficLights(lightPhase);

    // Update sky, sun, clouds, fog, rain, storm lightning & wet asphalt
    const envState = this.env.update(dt, this.scene, this.timeOfDay, this.weather, fx, fy, fz, now * 0.001);
    this.nightFactor = envState.nightFactor;
    this.mats.updateAtmosphere(envState.nightFactor, envState.wetness, now * 0.001);
    const skyEnv = this.skyReflection?.update(this.timeOfDay, this.weather, now * 0.001);
    if (skyEnv) this.scene.environment = skyEnv;
    // The baked sky is already dark at night; dimming it again would turn glass black.
    if (this.skyReflection) this.scene.environmentIntensity = 1.4;
    if (envState.thunderTriggered) {
      this.audio.playThunder();
    }

    // Stream seamless chunks around player
    const streamKey = chunkKey(Math.floor(fx / 500), Math.floor(fz / 500));
    if (streamKey !== this.lastStreamKey || this.world.getActiveChunkCount() < (cfg.chunkRadius * 2 + 1) ** 2) {
      this.lastStreamKey = streamKey;
      this.world.updateStreaming(fx, fz, cfg.chunkRadius, cfg.treesPerChunkFactor, false);
    }

    // Track district discovery
    const curDist = getDistrictAt(fx, fz);
    if (!this.discovered.has(curDist.id)) {
      this.discovered.add(curDist.id);
      this.pushNotification('Yeni Bölge Keşfedildi', curDist.name, 'success');
      this.voiceover.speak(`${curDist.name} bölgesine ulaştın.`, {
        key: `dist_${curDist.id}`,
        cooldownMs: 15000,
        role: 'narrator',
        emotion: 'calm',
        channel: 'ambient',
        acoustic: this.activeVehicle ? 'vehicle' : 'street',
      });
      this.saveNow();
    }

    // Clear GPS route on arrival or auto-recalculate if player goes far off-route
    if (this.gpsTargetPos) {
      if (Math.hypot(fx - this.gpsTargetPos.x, fz - this.gpsTargetPos.z) < 38) {
        this.clearGps();
      } else {
        this.gpsRerouteTimer += dt;
        if (this.gpsRerouteTimer >= 2.5 && this.gpsRoute.length > 1) {
          this.gpsRerouteTimer = 0;
          let minRouteDist = Infinity;
          for (let i = 0; i < this.gpsRoute.length; i++) {
            const d = Math.hypot(fx - this.gpsRoute[i].x, fz - this.gpsRoute[i].z);
            if (d < minRouteDist) minRouteDist = d;
          }
          if (minRouteDist > 220) {
            this.gpsRoute = this.world.roads.findRoute(fx, fz, this.gpsTargetPos.x, this.gpsTargetPos.z);
            this.world.setGpsRoute(this.gpsRoute);
          }
        }
      }
    }

    // Engine, ambient & cinematic intro score update
    this.audio.update(
      this.phase === 'playing' && this.activeVehicle !== null,
      this.activeVehicle?.kind ?? null,
      Math.abs(this.activeVehicle?.speed ?? 0),
      this.weather
    );
    this.audio.updateCinematicScore(this.phase, this.introTime);

    // Smooth cinematic / menu / follow / dialogue camera
    this.updateCamera(dt, fx, fy, fz);

    // Live spatial panning, attenuation & lip-sync level update for active Turkish dubbing
    this.voiceover.updateListener(this.camera.position.x, this.camera.position.z, this.cameraYaw, dt);

    this.drawFrame();

    // Throttled HUD updates (intro visual timeline runs directly via 60FPS DOM callback)
    this.hudTimer += dt;
    const hudInterval = this.phase === 'intro' || this.phase === 'menu' ? 0.5 : 0.1;
    if (this.hudTimer >= hudInterval) {
      this.hudTimer = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateCamera(dt: number, fx: number, fy: number, fz: number): void {
    // 1. Real-time atmospheric loading backdrop camera
    if (this.phase === 'loading') {
      this.introOrbit += dt * 0.04;
      const r = 210;
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        Math.sin(this.introOrbit) * r,
        74 + Math.sin(this.introOrbit * 0.8) * 6,
        Math.cos(this.introOrbit) * r
      );
      this.camera.lookAt(0, 22, -60);
      this.renderer.toneMappingExposure = THREE.MathUtils.damp(this.renderer.toneMappingExposure, 0.34, 2.5, dt);
      return;
    }

    // 2. 5-shot choreographed cinematic intro sequence (zero snaps, continuous spline flow)
    if (this.phase === 'intro') {
      const t = this.introTime;
      // Exposure gently rises out of pure black as city lights awaken
      const lightRise = sstep(0.3, 3.2, t);
      this.renderer.toneMappingExposure = 0.02 + lightRise * (this.baseExposure + 0.04);

      let targetIntroFov = 56;
      if (t < 2.4) {
        const k = sstep(0, 2.4, t);
        _introPos.set(0, THREE.MathUtils.lerp(132, 98, k), THREE.MathUtils.lerp(310, 225, k));
        _introLook.set(0, THREE.MathUtils.lerp(30, 28, k), -100);
        targetIntroFov = THREE.MathUtils.lerp(52, 56, k);
      } else if (t < 6.2) {
        // Quote 1: Descending push between glowing skyscrapers toward boulevard
        const k = sstep(2.4, 6.2, t);
        _introPos.set(
          THREE.MathUtils.lerp(0, -68, k),
          THREE.MathUtils.lerp(98, 56, k),
          THREE.MathUtils.lerp(225, 118, k)
        );
        _introLook.set(THREE.MathUtils.lerp(0, 12, k), THREE.MathUtils.lerp(28, 22, k), -110);
        targetIntroFov = THREE.MathUtils.lerp(56, 58, k);
      } else if (t < 10.0) {
        // Quote 2: Sweeping lateral glide over flowing traffic headlights & glowing storefronts
        const k = sstep(6.2, 10.0, t);
        _introPos.set(
          THREE.MathUtils.lerp(-68, 72, k),
          THREE.MathUtils.lerp(56, 32, k),
          THREE.MathUtils.lerp(118, 54, k)
        );
        _introLook.set(THREE.MathUtils.lerp(12, -14, k), THREE.MathUtils.lerp(22, 12, k), THREE.MathUtils.lerp(-110, -28, k));
        targetIntroFov = THREE.MathUtils.lerp(58, 55, k);
      } else if (t < 13.8) {
        // Quote 3: Low hero pass across parked Korsan GT coupe & Apex R1 motorcycle
        const k = sstep(10.0, 13.8, t);
        _introPos.set(
          THREE.MathUtils.lerp(-19, 17, k),
          THREE.MathUtils.lerp(4.4, 5.2, k),
          THREE.MathUtils.lerp(14, 11, k)
        );
        _introLook.set(0, THREE.MathUtils.lerp(1.5, 2.0, k), -5);
        targetIntroFov = THREE.MathUtils.lerp(48, 50, k);
      } else if (t < 17.4) {
        // Quote 4: Dramatic crane rise revealing full metropolitan island & helicopter beacon
        const k = sstep(13.8, 17.4, t);
        _introPos.set(
          THREE.MathUtils.lerp(17, Math.sin(0.55) * 142, k),
          THREE.MathUtils.lerp(5.2, 54, k),
          THREE.MathUtils.lerp(11, Math.cos(0.55) * 142, k)
        );
        _introLook.set(0, THREE.MathUtils.lerp(2.0, 26, k), THREE.MathUtils.lerp(-5, -46, k));
        targetIntroFov = THREE.MathUtils.lerp(50, 58, k);
      } else {
        // Logo Reveal (17.4–22.0s): Smooth orbit gliding straight into menu camera seam
        const k = sstep(17.4, 22.0, t);
        const orbitAng = THREE.MathUtils.lerp(0.55, 0.62, k);
        const r = THREE.MathUtils.lerp(142, 148, k);
        _introPos.set(
          Math.sin(orbitAng) * r,
          THREE.MathUtils.lerp(54, 48, k),
          Math.cos(orbitAng) * r
        );
        _introLook.set(0, 26, -42);
        targetIntroFov = THREE.MathUtils.lerp(58, 60, k);
      }
      this.introOrbit = 0.62;
      this.setCameraFov(targetIntroFov);
      this.camera.position.lerp(_introPos, Math.min(1, dt * 6.5));
      this.camera.lookAt(_introLook);
      return;
    }

    // 3. Live Main Menu skyline orbit (city continues breathing behind menu)
    if (this.phase === 'menu' || !this.started) {
      this.introOrbit += dt * 0.068;
      const r = 148;
      _introPos.set(
        Math.sin(this.introOrbit) * r,
        48 + Math.sin(this.introOrbit * 0.7) * 8,
        Math.cos(this.introOrbit) * r
      );
      _introLook.set(0, 26, -42);
      this.setCameraFov(THREE.MathUtils.damp(this.camera.fov, 60, 4, dt));
      this.camera.position.lerp(_introPos, Math.min(1, dt * 4.2));
      this.camera.lookAt(_introLook);
      this.renderer.toneMappingExposure = THREE.MathUtils.damp(this.renderer.toneMappingExposure, this.baseExposure, 4, dt);
      return;
    }

    const inVeh = this.activeVehicle !== null;
    if (inVeh && this.activeVehicle) {
      const v = this.activeVehicle;
      // Gently align camera behind vehicle when moving forward
      if (Math.abs(v.speed) > 2.2 && !this.mouseDragging) {
        const desiredYaw = v.heading + Math.PI;
        let diff = desiredYaw - this.cameraYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.cameraYaw += diff * Math.min(1, dt * 3.8);
      }

      const speedRatio = Math.min(1, Math.abs(v.speed) / 55);
      const targetFov = this.cameraMode === 'hood' ? 72 + speedRatio * 10 : 62 + speedRatio * 13;
      this.setCameraFov(THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt));

      if (this.cameraMode === 'hood') {
        const hx = v.x + Math.sin(v.heading) * 0.9;
        const hz = v.z + Math.cos(v.heading) * 0.9;
        this.camera.position.set(hx, v.y + (v.kind === 'moto' ? 1.55 : 1.45), hz);
        this.camera.lookAt(
          v.x + Math.sin(v.heading) * 28,
          v.y + 1.2,
          v.z + Math.cos(v.heading) * 28
        );
        return;
      }

      const dist = this.cameraMode === 'far' ? 14.5 : v.kind === 'moto' ? 7.2 : 9.4;
      const height = this.cameraMode === 'far' ? 5.8 : v.kind === 'moto' ? 3.2 : 3.9;
      _camGoal.set(
        fx + Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * dist,
        fy + height + Math.sin(this.cameraPitch) * dist * 0.45,
        fz + Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * dist
      );
      _camTarget.set(fx, fy + 1.35, fz);
    } else {
      // On-foot third-person follow camera
      this.setCameraFov(THREE.MathUtils.damp(this.camera.fov, 60, 6, dt));

      const dist = this.cameraMode === 'far' ? 10.5 : this.cameraMode === 'hood' ? 3.2 : 6.4;
      const height = this.cameraMode === 'hood' ? 2.1 : 2.9;
      _camGoal.set(
        fx + Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * dist,
        fy + height + Math.sin(this.cameraPitch) * dist * 0.48,
        fz + Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * dist
      );
      _camTarget.set(fx, fy + 1.45, fz);
    }

    // Smooth cinematic two-shot dialogue camera framing both player & NPC
    const wantDialogueCam = this.dialogue.isActive() ? 1 : 0;
    this.dialogueBlend = THREE.MathUtils.damp(this.dialogueBlend, wantDialogueCam, 6.5, dt);
    if (this.dialogueBlend > 0.02) {
      const mx = (this.player.x + this.dialogueNpcPos.x) * 0.5;
      const mz = (this.player.z + this.dialogueNpcPos.z) * 0.5;
      const my = (this.player.y + this.dialogueNpcPos.y) * 0.5;
      const dx = this.dialogueNpcPos.x - this.player.x;
      const dz = this.dialogueNpcPos.z - this.player.z;
      const pairDist = Math.max(0.8, Math.hypot(dx, dz));
      const sideX = -dz / pairDist;
      const sideZ = dx / pairDist;
      const dCamX = mx + sideX * 3.15 - (dx / pairDist) * 0.85;
      const dCamZ = mz + sideZ * 3.15 - (dz / pairDist) * 0.85;
      const dCamY = Math.max(groundHeightAt(dCamX, dCamZ) + 0.9, my + 1.62);
      const tSafe = this.world.clampCameraRay(mx, mz, dCamX, dCamZ, dCamY, 0.45);
      const safeX = mx + (dCamX - mx) * tSafe;
      const safeZ = mz + (dCamZ - mz) * tSafe;
      _dlgCamGoal.set(safeX, dCamY, safeZ);
      _dlgCamTarget.set(mx, my + 1.32, mz);
      _camGoal.lerp(_dlgCamGoal, this.dialogueBlend);
      _camTarget.lerp(_dlgCamTarget, this.dialogueBlend);
    }

    // Building & terrain collision guard using exact OBB ray clamping
    const rayDx = _camGoal.x - _camTarget.x;
    const rayDy = _camGoal.y - _camTarget.y;
    const rayDz = _camGoal.z - _camTarget.z;
    const rayLen = Math.hypot(rayDx, rayDz);
    if (rayLen > 1.8) {
      let safeFrac = this.world.clampCameraRay(_camTarget.x, _camTarget.z, _camGoal.x, _camGoal.z, _camGoal.y, 0.52);
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const frac = (s / steps) * safeFrac;
        const sx = _camTarget.x + rayDx * frac;
        const sy = _camTarget.y + rayDy * frac;
        const sz = _camTarget.z + rayDz * frac;
        const groundY = groundHeightAt(sx, sz);
        if (sy < groundY + 0.65) {
          safeFrac = Math.max(1.8 / rayLen, ((s - 0.85) / steps) * safeFrac);
          break;
        }
      }
      if (safeFrac < 1.0) {
        _camGoal.set(
          _camTarget.x + rayDx * safeFrac,
          Math.max(
            _camTarget.y + rayDy * safeFrac,
            groundHeightAt(_camTarget.x + rayDx * safeFrac, _camTarget.z + rayDz * safeFrac) + 0.85
          ),
          _camTarget.z + rayDz * safeFrac
        );
      }
    }

    // Ensure final goal always stays cleanly above terrain surface under the camera
    const goalTerrainFloor = groundHeightAt(_camGoal.x, _camGoal.z) + 0.8;
    if (_camGoal.y < goalTerrainFloor) _camGoal.y = goalTerrainFloor;

    // Smooth camera glide + subtle impact shake + keep above terrain floor
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 11, dt);
    const sx = this.cameraShake > 0.01 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const sy = this.cameraShake > 0.01 ? (Math.random() - 0.5) * this.cameraShake * 0.7 : 0;

    if (this.playBlend < 1) {
      this.playBlend = Math.min(1, this.playBlend + dt * 0.85);
      const ease = 1 - Math.pow(1 - this.playBlend, 3);
      this.camera.position.lerpVectors(_blendFromPos, _camGoal, ease);
      this.camera.position.x += sx;
      const camFloor = Math.max(fy + 1.05, groundHeightAt(this.camera.position.x, this.camera.position.z) + 0.75);
      this.camera.position.y = Math.max(camFloor, this.camera.position.y + sy);
      _introLook.lerpVectors(_blendFromLook, _camTarget, ease);
      this.camera.lookAt(_introLook);
    } else {
      const nextCamX = THREE.MathUtils.damp(this.camera.position.x, _camGoal.x, 12, dt) + sx;
      const nextCamZ = THREE.MathUtils.damp(this.camera.position.z, _camGoal.z, 12, dt);
      const camFloor = Math.max(fy + 1.05, groundHeightAt(nextCamX, nextCamZ) + 0.75);
      this.camera.position.x = nextCamX;
      this.camera.position.z = nextCamZ;
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, Math.max(camFloor, _camGoal.y), 12, dt) + sy;
      this.camera.lookAt(_camTarget);
    }
  }

  private emitHud(): void {
    const fx = this.focusX();
    const fy = this.focusY();
    const fz = this.focusZ();
    const distObj = getDistrictAt(fx, fz);
    const v = this.activeVehicle;

    const inSafeZone = this.isInsideSafeZone(fx, fz);
    let prompt: HudSnapshot['prompt'] = null;
    if (!v && this.started && !this.activeInterior && !this.dialogue.isActive()) {
      const evt = this.worldEvents.getActiveEvent();
      const nearShop = this.getNearbyShop();
      const nearProp = this.getNearbyProperty();
      const nearVeh = this.getNearbyVehicle();
      const nearPoi = this.getNearbyPoi();
      const nearNpc = this.livingCity.getNearbyNpc(fx, fz, 4.2);

      if (evt && this.worldEvents.isNearActiveEvent(fx, fz, 18)) {
        prompt = {
          type: 'event',
          label: evt.template.title,
          action: evt.template.actionLabel,
          refId: evt.id,
        };
      } else if (nearShop) {
        prompt = {
          type: 'shop',
          label: nearShop.name,
          action: 'Mağazayı Aç',
          refId: nearShop.id,
        };
      } else if (nearProp) {
        const owned = this.economy.ownedProperties.has(nearProp.id);
        prompt = {
          type: 'property',
          label: nearProp.name,
          action: owned ? 'Eve Gir' : `Satın Al ($${nearProp.price.toLocaleString('tr-TR')})`,
          refId: nearProp.id,
        };
      } else if (nearVeh) {
        prompt = {
          type: 'vehicle',
          label: VEHICLE_SPECS[nearVeh.kind].name,
          action: 'Araca Bin',
        };
      } else if (nearPoi) {
        prompt = {
          type: 'poi',
          label: nearPoi.label,
          action: nearPoi.actionLabel,
          poiId: nearPoi.id,
          poiKind: nearPoi.kind,
        };
      } else if (nearNpc) {
        prompt = {
          type: 'npc',
          label: nearNpc.name,
          action: 'Konuş',
        };
      }
    }

    const vols = this.audio.getVolumes();
    const activePlay = this.phase === 'playing';

    this.onHudUpdate({
      started: this.started,
      phase: this.phase,
      loadProgress: this.loadProgress,
      loadStatus: this.loadStatus,
      introTime: this.introTime,
      introDuration: this.introDuration,
      audioBlocked: this.audio.isBlocked(),
      skipIntroAuto: this.skipIntroAuto,
      x: fx,
      y: fy,
      z: fz,
      heading: v ? v.heading : this.player.heading,
      speedKmh: v ? Math.round(Math.abs(v.speed) * 3.6) : Math.round(this.player.speed * 3.6),
      districtId: distObj.id,
      districtName: distObj.name,
      discoveredCount: this.discovered.size,
      totalDistricts: DISTRICTS.length,
      inVehicle: v !== null,
      vehicleKind: v?.kind ?? null,
      vehicleName: v ? v.spec.name : null,
      gear: v ? v.getGearLabel() : '-',
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      quality: this.quality,
      graphics: this.graphicsSettings(),
      autoTime: this.autoTime,
      muted: this.audio.isMuted(),
      cameraMode: this.cameraMode,
      fps: this.currentFps,
      frameMs: Number(this.currentFrameMs.toFixed(1)),
      activeChunks: this.world.getActiveChunkCount(),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      prompt,
      gpsTargetName: this.gpsTargetName,
      gpsTargetPos: this.gpsTargetPos,
      gpsDistanceM: this.gpsTargetPos
        ? Math.round(
            this.gpsRoute.length > 1
              ? this.world.roads.computeRouteLength(this.gpsRoute)
              : Math.hypot(fx - this.gpsTargetPos.x, fz - this.gpsTargetPos.z)
          )
        : null,
      gpsEtaSec: this.gpsTargetPos
        ? Math.max(
            5,
            Math.round(
              (this.gpsRoute.length > 1
                ? this.world.roads.computeRouteLength(this.gpsRoute)
                : Math.hypot(fx - this.gpsTargetPos.x, fz - this.gpsTargetPos.z)) / 26
            )
          )
        : null,
      totalRoadKm: this.totalRoadKm,
      isNight: this.nightFactor > 0.45,
      nearbyVehicles:
        this.phase === 'playing'
          ? this.vehicles.map((veh) => ({ x: veh.x, z: veh.z, kind: veh.kind }))
          : EMPTY_VEHICLES,
      gpsRoute: this.phase === 'playing' ? this.gpsRoute : EMPTY_ROUTE,
      discoveredIds: this.phase === 'playing' ? Array.from(this.discovered) : EMPTY_DISTRICTS,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      jsHeapMb:
        this.phase === 'playing'
          ? (() => {
              const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
              return mem ? Math.round(mem.usedJSHeapSize / (1024 * 1024)) : null;
            })()
          : null,
      trafficActive: this.livingCity.getCounts().traffic,
      npcActive: this.livingCity.getCounts().npcs,
      raceLapActive: this.raceLapActive,
      raceLapTime: Number(this.raceLapTime.toFixed(1)),
      raceBestLap: this.raceBestLap,
      vehicleSurface: v ? v.surfaceLabel : 'Yaya',
      cash: this.economy.cash,
      reputation: this.economy.reputation,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      wantedLevel: this.crimePolice.wantedLevel,
      wantedHeat: Math.round(this.crimePolice.wantedHeat),
      policeChasing: this.crimePolice.policeChasing,
      policeUnitCount: this.crimePolice.getUnitCount(),
      policeUnitPositions: activePlay ? this.crimePolice.getUnitPositions() : EMPTY_POLICE,
      inSafeZone,
      activeInterior: this.activeInterior,
      activeMission: activePlay ? this.missions.getActiveHud(fx, fz) : null,
      missionsSummary: activePlay ? this.missions.getSummary(this.discovered.size) : EMPTY_MISSIONS,
      activeEvent: activePlay ? this.worldEvents.getActiveHud(fx, fz) : null,
      notifications: activePlay ? this.notifications.slice(0, 20) : EMPTY_NOTIFS,
      ownedItems: activePlay ? Array.from(this.economy.ownedItems) : EMPTY_STRINGS,
      ownedProperties: activePlay ? Array.from(this.economy.ownedProperties) : EMPTY_STRINGS,
      saveOk: this.saveOk,
      lastSavedAt: this.lastSavedAt,
      masterVolume: vols.master,
      sfxVolume: vols.sfx,
      ambienceVolume: vols.ambience,
      discoveredCountPct: Math.round((this.discovered.size / DISTRICTS.length) * 100),
      completedMissionCount: this.missions.getCompletedCount(),
      completedEventCount: this.worldEvents.getCompletedCount(),
      crimeCount: this.crimePolice.crimeCount,
      ledger: activePlay ? this.economy.ledger.slice(0, 40) : EMPTY_LEDGER,
      worldVehicles: activePlay
        ? this.vehicles.map((veh) => ({
            id: veh.id,
            kind: veh.kind,
            name: veh.spec.name,
            x: veh.x,
            z: veh.z,
            distM: Math.round(Math.hypot(veh.x - fx, veh.z - fz)),
            active: veh === v,
            speedKmh: Math.round(Math.abs(veh.speed) * 3.6),
          }))
        : EMPTY_WORLD_VEHICLES,
      radioPlaying: this.audio.getRadioState().playing,
      radioStation: this.audio.getRadioState().station,
      radioVolume: this.audio.getRadioState().volume,
      appearance: { ...this.appearance },
      voiceEnabled: this.voiceEnabled,
      subtitlesEnabled: this.subtitlesEnabled,
      voiceVolume: this.voiceVolume,
      voiceState: { ...this.voiceState },
      dialogue: this.dialogue.getHudState(),
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.introTickCb = null;
    this.dialogue.reset();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('undercity:sw-updating', this.onAppUpdating);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.crimePolice.dispose();
    this.worldEvents.dispose();
    this.crashFx.dispose();
    this.driftFx.dispose();
    this.aerial.dispose();
    this.livingCity.dispose();
    this.player.dispose();
    this.world.dispose();
    this.post?.dispose();
    this.skyReflection?.dispose();
    this.studioEnv?.dispose();
    this.env.dispose();
    this.mats.dispose();
    this.voiceover.dispose();
    this.guard.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
