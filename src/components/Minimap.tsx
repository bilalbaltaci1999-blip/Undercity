import { useEffect, useRef } from 'react';
import { HudSnapshot } from '../game/types';
import { INTERACTABLE_POIS } from '../game/world/districts';
import {
  CityMapAtlas,
  MAP_BUILDINGS_SIZE,
  MAP_OCEAN_DEEP,
  MAP_TERRAIN_SIZE,
  drawRoadSegmentCased,
} from '../game/world/mapRenderer';
import { RoadNetwork } from '../game/world/roadNetwork';
import { WORLD_HALF, WORLD_SIZE } from '../game/world/worldConfig';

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

export function Minimap({ hud, roads, atlas, onClick }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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
    const viewRange = hud.inVehicle ? Math.min(720, 460 + hud.speedKmh * 1.45) : 320;
    const scale = half / viewRange;

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2.5, 0, Math.PI * 2);
    ctx.clip();

    // Base fill
    ctx.fillStyle = MAP_OCEAN_DEEP;
    ctx.fillRect(0, 0, size, size);

    // 1. Real pre-rendered Terrain & Building Footprint slices from CityMapAtlas
    if (atlas) {
      const worldLeft = hud.x - viewRange;
      const worldTop = hud.z - viewRange;
      const worldSpan = viewRange * 2;

      const tRatio = MAP_TERRAIN_SIZE / WORLD_SIZE;
      const sxT = (worldLeft + WORLD_HALF) * tRatio;
      const syT = (worldTop + WORLD_HALF) * tRatio;
      const swT = worldSpan * tRatio;
      ctx.drawImage(atlas.terrainCanvas, sxT, syT, swT, swT, 0, 0, size, size);

      const bRatio = MAP_BUILDINGS_SIZE / WORLD_SIZE;
      const sxB = (worldLeft + WORLD_HALF) * bRatio;
      const syB = (worldTop + WORLD_HALF) * bRatio;
      const swB = worldSpan * bRatio;
      ctx.drawImage(atlas.buildingsCanvas, sxB, syB, swB, swB, 0, 0, size, size);
    }

    // 2. Real nearby roads (double-pass: dark casing then asphalt fill)
    const nearbySegs = roads.segments.filter(
      (s) =>
        !(
          s.maxX < hud.x - viewRange ||
          s.minX > hud.x + viewRange ||
          s.maxZ < hud.z - viewRange ||
          s.minZ > hud.z + viewRange
        )
    );
    for (let i = 0; i < nearbySegs.length; i++) {
      const s = nearbySegs[i];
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
    for (let i = 0; i < nearbySegs.length; i++) {
      const s = nearbySegs[i];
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
    roads,
    atlas,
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
