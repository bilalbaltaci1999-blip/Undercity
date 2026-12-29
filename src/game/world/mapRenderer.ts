import { RoadSegment } from '../types';
import { computeChunkBuildingLots } from './chunkBuilder';
import { RoadNetwork } from './roadNetwork';
import { coastZAt, desertFactorAt, groundHeightAt } from './terrain';
import { CHUNK_GRID, WATER_LEVEL, WORLD_HALF, WORLD_SIZE } from './worldConfig';

export const MAP_TERRAIN_SIZE = 768;
export const MAP_BUILDINGS_SIZE = 1024;

export const MAP_OCEAN_DEEP = '#1b85b8';

/**
 * Pre-rendered real world cartographic atlas baked directly from UNDERCITY's
 * live terrain heightfield, straits, lakes, desert mesas, landmarks, and
 * deterministic building generator.
 * Designed in a bright, crisp, high-legibility GTA-style atlas palette
 * while remaining 100% original to UNDERCITY.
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
        const coastZ = coastZAt(wx);

        let r = 27;
        let g = 133;
        let b = 184;

        if (h < WATER_LEVEL + 0.15) {
          // Vivid turquoise bathymetry with bright shallow coastal shelf glow
          const depth = Math.min(1, Math.max(0, (WATER_LEVEL - h) / 7.5));
          r = 56 - depth * 32;
          g = 178 - depth * 52;
          b = 224 - depth * 44;

          // Bright shallow coastal shelf halo
          if (h > WATER_LEVEL - 0.65) {
            r += 48;
            g += 36;
            b += 18;
          } else if (h > WATER_LEVEL - 1.55) {
            r += 18;
            g += 16;
            b += 8;
          }
        } else {
          // Crisp NW directional hillshade for sculpted ridges & canyons
          const hx = heights[row + Math.min(size - 1, px + 1)];
          const hz = heights[rowDown + px];
          const slopeX = (h - hx) / cellWorld;
          const slopeZ = (h - hz) / cellWorld;
          const shade = Math.max(0.68, Math.min(1.24, 0.98 + (slopeX * 0.7 + slopeZ * 0.58) * 1.45));

          const desert = desertFactorAt(wx, wz);
          const distCenter = Math.hypot(wx, wz);
          const inPark = Math.hypot(wx, wz + 1400) < 550;
          const inAirport = Math.abs(wx + 2900) < 900 && Math.abs(wz - 2200) < 580;
          const inRace = Math.hypot(wx - 3550, wz + 1250) < 620;
          const inIndustrial =
            Math.hypot(wx - 2240, wz - 1450) < 760 || Math.hypot(wx - 2680, wz + 320) < 740;
          const inBatikent = Math.hypot(wx + 4050, wz + 420) < 920;
          const inEastIsland = Math.hypot(wx - 4350, wz - 1420) < 740;
          const inDesertTown = Math.hypot(wx - 2450, wz + 4050) < 480;
          const inBeach = wz > coastZ - 245 && h < 3.4;

          if (inBeach) {
            // Warm sunlit beach sand
            r = 224;
            g = 210;
            b = 152;
          } else if (h > 92) {
            // High alpine rocky grey ridges
            r = 148;
            g = 152;
            b = 156;
          } else if (h > 54) {
            // Alpine treeline transition
            r = 112;
            g = 128;
            b = 98;
          } else if (inPark) {
            // Lush emerald Central Park
            r = 112;
            g = 160;
            b = 88;
          } else if (inAirport) {
            // Crisp airport concrete & grass complex
            r = 154;
            g = 162;
            b = 166;
          } else if (inRace) {
            // Raceway bright manicured turf
            r = 124;
            g = 158;
            b = 94;
          } else if (inIndustrial) {
            // Warm industrial concrete yard
            r = 166;
            g = 163;
            b = 156;
          } else if (inDesertTown) {
            // Kızılkent dusty town pad
            r = 192;
            g = 176;
            b = 136;
          } else if (distCenter < 2280 || inBatikent || inEastIsland) {
            // Solid crisp urban block ground (reads cleanly like a GTA city map!)
            r = 186;
            g = 191;
            b = 196;
          } else if (desert > 0.25) {
            // Golden sandstone / ochre NE canyon & mesa strata
            const strata = (Math.sin(h * 0.42) * 0.5 + 0.5) * 14;
            r = 202 + strata * 0.8;
            g = 174 + strata * 0.6;
            b = 112;
          } else if (h > 18) {
            // Lush forest hills
            r = 116;
            g = 150;
            b = 82;
          } else {
            // Sunny olive-green coastal lowlands & meadows
            r = 150;
            g = 178;
            b = 104;
          }

          r *= shade;
          g *= shade;
          b *= shade;

          // Subtle topographic contour rings in mountains & canyon mesas
          if (h > 16) {
            const mod = h % 16;
            if (mod < 1.15) {
              r -= 14;
              g -= 12;
              b -= 10;
            }
          }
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

    // 1. Landmarks base geometry
    // Grand Park pond & fountain
    ctx.fillStyle = '#38a6d6';
    ctx.beginPath();
    ctx.arc(toPx(0), toPy(-1350), Math.max(3, 44 * pxPerM), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Marina wooden piers
    ctx.fillStyle = '#9a7a54';
    for (let i = -1; i <= 1; i++) {
      const px = toPx(1750 + i * 76 - 5);
      const py = toPy(2940 - 23);
      ctx.fillRect(px, py, Math.max(1.8, 10 * pxPerM), Math.max(7, 130 * pxPerM));
    }

    // Airport apron concrete pad
    ctx.fillStyle = '#cfd5dc';
    ctx.fillRect(toPx(-3700), toPy(1950), 1650 * pxPerM, 360 * pxPerM);

    // UNDERCITY Stadium oval & lush pitch
    ctx.save();
    ctx.translate(toPx(-1450), toPy(1280));
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(6, 102 * pxPerM), Math.max(8, 126 * pxPerM), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#3c8c4c';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(4, 48 * pxPerM), Math.max(5, 68 * pxPerM), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Raceway grandstand & start/finish strip
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(toPx(3550 - 39), toPy(-970 - 36), Math.max(3, 78 * pxPerM), Math.max(1.5, 16 * pxPerM));
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(toPx(3550 - 14), toPy(-970 - 3), Math.max(3, 28 * pxPerM), Math.max(1.5, 6 * pxPerM));

    // Downtown Obelisk plaza
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(toPx(-16), toPy(-44), Math.max(2, 32 * pxPerM), Math.max(2, 32 * pxPerM));

    // Coastal Lighthouse pier
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(toPx(-1180), toPy(2900), Math.max(2.6, 19 * pxPerM), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(toPx(-1180), toPy(2900), Math.max(1.5, 9 * pxPerM), 0, Math.PI * 2);
    ctx.fill();

    // 2. Real deterministic building footprints matching 3D chunkBuilder exactly!
    // Solid mid-slate blocks with crisp architectural shadow edges (no noisy dark dots!)
    let count = 0;
    for (let cx = 0; cx < CHUNK_GRID; cx++) {
      for (let cz = 0; cz < CHUNK_GRID; cz++) {
        const lots = computeChunkBuildingLots(cx, cz, roads);
        for (let i = 0; i < lots.length; i++) {
          const lot = lots[i];
          const sx = toPx(lot.wx);
          const sy = toPy(lot.wz);
          const rw = Math.max(1.8, lot.w * pxPerM * 1.12);
          const rd = Math.max(1.8, lot.d * pxPerM * 1.12);

          // Crisp architectural roof color graded by zone & height
          let fill = '#8b929a';
          if (lot.zone === 'highrise' || lot.h >= 90) fill = '#636c77';
          else if (lot.zone === 'core' || lot.h >= 55) fill = '#727b86';
          else if (lot.zone === 'commercial' || lot.zone === 'mall') fill = '#7e8690';
          else if (lot.zone === 'industrial' || lot.zone === 'logistics') fill = '#898276';
          else if (lot.zone === 'oldtown') fill = '#9b8370';
          else if (lot.zone === 'villa') fill = '#9aa195';
          else if (lot.zone === 'nightlife' || lot.zone === 'dealership' || lot.zone === 'tuning') fill = '#8d7378';

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(-lot.rotY);
          ctx.fillStyle = 'rgba(40, 46, 54, 0.34)';
          ctx.fillRect(-rw * 0.5 + 0.7, -rd * 0.5 + 0.7, rw, rd);
          ctx.fillStyle = fill;
          ctx.fillRect(-rw * 0.5, -rd * 0.5, rw, rd);
          ctx.restore();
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
    s.kind === 'runway' ? 4.2 : s.kind === 'highway' ? 2.8 : s.kind === 'arterial' || s.kind === 'coastal' ? 1.85 : s.kind === 'mountain' ? 1.4 : 1.05,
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
        ? 'rgba(82, 72, 54, 0.72)'
        : 'rgba(72, 82, 94, 0.62)';
  } else {
    ctx.lineWidth = baseW;
    ctx.strokeStyle =
      s.kind === 'highway'
        ? '#ffffff'
        : s.kind === 'runway'
          ? '#d6dce3'
          : s.kind === 'race'
            ? '#dc2626'
            : s.kind === 'coastal'
              ? '#fefcf3'
              : s.kind === 'mountain'
                ? '#e6d8b8'
                : s.kind === 'arterial'
                  ? '#f5f7f9'
                  : '#e8ecf0';
  }
  ctx.stroke();
}
