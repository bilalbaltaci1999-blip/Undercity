import React, { useEffect, useRef, useState } from 'react';
import { Navigation, Compass, X, Minus, Plus, Crosshair } from 'lucide-react';
import { DistrictDef, HudSnapshot } from '../game/types';
import { DISTRICTS } from '../game/world/districts';
import { RoadNetwork } from '../game/world/roadNetwork';
import { COAST_BASE_Z, WORLD_HALF, WORLD_SIZE } from '../game/world/worldConfig';

interface FullMapModalProps {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  onClose: () => void;
  onSetGps: (x: number, z: number, label: string) => void;
  onClearGps: () => void;
  onTeleport: (x: number, z: number) => void;
}

export function FullMapModal({
  hud,
  roads,
  onClose,
  onSetGps,
  onClearGps,
  onTeleport,
}: FullMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1.0);
  const [panX, setPanX] = useState(0);
  const [panZ, setPanZ] = useState(0);
  const [selected, setSelected] = useState<DistrictDef | null>(DISTRICTS[0]);
  const dragRef = useRef<{ down: boolean; x: number; y: number }>({ down: false, x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !roads) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const baseScale = Math.min(w, h) / (WORLD_SIZE * 0.96);
    const scale = baseScale * zoom;
    const toScreenX = (wx: number) => w * 0.5 + (wx - panX) * scale;
    const toScreenY = (wz: number) => h * 0.5 + (wz - panZ) * scale;

    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, 0, w, h);

    // Subtle 1 km grid
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let g = -WORLD_HALF; g <= WORLD_HALF; g += 1000) {
      const gx = toScreenX(g);
      const gy = toScreenY(g);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Coastline & Ocean band
    ctx.fillStyle = '#112536';
    const seaTop = toScreenY(COAST_BASE_Z);
    ctx.fillRect(0, seaTop, w, h - seaTop);

    // World boundary box (12 × 12 km)
    ctx.strokeStyle = 'rgba(220,38,38,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      toScreenX(-WORLD_HALF),
      toScreenY(-WORLD_HALF),
      WORLD_SIZE * scale,
      WORLD_SIZE * scale
    );

    // District soft zones
    for (const d of DISTRICTS) {
      const sx = toScreenX(d.x);
      const sy = toScreenY(d.z);
      const r = Math.max(12, d.radius * scale);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = selected?.id === d.id ? 'rgba(220,38,38,0.22)' : 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.lineWidth = selected?.id === d.id ? 1.5 : 1;
      ctx.strokeStyle = selected?.id === d.id ? '#dc2626' : 'rgba(255,255,255,0.09)';
      ctx.stroke();
    }

    // Connected real road network
    for (const s of roads.segments) {
      ctx.beginPath();
      ctx.moveTo(toScreenX(s.ax), toScreenY(s.az));
      ctx.lineTo(toScreenX(s.bx), toScreenY(s.bz));
      ctx.lineWidth =
        s.kind === 'highway'
          ? Math.max(2, 2.4 * zoom)
          : s.kind === 'runway'
            ? Math.max(3, 3.8 * zoom)
            : s.kind === 'arterial' || s.kind === 'coastal'
              ? Math.max(1.2, 1.5 * zoom)
              : 1;
      ctx.strokeStyle =
        s.kind === 'highway'
          ? '#8b93a1'
          : s.kind === 'runway'
            ? '#cbd5e1'
            : s.kind === 'race'
              ? '#dc2626'
              : '#4b5563';
      ctx.stroke();
    }

    // Active GPS route
    if (hud.gpsRoute.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hud.gpsRoute.length; i++) {
        const pt = hud.gpsRoute[i];
        const px = toScreenX(pt.x);
        const py = toScreenY(pt.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }

    // District labels
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    for (const d of DISTRICTS) {
      const sx = toScreenX(d.x);
      const sy = toScreenY(d.z);
      const discovered = hud.discoveredIds.includes(d.id);
      ctx.fillStyle = selected?.id === d.id ? '#ffffff' : discovered ? '#e5e7eb' : '#9ca3af';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = selected?.id === d.id ? '#ef4444' : discovered ? '#d1d5db' : '#6b7280';
      ctx.fill();

      if (zoom >= 0.85 || selected?.id === d.id) {
        const shortName = d.name.length > 18 ? d.name.split(' ').slice(0, 2).join(' ') : d.name;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText(shortName, sx + 1, sy - 7);
        ctx.fillStyle = selected?.id === d.id ? '#ffffff' : '#d1d5db';
        ctx.fillText(shortName, sx, sy - 8);
      }
    }

    // Player live marker
    const px = toScreenX(hud.x);
    const py = toScreenY(hud.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-hud.heading + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }, [zoom, panX, panZ, selected, hud.x, hud.z, hud.heading, hud.gpsRoute, hud.discoveredIds, roads]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const baseScale = Math.min(canvas.width, canvas.height) / (WORLD_SIZE * 0.96);
    const scale = baseScale * zoom;
    const wx = (sx - canvas.width * 0.5) / scale + panX;
    const wz = (sy - canvas.height * 0.5) / scale + panZ;

    // Select nearest district if clicked close
    let best: DistrictDef | null = null;
    let bestD = 750 / zoom;
    for (const d of DISTRICTS) {
      const dist = Math.hypot(d.x - wx, d.z - wz);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    if (best) setSelected(best);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6">
      <div className="hud-panel-solid w-full max-w-5xl max-h-[92vh] rounded-md flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-wide text-white">
              UNDERCITY Harita ve GPS
            </h2>
            <p className="text-xs text-zinc-400 font-mono-num">
              12 × 12 km (144 km²) · {hud.discoveredCount}/{hud.totalDistricts} Bölge Keşfedildi
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hud.gpsTargetName && (
              <button
                onClick={onClearGps}
                className="px-3 py-1.5 text-xs font-medium text-zinc-300 border border-white/15 rounded hover:bg-white/5 cursor-pointer"
              >
                Rotayı Temizle
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-zinc-300 hover:text-white rounded hover:bg-white/10 cursor-pointer"
              aria-label="Kapat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Interactive Map Canvas */}
          <div className="relative flex-1 bg-[#0c0f14] min-h-[280px] sm:min-h-[420px]">
            <canvas
              ref={canvasRef}
              width={760}
              height={540}
              onClick={handleCanvasClick}
              onMouseDown={(e) => {
                dragRef.current = { down: true, x: e.clientX, y: e.clientY };
              }}
              onMouseMove={(e) => {
                if (!dragRef.current.down) return;
                const dx = e.clientX - dragRef.current.x;
                const dy = e.clientY - dragRef.current.y;
                dragRef.current.x = e.clientX;
                dragRef.current.y = e.clientY;
                const factor = 18 / zoom;
                setPanX((p) => Math.max(-5000, Math.min(5000, p - dx * factor)));
                setPanZ((p) => Math.max(-5000, Math.min(5000, p - dy * factor)));
              }}
              onMouseUp={() => {
                dragRef.current.down = false;
              }}
              onMouseLeave={() => {
                dragRef.current.down = false;
              }}
              onWheel={(e) => {
                setZoom((z) => Math.max(0.8, Math.min(4.2, z + (e.deltaY < 0 ? 0.25 : -0.25))));
              }}
              className="w-full h-full object-contain cursor-crosshair"
            />
            <div className="absolute bottom-3 right-3 flex flex-col gap-1.5">
              <button
                onClick={() => setZoom((z) => Math.min(4.2, z + 0.35))}
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                aria-label="Yakınlaştır"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(0.8, z - 0.35))}
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                aria-label="Uzaklaştır"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setPanX(hud.x);
                  setPanZ(hud.z);
                  setZoom(2.1);
                }}
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-red-400 hover:bg-white/10 cursor-pointer"
                aria-label="Oyuncuya Odaklan"
              >
                <Crosshair className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Right District Directory & Selected Actions */}
          <div className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col max-h-[260px] lg:max-h-none">
            {selected && (
              <div className="p-4 border-b border-white/10 bg-[#14171f]">
                <div className="text-xs text-red-400 font-medium">
                  {hud.discoveredIds.includes(selected.id) ? 'Keşfedildi' : 'Keşfedilmedi'}
                </div>
                <h3 className="font-display text-base font-semibold text-white mt-0.5">
                  {selected.name}
                </h3>
                <p className="text-xs text-zinc-400 mt-1">{selected.shortDesc}</p>
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => {
                      onSetGps(selected.x, selected.z, selected.name);
                      onClose();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    GPS Rota Çiz
                  </button>
                  <button
                    onClick={() => {
                      onTeleport(selected.x, selected.z);
                      onClose();
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 border border-white/15 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    Işınlan
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {DISTRICTS.map((d) => {
                const isSel = selected?.id === d.id;
                const distM = Math.round(Math.hypot(d.x - hud.x, d.z - hud.z));
                return (
                  <button
                    key={d.id}
                    onClick={() => {
                      setSelected(d);
                      setPanX(d.x);
                      setPanZ(d.z);
                    }}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between transition-colors cursor-pointer ${
                      isSel ? 'bg-red-600/15 text-white' : 'text-zinc-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="text-xs font-medium truncate pr-2">{d.name}</span>
                    <span className="text-[11px] font-mono-num text-zinc-500 shrink-0">
                      {(distM / 1000).toFixed(1)} km
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
