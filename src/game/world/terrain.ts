import { COAST_BASE_Z, WATER_LEVEL, fbm2D } from './worldConfig';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Southern meandering coastline */
export function coastZAt(x: number): number {
  const wave = Math.sin(x * 0.00085) * 190 + Math.cos(x * 0.0021) * 75;
  // Subtle bay indentation around Marina (x ≈ 1750)
  const marinaBay = Math.exp(-((x - 1750) ** 2) / (580 * 580)) * -190;
  // Headland jutting slightly south for the Coastal Lighthouse (x ≈ -1180)
  const lighthouseCape = Math.exp(-((x + 1180) ** 2) / (320 * 320)) * 120;
  return COAST_BASE_Z + 180 + wave + marinaBay + lighthouseCape;
}

/** Western outer seafront coastline */
export function westCoastXAt(z: number): number {
  return -5320 + Math.sin(z * 0.00095) * 230 + Math.cos(z * 0.0022) * 85;
}

/** Eastern outer seafront coastline */
export function eastCoastXAt(z: number): number {
  return 5320 + Math.sin(z * 0.00105 + 1.2) * 220 + Math.cos(z * 0.0024) * 85;
}

/**
 * West Strait / Batı Körfezi: sweeps in from the western sea between
 * Batıkent (north) and the Airport Peninsula (south).
 * Returns [0..1] depth mask.
 */
export function westChannelMask(x: number, z: number): number {
  if (x > -2180) return 0;
  const centerZ = 980 + Math.sin((x + 4200) * 0.00115) * 135;
  const taper = smoothstep(-2220, -2780, x);
  const mouthWiden = smoothstep(-4200, -5500, x) * 110;
  const halfW = (175 + mouthWiden) * taper;
  if (halfW < 5) return 0;
  const dist = Math.abs(z - centerZ);
  return 1 - smoothstep(halfW * 0.58, halfW * 1.15, dist);
}

/**
 * East Strait / Doğu Boğazı: flows north from the southern sea between
 * Industrial Mainland (west) and East Bay Island (east).
 * Returns [0..1] depth mask.
 */
export function eastChannelMask(x: number, z: number): number {
  if (z < 120) return 0;
  const centerX = 3240 + Math.sin(z * 0.00105) * 130;
  const taper = smoothstep(140, 620, z);
  const mouthWiden = smoothstep(2400, 3400, z) * 120;
  const halfW = (160 + mouthWiden) * taper;
  if (halfW < 5) return 0;
  const dist = Math.abs(x - centerX);
  return 1 - smoothstep(halfW * 0.56, halfW * 1.15, dist);
}

/** Inland alpine & canyon lakes depth mask [0..1] */
export function lakeMaskAt(x: number, z: number): number {
  // Alpine Lake (Kuzey Gölü)
  const w1 = (fbm2D(x, z, 360, 2, 41) - 0.5) * 140;
  const dAlpine = Math.hypot((x + 1450) * 0.92, z + 3380) + w1;
  const mAlpine = 1 - smoothstep(260, 410, dAlpine);

  // Canyon Reservoir (Kanyon Gölü)
  const w2 = (fbm2D(x, z, 300, 2, 97) - 0.5) * 110;
  const dCanyon = Math.hypot(x - 2200, (z + 3150) * 1.1) + w2;
  const mCanyon = 1 - smoothstep(210, 340, dCanyon);

  return Math.max(mAlpine, mCanyon);
}

/** Northeast arid sandstone/mesa biome mask [0..1] */
export function desertFactorAt(x: number, z: number): number {
  const east = smoothstep(820, 1750, x) * (1 - smoothstep(4250, 4950, x));
  const north = smoothstep(-1550, -2400, z) * (1 - smoothstep(-4550, -5250, z));
  return east * north;
}

/** Returns true if coordinate sits inside any ocean, bay, strait, or lake */
export function isWaterMaskAt(x: number, z: number): boolean {
  return groundHeightAt(x, z) < WATER_LEVEL + 0.15;
}

/**
 * Deterministic continuous heightfield across the entire 12 × 12 km world.
 * Original UNDERCITY geography featuring:
 * - Sculpted outer ocean coastlines (West, South, East)
 * - Two major internal water channels crossed by 3D bridges
 * - Two inland mountain/canyon lakes
 * - Golden Northeast sandstone canyon/mesa biome (Kızıl Kanyon)
 * - Dramatic northern alpine mountain range (Kuzey Zirvesi)
 * - Large flat metropolitan pads for seamless districts & runways
 */
