import type { GraphicsSettings } from './rendering/graphicsSettings';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type WeatherMode = 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm';
export type TimePreset = 'dawn' | 'day' | 'sunset' | 'night';
export type CameraMode = 'follow' | 'far' | 'hood';
export type VehicleKind = 'coupe' | 'sedan' | 'moto';
export type GamePhase = 'loading' | 'intro' | 'menu' | 'playing';

export interface LoadState {
  progress: number; // 0..100 real progress
  status: string;
}

export type DistrictId =
  | 'downtown'
  | 'skyscrapers'
  | 'financial'
  | 'residential'
  | 'oldtown'
  | 'villas'
  | 'industrial'
  | 'logistics'
  | 'beach'
  | 'marina'
  | 'airport'
  | 'mall'
  | 'highway'
  | 'mountains'
  | 'forest'
  | 'villages'
  | 'dealership'
  | 'tuning'
  | 'raceway'
  | 'nightlife'
  | 'park';

export interface DistrictDef {
  id: DistrictId;
  name: string;
  shortDesc: string;
  x: number;
  z: number;
  radius: number;
  buildingDensity: number; // 0..1
  minHeight: number;
  maxHeight: number;
  trafficDensity: number; // 0..1
  treeDensity: number; // 0..1
  mapColor: string;
  zoneType:
    | 'core'
    | 'highrise'
    | 'commercial'
    | 'residential'
    | 'oldtown'
    | 'villa'
    | 'industrial'
    | 'logistics'
    | 'beach'
    | 'marina'
    | 'airport'
    | 'mall'
    | 'highway'
    | 'mountain'
    | 'forest'
    | 'village'
    | 'dealership'
    | 'tuning'
    | 'raceway'
    | 'nightlife'
    | 'park';
}

export interface WorldPoint {
  x: number;
  z: number;
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  y: number;
  isIntersection: boolean;
  hasTrafficLight: boolean;
  neighbors: number[];
}

export interface RoadSegment {
  id: number;
  a: number;
  b: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
  lanes: number;
  kind: 'highway' | 'arterial' | 'street' | 'coastal' | 'mountain' | 'race' | 'runway';
  length: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  oneWay?: boolean;
}

export type ColliderLayer = 'building' | 'barrier' | 'prop' | 'solid';

export interface AABB2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  minY?: number;
  layer?: ColliderLayer;
  // Optional oriented 2D box (OBB) for diagonal buildings, walls, and guardrails
  cx?: number;
  cz?: number;
  hw?: number;
  hd?: number;
  cosY?: number;
  sinY?: number;
}

export type VoiceRole =
  | 'narrator'
  | 'protagonist'
  | 'kerem'
  | 'selin'
  | 'police'
  | 'shopkeeper'
  | 'mechanic'
  | 'informant'
  | 'citizen_m'
  | 'citizen_f';

export type VoiceEmotion =
  | 'neutral'
  | 'calm'
  | 'happy'
  | 'excited'
  | 'angry'
  | 'surprised'
  | 'fear'
  | 'sad'
  | 'serious'
  | 'sarcastic';

export type VoiceChannel = 'story' | 'dialogue' | 'police' | 'mission' | 'ambient' | 'ui';
export type AcousticEnv = 'street' | 'indoor' | 'vehicle' | 'distant';
export type NpcRole = 'citizen' | 'police' | 'shopkeeper' | 'mechanic' | 'informant';
export type DialogueChoiceTone = 'friendly' | 'neutral' | 'tough' | 'funny' | 'continue' | 'end';

export interface VoiceStateHud {
  status: 'idle' | 'loading' | 'speaking';
  speaker: string;
  role: VoiceRole;
  emotion: VoiceEmotion;
  text: string;
  progress: number; // 0..1
  level: number; // 0..1 for lip/gesture sync
  channel: VoiceChannel;
  source: 'gemini' | 'browser' | 'text';
}

export interface DialogueChoiceHud {
  id: string;
  text: string;
  tone: DialogueChoiceTone;
  disabled?: boolean;
}

export interface DialogueHudState {
  active: boolean;
  npcId: string;
  npcName: string;
  npcRole: NpcRole;
  npcRoleLabel: string;
  npcVoiceRole: VoiceRole;
  emotion: VoiceEmotion;
  speaker: string;
  speakerIsPlayer: boolean;
  text: string;
  phase: 'npc_speaking' | 'awaiting_choice' | 'player_speaking' | 'ending';
  voiceStatus: 'idle' | 'loading' | 'speaking';
  voiceSource: 'gemini' | 'browser' | 'text';
  choices: DialogueChoiceHud[];
  attitude: number; // -2..+2
  turnCount: number;
  canClose: boolean;
  districtName: string;
}

