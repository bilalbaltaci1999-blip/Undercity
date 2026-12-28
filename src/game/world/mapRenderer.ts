import { RoadSegment } from '../types';
import { computeChunkBuildingLots } from './chunkBuilder';
import { RoadNetwork } from './roadNetwork';
import { coastZAt, groundHeightAt } from './terrain';
import { CHUNK_GRID, WATER_LEVEL, WORLD_HALF, WORLD_SIZE } from './worldConfig';

export const MAP_TERRAIN_SIZE = 512;
export const MAP_BUILDINGS_SIZE = 1024;

/**
 * Pre-rendered real world atlas baked directly from UNDERCITY's live
 * terrain heightfield, meandering coastline, landmarks, and deterministic
 * building generator so both the Minimap and FullMapModal display the
 * actual city at 60 FPS with zero per-frame generation cost.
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

        let r = 24;
        let g = 29;
        let b = 34;

        if (h < WATER_LEVEL + 0.15) {
          // Ocean bathymetry shading
          const depth = Math.min(1, Math.max(0, (WATER_LEVEL - h) / 7.5));
          r = 16 - depth * 6;
          g = 40 - depth * 15;
          b = 60 - depth * 20;
          // Crisp shallow shoreline contour
          if (h > WATER_LEVEL - 0.55) {
            r += 10;
            g += 16;
            b += 18;
          }
        } else {
          // NW directional hillshade from cached heights
          const hx = heights[row + Math.min(size - 1, px + 1)];
          const hz = heights[rowDown + px];
          const slopeX = (h - hx) / cellWorld;
          const slopeZ = (h - hz) / cellWorld;
          const shade = Math.max(0.62, Math.min(1.28, 0.96 + (slopeX * 0.65 + slopeZ * 0.55) * 1.45));

          const distCenter = Math.hypot(wx, wz);
          const inPark = Math.hypot(wx, wz + 1350) < 540;
          const inAirport = Math.abs(wx + 2850) < 880 && Math.abs(wz - 2150) < 620;
          const inRace = Math.hypot(wx - 3450, wz + 1250) < 620;
          const inIndustrial =
            Math.hypot(wx - 2350, wz - 1450) < 880 || Math.hypot(wx - 2680, wz + 320) < 760;
          const inBatikent = Math.hypot(wx + 3950, wz + 350) < 780;
          const inBeach = wz > coastZ - 260 && h < 3.4;

          if (inBeach) {
            r = 88;
            g = 78;
            b = 60;
          } else if (h > 78) {
            r = 82;
            g = 83;
            b = 88;
          } else if (h > 42) {
            r = 56;
            g = 62;
            b = 58;
          } else if (inPark) {
            r = 34;
            g = 62;
            b = 42;
          } else if (inAirport) {
            r = 39;
            g = 46;
            b = 40;
          } else if (inRace) {
            r = 38;
            g = 49;
            b = 39;
          } else if (inIndustrial) {
            r = 41;
            g = 40;
            b = 39;
          } else if (distCenter < 2450 || inBatikent) {
            // Urban metro concrete/block ground
            r = 36;
            g = 39;
            b = 44;
          } else if (h > 14) {
            r = 36;
            g = 52;
            b = 38;
          } else {
            r = 32;
            g = 48;
            b = 35;
          }

          r *= shade;
          g *= shade;
          b *= shade;

          // Subtle topographic contour lines in hills & mountains
          if (h > 12) {
            const mod = h % 18;
            if (mod < 1.1) {
              r += 7;
              g += 7;
              b += 7;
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

    // Subtle coastline crisp edge line
    ctx.beginPath();
    for (let px = 0; px <= size; px += 4) {
      const wx = -WORLD_HALF + (px / size) * WORLD_SIZE;
      const wz = coastZAt(wx);
      const py = ((wz + WORLD_HALF) / WORLD_SIZE) * size;
      if (px === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(148, 197, 219, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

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
    ctx.fillStyle = '#1b4760';
    ctx.beginPath();
    ctx.arc(toPx(0), toPy(-1350), Math.max(3, 44 * pxPerM), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Marina wooden piers
    ctx.fillStyle = '#8b6f4e';
    for (let i = -1; i <= 1; i++) {
      const px = toPx(1750 + i * 76 - 5);
      const py = toPy(2940 - 23);
      ctx.fillRect(px, py, Math.max(1.5, 10 * pxPerM), Math.max(6, 130 * pxPerM));
    }

    // Airport apron concrete pad
    ctx.fillStyle = '#47505c';
    ctx.fillRect(
      toPx(-3650),
      toPy(1960),
      (1600) * pxPerM,
      (340) * pxPerM
    );

    // UNDERCITY Stadium oval & pitch
    ctx.save();
    ctx.translate(toPx(-1450), toPy(1280));
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(6, 98 * pxPerM), Math.max(8, 122 * pxPerM), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2f6f44';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(4, 48 * pxPerM), Math.max(5, 68 * pxPerM), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Raceway grandstand & start/finish strip
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(toPx(3450 - 39), toPy(-970 - 36), Math.max(3, 78 * pxPerM), Math.max(1.5, 16 * pxPerM));
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(toPx(3450 - 14), toPy(-970 - 3), Math.max(3, 28 * pxPerM), Math.max(1.5, 6 * pxPerM));

    // Downtown Obelisk plaza
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(toPx(-12), toPy(-40), Math.max(2, 24 * pxPerM), Math.max(2, 24 * pxPerM));

    // Coastal Lighthouse pier
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.arc(toPx(-1180), toPy(2900), Math.max(2.5, 18 * pxPerM), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(toPx(-1180), toPy(2900), Math.max(1.5, 9 * pxPerM), 0, Math.PI * 2);
    ctx.fill();

    // 2. Real deterministic building footprints matching 3D chunkBuilder exactly!
    let count = 0;
    for (let cx = 0; cx < CHUNK_GRID; cx++) {
      for (let cz = 0; cz < CHUNK_GRID; cz++) {
        const lots = computeChunkBuildingLots(cx, cz, roads);
        for (let i = 0; i < lots.length; i++) {
          const lot = lots[i];
          const sx = toPx(lot.wx);
          const sy = toPy(lot.wz);
          const rw = Math.max(1.4, lot.w * pxPerM);
          const rd = Math.max(1.4, lot.d * pxPerM);

          // Grounded subtle shadow offset to give instant urban depth
          ctx.save();
          ctx.translate(sx + 0.8, sy + 0.8);
          ctx.rotate(-lot.rotY);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
          ctx.fillRect(-rw * 0.5, -rd * 0.5, rw, rd);
          ctx.restore();

          // Height-graded roof color (skyscrapers stand out clearly!)
          let fill = '#525b68';
          if (lot.zone === 'highrise' || lot.h >= 90) fill = '#94a3b8';
          else if (lot.zone === 'core' || lot.h >= 55) fill = '#7b8798';
          else if (lot.zone === 'commercial' || lot.zone === 'mall') fill = '#6d7785';
          else if (lot.zone === 'industrial' || lot.zone === 'logistics') fill = '#6b6359';
          else if (lot.zone === 'oldtown') fill = '#7c6556';
          else if (lot.zone === 'villa') fill = '#7f8a7d';
          else if (lot.zone === 'nightlife' || lot.zone === 'dealership' || lot.zone === 'tuning') fill = '#7d5b61';

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(-lot.rotY);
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
    s.kind === 'runway' ? 3.8 : s.kind === 'highway' ? 2.4 : s.kind === 'arterial' || s.kind === 'coastal' ? 1.5 : 0.9,
    s.width * scale
  );

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = 'round';

  if (pass === 'casing') {
    ctx.lineWidth = baseW + (s.kind === 'highway' ? 2.2 : 1.3);
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.85)';
  } else {
    ctx.lineWidth = baseW;
    ctx.strokeStyle =
      s.kind === 'highway'
        ? '#9aa3b2'
        : s.kind === 'runway'
          ? '#d6dce5'
          : s.kind === 'race'
            ? '#dc2626'
            : s.kind === 'coastal'
              ? '#8590a0'
              : s.kind === 'mountain'
                ? '#6b7280'
                : s.kind === 'arterial'
                  ? '#646e7c'
                  : '#4b5563';
  }
  ctx.stroke();
}