/** Northern organic alpine seafront coastline */
export function northCoastZAt(x: number): number {
  return -5380 + Math.sin(x * 0.00085 + 0.7) * 210 + Math.cos(x * 0.0021) * 80;
}

export function groundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  const coastZ = coastZAt(x);
  const northZ = northCoastZAt(x);
  const westX = westCoastXAt(z);
  const eastX = eastCoastXAt(z);

  // Water bodies (outer ocean on all 4 sides + internal straits + lakes)
  const southSeaT = smoothstep(coastZ - 20, coastZ + 460, z);
  const northSeaT = smoothstep(northZ + 20, northZ - 420, z);
  const westSeaT = smoothstep(westX + 20, westX - 420, x);
  const eastSeaT = smoothstep(eastX - 20, eastX + 420, x);
  const outerSea = Math.max(southSeaT, northSeaT, westSeaT, eastSeaT);
  const channel = Math.max(westChannelMask(x, z), eastChannelMask(x, z), lakeMaskAt(x, z));

  // Marina deck stays flat above water (piers sit right beside East Marina Bay)
  const marinaDist = Math.hypot(x - 1750, z - 2840);
  if (marinaDist < 420 && channel < 0.25) {
    return 0.45;
  }

  // Airport plateau stays perfectly flat for runway safety
  if (Math.abs(x + 2900) < 920 && Math.abs(z - 2200) < 620 && channel < 0.2) {
    return 0.18;
  }

  // Raceway complex flat pad
  if (Math.hypot(x - 3550, z + 1250) < 680) {
    return 0.25;
  }

  // Central Stadium flat pad
  if (Math.hypot(x + 1450, z - 1280) < 230) {
    return 0.08;
  }

  // Carve ocean seafloor cleanly
  if (outerSea > 0.02 && channel < 0.02) {
    const gentle = (fbm2D(x, z, 420, 2, 31) - 0.5) * 1.2;
    if (outerSea > 0.18) {
      return -0.25 - outerSea * 9.0 + gentle * outerSea;
    }
  }

  // Carve internal channels & lakes cleanly
  if (channel > 0.04) {
    const depth = smoothstep(0.04, 0.85, channel);
    return -0.15 - depth * 6.4;
  }

  // Base terrain elevation
  let h = 0.2;

  // Beach slope band right north of south coast
  if (z > coastZ - 260) {
    const beachT = smoothstep(coastZ, coastZ - 260, z);
    h = -0.2 + beachT * 0.45;
  }

  // Keep central metro basin flat
  const urbanMask = smoothstep(2150, 3050, distFromCenter);

  // Luxury villa rolling hills (northwest quadrant)
  const villaDist = Math.hypot(x + 1850, z + 1680);
  const villaFactor = Math.max(0, 1 - villaDist / 1180);
  const villaHill = villaFactor * villaFactor * (14 + fbm2D(x, z, 520, 2, 71) * 24);

  // Dramatic northern alpine mountain range (z < -2500)
  const northT = smoothstep(-2450, -4750, z);
  const mountainNoise = fbm2D(x, z, 960, 4, 19);
  const ridge = 1 - Math.abs(fbm2D(x + 380, z - 180, 1280, 3, 53) * 2 - 1);
  const mountains = northT * (30 + mountainNoise * 82 + ridge * ridge * 76);

  // Carve smooth valley corridor for the north mountain highway around x ≈ sin(z)*320
  const roadCenterX = Math.sin(z * 0.0022) * 320;
  const roadCorridorDist = Math.abs(x - roadCenterX);
  const corridorFlatten = z < -2100 ? smoothstep(32, 220, roadCorridorDist) : 1;
  const mountainFinal = mountains * (0.24 + 0.76 * corridorFlatten);

  // Northeast golden desert mesa terraces (stepped canyon silhouettes!)
  const desert = desertFactorAt(x, z);
  const rawMesa = fbm2D(x, z, 780, 3, 173);
  const steppedMesa = Math.floor(rawMesa * 4.5) / 4.5 * 0.65 + rawMesa * 0.35;
  const mesaElev = desert * (steppedMesa * 34 + 2);

  // Gentle countryside undulation east & west
  const ruralNoise = fbm2D(x, z, 1080, 3, 89);
  const countryside =
    urbanMask *
    (1 - smoothstep(coastZ - 580, coastZ - 140, z)) *
    (1 - desert * 0.7) *
    (ruralNoise * 24 - 4);

  // Outlying eastern forest hills
  const forestDist = Math.hypot(x - 4350, z + 2900);
  const forestMask = Math.max(0, 1 - forestDist / 1700);
  const forestHills = forestMask * fbm2D(x, z, 680, 3, 131) * 38;

  // Batıkent West City flat plateau
  const batikentFlatten = smoothstep(520, 1180, Math.hypot(x + 4050, z + 420));
  // East Bay Island flat plateau
  const eastIslandFlatten = smoothstep(520, 1120, Math.hypot(x - 4350, z - 1420));
  // Desert Town flat plateau (Kızılkent)
  const desertTownFlatten = smoothstep(360, 820, Math.hypot(x - 2450, z + 4050));

  h +=
    (villaHill +
      mountainFinal +
      mesaElev +
      Math.max(0, countryside) * 0.8 +
      forestHills * 0.65) *
    batikentFlatten *
    eastIslandFlatten *
    desertTownFlatten;

  // Blend down smoothly toward coastlines & outer edges
  const southBlend = smoothstep(coastZ + 10, coastZ - 310, z);
  const northBlend = smoothstep(northZ - 10, northZ + 290, z);
  const westBlend = smoothstep(westX - 10, westX + 290, x);
  const eastBlend = smoothstep(eastX + 10, eastX - 290, x);
  h = h * southBlend * northBlend * westBlend * eastBlend;

  // Keep inner central basin strictly flat for clean grid roads
  const innerMask = smoothstep(1900, 2550, distFromCenter);
  h = h * innerMask + Math.min(villaHill, 16) * (1 - innerMask) * 0.14;

  // Softly push down edges where outerSea is tiny (0.02..0.18)
  if (outerSea > 0) {
    h = h * (1 - outerSea) + (-1.5) * outerSea;
  }

  return Math.max(WATER_LEVEL - 8.5, h);
}