export interface InteractablePOI {
  id: string;
  kind: 'dealership' | 'tuning' | 'garage' | 'raceway' | 'airport' | 'marina';
  label: string;
  actionLabel: string;
  x: number;
  z: number;
  radius: number;
}

export interface VehicleSpec {
  kind: VehicleKind;
  name: string;
  subtitle: string;
  maxSpeed: number; // m/s
  accel: number;
  brake: number;
  turnRate: number;
  length: number;
  width: number;
  height: number;
  defaultColor: number;
}

export interface GraphicsConfig {
  id: GraphicsQuality;
  label: string;
  pixelRatioMax: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowRange: number;
  chunkRadius: number;
  fogNear: number;
  fogFar: number;
  cameraFar: number;
  trafficCount: number;
  npcCount: number;
  rainCount: number;
  treesPerChunkFactor: number;
}

export interface HudSnapshot {
  started: boolean;
  phase: GamePhase;
  loadProgress: number;
  loadStatus: string;
  introTime: number;
  introDuration: number;
  audioBlocked: boolean;
  skipIntroAuto: boolean;
  x: number;
  y: number;
  z: number;
  heading: number; // radians
  speedKmh: number;
  districtId: DistrictId;
  districtName: string;
  discoveredCount: number;
  totalDistricts: number;
  inVehicle: boolean;
  vehicleKind: VehicleKind | null;
  vehicleName: string | null;
  gear: string;
  timeOfDay: number; // 0..24
  weather: WeatherMode;
  quality: GraphicsQuality;
  graphics: GraphicsSettings;
  autoTime: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  fps: number;
  frameMs: number;
  activeChunks: number;
  drawCalls: number;
  triangles: number;
  prompt: {
    type: 'vehicle' | 'poi' | 'shop' | 'property' | 'event' | 'mission' | 'npc';
    label: string;
    action: string;
    poiId?: string;
    poiKind?: InteractablePOI['kind'];
    refId?: string;
  } | null;
  gpsTargetName: string | null;
  gpsTargetPos: WorldPoint | null;
  gpsDistanceM: number | null;
  gpsEtaSec: number | null;
  totalRoadKm: number;
  isNight: boolean;
  nearbyVehicles: Array<{ x: number; z: number; kind: VehicleKind }>;
  gpsRoute: WorldPoint[];
  discoveredIds: DistrictId[];
  geometries: number;
  textures: number;
  jsHeapMb: number | null;
  trafficActive: number;
  npcActive: number;
  raceLapActive: boolean;
  raceLapTime: number;
  raceBestLap: number | null;
  vehicleSurface: string;
  // Open-world gameplay state
  cash: number;
  reputation: number;
  health: number;
  maxHealth: number;
  wantedLevel: number; // 0..5
  wantedHeat: number; // 0..100 continuous cooldown bar
  policeChasing: boolean;
  policeUnitCount: number;
  policeUnitPositions: WorldPoint[];
  inSafeZone: boolean;
  activeInterior: InteriorState | null;
  activeMission: ActiveMissionHud | null;
  missionsSummary: MissionHudItem[];
  activeEvent: CityEventHud | null;
  notifications: GameNotification[];
  ownedItems: string[];
  ownedProperties: string[];
  saveOk: boolean;
  lastSavedAt: number | null;
  masterVolume: number; // 0..1
  sfxVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  voiceEnabled: boolean;
  subtitlesEnabled: boolean;
  voiceVolume: number; // 0..1
  voiceState: VoiceStateHud;
  dialogue: DialogueHudState | null;
  discoveredCountPct: number;
  completedMissionCount: number;
  completedEventCount: number;
  crimeCount: number;
  ledger: Array<{ id: string; delta: number; reason: string; timestamp: number }>;
  worldVehicles: Array<{
    id: string;
    kind: VehicleKind;
    name: string;
    x: number;
    z: number;
    distM: number;
    active: boolean;
    speedKmh: number;
  }>;
  radioPlaying: boolean;
  radioStation: number;
  radioVolume: number;
  appearance: CharacterAppearance;
}

export type OutfitPresetId =
  | 'classic'
  | 'obsidian'
  | 'street_white'
  | 'steel_blue'
  | 'olive_tactical'
  | 'copper_retro';

export type AccentColorId = 'crimson' | 'gold' | 'ice' | 'emerald' | 'silver';

export interface CharacterAppearance {
  displayName: string;
  outfitId: OutfitPresetId;
  accentId: AccentColorId;
  sunglasses: boolean;
}

export interface OutfitPresetDef {
  id: OutfitPresetId;
  name: string;
  jacketHex: number;
  sleeveHex: number;
  pantsHex: number;
  teeHex: number;
  shoeHex: number;
  glbTintHex: number;
  swatchCss: string;
}

