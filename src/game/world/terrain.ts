import { WATER_LEVEL, fbm2D } from './worldConfig';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Smooth winding West River centerline X as a function of Z */
export function westRiverCenterX(z: number): number {
  return -2120 + Math.sin(z * 0.00145 + 0.4) * 290 + Math.cos(z * 0.0031) * 95;
}

/** Winding West River & Harbor Bay depth mask [0..1] */
export function westRiverMask(x: number, z: number): number {
  // Narrow scenic river connecting NW valley down to the SW Harbor Bay
  let river = 0;
  if (z > -1550 && z < 2350) {
    const cx = westRiverCenterX(z);
    const taper = smoothstep(-1550, -950, z);
    const halfW = (115 + smoothstep(1000, 1950, z) * 165) * taper;
    if (halfW > 4) {
      river = 1 - smoothstep(halfW * 0.55, halfW * 1.18, Math.abs(x - cx));
    }
  }

  // Wide SW Harbor basin framing the LİMAN quay strictly outside concrete deck (east of -2020, south of 2680)
  const bayDx = (x + 1950) / 980;
  const bayDz = (z - 2820) / 680;
  const harborDist = Math.hypot(bayDx, bayDz);
  const harbor = 1 - smoothstep(0.62, 1.04, harborDist);

  // Protective deepwater berth directly south of the concrete quay wall (z >= 2680)
  const slipDx = (x + 2660) / 660;
  const slipDz = (z - 2820) / 290;
  const slip = Math.hypot(slipDx, slipDz);
  const pierWater = slip < 1 ? (1 - smoothstep(0.68, 1.0, slip)) * 0.94 : 0;

  return Math.max(river, harbor, pierWater);
}

/** Alpine Crater Lake (north center of Downtown) depth mask [0..1] */
export function lakeMaskAt(x: number, z: number): number {
  const w = (fbm2D(x, z, 280, 2, 41) - 0.5) * 90;
  const d = Math.hypot(x * 0.88, z + 3320) + w;
  return 1 - smoothstep(280, 410, d);
}

/** Main organic island mask [0..1] — 1 = dry land interior, 0 = deep ocean */
export function islandMaskAt(x: number, z: number): number {
  // Base wide-oval continent proportions matching panoramic island map
  const nx = x / 5420;
  const nz = (z + 180) / 4520;
  const r = Math.hypot(nx, nz);

  // Multi-octave organic coastline peninsulas & coves
  const edgeWarp =
    (fbm2D(x, z, 1950, 3, 17) - 0.5) * 0.28 +
    (fbm2D(x + 900, z - 600, 820, 2, 79) - 0.5) * 0.1;

  // Carve subtle natural bays so silhouette reads crisp & geographic
  const southBeachCurve =
    z > 2000 ? Math.exp(-((x - 100) ** 2) / (1950 * 1950)) * -0.09 : 0;
  const swHarborNotch =
    x < -1200 && z > 1500
      ? Math.exp(-((x + 2500) ** 2) / (1450 * 1450) - ((z - 3350) ** 2) / (980 * 980)) * 0.24
      : 0;
  const seCoveNotch =
    x > 1600 && z > 1900
      ? Math.exp(-((x - 2950) ** 2) / (950 * 950) - ((z - 3400) ** 2) / (850 * 850)) * 0.18
      : 0;
  const nwFjordNotch =
    x < -2200 && z < -1800
      ? Math.exp(-((x + 4250) ** 2) / (1150 * 1150) - ((z + 3250) ** 2) / (900 * 900)) * 0.22
      : 0;

  const effR = r + edgeWarp + southBeachCurve + swHarborNotch + seCoveNotch + nwFjordNotch;
  return 1 - smoothstep(0.84, 1.04, effR);
}

/** Small scenic offshore islets surrounding the main island [0..1] */
export function isletsMaskAt(x: number, z: number): number {
  const warp = (fbm2D(x, z, 310, 2, 113) - 0.5) * 0.22;
  // Southwest twin islets
  const sw1 = 1 - smoothstep(0.65, 1.0, Math.hypot((x + 4650) / 560, (z - 3050) / 360) + warp);
  const sw2 = 1 - smoothstep(0.62, 1.0, Math.hypot((x + 3650) / 360, (z - 3720) / 210) + warp);
  // South offshore sandbar reefs
  const s1 = 1 - smoothstep(0.62, 1.0, Math.hypot((x + 1950) / 280, (z - 3920) / 145) + warp);
  const s2 = 1 - smoothstep(0.62, 1.0, Math.hypot((x - 1650) / 260, (z - 3880) / 160) + warp);
  // Southeast rocky island
  const se1 = 1 - smoothstep(0.65, 1.0, Math.hypot((x - 3650) / 300, (z - 3180) / 420) + warp);
  return Math.max(sw1, sw2, s1, s2, se1);
}

