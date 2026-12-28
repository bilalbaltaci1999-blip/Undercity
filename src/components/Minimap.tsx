import { useEffect, useRef } from 'react';
import { HudSnapshot } from '../game/types';
import { RoadNetwork } from '../game/world/roadNetwork';

interface MinimapProps {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  onClick: () => void;
}

export function Minimap({ hud, roads, onClick }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !roads) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 148;
    const half = size * 0.5;
    const viewRange = hud.inVehicle ? 520 : 340;
    const scale = half / viewRange;

    ctx.clearRect(0, 0, size, size);

    // Clip circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    // Dark map base
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, 0, size, size);

    // Subtle sea hint south of z = 3020
    const seaY = half + (3020 - hud.z) * scale;
    if (seaY < size) {
      ctx.fillStyle = '#112536';
      ctx.fillRect(0, seaY, size, size - seaY);
    }

    // Draw real nearby road segments
    for (let i = 0; i < roads.segments.length; i++) {
      const s = roads.segments[i];
      if (
        s.maxX < hud.x - viewRange ||
        s.minX > hud.x + viewRange ||
        s.maxZ < hud.z - viewRange ||
        s.minZ > hud.z + viewRange
      ) {
        continue;
      }
      const x0 = half + (s.ax - hud.x) * scale;
      const y0 = half + (s.az - hud.z) * scale;
      const x1 = half + (s.bx - hud.x) * scale;
      const y1 = half + (s.bz - hud.z) * scale;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineWidth = s.kind === 'highway' ? 3.5 : s.kind === 'arterial' || s.kind === 'coastal' ? 2.5 : 1.5;
      ctx.strokeStyle =
        s.kind === 'highway'
          ? '#6b7280'
          : s.kind === 'runway'
            ? '#9ca3af'
            : s.kind === 'race'
              ? '#991b1b'
              : '#4b5563';
      ctx.stroke();
    }

    // GPS Route line
    if (hud.gpsRoute.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hud.gpsRoute.length; i++) {
        const pt = hud.gpsRoute[i];
        const px = half + (pt.x - hud.x) * scale;
        const py = half + (pt.z - hud.z) * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }

    // Nearby drivable vehicles
    for (const v of hud.nearbyVehicles) {
      const vx = half + (v.x - hud.x) * scale;
      const vy = half + (v.z - hud.z) * scale;
      if (vx < 0 || vx > size || vy < 0 || vy > size) continue;
      ctx.fillStyle = v.kind === 'moto' ? '#f59e0b' : '#e5e7eb';
      ctx.fillRect(vx - 2, vy - 2, 4, 4);
    }

    // Player heading chevron centered
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-hud.heading + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 5.5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5.5, 5.5);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Subtle outer hairline ring
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.stroke();
  }, [hud.x, hud.z, hud.heading, hud.inVehicle, hud.nearbyVehicles, hud.gpsRoute, roads]);

  return (
    <button
      onClick={onClick}
      title="Haritayı Aç (M)"
      className="relative group block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 cursor-pointer"
      aria-label="Haritayı Aç"
    >
      <canvas ref={canvasRef} width={148} height={148} className="w-[104px] h-[104px] sm:w-[132px] sm:h-[132px] block rounded-full" />
      <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono-num font-semibold text-white/75 tracking-wider">
        K
      </span>
    </button>
  );
}
