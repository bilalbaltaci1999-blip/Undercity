import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  DistrictId,
  GRAPHICS_PROFILES,
  GraphicsQuality,
  HudSnapshot,
  InputState,
  TimePreset,
  VEHICLE_SPECS,
  VehicleKind,
  WeatherMode,
  WorldPoint,
} from './types';
import { MaterialLibrary } from './rendering/materials';
import { EnvironmentSystem } from './systems/environment';
import { AudioSystem } from './systems/audio';
import { WorldManager } from './world/worldManager';
import { DISTRICTS, INTERACTABLE_POIS, getDistrictAt } from './world/districts';
import { PlayerController } from './entities/player';
import { DrivableVehicle } from './entities/vehicles';
import { LivingCitySystem } from './entities/traffic';
import { AerialTrafficSystem } from './entities/aircraft';
import { DriftEffectsSystem } from './systems/driftEffects';
import { chunkKey } from './world/worldConfig';

const STORAGE_KEY_DISCOVERED = 'undercity_discovered_v1';
const STORAGE_KEY_QUALITY = 'undercity_quality_v1';
const STORAGE_KEY_BEST_LAP = 'undercity_best_lap_v1';

const _camTarget = new THREE.Vector3();
const _camGoal = new THREE.Vector3();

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
  private readonly vehicles: DrivableVehicle[] = [];
  private cameraShake = 0;
  private raceLapActive = false;
  private raceLapTime = 0;
  private raceBestLap: number | null = null;
  private lastGatePassAt = 0;

  private activeVehicle: DrivableVehicle | null = null;
  private started = false;
  private quality: GraphicsQuality;
  private weather: WeatherMode = 'clear';
  private timeOfDay = 15.2; // Warm golden afternoon start
  private autoTime = true;
  private cameraMode: CameraMode = 'follow';
  private cameraYaw = Math.PI; // looking down boulevard toward skyline
  private cameraPitch = 0.24;
  private introOrbit = 0;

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

  constructor(
    private readonly container: HTMLElement,
    private readonly onHudUpdate: (snap: HudSnapshot) => void,
    private readonly onOpenGarage: (poiLabel: string, poiKind: string) => void
  ) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.quality = this.loadInitialQuality();
    this.loadDiscovered();

    const cfg = GRAPHICS_PROFILES[this.quality];

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.pixelRatioMax)
    );
    this.renderer.shadowMap.enabled = cfg.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Studio environment map for crisp metallic & glass skyscraper reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.35, cfg.cameraFar);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.mats = new MaterialLibrary(maxAniso);
    this.env = new EnvironmentSystem(this.scene, cfg);
    this.audio = new AudioSystem();
    this.world = new WorldManager(this.scene, this.mats);
    this.totalRoadKm = this.world.roads.getTotalRoadKm();
    this.player = new PlayerController(this.mats.contactShadowTex);
    this.scene.add(this.player.group);

    // Spawn player on open Central Plaza facing the skyline & parked vehicles
    this.player.resetAt(0, 12);
    this.player.heading = Math.PI;

    // Spawn starter drivable vehicles right nearby (Coupe, Sedan, Motorcycle)
    this.spawnStarterVehicles();

    // Initial immediate chunk build around downtown core so frame 1 is rich and complete
    this.world.updateStreaming(this.player.x, this.player.z, cfg.chunkRadius, cfg.treesPerChunkFactor, true);

    // Living city traffic & sidewalk pedestrians + ambient aerial traffic + drift FX
    this.livingCity = new LivingCitySystem(this.world.roads, this.scene);
    this.livingCity.setCounts(cfg.trafficCount, cfg.npcCount, this.player.x, this.player.z);
    this.aerial = new AerialTrafficSystem(this.scene);
    this.driftFx = new DriftEffectsSystem(this.scene, this.isSoftwareGl ? 24 : 52);

    try {
      const savedBest = parseFloat(localStorage.getItem(STORAGE_KEY_BEST_LAP) ?? '');
      if (Number.isFinite(savedBest) && savedBest > 1) this.raceBestLap = savedBest;
    } catch {
      // ignore storage errors
    }

    // Pre-compile shaders on hardware GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.lastTime = performance.now();
    this.tick();
  }

  private loadInitialQuality(): GraphicsQuality {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_QUALITY) as GraphicsQuality | null;
      if (saved && saved in GRAPHICS_PROFILES) return saved;
    } catch {
      // ignore storage errors
    }
    const isSmall = window.innerWidth < 768;
    if (this.isSoftwareGl || isSmall) return 'low';
    return 'medium';
  }

  private loadDiscovered(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_DISCOVERED);
      if (!raw) return;
      const list = JSON.parse(raw) as DistrictId[];
      if (Array.isArray(list)) {
        for (const id of list) this.discovered.add(id);
      }
    } catch {
      // ignore
    }
  }

  private saveDiscovered(): void {
    try {
      localStorage.setItem(STORAGE_KEY_DISCOVERED, JSON.stringify(Array.from(this.discovered)));
    } catch {
      // ignore
    }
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
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.started) return;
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
    if (!this.started || e.button !== 0) return;
    this.audio.unlock();
    this.mouseDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.mouseDragging || !this.started) return;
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

  public startGame(): void {
    this.started = true;
    this.audio.unlock();
    this.emitHud();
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
    if (control === 'jump') this.input.jump = active;
    else if (control === 'sprint') this.input.sprint = active;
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
    if (this.quality === q) return;
    this.quality = q;
    try {
      localStorage.setItem(STORAGE_KEY_QUALITY, q);
    } catch {
      // ignore
    }
    const cfg = GRAPHICS_PROFILES[q];
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.pixelRatioMax)
    );
    this.camera.far = cfg.cameraFar;
    this.camera.updateProjectionMatrix();
    this.env.applyGraphicsConfig(cfg, this.isSoftwareGl);
    this.world.rebuildAllLoaded(cfg.chunkRadius, cfg.treesPerChunkFactor, this.focusX(), this.focusZ());
    this.livingCity.setCounts(cfg.trafficCount, cfg.npcCount, this.focusX(), this.focusZ());
    this.emitHud();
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
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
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
    const cfg = GRAPHICS_PROFILES[this.quality];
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
      this.emitHud();
      return;
    }
    const px = this.focusX();
    const pz = this.focusZ();
    const heading = this.activeVehicle ? this.activeVehicle.heading : this.player.heading;

    if (this.activeVehicle) {
      this.activeVehicle.occupied = false;
    }

    const sx = px + Math.sin(heading + Math.PI * 0.5) * 3.8;
    const sz = pz + Math.cos(heading + Math.PI * 0.5) * 3.8;
    const v = new DrivableVehicle(
      `v-custom-${Date.now()}`,
      kind,
      sx,
      sz,
      heading,
      colorHex,
      this.mats.contactShadowTex
    );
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
    const cfg = GRAPHICS_PROFILES[this.quality];
    this.world.rebuildAllLoaded(cfg.chunkRadius, cfg.treesPerChunkFactor, this.focusX(), this.focusZ());
    this.emitHud();
  }

  public pressInteract(): void {
    this.audio.unlock();
    if (this.activeVehicle) {
      // Exit vehicle cleanly to driver side
      const v = this.activeVehicle;
      v.occupied = false;
      const exitX = v.x - Math.cos(v.heading) * (v.kind === 'moto' ? 1.5 : 2.3);
      const exitZ = v.z + Math.sin(v.heading) * (v.kind === 'moto' ? 1.5 : 2.3);
      this.player.resetAt(exitX, exitZ);
      this.player.heading = v.heading;
      this.player.setVisible(true);
      this.activeVehicle = null;
      this.emitHud();
      return;
    }

    // Check nearby POI (dealership, tuning, garage, etc.)
    const poi = this.getNearbyPoi();
    const veh = this.getNearbyVehicle();
    if (poi && (!veh || Math.hypot(poi.x - this.player.x, poi.z - this.player.z) < 12)) {
      this.onOpenGarage(poi.label, poi.kind);
      return;
    }
    if (veh) {
      this.activeVehicle = veh;
      veh.occupied = true;
      this.player.setVisible(false);
      this.cameraYaw = veh.heading + Math.PI;
      this.emitHud();
      return;
    }
    if (poi) {
      this.onOpenGarage(poi.label, poi.kind);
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

    const cfg = GRAPHICS_PROFILES[this.quality];

    // Advance day/night clock gently (1 full cycle ≈ 24 real minutes)
    if (this.autoTime && this.started) {
      this.timeOfDay = (this.timeOfDay + dt * 0.065) % 24;
    }

    if (this.started) {
      if (this.activeVehicle) {
        this.player.x = this.activeVehicle.x;
        this.player.y = this.activeVehicle.y;
        this.player.z = this.activeVehicle.z;
      } else {
        const res = this.player.update(dt, this.input, this.cameraYaw, this.world);
        if (res.moved) this.audio.playFootstep(res.sprinting);
      }
    }

    // Update all drivable vehicles
    const fx = this.focusX();
    const fy = this.focusY();
    const fz = this.focusZ();

    let activeDrift = false;
    let activeOffroad = false;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const isPlayerVeh = v === this.activeVehicle;
      const res = v.update(
        dt,
        isPlayerVeh ? this.input : null,
        this.world,
        this.nightFactor,
        this.weather === 'rain',
        isPlayerVeh
          ? (x, z, r) => this.livingCity.checkVehicleCollision(x, z, r)
          : undefined
      );
      if (isPlayerVeh) {
        activeDrift = res.isDrifting;
        activeOffroad = res.isOffroad;
        if (res.impact > 0.14) {
          this.cameraShake = Math.max(this.cameraShake, res.impact * 0.45);
          this.audio.playCollision(res.impact);
        }
      }
    }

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
          try {
            localStorage.setItem(STORAGE_KEY_BEST_LAP, String(this.raceBestLap));
          } catch {
            // ignore
          }
        }
        this.audio.playLapChime();
      } else {
        this.audio.playLapChime();
      }
      this.raceLapActive = true;
      this.raceLapTime = 0;
    }

    // Ambient aerial traffic (helicopter + jet)
    this.aerial.update(dt);

    // Update living city traffic & sidewalk NPCs
    const lightPhase = this.livingCity.update(dt, fx, fz, this.nightFactor);
    this.mats.updateTrafficLights(lightPhase);

    // Update sky, sun, clouds, fog, rain & wet asphalt
    const envState = this.env.update(dt, this.scene, this.timeOfDay, this.weather, fx, fy, fz, now * 0.001);
    this.nightFactor = envState.nightFactor;
    this.mats.updateAtmosphere(envState.nightFactor, envState.wetness, now * 0.001);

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
      this.saveDiscovered();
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

    // Engine & ambient audio update
    this.audio.update(
      this.activeVehicle !== null,
      this.activeVehicle?.kind ?? null,
      Math.abs(this.activeVehicle?.speed ?? 0),
      this.weather
    );

    // Smooth cinematic / follow camera
    this.updateCamera(dt, fx, fy, fz);

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD updates (~10 Hz)
    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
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
    if (!this.started) {
      // Majestic slow skyline orbit behind the launch title screen
      this.introOrbit += dt * 0.095;
      const r = 135;
      this.camera.position.set(
        Math.sin(this.introOrbit) * r,
        52 + Math.sin(this.introOrbit * 0.7) * 10,
        Math.cos(this.introOrbit) * r
      );
      this.camera.lookAt(0, 22, -45);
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
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();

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
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 60, 6, dt);
      this.camera.updateProjectionMatrix();

      const dist = this.cameraMode === 'far' ? 10.5 : this.cameraMode === 'hood' ? 3.2 : 6.4;
      const height = this.cameraMode === 'hood' ? 2.1 : 2.9;
      _camGoal.set(
        fx + Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * dist,
        fy + height + Math.sin(this.cameraPitch) * dist * 0.48,
        fz + Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * dist
      );
      _camTarget.set(fx, fy + 1.45, fz);
    }

    // Building collision guard: ray-march from target to camera goal so camera never clips into skyscrapers
    const rayDx = _camGoal.x - _camTarget.x;
    const rayDy = _camGoal.y - _camTarget.y;
    const rayDz = _camGoal.z - _camTarget.z;
    const rayLen = Math.hypot(rayDx, rayDz);
    if (rayLen > 2.6) {
      const steps = 7;
      let safeFrac = 1.0;
      for (let s = 1; s <= steps; s++) {
        const frac = s / steps;
        const sx = _camTarget.x + rayDx * frac;
        const sy = _camTarget.y + rayDy * frac;
        const sz = _camTarget.z + rayDz * frac;
        if (this.world.resolveCollisions(sx, sz, 0.55, sy).collided) {
          safeFrac = Math.max(2.6 / rayLen, (s - 0.85) / steps);
          break;
        }
      }
      if (safeFrac < 1.0) {
        _camGoal.set(
          _camTarget.x + rayDx * safeFrac,
          _camTarget.y + rayDy * safeFrac,
          _camTarget.z + rayDz * safeFrac
        );
      }
    }

    // Smooth camera glide + subtle impact shake + keep above terrain floor
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 11, dt);
    const sx = this.cameraShake > 0.01 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const sy = this.cameraShake > 0.01 ? (Math.random() - 0.5) * this.cameraShake * 0.7 : 0;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camGoal.x, 12, dt) + sx;
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, Math.max(fy + 1.1, _camGoal.y), 12, dt) + sy;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camGoal.z, 12, dt);
    this.camera.lookAt(_camTarget);
  }

  private emitHud(): void {
    const fx = this.focusX();
    const fy = this.focusY();
    const fz = this.focusZ();
    const distObj = getDistrictAt(fx, fz);
    const v = this.activeVehicle;

    let prompt: HudSnapshot['prompt'] = null;
    if (!v && this.started) {
      const nearVeh = this.getNearbyVehicle();
      const nearPoi = this.getNearbyPoi();
      if (nearVeh) {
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
      }
    }

    this.onHudUpdate({
      started: this.started,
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
      nearbyVehicles: this.vehicles.map((veh) => ({ x: veh.x, z: veh.z, kind: veh.kind })),
      gpsRoute: this.gpsRoute,
      discoveredIds: Array.from(this.discovered),
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      jsHeapMb: (() => {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        return mem ? Math.round(mem.usedJSHeapSize / (1024 * 1024)) : null;
      })(),
      trafficActive: this.livingCity.getCounts().traffic,
      npcActive: this.livingCity.getCounts().npcs,
      raceLapActive: this.raceLapActive,
      raceLapTime: Number(this.raceLapTime.toFixed(1)),
      raceBestLap: this.raceBestLap,
      vehicleSurface: v ? v.surfaceLabel : 'Yaya',
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);

    this.driftFx.dispose();
    this.aerial.dispose();
    this.livingCity.dispose();
    this.world.dispose();
    this.env.dispose();
    this.mats.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
