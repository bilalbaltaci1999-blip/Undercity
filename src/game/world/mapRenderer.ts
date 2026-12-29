import { RoadSegment } from '../types';
import { computeChunkBuildingLots } from './chunkBuilder';
import { CIVIC_LANDMARKS, CivicLandmarkSpec } from './civicProps';
import { RoadNetwork } from './roadNetwork';
import {
  desertFactorAt,
  groundHeightAt,
  isInAirportPlateau,
  isInLogisticsPad,
  isInMetroBasin,
  isInPortDeck,
  isInRacewayPad,
  isInWestTownPad,
} from './terrain';
import { CHUNK_GRID, WATER_LEVEL, WORLD_HALF, WORLD_SIZE, fbm2D } from './worldConfig';

export const MAP_TERRAIN_SIZE = 512;
export const MAP_BUILDINGS_SIZE = 768;

export const MAP_OCEAN_DEEP = '#0a3352';

const ROAD_TIER_ORDER: Record<RoadSegment['kind'], number> = {
  street: 0,
  mountain: 1,
  coastal: 2,
  arterial: 3,
  highway: 4,
  race: 5,
  runway: 6,
};

/** Sort roads so major highways, bridges, raceway, and runways always draw cleanly on top of minor streets */
export function sortRoadsByTier(segs: RoadSegment[]): RoadSegment[] {
  return segs.slice().sort((a, b) => ROAD_TIER_ORDER[a.kind] - ROAD_TIER_ORDER[b.kind]);
}

/** Shared vector landmark layer (harbor quay/piers/cranes/ship, airport apron, stadium, raceway, lake pier) */
export function drawSpecialLandmarksVector(
  ctx: CanvasRenderingContext2D,
  toPx: (wx: number) => number,
  toPy: (wz: number) => number,
  pxPerM: number
): void {
  // 1. Airport concrete apron, terminal concourse, hangar & runway threshold bars
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(toPx(-4520), toPy(-640), 1860 * pxPerM, 240 * pxPerM);
  ctx.fillStyle = '#64748b';
  ctx.fillRect(toPx(-3420), toPy(-600), 180 * pxPerM, 62 * pxPerM);
  ctx.fillStyle = '#475569';
  ctx.fillRect(toPx(-3500), toPy(-600), 70 * pxPerM, 62 * pxPerM);
  ctx.fillStyle = '#f8fafc';
  for (const rz of [-720, -320]) {
    for (const rx of [-4490, -2670]) {
      ctx.fillRect(toPx(rx - 14), toPy(rz - 18), Math.max(1.5, 28 * pxPerM), Math.max(2, 36 * pxPerM));
    }
  }

  // 2. SW Harbor concrete quay deck (-3280..-2020, 1880..2680), seawall hazard line, container rows, flush piers, cranes & ship
  ctx.fillStyle = '#8b929a';
  ctx.fillRect(toPx(-3280), toPy(1880), 1260 * pxPerM, 800 * pxPerM);
  // Crisp quay seawall edges (south z=2680, east x=-2020)
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = Math.max(0.8, 3.5 * pxPerM);
  ctx.beginPath();
  ctx.moveTo(toPx(-3280), toPy(2680));
  ctx.lineTo(toPx(-2020), toPy(2680));
  ctx.lineTo(toPx(-2020), toPy(1880));
  ctx.stroke();

  const cColors = ['#b91c1c', '#1d4ed8', '#d97706', '#0f766e', '#e5e7eb'];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 7; col++) {
      ctx.fillStyle = cColors[(row * 3 + col) % cColors.length];
      ctx.fillRect(
        toPx(-3160 + col * 135),
        toPy(2010 + row * 120),
        Math.max(2, 75 * pxPerM),
        Math.max(1.2, 22 * pxPerM)
      );
    }
  }
  // Yellow quay gantry cranes at z = 2662 (matching 3D chunkBuilder exact coordinates)
  ctx.fillStyle = '#facc15';
  for (const cxOff of [-215, 165]) {
    ctx.fillRect(toPx(-2650 + cxOff - 10), toPy(2656), Math.max(1.6, 20 * pxPerM), Math.max(3, 56 * pxPerM));
  }
  // Three timber piers flush from z = 2680 south to z = 2810
  ctx.fillStyle = '#92400e';
  for (let i = -1; i <= 1; i++) {
    ctx.fillRect(toPx(-2650 + i * 76 - 5.25), toPy(2680), Math.max(1.5, 10.5 * pxPerM), Math.max(4, 130 * pxPerM));
  }
  // Moored cargo container ship centered at (-2865, 2750), 20m × 108m
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(toPx(-2875), toPy(2696), Math.max(2.2, 20 * pxPerM), Math.max(5, 108 * pxPerM));
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(toPx(-2873), toPy(2720), Math.max(1.6, 16 * pxPerM), Math.max(3, 54 * pxPerM));
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(toPx(-2873.5), toPy(2706), Math.max(1.6, 17 * pxPerM), Math.max(1.6, 14 * pxPerM));

  // 3. Raceway infield grandstand & red/white pit strip
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(toPx(3650), toPy(-110), Math.max(4, 210 * pxPerM), Math.max(2, 48 * pxPerM));
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(toPx(3740), toPy(-50), Math.max(3, 45 * pxPerM), Math.max(1.5, 16 * pxPerM));

  // 4. UNDERCITY Stadium oval & lush pitch
  ctx.save();
  ctx.translate(toPx(-950), toPy(1250));
  ctx.fillStyle = '#b4bcc4';
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(6, 110 * pxPerM), Math.max(8, 134 * pxPerM), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#2d7a42';
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(4, 52 * pxPerM), Math.max(5, 72 * pxPerM), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 5. Crater Lake wooden viewing pier & SE coastal lighthouse beacon
  ctx.fillStyle = '#a16207';
  ctx.fillRect(toPx(-4.5), toPy(-2965), Math.max(1.6, 9 * pxPerM), Math.max(4, 68 * pxPerM));
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(toPx(3650), toPy(3180), Math.max(2.2, 22 * pxPerM), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(toPx(3650), toPy(3180), Math.max(1.1, 10 * pxPerM), 0, Math.PI * 2);
  ctx.fill();
}