/** Northeast golden-terracotta sandstone desert canyon mask [0..1] */
export function desertFactorAt(x: number, z: number): number {
  const east = smoothstep(1850, 2750, x) * (1 - smoothstep(4350, 4950, x));
  const north = smoothstep(-1550, -2150, z) * (1 - smoothstep(-3850, -4350, z));
  return east * north;
}

/** Southern golden sandy beach curve z-coordinate */
export function coastZAt(x: number): number {
  return 2980 + Math.sin(x * 0.00095) * 145 + Math.cos(x * 0.0022) * 55;
}

/** Shared world-zone predicates keeping terrain heightfield, satellite atlas, and minimap 1-to-1 aligned */
export function isInPortDeck(x: number, z: number): boolean {
  return x > -3280 && x < -2020 && z > 1880 && z < 2680;
}

export function isInAirportPlateau(x: number, z: number): boolean {
  return x > -4680 && x < -2500 && z > -1150 && z < 190;
}

export function isInRacewayPad(x: number, z: number): boolean {
  return Math.hypot((x - 3750) * 0.92, z + 380) < 880;
}

export function isInLogisticsPad(x: number, z: number): boolean {
  return Math.hypot(x - 3250, z - 1380) < 880;
}

export function isInMetroBasin(x: number, z: number): boolean {
  return Math.hypot(x, z + 40) < 1680;
}

export function isInWestTownPad(x: number, z: number): boolean {
  return Math.hypot(x + 3650, z - 980) < 560;
}

/** Signed outward distance from an axis-aligned rectangle (0 inside, >0 outside) */
function rectOutDist(x: number, z: number, minX: number, maxX: number, minZ: number, maxZ: number): number {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  return Math.hypot(dx, dz);
}

/** Smooth flattening weight [0..1] blending dry land smoothly into Harbor, Airport, and Raceway pads */
function landPadFlattenWeight(x: number, z: number): { weight: number; targetY: number } {
  // Port deck west & north land approaches (never lift south/east water faces!)
  const portApproach =
    x <= -2020 && z <= 2680
      ? 1 - smoothstep(0, 380, rectOutDist(x, z, -3280, -2020, 1880, 2680))
      : 0;
  // Airport plateau perimeter ramp
  const airportRamp = 1 - smoothstep(0, 420, rectOutDist(x, z, -4680, -2500, -1150, 190));
  // Raceway pad perimeter ramp
  const raceDist = Math.hypot((x - 3750) * 0.92, z + 380);
  const raceRamp = 1 - smoothstep(820, 1280, raceDist);
  // Stadium pad ramp
  const stadiumRamp = 1 - smoothstep(180, 340, Math.hypot(x + 950, z - 1250));

  let weight = 0;
  let targetY = 0.25;
  if (portApproach > weight) {
    weight = portApproach;
    targetY = 0.48;
  }
  if (airportRamp > weight) {
    weight = airportRamp;
    targetY = 0.22;
  }
  if (raceRamp > weight) {
    weight = raceRamp;
    targetY = 0.26;
  }
  if (stadiumRamp > weight) {
    weight = stadiumRamp;
    targetY = 0.08;
  }
  return { weight, targetY };
}

