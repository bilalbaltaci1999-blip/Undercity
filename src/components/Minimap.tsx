import { useEffect, useRef } from 'react';
import { HudSnapshot } from '../game/types';
import { INTERACTABLE_POIS } from '../game/world/districts';
import { PROPERTIES, SHOPS } from '../game/systems/economy';
import {
  CityMapAtlas,
  drawCivicLandmarkFootprint,
  drawRoadSegmentCased,
  drawSpecialLandmarksVector,
  sortRoadsByTier,
} from '../game/world/mapRenderer';
import { RoadNetwork } from '../game/world/roadNetwork';
import { BuildingLot, computeChunkBuildingLots } from '../game/world/chunkBuilder';
import { CIVIC_LANDMARKS } from '../game/world/civicProps';
import {
  desertFactorAt,
  groundHeightAt,
  isInAirportPlateau,
  isInLogisticsPad,
  isInMetroBasin,
  isInPortDeck,
  isInRacewayPad,
  isInWestTownPad,
} from '../game/world/terrain';
import {
  WATER_LEVEL,
  chunkKey,
  isValidChunk,
  worldToChunk,
} from '../game/world/worldConfig';

interface MinimapProps {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  atlas: CityMapAtlas | null;
  onClick: () => void;
}

const POI_COLOR: Record<string, string> = {
  dealership: '#e53945',
  tuning: '#f59e0b',
  garage: '#f2f2ee',
  raceway: '#e53945',
  airport: '#93c5fd',
  marina: '#38bdf8',
};

const BG_RES = 44;

function sampleLocalTerrainColor(wx: number, wz: number): [number, number, number] {
  const h = groundHeightAt(wx, wz);
  if (h < WATER_LEVEL - 1.2) return [12, 42, 62];
  if (h < WATER_LEVEL + 0.08) return [20, 72, 98];

  if (isInRacewayPad(wx, wz)) return [36, 56, 38];
  if (isInAirportPlateau(wx, wz) || isInPortDeck(wx, wz) || isInLogisticsPad(wx, wz)) return [38, 43, 52];
  if (isInMetroBasin(wx, wz) || isInWestTownPad(wx, wz)) return [32, 36, 44];
  if (h < 1.95) return [84, 76, 54];
  if (desertFactorAt(wx, wz) > 0.16) return [88, 66, 46];
  if (h > 64) return [54, 58, 64];
  return [34, 48, 36];
}