export const CIVIC_LANDMARK_META: Record<
  CivicLandmarkSpec['kind'],
  { label: string; desc: string; color: string }
> = {
  hospital: { label: 'UNDERCITY Hastanesi', desc: 'Acil servis, helikopter pisti ve 24 saat sağlık merkezi', color: '#dc2626' },
  police: { label: 'Emniyet Müdürlüğü', desc: 'Merkez polis karakolu ve güvenlik kompleksi', color: '#2563eb' },
  fire: { label: 'Merkez İtfaiye', desc: 'İtfaiye istasyonu ve müdahale kulesi', color: '#ea580c' },
  gas: { label: 'Akaryakıt İstasyonu', desc: '24/7 petrol istasyonu ve yol kenarı market', color: '#ef4444' },
  dealer: { label: 'Oto Galerisi', desc: 'Lüks otomobil ve motosiklet showroomu', color: '#f59e0b' },
  mall: { label: 'Metropol AVM', desc: 'Cam kubbeli alışveriş ve yaşam merkezi', color: '#6366f1' },
  supermarket: { label: 'Süpermarket', desc: 'Geniş otoparklı şehir süpermarketi', color: '#22c55e' },
  parking: { label: 'Katlı Otopark', desc: 'Çok katlı merkez araç otoparkı', color: '#38bdf8' },
  construction: { label: 'İnşaat Sahası', desc: 'Yüksek vinçli aktif şantiye kulesi', color: '#eab308' },
  cafe: { label: 'Meydan Kafe', desc: 'Açık teraslı restoran ve kahve noktası', color: '#d97706' },
};