/**
 * Shared road/bridge deck elevation used identically by 3D road rendering,
 * GPS ribbons, vehicles, traffic, and player physics so bridges feel rock solid.
 */
export function roadDeckYAt(x: number, z: number): number {
  const g = groundHeightAt(x, z);
  if (g >= WATER_LEVEL + 0.55) return g + 0.14;
  const bridgeBlend = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL - 0.85, g);
  const deckY = WATER_LEVEL + 2.35; // clean ~2.35 m clearance above sparkling water
  return g * (1 - bridgeBlend) + deckY * bridgeBlend + 0.14;
}

export function isUnderwater(x: number, z: number): boolean {
  return groundHeightAt(x, z) < WATER_LEVEL + 0.1;
}

export function terrainColorAt(x: number, z: number, y: number): [number, number, number] {
  const coastZ = coastZAt(x);
  const desert = desertFactorAt(x, z);

  // Underwater sand/dark seabed
  if (y < WATER_LEVEL + 0.2) return [0.14, 0.27, 0.34];
  // Beach sand
  if (z > coastZ - 260 && y < 3.6) return [0.76, 0.69, 0.5];
  // High rocky alpine peaks
  if (y > 88) return [0.5, 0.51, 0.54];
  if (y > 52) return [0.39, 0.4, 0.38];
  // Golden Northeast canyon / sandstone mesas
  if (desert > 0.25) {
    const strata = (Math.sin(y * 0.45) * 0.5 + 0.5) * 0.08;
    return [0.64 + strata, 0.53 + strata * 0.7, 0.34];
  }
  // Central Park lush green
  if (Math.hypot(x, z + 1400) < 580) return [0.22, 0.42, 0.24];
  // Urban concrete/earth base inside central city, Batıkent & East Island
  const dist = Math.hypot(x, z);
  if (
    dist < 2350 ||
    Math.hypot(x + 4050, z + 420) < 880 ||
    Math.hypot(x - 4350, z - 1420) < 760
  ) {
    return [0.31, 0.33, 0.36];
  }
  // Industrial gritty ground
  if (Math.hypot(x - 2300, z - 1450) < 860 || Math.hypot(x - 2680, z + 320) < 760) {
    return [0.32, 0.31, 0.29];
  }
  // Airport grass/apron
  if (Math.abs(x + 2900) < 920 && Math.abs(z - 2200) < 620) {
    return [0.28, 0.34, 0.26];
  }
  // Lush hillside & forest green
  return [0.25, 0.39, 0.22];
}