export const OUTFIT_PRESETS: OutfitPresetDef[] = [
  {
    id: 'classic',
    name: 'Gece Kırmızısı',
    jacketHex: 0x171a20,
    sleeveHex: 0x252b35,
    pantsHex: 0x202736,
    teeHex: 0xf2f2ee,
    shoeHex: 0x171a20,
    glbTintHex: 0xffffff, // Original GLB textures untouched
    swatchCss: '#252b35',
  },
  {
    id: 'obsidian',
    name: 'Obsidyen Siyah',
    jacketHex: 0x0f1115,
    sleeveHex: 0x181b21,
    pantsHex: 0x111318,
    teeHex: 0x3b3f47,
    shoeHex: 0x0d0f12,
    glbTintHex: 0x8b909a,
    swatchCss: '#14171d',
  },
  {
    id: 'street_white',
    name: 'Sokak Beyazı',
    jacketHex: 0xd8dce3,
    sleeveHex: 0xbec5d1,
    pantsHex: 0x273041,
    teeHex: 0x171a20,
    shoeHex: 0xe5e7eb,
    glbTintHex: 0xf4f6ff,
    swatchCss: '#d8dce3',
  },
  {
    id: 'steel_blue',
    name: 'Çelik Mavi',
    jacketHex: 0x1d324f,
    sleeveHex: 0x264166,
    pantsHex: 0x18202c,
    teeHex: 0xe5e9f0,
    shoeHex: 0x171d27,
    glbTintHex: 0xc2d8f8,
    swatchCss: '#264166',
  },
  {
    id: 'olive_tactical',
    name: 'Zeytin Taktik',
    jacketHex: 0x394a37,
    sleeveHex: 0x455842,
    pantsHex: 0x262925,
    teeHex: 0xd6d3c7,
    shoeHex: 0x1f211d,
    glbTintHex: 0xd0e2c8,
    swatchCss: '#455842',
  },
  {
    id: 'copper_retro',
    name: 'Bakır Retro',
    jacketHex: 0x7a3e28,
    sleeveHex: 0x5c2f20,
    pantsHex: 0x242126,
    teeHex: 0xf0e6dc,
    shoeHex: 0x2b1f1c,
    glbTintHex: 0xf2d1c2,
    swatchCss: '#8c482e',
  },
];

export const ACCENT_SWATCHES: Array<{ id: AccentColorId; name: string; hex: number; css: string }> = [
  { id: 'crimson', name: 'Kızıl', hex: 0xe53945, css: '#e53945' },
  { id: 'gold', name: 'Altın', hex: 0xeab308, css: '#eab308' },
  { id: 'ice', name: 'Buz Mavi', hex: 0x38bdf8, css: '#38bdf8' },
  { id: 'emerald', name: 'Zümrüt', hex: 0x10b981, css: '#10b981' },
  { id: 'silver', name: 'Gümüş', hex: 0xaeb5be, css: '#aeb5be' },
];

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  displayName: 'Gezgin',
  outfitId: 'classic',
  accentId: 'crimson',
  sunglasses: true,
};

export type MissionStatus =
  | 'locked'
  | 'available'
  | 'active'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type MissionObjectiveType = 'reach' | 'talk' | 'pickup' | 'event' | 'deliver';

export interface MissionStepDef {
  id: string;
  type: MissionObjectiveType;
  label: string;
  x: number;
  z: number;
  radius: number;
  timerSec?: number;
}

export interface MissionDef {
  id: string;
  title: string;
  category: 'story' | 'delivery' | 'exploration' | 'street';
  summary: string;
  giverName: string;
  startX: number;
  startZ: number;
  rewardCash: number;
  rewardRep: number;
  requiresMissionId?: string;
  minDiscovered?: number;
  repeatable?: boolean;
  steps: MissionStepDef[];
}

export interface MissionHudItem {
  id: string;
  title: string;
  category: MissionDef['category'];
  summary: string;
  giverName: string;
  status: MissionStatus;
  rewardCash: number;
  rewardRep: number;
  startX: number;
  startZ: number;
  repeatable: boolean;
}

export interface ActiveMissionHud {
  id: string;
  title: string;
  stepIndex: number;
  stepCount: number;
  stepLabel: string;
  targetX: number;
  targetZ: number;
  distanceM: number;
  timeLeftSec: number | null;
  rewardCash: number;
}

export type CityEventKind = 'accident' | 'argument' | 'stranded' | 'cache' | 'street_race';

export interface CityEventHud {
  id: string;
  kind: CityEventKind;
  title: string;
  description: string;
  actionLabel: string;
  x: number;
  z: number;
  distanceM: number;
  rewardCash: number;
  timeLeftSec: number;
  stage: 'active' | 'resolved';
}

export interface ShopDef {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  category: 'market' | 'auto' | 'gear';
}

export interface ShopItemDef {
  id: string;
  shopId: string;
  name: string;
  description: string;
  price: number;
  kind: 'consumable' | 'permanent' | 'paint_pack';
  healAmount?: number;
  clearWanted?: boolean;
}