/** Draws a crisp recognizable top-down footprint for any CIVIC_LANDMARK (shared by satellite atlas & minimap) */
export function drawCivicLandmarkFootprint(
  ctx: CanvasRenderingContext2D,
  lm: CivicLandmarkSpec,
  sx: number,
  sy: number,
  pxPerM: number
): void {
  const w = Math.max(4, lm.halfW * 2 * pxPerM);
  const d = Math.max(4, lm.halfD * 2 * pxPerM);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-lm.rotY);

  // Subtle ambient contact shadow
  ctx.fillStyle = 'rgba(12, 16, 22, 0.5)';
  ctx.fillRect(-w * 0.5 + 1.4, -d * 0.5 + 1.4, w, d);

  switch (lm.kind) {
    case 'hospital': {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, Math.max(1.2, d * 0.14));
      // Red cross on left roof
      const cx = -w * 0.22;
      const cs = Math.max(2.2, Math.min(w, d) * 0.16);
      ctx.fillRect(cx - cs * 0.26, -cs * 0.8, cs * 0.52, cs * 1.6);
      ctx.fillRect(cx - cs * 0.8, -cs * 0.26, cs * 1.6, cs * 0.52);
      // Helipad circle on right roof
      if (w >= 9) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(w * 0.22, -d * 0.06, Math.max(1.8, cs * 0.85), 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'police': {
      ctx.fillStyle = '#334155';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = Math.max(1, pxPerM * 1.4);
      ctx.strokeRect(-w * 0.44, -d * 0.44, w * 0.88, d * 0.88);
      break;
    }
    case 'fire': {
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(w * 0.16, -d * 0.38, w * 0.28, d * 0.4);
      break;
    }
    case 'gas': {
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(-w * 0.45, -d * 0.2, w * 0.9, d * 0.5);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-w * 0.45, d * 0.16, w * 0.9, Math.max(1, d * 0.14));
      break;
    }
    case 'mall': {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.ellipse(0, -d * 0.06, Math.max(2, w * 0.26), Math.max(1.8, d * 0.24), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      break;
    }
    case 'parking': {
      ctx.fillStyle = '#475569';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-w * 0.42, -d * 0.42, w * 0.84, d * 0.84);
      if (w >= 9) {
        ctx.fillStyle = '#e0f2fe';
        ctx.font = `700 ${Math.max(5, Math.min(9, d * 0.52))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', 0, 0.3);
      }
      break;
    }
    case 'construction': {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-w * 0.45, -d * 0.45, w * 0.9, d * 0.9);
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = Math.max(1.1, pxPerM * 1.4);
      ctx.beginPath();
      ctx.moveTo(w * 0.35, d * 0.1);
      ctx.lineTo(-w * 0.55, d * 0.1);
      ctx.stroke();
      break;
    }
    case 'dealer': {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-w * 0.48, d * 0.25, w * 0.96, Math.max(1, d * 0.18));
      break;
    }
    case 'supermarket': {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(-w * 0.48, d * 0.28, w * 0.96, Math.max(1, d * 0.18));
      break;
    }
    case 'cafe': {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-w * 0.44, -d * 0.46, w * 0.88, d * 0.52);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-w * 0.4, d * 0.08, w * 0.8, d * 0.34);
      break;
    }
  }
  ctx.restore();
}

/**
 * High-resolution photorealistic satellite-style atlas baked directly from
 * UNDERCITY's live 12 × 12 km terrain heightfield, river, harbor bay, crater lake,
 * golden desert canyon, landmarks, civic buildings, and real 3D building generator.
 */
export class CityMapAtlas {
  public readonly terrainCanvas: HTMLCanvasElement;
  public readonly buildingsCanvas: HTMLCanvasElement;
  public readonly totalBuildings: number;

  constructor(roads: RoadNetwork) {
    this.terrainCanvas = this.bakeTerrain();
    const res = this.bakeBuildingsAndLandmarks(roads);
    this.buildingsCanvas = res.canvas;
    this.totalBuildings = res.count;
  }

  private bakeTerrain(): HTMLCanvasElement {
    const size = MAP_TERRAIN_SIZE;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const img = ctx.createImageData(size, size);
    const data = img.data;
    const cellWorld = WORLD_SIZE / size;
    const heights = new Float32Array(size * size);

    for (let py = 0; py < size; py++) {
      const wz = -WORLD_HALF + (py + 0.5) * cellWorld;
      const row = py * size;
      for (let px = 0; px < size; px++) {
        const wx = -WORLD_HALF + (px + 0.5) * cellWorld;
        heights[row + px] = groundHeightAt(wx, wz);
      }
    }

    for (let py = 0; py < size; py++) {
      const wz = -WORLD_HALF + (py + 0.5) * cellWorld;
      const row = py * size;
      const rowDown = Math.min(size - 1, py + 1) * size;
      for (let px = 0; px < size; px++) {
        const wx = -WORLD_HALF + (px + 0.5) * cellWorld;
        const h = heights[row + px];

        let r = 10;
        let g = 51;
        let b = 82;

        if (h < WATER_LEVEL + 0.14) {
          // Deep navy ocean -> vibrant turquoise coastal shelf -> foamy white shoreline surf
          const depth = Math.min(1, Math.max(0, (WATER_LEVEL - h) / 8.5));
          const seaGrain = (fbm2D(wx, wz, 520, 2, 7) - 0.5) * 10;
          r = 46 - depth * 36 + seaGrain * 0.4;
          g = 158 - depth * 108 + seaGrain * 0.7;
          b = 186 - depth * 102 + seaGrain * 0.9;

          // Bright shallow reef turquoise halo
          if (h > WATER_LEVEL - 1.35) {
            const shelf = 1 - Math.max(0, (WATER_LEVEL - h) / 1.35);
            r += shelf * 46;
            g += shelf * 56;
            b += shelf * 36;
          }
          // Subtle bathymetry ring contour separating coastal shelf & open ocean
          if (h > WATER_LEVEL - 3.6 && h < WATER_LEVEL - 3.25) {
            r += 10;
            g += 14;
            b += 18;
          }
          // Crisp surf foam right along beaches, river edges & islets
          if (h > WATER_LEVEL - 0.24) {
            r += 78;
            g += 66;
            b += 58;
          }
        } else {
          // Strong NW directional hillshade for realistic aerial satellite depth
          const hx = heights[row + Math.min(size - 1, px + 1)];
          const hz = heights[rowDown + px];
          const slopeX = (h - hx) / cellWorld;
          const slopeZ = (h - hz) / cellWorld;
          const shade = Math.max(0.46, Math.min(1.42, 0.98 + (slopeX * 0.85 + slopeZ * 0.72) * 2.15));

          // Fine satellite foliage/rock micro-texture
          const grain = fbm2D(wx, wz, 220, 2, 149) - 0.5;
          const macroTex = fbm2D(wx, wz, 780, 2, 233) - 0.5;
          const desert = desertFactorAt(wx, wz);

          if (isInAirportPlateau(wx, wz)) {
            // Crisp airport infield olive grass & slate tarmac ground
            r = 104 + grain * 14;
            g = 114 + grain * 14;
            b = 102 + grain * 10;
          } else if (isInPortDeck(wx, wz)) {
            // Industrial dockyard concrete slab
            r = 116 + grain * 14;
            g = 122 + grain * 14;
            b = 128 + grain * 12;
          } else if (isInRacewayPad(wx, wz)) {
            // Manicured raceway infield grass & gravel
            r = 88 + grain * 16;
            g = 118 + grain * 18;
            b = 70 + grain * 12;
          } else if (isInLogisticsPad(wx, wz) || isInMetroBasin(wx, wz) || isInWestTownPad(wx, wz)) {
            // Cohesive urban block slate/concrete pad
            r = 96 + grain * 14;
            g = 101 + grain * 14;
            b = 109 + grain * 14;
          } else if (h < 1.95) {
            // Warm golden sunlit coastal beach sand
            r = 212 + grain * 16;
            g = 196 + grain * 14;
            b = 142 + grain * 12;
          } else if (desert > 0.16) {
            // Sun-baked NE terracotta sandstone canyon & mesa ridges
            const strata = Math.sin(h * 0.36) * 14;
            r = 198 + strata + grain * 24;
            g = 146 + strata * 0.7 + grain * 20;
            b = 96 + strata * 0.4 + grain * 14;
          } else if (h > 84) {
            // Dark rocky alpine mountain peaks
            r = 112 + grain * 26;
            g = 112 + grain * 22;
            b = 104 + grain * 18;
          } else if (h > 36) {
            // Rugged forested dark olive mountain ridges
            r = 66 + macroTex * 22 + grain * 24;
            g = 90 + macroTex * 26 + grain * 26;
            b = 54 + macroTex * 12 + grain * 14;
          } else {
            // Deep pine forest & textured coastal meadows
            r = 68 + macroTex * 28 + grain * 26;
            g = 108 + macroTex * 32 + grain * 28;
            b = 48 + macroTex * 14 + grain * 14;
          }

          r *= shade;
          g *= shade;
          b *= shade;
        }

        const idx = (py * size + px) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  private bakeBuildingsAndLandmarks(roads: RoadNetwork): { canvas: HTMLCanvasElement; count: number } {
    const size = MAP_BUILDINGS_SIZE;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { canvas, count: 0 };

    const toPx = (wx: number) => ((wx + WORLD_HALF) / WORLD_SIZE) * size;
    const toPy = (wz: number) => ((wz + WORLD_HALF) / WORLD_SIZE) * size;
    const pxPerM = size / WORLD_SIZE;

    // 1–4. Shared airport, harbor quay/piers/cranes/ship, raceway, stadium, lake pier & lighthouse footprints
    drawSpecialLandmarksVector(ctx, toPx, toPy, pxPerM);

    // 5. Real deterministic 3D building footprints with strong aerial shadow relief
    let count = 0;
    for (let cx = 0; cx < CHUNK_GRID; cx++) {
      for (let cz = 0; cz < CHUNK_GRID; cz++) {
        const lots = computeChunkBuildingLots(cx, cz, roads);
        for (let i = 0; i < lots.length; i++) {
          const lot = lots[i];
          const sx = toPx(lot.wx);
          const sy = toPy(lot.wz);
          const rw = Math.max(1.9, lot.w * pxPerM * 1.15);
          const rd = Math.max(1.9, lot.d * pxPerM * 1.15);

          // Cast shadow offset scaled subtly by height (skyscrapers cast deeper aerial shadows!)
          const sh = Math.min(2.6, 0.7 + lot.h * 0.012);

          let fill = '#a4abb3';
          if (lot.zone === 'highrise' || lot.h >= 95) fill = '#768392';
          else if (lot.zone === 'core' || lot.h >= 55) fill = '#8c97a3';
          else if (lot.zone === 'commercial' || lot.zone === 'mall') fill = '#9aa3ad';
          else if (lot.zone === 'industrial' || lot.zone === 'logistics' || lot.zone === 'marina') fill = '#b0a99f';
          else if (lot.zone === 'oldtown') fill = '#b59982';
          else if (lot.zone === 'villa') fill = '#c8c4b8';
          else if (lot.zone === 'nightlife' || lot.zone === 'dealership' || lot.zone === 'tuning') fill = '#a6878e';

          if (Math.abs(lot.rotY) < 0.02) {
            const x0 = sx - rw * 0.5;
            const y0 = sy - rd * 0.5;
            ctx.fillStyle = 'rgba(18, 24, 30, 0.56)';
            ctx.fillRect(x0 + sh, y0 + sh, rw, rd);
            ctx.fillStyle = fill;
            ctx.fillRect(x0, y0, rw, rd);
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(x0, y0, rw, Math.max(0.6, rd * 0.28));
          } else {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(-lot.rotY);
            ctx.fillStyle = 'rgba(18, 24, 30, 0.56)';
            ctx.fillRect(-rw * 0.5 + sh, -rd * 0.5 + sh, rw, rd);
            ctx.fillStyle = fill;
            ctx.fillRect(-rw * 0.5, -rd * 0.5, rw, rd);
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(-rw * 0.5, -rd * 0.5, rw, Math.max(0.6, rd * 0.28));
            ctx.restore();
          }
          count++;
        }
      }
    }

    // 6. All 12 Civic Landmarks baked 1-to-1 on the satellite atlas
    for (let i = 0; i < CIVIC_LANDMARKS.length; i++) {
      const lm = CIVIC_LANDMARKS[i];
      drawCivicLandmarkFootprint(ctx, lm, toPx(lm.x), toPy(lm.z), pxPerM);
      count++;
    }

    return { canvas, count };
  }
}

export function drawRoadSegmentCased(
  ctx: CanvasRenderingContext2D,
  s: RoadSegment,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  scale: number,
  pass: 'casing' | 'fill' | 'center'
): void {
  const baseW = Math.max(
    s.kind === 'runway'
      ? 4.8
      : s.kind === 'highway'
        ? 3.0
        : s.kind === 'arterial' || s.kind === 'coastal'
          ? 2.0
          : s.kind === 'mountain'
            ? 1.5
            : 1.1,
    s.width * scale
  );

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pass === 'casing') {
    ctx.lineWidth = baseW + (s.kind === 'highway' ? 2.4 : 1.3);
    ctx.strokeStyle =
      s.kind === 'mountain'
        ? 'rgba(54, 48, 38, 0.72)'
        : 'rgba(30, 36, 44, 0.82)';
    ctx.stroke();
  } else if (pass === 'fill') {
    ctx.lineWidth = baseW;
    ctx.strokeStyle =
      s.kind === 'highway'
        ? '#cdd2d8'
        : s.kind === 'runway'
          ? '#6e7680'
          : s.kind === 'race'
            ? '#c94a38'
            : s.kind === 'coastal'
              ? '#dcd6c4'
              : s.kind === 'mountain'
                ? '#c8bfa8'
                : s.kind === 'arterial'
                  ? '#babfc7'
                  : '#a3a8b0';
    ctx.stroke();
  } else if (s.kind === 'highway' || s.kind === 'runway') {
    ctx.save();
    ctx.lineWidth = s.kind === 'runway' ? Math.max(0.8, 1.4 * scale) : Math.max(0.6, 0.85 * scale);
    ctx.setLineDash(s.kind === 'runway' ? [4, 4] : [3, 4]);
    ctx.strokeStyle = s.kind === 'runway' ? 'rgba(248,250,252,0.75)' : 'rgba(245,158,11,0.55)';
    ctx.stroke();
    ctx.restore();
  }
}
