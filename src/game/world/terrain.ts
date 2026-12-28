import { COAST_BASE_Z, WATER_LEVEL, fbm2D } from './worldConfig';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function coastZAt(x: number): number {
  const coastOffset = Math.sin(x * 0.0012) * 140 + Math.cos(x * 0.0029) * 55;
  return COAST_BASE_Z + coastOffset;
}

/**
 * Deterministic continuous heightfield across the entire 12 × 12 km world.
 * Urban core is graded flat at y = 0 for seamless road intersections and sidewalks.
 * Hills rise northwest for luxury villas, mountains rise sharply north (z < -2400),
 * and beaches slope naturally into the southern sea (z > 2900).
 */
export function groundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  const coastZ = coastZAt(x);

  // Marina deck stays flat above water
  const marinaDist = Math.hypot(x - 1750, z - 2900);
  if (marinaDist < 660) {
    return 0.4;
  }

  // Airport plateau stays perfectly flat for runway safety
  const airDx = Math.abs(x + 2850);
  const airDz = Math.abs(z - 2150);
  if (airDx < 880 && airDz < 640) {
    return 0.15;
  }

  // Raceway complex flat pad
  const raceDist = Math.hypot(x - 3450, z + 1250);
  if (raceDist < 660) {
    return 0.2;
  }

  // Central Stadium flat pad
  if (Math.hypot(x + 1450, z - 1280) < 220) {
    return 0.05;
  }

  // Sea floor south of coast
  if (z > coastZ) {
    const t = smoothstep(coastZ, coastZ + 480, z);
    const gentle = (fbm2D(x, z, 420, 2, 31) - 0.5) * 1.4;
    return -0.2 - t * 8.5 + gentle * t;
  }

  // Beach slope band right north of coast
  let h = 0;
  if (z > coastZ - 240) {
    const beachT = smoothstep(coastZ, coastZ - 240, z);
    h = -0.2 + beachT * 0.25;
  }

  // Base urban flatness mask (keep expanded ~2.6 km metro basin smooth)
  const urbanMask = smoothstep(2300, 3150, distFromCenter);

  // Luxury villa rolling hills (northwest quadrant)
  const villaDist = Math.hypot(x + 1850, z + 1700);
  const villaFactor = Math.max(0, 1 - villaDist / 1150);
  const villaHill = villaFactor * villaFactor * (14 + fbm2D(x, z, 550, 2, 71) * 20);

  // Dramatic northern mountain range (z < -2500)
  const northT = smoothstep(-2450, -4850, z);
  const mountainNoise = fbm2D(x, z, 980, 4, 19);
  const ridge = 1 - Math.abs(fbm2D(x + 400, z - 200, 1300, 3, 53) * 2 - 1);
  const mountains = northT * (28 + mountainNoise * 78 + ridge * ridge * 68);

  // Carve smooth valley corridor for the north mountain highway around x ≈ sin(z)*280
  const roadCenterX = Math.sin(z * 0.0022) * 320;
  const roadCorridorDist = Math.abs(x - roadCenterX);
  const corridorFlatten = z < -2150 ? smoothstep(28, 210, roadCorridorDist) : 1;
  const mountainFinal = mountains * (0.28 + 0.72 * corridorFlatten);

  // Gentle countryside undulation east & west outer ring
  const ruralNoise = fbm2D(x, z, 1100, 3, 89);
  const countryside = urbanMask * (1 - smoothstep(coastZ - 550, coastZ - 120, z)) * (ruralNoise * 22 - 4);

  // Outlying eastern forest hills
  const forestDist = Math.hypot(x - 3650, z + 2900);
  const forestMask = Math.max(0, 1 - forestDist / 1800);
  const forestHills = forestMask * fbm2D(x, z, 720, 3, 131) * 36;

  // Western village stays flatter
  const villageDist = Math.hypot(x + 3950, z + 350);
  const villageFlatten = smoothstep(420, 1020, villageDist);

  h += (villaHill + mountainFinal + Math.max(0, countryside) * 0.8 + forestHills * 0.65) * villageFlatten;

  // Clamp very close to sea edge so sand blends naturally
  const coastBlend = smoothstep(coastZ - 40, coastZ - 320, z);
  h = h * coastBlend;

  // Keep inner central basin (r < 2050) strictly flat for clean grid roads
  const innerMask = smoothstep(1850, 2450, distFromCenter);
  h = h * innerMask + Math.min(villaHill, 16) * (1 - innerMask) * 0.14;

  return Math.max(WATER_LEVEL - 8, h);
}

export function isUnderwater(x: number, z: number): boolean {
  return groundHeightAt(x, z) < WATER_LEVEL + 0.1;
}

export function terrainColorAt(x: number, z: number, y: number): [number, number, number] {
  const coastZ = coastZAt(x);

  // Underwater sand/dark seabed
  if (y < WATER_LEVEL + 0.2) return [0.16, 0.21, 0.22];
  // Beach sand
  if (z > coastZ - 260 && y < 3.5) return [0.58, 0.52, 0.4];
  // High rocky mountain peaks
  if (y > 68) return [0.34, 0.34, 0.36];
  if (y > 32) return [0.27, 0.31, 0.26];
  // Central Park lush green
  if (Math.hypot(x, z + 1350) < 560) return [0.18, 0.32, 0.2];
  // Urban concrete/earth base inside expanded city core
  const dist = Math.hypot(x, z);
  if (dist < 2250) return [0.23, 0.24, 0.26];
  // Industrial gritty ground
  if (Math.hypot(x - 2350, z - 1450) < 860 || Math.hypot(x - 2680, z + 320) < 760) {
    return [0.24, 0.24, 0.23];
  }
  // Airport grass/apron
  if (Math.abs(x + 2850) < 880 && Math.abs(z - 2150) < 640) {
    return [0.22, 0.26, 0.22];
  }
  // Countryside & forest green
  return [0.2, 0.29, 0.19];
}