export function groundHeightAt(x: number, z: number): number {
  const mainIsland = islandMaskAt(x, z);
  const islet = isletsMaskAt(x, z);
  const landMask = Math.max(mainIsland, islet);

  // Port concrete pier peninsula extending safely into SW Harbor Bay (dry!)
  if (isInPortDeck(x, z)) {
    return 0.48;
  }

  // Southern sandy beach piers / headland around GÜNEY PLAJI
  const isSouthBeachBand = x > -1450 && x < 1850 && z > 2450 && z < 3280;

  // Airport plateau stays perfectly flat for twin runways & full perimeter loop road
  if (isInAirportPlateau(x, z)) {
    return 0.22;
  }

  // Raceway complex flat pad
  if (isInRacewayPad(x, z) && landMask > 0.35) {
    return 0.26;
  }

  // Central Stadium flat pad
  if (Math.hypot(x + 950, z - 1250) < 220) {
    return 0.08;
  }

  // Ocean bathymetry outside island & islets
  if (landMask < 0.16) {
    const t = smoothstep(0.16, 0.0, landMask);
    const gentle = (fbm2D(x, z, 480, 2, 31) - 0.5) * 1.1;
    return -0.35 - t * 9.2 + gentle * t;
  }

  // Internal waterways (West River + Harbor Bay + Crater Lake)
  const waterChannel = Math.max(
    mainIsland > 0.2 ? westRiverMask(x, z) : 0,
    lakeMaskAt(x, z)
  );

  // Base terrain height
  let h = 0.25;

  // Gentle sandy shoreline shelf around entire island perimeter
  const coastalShore = smoothstep(0.16, 0.58, landMask);

  // If on an offshore islet (not main island), sculpt a cute rocky sandy knoll
  if (islet > mainIsland && islet > 0.16) {
    const n = fbm2D(x, z, 280, 3, 211);
    return -0.15 + smoothstep(0.16, 0.85, islet) * (5 + n * 16);
  }

  // Keep central metro basin flat
  const distCenter = Math.hypot(x, z + 50);
  const metroFlatten = smoothstep(1450, 2150, distCenter);

  // Keep SE logistics/industrial flat
  const logisticsFlatten = smoothstep(520, 1080, Math.hypot(x - 3250, z - 1380));

  // Keep south beach smoothly sloping down into surf
  const southFlat = isSouthBeachBand ? smoothstep(2350, 2950, z) : 0;

  // Rugged northern alpine mountain chain (KIZIL KANYON NW + Central North ridges + East Forest hills)
  const northT = smoothstep(-1550, -3950, z);
  const mNoise = fbm2D(x, z, 880, 4, 19);
  const ridge = 1 - Math.abs(fbm2D(x + 360, z - 210, 1180, 3, 53) * 2 - 1);
  let mountains = northT * (26 + mNoise * 78 + ridge * ridge * 82);

  // Carve smooth caldera rim around central alpine crater lake (0, -3320) & northern scenic pass
  const lakeDist = Math.hypot(x * 0.88, z + 3320);
  mountains *= 0.24 + 0.76 * smoothstep(380, 760, lakeDist);

  // Carve gentle valley corridor for the central north mountain highway & northern ring ridge
  const roadX = Math.sin(z * 0.0018) * 140;
  mountains *= 0.28 + 0.72 * smoothstep(65, 310, Math.abs(x - roadX));
  const northRingPass = Math.abs(z + 3760);
  if (Math.abs(x) < 2100 && northRingPass < 380) {
    const passX = 1 - smoothstep(1250, 2100, Math.abs(x));
    const passZ = 1 - smoothstep(85, 380, northRingPass);
    mountains *= 1 - 0.58 * passX * passZ;
  }

  // Northeast golden sandstone canyon / terraced desert mesa peaks with sharper ridge erosion
  const desert = desertFactorAt(x, z);
  const rawMesa = fbm2D(x, z, 680, 4, 173);
  const mesaRidge = 1 - Math.abs(fbm2D(x - 240, z + 310, 520, 3, 97) * 2 - 1);
  const mesaSteps = Math.floor(rawMesa * 5) / 5 * 0.5 + rawMesa * 0.34 + mesaRidge * 0.16;
  const mesaElev = desert * (14 + mesaSteps * 84);

  // Outer coastal foothills wrapping gently around island edge
  const hillNoise = fbm2D(x, z, 960, 3, 89);
  const coastalHills =
    metroFlatten *
    logisticsFlatten *
    (1 - southFlat * 0.85) *
    smoothstep(0.32, 0.85, mainIsland) *
    (hillNoise * 24 - 2);

  // Villa rolling hills (NW edge overlooking harbor & downtown)
  const villaDist = Math.hypot(x + 1250, z + 1550);
  const villaHill = Math.max(0, 1 - villaDist / 900) ** 2 * (12 + hillNoise * 16);

  h += (mountains + mesaElev + Math.max(0, coastalHills) + villaHill) * metroFlatten;

  // Apply smooth shoreline taper down to water level
  h = h * coastalShore;

  if (southFlat > 0) {
    const seaEdge = smoothstep(3260, 2550, z);
    h = h * (1 - southFlat * 0.88) + (0.2 + seaEdge * 0.6) * (southFlat * 0.88);
  }

  // Smoothly ramp hills/approaches down into Harbor, Airport, Raceway, and Stadium pads (zero cliff walls!)
  const padBlend = landPadFlattenWeight(x, z);
  if (padBlend.weight > 0) {
    h = h * (1 - padBlend.weight) + padBlend.targetY * padBlend.weight;
  }

  // Strictly flat inner downtown core so skyscrapers & streets align crisply
  if (distCenter < 1420 && waterChannel < 0.04) {
    h = 0.22;
  }

  // Smoothly carve river/bay/lake channels without 10m hard cliff walls at banks
  if (waterChannel > 0.001) {
    const bankCut = smoothstep(0.0, 0.24, waterChannel);
    const bedDepth = smoothstep(0.08, 0.78, waterChannel);
    const bedY = -0.15 - bedDepth * 6.2;
    h = h * (1 - bankCut) + bedY * bankCut;
  }

  return Math.max(WATER_LEVEL - 9.0, h);
}