export function Minimap({ hud, roads, atlas: _atlas, onClick }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lotsCacheRef = useRef<Map<string, BuildingLot[]>>(new Map());
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgStateRef = useRef<{ x: number; z: number; range: number; ready: boolean }>({
    x: 0,
    z: 0,
    range: 0,
    ready: false,
  });

  useEffect(() => {
    lotsCacheRef.current.clear();
  }, [roads]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !roads) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssSize = 152;
    if (canvas.width !== Math.round(cssSize * dpr) || canvas.height !== Math.round(cssSize * dpr)) {
      canvas.width = Math.round(cssSize * dpr);
      canvas.height = Math.round(cssSize * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const size = cssSize;
    const half = size * 0.5;
    const viewRange = hud.inVehicle ? Math.min(680, 420 + hud.speedKmh * 1.45) : 290;
    const scale = half / viewRange;

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2.5, 0, Math.PI * 2);
    ctx.clip();

    // 1. Crisp cached local terrain/coastline radar layer (re-baked only on meaningful movement or zoom change)
    if (!bgCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = BG_RES;
      c.height = BG_RES;
      bgCanvasRef.current = c;
    }
    const bgState = bgStateRef.current;
    const needRebake =
      !bgState.ready ||
      Math.hypot(hud.x - bgState.x, hud.z - bgState.z) > Math.max(18, viewRange * 0.08) ||
      Math.abs(viewRange - bgState.range) > 22;
    if (needRebake) {
      const bgCtx = bgCanvasRef.current.getContext('2d');
      if (bgCtx) {
        const img = bgCtx.createImageData(BG_RES, BG_RES);
        const data = img.data;
        const left = hud.x - viewRange;
        const top = hud.z - viewRange;
        const step = (viewRange * 2) / BG_RES;
        for (let py = 0; py < BG_RES; py++) {
          const wz = top + (py + 0.5) * step;
          for (let px = 0; px < BG_RES; px++) {
            const wx = left + (px + 0.5) * step;
            const rgb = sampleLocalTerrainColor(wx, wz);
            const idx = (py * BG_RES + px) * 4;
            data[idx] = rgb[0];
            data[idx + 1] = rgb[1];
            data[idx + 2] = rgb[2];
            data[idx + 3] = 255;
          }
        }
        bgCtx.putImageData(img, 0, 0);
      }
      bgState.x = hud.x;
      bgState.z = hud.z;
      bgState.range = viewRange;
      bgState.ready = true;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bgCanvasRef.current, 0, 0, size, size);

    // 1a. Shared special landmarks (SW Harbor quay/piers/cranes/ship, airport apron, stadium oval, raceway grandstand, lake pier)
    drawSpecialLandmarksVector(
      ctx,
      (wx) => half + (wx - hud.x) * scale,
      (wz) => half + (wz - hud.z) * scale,
      scale
    );

    // 1b. Subtle crisp architectural city block vector building footprints (zero bitmap blur!)
    const { cx: pCx, cz: pCz } = worldToChunk(hud.x, hud.z);
    const cRad = Math.max(1, Math.ceil(viewRange / 500));
    const lotCache = lotsCacheRef.current;
    if (lotCache.size > 48) {
      lotCache.clear();
    }
    for (let dx = -cRad; dx <= cRad; dx++) {
      for (let dz = -cRad; dz <= cRad; dz++) {
        const ncx = pCx + dx;
        const ncz = pCz + dz;
        if (!isValidChunk(ncx, ncz)) continue;
        const key = chunkKey(ncx, ncz);
        let lots = lotCache.get(key);
        if (!lots) {
          lots = computeChunkBuildingLots(ncx, ncz, roads);
          lotCache.set(key, lots);
        }
        for (let i = 0; i < lots.length; i++) {
          const lot = lots[i];
          const sx = half + (lot.wx - hud.x) * scale;
          const sy = half + (lot.wz - hud.z) * scale;
          if (sx < -22 || sx > size + 22 || sy < -22 || sy > size + 22) continue;
          const rw = Math.max(2.2, lot.w * scale);
          const rd = Math.max(2.2, lot.d * scale);
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(-lot.rotY);
          ctx.fillStyle = lot.h >= 60 ? '#4d586c' : lot.zone === 'villa' ? '#4f555f' : '#3d4556';
          ctx.fillRect(-rw * 0.5, -rd * 0.5, rw, rd);
          ctx.strokeStyle = 'rgba(12,15,22,0.58)';
          ctx.lineWidth = 0.7;
          ctx.strokeRect(-rw * 0.5, -rd * 0.5, rw, rd);
          ctx.restore();
        }
      }
    }

    // 1c. Crisp top-down civic landmark footprints (hospital, police, fire, gas, mall, parking, etc.)
    for (let i = 0; i < CIVIC_LANDMARKS.length; i++) {
      const lm = CIVIC_LANDMARKS[i];
      const sx = half + (lm.x - hud.x) * scale;
      const sy = half + (lm.z - hud.z) * scale;
      if (sx < -28 || sx > size + 28 || sy < -28 || sy > size + 28) continue;
      drawCivicLandmarkFootprint(ctx, lm, sx, sy, scale);
    }

    // 2. Chunk-indexed nearby roads (eliminates full road-network scan every tick!)
    const seenSegIds = new Set<number>();
    const nearbySegs = [];
    for (let dx = -cRad; dx <= cRad; dx++) {
      for (let dz = -cRad; dz <= cRad; dz++) {
        const ncx = pCx + dx;
        const ncz = pCz + dz;
        if (!isValidChunk(ncx, ncz)) continue;
        const list = roads.getSegmentsInChunk(ncx, ncz);
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (seenSegIds.has(s.id)) continue;
          if (
            s.maxX < hud.x - viewRange ||
            s.minX > hud.x + viewRange ||
            s.maxZ < hud.z - viewRange ||
            s.minZ > hud.z + viewRange
          ) {
            continue;
          }
          seenSegIds.add(s.id);
          nearbySegs.push(s);
        }
      }
    }
    const orderedSegs = sortRoadsByTier(nearbySegs);
    for (let i = 0; i < orderedSegs.length; i++) {
      const s = orderedSegs[i];
      drawRoadSegmentCased(
        ctx,
        s,
        half + (s.ax - hud.x) * scale,
        half + (s.az - hud.z) * scale,
        half + (s.bx - hud.x) * scale,
        half + (s.bz - hud.z) * scale,
        scale,
        'casing'
      );
    }
    for (let i = 0; i < orderedSegs.length; i++) {
      const s = orderedSegs[i];
      drawRoadSegmentCased(
        ctx,
        s,
        half + (s.ax - hud.x) * scale,
        half + (s.az - hud.z) * scale,
        half + (s.bx - hud.x) * scale,
        half + (s.bz - hud.z) * scale,
        scale,
        'fill'
      );
    }
    for (let i = 0; i < orderedSegs.length; i++) {
      const s = orderedSegs[i];
      if (s.kind !== 'highway' && s.kind !== 'runway') continue;
      drawRoadSegmentCased(
        ctx,
        s,
        half + (s.ax - hud.x) * scale,
        half + (s.az - hud.z) * scale,
        half + (s.bx - hud.x) * scale,
        half + (s.bz - hud.z) * scale,
        scale,
        'center'
      );
    }

    // Subtle radar range ring
    ctx.strokeStyle = 'rgba(174,181,190,0.14)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    // 3. GPS Route line (dark halo + bright crimson core)
    if (hud.gpsRoute.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hud.gpsRoute.length; i++) {
        const pt = hud.gpsRoute[i];
        const px = half + (pt.x - hud.x) * scale;
        const py = half + (pt.z - hud.z) * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = 5.4;
      ctx.strokeStyle = 'rgba(23,26,32,0.85)';
      ctx.stroke();
      ctx.lineWidth = 3.0;
      ctx.strokeStyle = '#e53945';
      ctx.stroke();
    }

    // 4. Nearby Interactable POIs
    for (let i = 0; i < INTERACTABLE_POIS.length; i++) {
      const poi = INTERACTABLE_POIS[i];
      const px = half + (poi.x - hud.x) * scale;
      const py = half + (poi.z - hud.z) * scale;
      if (px < 4 || px > size - 4 || py < 4 || py > size - 4) continue;
      ctx.fillStyle = '#0c0f14';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = POI_COLOR[poi.kind] ?? '#e5e7eb';
      ctx.beginPath();
      ctx.arc(px, py, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4b. Shops (emerald diamonds) & Ownable Safe-Zone Properties (sky/gold squares)
    for (let i = 0; i < SHOPS.length; i++) {
      const s = SHOPS[i];
      const sx = half + (s.x - hud.x) * scale;
      const sy = half + (s.z - hud.z) * scale;
      if (sx < 4 || sx > size - 4 || sy < 4 || sy > size - 4) continue;
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(sx - 3.6, sy - 3.6, 7.2, 7.2);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(sx - 2.3, sy - 2.3, 4.6, 4.6);
    }
    for (let i = 0; i < PROPERTIES.length; i++) {
      const p = PROPERTIES[i];
      const px = half + (p.x - hud.x) * scale;
      const py = half + (p.z - hud.z) * scale;
      if (px < 4 || px > size - 4 || py < 4 || py > size - 4) continue;
      const owned = hud.ownedProperties.includes(p.id);
      ctx.fillStyle = '#0c0f14';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = owned ? '#38bdf8' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(px, py, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4c. Active Random City Event beacon
    if (hud.activeEvent) {
      const ex = half + (hud.activeEvent.x - hud.x) * scale;
      const ey = half + (hud.activeEvent.z - hud.z) * scale;
      if (ex > 4 && ex < size - 4 && ey > 4 && ey < size - 4) {
        ctx.fillStyle = '#0c0f14';
        ctx.beginPath();
        ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4d. Active Mission objective beacon
    if (hud.activeMission) {
      const mx = half + (hud.activeMission.targetX - hud.x) * scale;
      const my = half + (hud.activeMission.targetZ - hud.z) * scale;
      if (mx > 4 && mx < size - 4 && my > 4 && my < size - 4) {
        ctx.fillStyle = '#0c0f14';
        ctx.beginPath();
        ctx.arc(mx, my, 5.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Nearby drivable vehicles
    for (const v of hud.nearbyVehicles) {
      const vx = half + (v.x - hud.x) * scale;
      const vy = half + (v.z - hud.z) * scale;
      if (vx < 4 || vx > size - 4 || vy < 4 || vy > size - 4) continue;
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(vx - 2.8, vy - 2.8, 5.6, 5.6);
      ctx.fillStyle = v.kind === 'moto' ? '#f59e0b' : '#f3f4f6';
      ctx.fillRect(vx - 1.8, vy - 1.8, 3.6, 3.6);
    }

    // 5b. Pursuing 3D police units (flashing red/blue dots)
    const policeBlink = Math.floor(performance.now() / 220) % 2 === 0;
    for (const pu of hud.policeUnitPositions) {
      const ux = half + (pu.x - hud.x) * scale;
      const uy = half + (pu.z - hud.z) * scale;
      if (ux < 4 || ux > size - 4 || uy < 4 || uy > size - 4) continue;
      ctx.fillStyle = policeBlink ? '#ff2233' : '#2563eb';
      ctx.beginPath();
      ctx.arc(ux, uy, 4.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 6. Player directional view cone & heading chevron
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-hud.heading + Math.PI);

    // Subtle field-of-view cone
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 28, -Math.PI * 0.5 - 0.44, -Math.PI * 0.5 + 0.44);
    ctx.closePath();
    ctx.fillStyle = 'rgba(229, 57, 69, 0.24)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6.0, 5.8);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-6.0, 5.8);
    ctx.closePath();
    ctx.fillStyle = '#e53945';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#f2f2ee';
    ctx.stroke();
    ctx.restore();

    // Inner edge vignette
    const grad = ctx.createRadialGradient(half, half, half * 0.62, half, half, half);
    grad.addColorStop(0, 'rgba(23,26,32,0)');
    grad.addColorStop(1, 'rgba(23,26,32,0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.restore();

    // Subtle compass tick marks inside metallic bezel
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const isMajor = i % 2 === 0;
      const rOuter = half - 3.5;
      const rInner = half - (isMajor ? 8.5 : 6.2);
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(ang) * rInner, half + Math.sin(ang) * rInner);
      ctx.lineTo(half + Math.cos(ang) * rOuter, half + Math.sin(ang) * rOuter);
      ctx.lineWidth = isMajor ? 1.5 : 1;
      ctx.strokeStyle = i === 6 ? '#e53945' : 'rgba(174,181,190,0.48)';
      ctx.stroke();
    }

    // Layered outer UNDERCITY bezel ring (dark rim + brushed metallic edge)
    ctx.beginPath();
    ctx.arc(half, half, half - 1.2, 0, Math.PI * 2);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#171a20';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, half - 2.8, 0, Math.PI * 2);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(174,181,190,0.48)';
    ctx.stroke();

    // Edge-clamped GPS destination marker on bezel when target is off-radar
    if (hud.gpsTargetPos) {
      const dx = hud.gpsTargetPos.x - hud.x;
      const dz = hud.gpsTargetPos.z - hud.z;
      const dist = Math.hypot(dx, dz);
      const rEdge = half - 2.6;
      if (dist > viewRange * 0.92) {
        const ang = Math.atan2(dz, dx);
        const mx = half + Math.cos(ang) * rEdge;
        const my = half + Math.sin(ang) * rEdge;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang + Math.PI * 0.5);
        ctx.beginPath();
        ctx.moveTo(0, -5.4);
        ctx.lineTo(4.8, 4.2);
        ctx.lineTo(-4.8, 4.2);
        ctx.closePath();
        ctx.fillStyle = '#e53945';
        ctx.fill();
        ctx.strokeStyle = '#f2f2ee';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      } else {
        const mx = half + dx * scale;
        const my = half + dz * scale;
        ctx.fillStyle = '#e53945';
        ctx.strokeStyle = '#f2f2ee';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mx, my, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }, [
    hud.x,
    hud.z,
    hud.heading,
    hud.speedKmh,
    hud.inVehicle,
    hud.nearbyVehicles,
    hud.gpsRoute,
    hud.gpsTargetPos,
    hud.ownedProperties,
    hud.activeEvent,
    hud.activeMission,
    hud.policeUnitPositions,
    roads,
  ]);

  return (
    <button
      onClick={onClick}
      title="Gerçek Şehir Haritasını Aç (M)"
      className="relative group block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 cursor-pointer"
      aria-label="Haritayı Aç"
    >
      <canvas
        ref={canvasRef}
        className="w-[116px] h-[116px] sm:w-[144px] sm:h-[144px] block rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.55)]"
      />
      <span className="absolute -top-1 left-1/2 -translate-x-1/2 px-1.5 py-[1px] rounded-[2px] bg-[#171A20] border border-[#AEB5BE]/45 text-[9px] font-mono-num font-bold text-[#F2F2EE] leading-none">
        K
      </span>
    </button>
  );
}
