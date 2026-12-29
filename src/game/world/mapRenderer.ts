import { RoadSegment } from '../types';
import { computeChunkBuildingLots } from './chunkBuilder';
import { RoadNetwork } from './roadNetwork';
import { desertFactorAt, groundHeightAt } from './terrain';
import { CHUNK_GRID, WATER_LEVEL, WORLD_HALF, WORLD_SIZE, fbm2D } from './worldConfig';

export const MAP_TERRAIN_SIZE = 512;
export const MAP_BUILDINGS_SIZE = 768;

export const MAP_OCEAN_DEEP = '#0a3352';

/**
 * High-resolution photorealistic satellite-style atlas baked directly from
 * UNDERCITY's live 12 × 12 km terrain heightfield, river, harbor bay, crater lake,
 * golden desert canyon, landmarks, and real 3D building generator.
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
          if (h > WATER_LEVEL - 1.25) {
            const shelf = 1 - Math.max(0, (WATER_LEVEL - h) / 1.25);
            r += shelf * 46;
            g += shelf * 56;
            b += shelf * 36;
          }
          // Crisp surf foam right along beaches, river edges & islets
          if (h > WATER_LEVEL - 0.22) {
            r += 75;
            g += 62;
            b += 54;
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

          const inAirport = wx > -4680 && wx < -2520 && wz > -1120 && wz < 160;
          const inPort = wx > -3280 && wx < -2020 && wz > 1880 && wz < 2680;
          const inLogistics = Math.hypot(wx - 3250, wz - 1380) < 880;
          const inMetro = Math.hypot(wx, wz + 40) < 1680;
          const inWestTown = Math.hypot(wx + 3650, wz - 980) < 560;
          const inRace = Math.hypot((wx - 3750) * 0.9, wz + 380) < 820;

          if (inAirport) {
            // Crisp airport infield olive grass & slate tarmac ground
            r = 104 + grain * 14;
            g = 114 + grain * 14;
            b = 102 + grain * 10;
          } else if (inPort) {
            // Industrial dockyard concrete slab
            r = 116 + grain * 14;
            g = 122 + grain * 14;
            b = 128 + grain * 12;
          } else if (inRace) {
            // Manicured raceway infield grass & gravel
            r = 88 + grain * 16;
            g = 118 + grain * 18;
            b = 70 + grain * 12;
          } else if (inLogistics || inMetro || inWestTown) {
            // Cohesive urban block slate/concrete pad (prevents downtown beach sand bug!)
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

    // 1. Airport concrete apron, terminal blocks & taxiway shoulders
    ctx.fillStyle = '#a2a7ad';
    ctx.fillRect(toPx(-4520), toPy(-640), 1860 * pxPerM, 240 * pxPerM);
    ctx.fillStyle = '#717882';
    ctx.fillRect(toPx(-4120), toPy(-570), 760 * pxPerM, 95 * pxPerM);

    // 2. Port concrete container yards & colorful shipping container stacks (SW LİMAN)
    ctx.fillStyle = '#8b929a';
    ctx.fillRect(toPx(-3260), toPy(1920), 1210 * pxPerM, 720 * pxPerM);
    const cColors = ['#b91c1c', '#1d4ed8', '#d97706', '#0f766e', '#e5e7eb'];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 7; col++) {
        ctx.fillStyle = cColors[(row * 3 + col) % cColors.length];
        ctx.fillRect(
          toPx(-3160 + col * 135),
          toPy(2060 + row * 120),
          Math.max(2, 75 * pxPerM),
          Math.max(1.2, 22 * pxPerM)
        );
      }
    }

    // 3. Raceway infield grandstand & red/white pit strip
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(toPx(3650), toPy(-110), Math.max(4, 210 * pxPerM), Math.max(2, 48 * pxPerM));
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(toPx(3740), toPy(-50), Math.max(3, 45 * pxPerM), Math.max(1.5, 16 * pxPerM));

    // 4. UNDERCITY Stadium oval & lush pitch inside Downtown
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
  pass: 'casing' | 'fill'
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

  if (pass === 'casing') {
    ctx.lineWidth = baseW + (s.kind === 'highway' ? 2.4 : 1.3);
    ctx.strokeStyle =
      s.kind === 'mountain'
        ? 'rgba(54, 48, 38, 0.72)'
        : 'rgba(36, 42, 50, 0.78)';
  } else {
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
  }
  ctx.stroke();
}