/**
 * Shared road/bridge deck elevation used identically by 3D road rendering,
 * GPS ribbons, vehicles, traffic, and player physics so bridges are rock solid.
 */
export function roadDeckYAt(x: number, z: number): number {
  const g = groundHeightAt(x, z);
  const deckY = WATER_LEVEL + 3.15;
  if (g >= deckY) return g + 0.14;
  if (g >= WATER_LEVEL + 2.15) return g + 0.14;
  // Wide smooth arch ramp from dry shore up over waterways for gentle drivable bridge slopes
  const bridgeBlend = smoothstep(WATER_LEVEL + 2.15, WATER_LEVEL - 1.6, g);
  return g * (1 - bridgeBlend) + deckY * bridgeBlend + 0.14;
}

export function isUnderwater(x: number, z: number): boolean {
  return groundHeightAt(x, z) < WATER_LEVEL + 0.1;
}

export function terrainColorAt(x: number, z: number, y: number): [number, number, number] {
  const desert = desertFactorAt(x, z);

  // Underwater seabed
  if (y < WATER_LEVEL + 0.2) return [0.1, 0.28, 0.36];

  const inAirport = x > -4650 && x < -2520 && z > -1150 && z < 150;
  const inPort = x > -3280 && x < -2020 && z > 1880 && z < 2680;
  const inLogistics = Math.hypot(x - 3250, z - 1380) < 880;
  const inRace = Math.hypot((x - 3750) * 0.9, z + 380) < 880;
  const inMetro = Math.hypot(x, z + 40) < 1680;
  const inWestTown = Math.hypot(x + 3650, z - 980) < 560;

  // Airport & Port concrete aprons
  if (inAirport || inPort) return [0.33, 0.35, 0.38];
  // Raceway manicured infield turf with natural mowed-band variation
  if (inRace) {
    const turf = fbm2D(x, z, 260, 2, 137);
    const stripe = (Math.sin(x * 0.04) * 0.5 + 0.5) * 0.03;
    return [0.17 + turf * 0.05 + stripe, 0.31 + turf * 0.07 + stripe, 0.14 + turf * 0.03];
  }
  // Industrial / Logistics concrete pad
  if (inLogistics) return [0.31, 0.32, 0.34];
  // Central urban & West Town granite/concrete pad (prevents downtown turning into beach sand!)
  if (inMetro || inWestTown) {
    const urbanTex = fbm2D(x, z, 280, 2, 137);
    const v = 0.25 + urbanTex * 0.06;
    return [v, v + 0.015, v + 0.035];
  }
  // Warm golden beach sand strictly on actual coastal shorelines (never flat inland zones)
  const nearCoast = islandMaskAt(x, z) < 0.68 || (x > -1450 && x < 1850 && z > 2450);
  if (y < 1.8 && nearCoast) return [0.7, 0.62, 0.45];
  // High rocky alpine slate peaks
  if (y > 88 && desert < 0.3) return [0.39, 0.41, 0.44];
  if (y > 52 && desert < 0.3) return [0.28, 0.32, 0.28];
  // Golden-terracotta NE canyon & mesa rock with stratified rock shading
  if (desert > 0.2) {
    const strata = (Math.sin(y * 0.42) * 0.5 + 0.5) * 0.12;
    const grit = fbm2D(x, z, 340, 2, 71) * 0.09;
    return [0.58 + strata * 0.7 + grit, 0.42 + strata * 0.45 + grit * 0.7, 0.28 + grit * 0.4];
  }
  // Rich deep pine forest & olive coastal meadows
  const lush = fbm2D(x, z, 520, 2, 137);
  return [0.16 + lush * 0.08, 0.29 + lush * 0.11, 0.13 + lush * 0.05];
}