export interface PropertyDef {
  id: string;
  name: string;
  districtName: string;
  description: string;
  price: number;
  x: number;
  z: number;
  radius: number;
  interiorLabel: string;
  accentColor: string;
}

export interface InteriorState {
  propertyId: string;
  name: string;
  exitX: number;
  exitZ: number;
  isOwned: boolean;
  safeZone: boolean;
}

export type CrimeCategory =
  | 'speeding'
  | 'collision_traffic'
  | 'collision_npc'
  | 'restricted_area'
  | 'property_damage'
  | 'evasion';

export interface CrimeLogEntry {
  id: string;
  category: CrimeCategory;
  severity: number; // 1..3
  timestamp: number;
  x: number;
  z: number;
  witnessed: boolean;
}

export interface GameNotification {
  id: string;
  title: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  createdAt: number;
  read: boolean;
}

export interface ContactEntry {
  id: string;
  name: string;
  role: string;
  district: string;
  actionType: 'mission_gps' | 'shop_gps' | 'property_gps' | 'taxi_dispatch';
  x: number;
  z: number;
  message: string;
}

export interface InputState {
  forward: number; // 0..1
  backward: number; // 0..1
  left: number; // 0..1
  right: number; // 0..1
  jump: boolean;
  sprint: boolean;
  handbrake: boolean;
  horn: boolean;
  joyX: number; // -1..1
  joyY: number; // -1..1 (positive forward)
}

export const GRAPHICS_PROFILES: Record<GraphicsQuality, GraphicsConfig> = {
  low: {
    id: 'low',
    label: 'Düşük',
    pixelRatioMax: 1.0,
    shadows: false,
    shadowMapSize: 512,
    shadowRange: 60,
    chunkRadius: 1,
    fogNear: 260,
    fogFar: 980,
    cameraFar: 2800,
    trafficCount: 14,
    npcCount: 12,
    rainCount: 450,
    treesPerChunkFactor: 0.45,
  },
  medium: {
    id: 'medium',
    label: 'Orta',
    pixelRatioMax: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    shadowRange: 95,
    chunkRadius: 2,
    fogNear: 380,
    fogFar: 1450,
    cameraFar: 3800,
    trafficCount: 30,
    npcCount: 28,
    rainCount: 1100,
    treesPerChunkFactor: 0.8,
  },
  high: {
    id: 'high',
    label: 'Yüksek',
    pixelRatioMax: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    shadowRange: 130,
    chunkRadius: 3,
    fogNear: 520,
    fogFar: 2100,
    cameraFar: 4800,
    trafficCount: 52,
    npcCount: 44,
    rainCount: 2000,
    treesPerChunkFactor: 1.15,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    pixelRatioMax: 2.0,
    shadows: true,
    shadowMapSize: 4096,
    shadowRange: 150,
    chunkRadius: 3,
    fogNear: 620,
    fogFar: 2600,
    cameraFar: 5600,
    trafficCount: 60,
    npcCount: 50,
    rainCount: 2000,
    treesPerChunkFactor: 1.3,
  },
};

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  coupe: {
    kind: 'coupe',
    name: 'Korsan GT',
    subtitle: 'Spor Coupe · Arkadan İtiş',
    maxSpeed: 54, // ~194 km/h
    accel: 22,
    brake: 32,
    turnRate: 2.25,
    length: 4.5,
    width: 1.98,
    height: 1.28,
    defaultColor: 0xb91c1c,
  },
  sedan: {
    kind: 'sedan',
    name: 'Vektor S8',
    subtitle: 'Şehir Sedanı · Dengeli',
    maxSpeed: 40, // ~144 km/h
    accel: 15,
    brake: 26,
    turnRate: 2.0,
    length: 4.75,
    width: 1.94,
    height: 1.46,
    defaultColor: 0x3f4756,
  },
  moto: {
    kind: 'moto',
    name: 'Apex R1',
    subtitle: 'Sokak Motosikleti · Yatma Fiziği',
    maxSpeed: 62, // ~223 km/h
    accel: 30,
    brake: 34,
    turnRate: 2.9,
    length: 2.15,
    width: 0.72,
    height: 1.18,
    defaultColor: 0xdc2626,
  },
};

export const PAINT_SWATCHES = [
  { name: 'Kızıl', hex: 0xb91c1c },
  { name: 'Obsidyen', hex: 0x16181e },
  { name: 'Çelik Gri', hex: 0x525b68 },
  { name: 'Buz Beyaz', hex: 0xd8dce3 },
  { name: 'Gece Lacivert', hex: 0x1d2d4e },
  { name: 'Bakır', hex: 0x9a4b26 },
  { name: 'Zeytin', hex: 0x384d3b },
  { name: 'Gümüş', hex: 0x8f98a6 },
];
