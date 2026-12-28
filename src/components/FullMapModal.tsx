import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigation,
  Compass,
  X,
  Minus,
  Plus,
  Crosshair,
  Search,
  MapPin,
  Layers,
  Car,
} from 'lucide-react';
import { DistrictDef, HudSnapshot, InteractablePOI } from '../game/types';
import { DISTRICTS, INTERACTABLE_POIS, getDistrictAt } from '../game/world/districts';
import {
  CityMapAtlas,
  MAP_BUILDINGS_SIZE,
  MAP_TERRAIN_SIZE,
  drawRoadSegmentCased,
} from '../game/world/mapRenderer';
import { RoadNetwork } from '../game/world/roadNetwork';
import { WORLD_HALF, WORLD_SIZE } from '../game/world/worldConfig';

interface FullMapModalProps {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  atlas: CityMapAtlas | null;
  onClose: () => void;
  onSetGps: (x: number, z: number, label: string) => void;
  onClearGps: () => void;
  onTeleport: (x: number, z: number) => void;
}

type Selection =
  | { kind: 'district'; item: DistrictDef }
  | { kind: 'poi'; item: InteractablePOI }
  | { kind: 'pin'; x: number; z: number; label: string; districtName: string };

const POI_META: Record<InteractablePOI['kind'], { short: string; color: string }> = {
  dealership: { short: 'G', color: '#ef4444' },
  tuning: { short: 'T', color: '#f59e0b' },
  garage: { short: 'P', color: '#e5e7eb' },
  raceway: { short: 'Y', color: '#dc2626' },
  airport: { short: 'H', color: '#60a5fa' },
  marina: { short: 'L', color: '#38bdf8' },
};

const MIN_ZOOM = 0.85;
const MAX_ZOOM = 9.0;

export function FullMapModal({
  hud,
  roads,
  atlas,
  onClose,
  onSetGps,
  onClearGps,
  onTeleport,
}: FullMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [canvasDims, setCanvasDims] = useState({ w: 840, h: 580 });
  const [zoom, setZoom] = useState(1.25);
  const [panX, setPanX] = useState(hud.x * 0.45);
  const [panZ, setPanZ] = useState(hud.z * 0.45);
  const [selected, setSelected] = useState<Selection>({
    kind: 'district',
    item: DISTRICTS.find((d) => d.id === hud.districtId) ?? DISTRICTS[0],
  });
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'districts' | 'pois'>('districts');
  const [showBuildings, setShowBuildings] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showPois, setShowPois] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);

  const dragRef = useRef<{
    down: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    pinchDist: number | null;
  }>({ down: false, moved: false, startX: 0, startY: 0, lastX: 0, lastY: 0, pinchDist: null });

  // Resize canvas to exact wrapper container size so pixels are 1:1 razor sharp
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setCanvasDims({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getScale = (w: number, h: number, z: number) =>
    (Math.min(w, h) / (WORLD_SIZE * 0.94)) * z;

  const clampPan = (v: number) => Math.max(-WORLD_HALF + 250, Math.min(WORLD_HALF - 250, v));

  // Scale bar length in clean metric increments
  const scaleBarInfo = useMemo(() => {
    const pxPerM = getScale(canvasDims.w, canvasDims.h, zoom);
    const candidates = [5000, 2000, 1000, 500, 250, 100];
    for (const meters of candidates) {
      const px = meters * pxPerM;
      if (px >= 56 && px <= 135) {
        return { px, label: meters >= 1000 ? `${meters / 1000} km` : `${meters} m` };
      }
    }
    return { px: 80, label: `${Math.round(80 / Math.max(0.001, pxPerM))} m` };
  }, [canvasDims.w, canvasDims.h, zoom]);

  // Filtered district & POI lists
  const filteredDistricts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DISTRICTS.filter(
      (d) => !q || d.name.toLowerCase().includes(q) || d.shortDesc.toLowerCase().includes(q)
    ).sort(
      (a, b) => Math.hypot(a.x - hud.x, a.z - hud.z) - Math.hypot(b.x - hud.x, b.z - hud.z)
    );
  }, [query, hud.x, hud.z]);

  const filteredPois = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INTERACTABLE_POIS.filter((p) => !q || p.label.toLowerCase().includes(q)).sort(
      (a, b) => Math.hypot(a.x - hud.x, a.z - hud.z) - Math.hypot(b.x - hud.x, b.z - hud.z)
    );
  }, [query, hud.x, hud.z]);

  // Main high-DPI real city map render pass
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !roads) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { w, h } = canvasDims;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scale = getScale(w, h, zoom);
    const toScreenX = (wx: number) => w * 0.5 + (wx - panX) * scale;
    const toScreenY = (wz: number) => h * 0.5 + (wz - panZ) * scale;

    ctx.fillStyle = '#090e14';
    ctx.fillRect(0, 0, w, h);

    // 1. Real baked terrain hillshade & meandering ocean/coastline
    const mapLeft = toScreenX(-WORLD_HALF);
    const mapTop = toScreenY(-WORLD_HALF);
    const mapPx = WORLD_SIZE * scale;

    if (atlas) {
      ctx.drawImage(
        atlas.terrainCanvas,
        0,
        0,
        MAP_TERRAIN_SIZE,
        MAP_TERRAIN_SIZE,
        mapLeft,
        mapTop,
        mapPx,
        mapPx
      );
    }

    // 2. Subtle 1 km coordinate grid
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,0.065)';
      ctx.lineWidth = 1;
      for (let g = -WORLD_HALF; g <= WORLD_HALF; g += 1000) {
        const gx = toScreenX(g);
        const gy = toScreenY(g);
        if (gx >= 0 && gx <= w) {
          ctx.beginPath();
          ctx.moveTo(gx, Math.max(0, mapTop));
          ctx.lineTo(gx, Math.min(h, mapTop + mapPx));
          ctx.stroke();
        }
        if (gy >= 0 && gy <= h) {
          ctx.beginPath();
          ctx.moveTo(Math.max(0, mapLeft), gy);
          ctx.lineTo(Math.min(w, mapLeft + mapPx), gy);
          ctx.stroke();
        }
      }
    }

    // 3. Real deterministic 3D building footprints & landmarks
    if (atlas && showBuildings) {
      ctx.drawImage(
        atlas.buildingsCanvas,
        0,
        0,
        MAP_BUILDINGS_SIZE,
        MAP_BUILDINGS_SIZE,
        mapLeft,
        mapTop,
        mapPx,
        mapPx
      );
    }

    // 4. Optional District Zone tint rings
    if (showZones) {
      for (const d of DISTRICTS) {
        const sx = toScreenX(d.x);
        const sy = toScreenY(d.z);
        const r = Math.max(12, d.radius * scale);
        const isSel = selected.kind === 'district' && selected.item.id === d.id;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? 'rgba(220,38,38,0.18)' : 'rgba(255,255,255,0.025)';
        ctx.fill();
        ctx.lineWidth = isSel ? 1.8 : 0.85;
        ctx.strokeStyle = isSel ? '#ef4444' : 'rgba(255,255,255,0.12)';
        ctx.stroke();
      }
    }

    // 5. Real world boundary border (12 × 12 km)
    ctx.strokeStyle = 'rgba(220,38,38,0.45)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(mapLeft, mapTop, mapPx, mapPx);

    // 6. Double-pass cased road network (culled to viewport for buttery panning)
    const minVisX = panX - (w * 0.5) / scale - 100;
    const maxVisX = panX + (w * 0.5) / scale + 100;
    const minVisZ = panZ - (h * 0.5) / scale - 100;
    const maxVisZ = panZ + (h * 0.5) / scale + 100;

    const visRoads = roads.segments.filter(
      (s) => !(s.maxX < minVisX || s.minX > maxVisX || s.maxZ < minVisZ || s.minZ > maxVisZ)
    );
    for (let i = 0; i < visRoads.length; i++) {
      const s = visRoads[i];
      drawRoadSegmentCased(
        ctx,
        s,
        toScreenX(s.ax),
        toScreenY(s.az),
        toScreenX(s.bx),
        toScreenY(s.bz),
        scale,
        'casing'
      );
    }
    for (let i = 0; i < visRoads.length; i++) {
      const s = visRoads[i];
      drawRoadSegmentCased(
        ctx,
        s,
        toScreenX(s.ax),
        toScreenY(s.az),
        toScreenX(s.bx),
        toScreenY(s.bz),
        scale,
        'fill'
      );
    }

    // 7. Active A* GPS route ribbon
    if (hud.gpsRoute.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hud.gpsRoute.length; i++) {
        const pt = hud.gpsRoute[i];
        const px = toScreenX(pt.x);
        const py = toScreenY(pt.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }

    // 8. Active GPS destination beacon
    if (hud.gpsTargetPos) {
      const tx = toScreenX(hud.gpsTargetPos.x);
      const ty = toScreenY(hud.gpsTargetPos.z);
      ctx.strokeStyle = 'rgba(239,68,68,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(tx, ty, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 9. Custom dropped pin preview (before setting GPS)
    if (selected.kind === 'pin') {
      const sx = toScreenX(selected.x);
      const sy = toScreenY(selected.z);
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#0c0f14';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 10. Interactable POIs & Drivable Vehicles
    if (showPois) {
      for (const v of hud.nearbyVehicles) {
        const vx = toScreenX(v.x);
        const vy = toScreenY(v.z);
        ctx.fillStyle = '#0c0f14';
        ctx.fillRect(vx - 3.5, vy - 3.5, 7, 7);
        ctx.fillStyle = v.kind === 'moto' ? '#f59e0b' : '#f3f4f6';
        ctx.fillRect(vx - 2.3, vy - 2.3, 4.6, 4.6);
      }

      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const poi of INTERACTABLE_POIS) {
        const sx = toScreenX(poi.x);
        const sy = toScreenY(poi.z);
        const meta = POI_META[poi.kind];
        const isSel = selected.kind === 'poi' && selected.item.id === poi.id;
        const r = isSel ? 9.5 : 7.5;
        ctx.fillStyle = '#0b0e14';
        ctx.beginPath();
        ctx.arc(sx, sy, r + 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isSel ? '#ef4444' : meta.color;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0b0e14';
        ctx.fillText(meta.short, sx, sy + 0.5);
      }
    }

    // 11. District Labels
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const d of DISTRICTS) {
      const sx = toScreenX(d.x);
      const sy = toScreenY(d.z);
      if (sx < -60 || sx > w + 60 || sy < -30 || sy > h + 30) continue;
      const isSel = selected.kind === 'district' && selected.item.id === d.id;
      const discovered = hud.discoveredIds.includes(d.id);

      const showLabel =
        isSel ||
        zoom >= 1.45 ||
        d.id === 'downtown' ||
        d.id === 'airport' ||
        d.id === 'marina' ||
        d.id === 'mountains' ||
        d.id === 'raceway' ||
        d.id === 'villages';

      if (showLabel) {
        const shortName = d.name.length > 20 && zoom < 2.1 ? d.name.split(' ').slice(0, 2).join(' ') : d.name;
        ctx.fillStyle = 'rgba(0,0,0,0.82)';
        ctx.fillText(shortName, sx + 1, sy - 6);
        ctx.fillStyle = isSel ? '#ffffff' : discovered ? '#e5e7eb' : '#9ca3af';
        ctx.fillText(shortName, sx, sy - 7);
      }

      if (!showZones) {
        ctx.fillStyle = isSel ? '#ef4444' : discovered ? '#e5e7eb' : '#6b7280';
        ctx.beginPath();
        ctx.arc(sx, sy, isSel ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 12. Player live marker & heading wedge
    const px = toScreenX(hud.x);
    const py = toScreenY(hud.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-hud.heading + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 24, -Math.PI * 0.5 - 0.38, -Math.PI * 0.5 + 0.38);
    ctx.closePath();
    ctx.fillStyle = 'rgba(220,38,38,0.28)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(6.5, 6.5);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6.5, 6.5);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }, [
    canvasDims,
    zoom,
    panX,
    panZ,
    selected,
    showBuildings,
    showZones,
    showPois,
    showGrid,
    hud.x,
    hud.z,
    hud.heading,
    hud.gpsRoute,
    hud.gpsTargetPos,
    hud.discoveredIds,
    hud.nearbyVehicles,
    roads,
    atlas,
  ]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const scale = getScale(canvasDims.w, canvasDims.h, zoom);
    const wx = (sx - canvasDims.w * 0.5) / scale + panX;
    const wz = (sy - canvasDims.h * 0.5) / scale + panZ;
    return { wx, wz };
  };

  const selectWorldPoint = (wx: number, wz: number) => {
    const scale = getScale(canvasDims.w, canvasDims.h, zoom);
    // 1. Check POI hit first
    let bestPoi: InteractablePOI | null = null;
    let bestPoiDist = 20 / scale;
    for (const p of INTERACTABLE_POIS) {
      const d = Math.hypot(p.x - wx, p.z - wz);
      if (d < bestPoiDist) {
        bestPoiDist = d;
        bestPoi = p;
      }
    }
    if (bestPoi) {
      setSelected({ kind: 'poi', item: bestPoi });
      return;
    }

    // 2. Check district label dot hit
    let bestDist: DistrictDef | null = null;
    let bestD = 30 / scale;
    for (const d of DISTRICTS) {
      const dist = Math.hypot(d.x - wx, d.z - wz);
      if (dist < bestD) {
        bestD = dist;
        bestDist = d;
      }
    }
    if (bestDist) {
      setSelected({ kind: 'district', item: bestDist });
      return;
    }

    // 3. Otherwise drop a custom waypoint pin anywhere on the 12x12 km map!
    const clampedX = Math.max(-WORLD_HALF + 100, Math.min(WORLD_HALF - 100, Math.round(wx)));
    const clampedZ = Math.max(-WORLD_HALF + 100, Math.min(WORLD_HALF - 100, Math.round(wz)));
    const distAt = getDistrictAt(clampedX, clampedZ);
    setSelected({
      kind: 'pin',
      x: clampedX,
      z: clampedZ,
      label: `İşaret (${distAt.name})`,
      districtName: distAt.name,
    });
  };

  const selTarget =
    selected.kind === 'district'
      ? {
          x: selected.item.x,
          z: selected.item.z,
          title: selected.item.name,
          subtitle: selected.item.shortDesc,
          badge: hud.discoveredIds.includes(selected.item.id) ? 'Keşfedildi' : 'Keşfedilmedi',
          gpsLabel: selected.item.name,
        }
      : selected.kind === 'poi'
        ? {
            x: selected.item.x,
            z: selected.item.z,
            title: selected.item.label,
            subtitle: `Etkileşim: ${selected.item.actionLabel}`,
            badge: 'Önemli Nokta',
            gpsLabel: selected.item.label,
          }
        : {
            x: selected.x,
            z: selected.z,
            title: 'Özel İşaret Noktası',
            subtitle: `${selected.districtName} · X: ${selected.x} / Z: ${selected.z}`,
            badge: 'Seçilen Konum',
            gpsLabel: selected.label,
          };

  const selDistM = Math.round(Math.hypot(selTarget.x - hud.x, selTarget.z - hud.z));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-2 sm:p-5">
      <div className="hud-panel-solid w-full max-w-6xl h-[92vh] rounded-md flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-wide text-white truncate">
              UNDERCITY Gerçek Şehir Haritası ve GPS
            </h2>
            <p className="text-[11px] text-zinc-400 font-mono-num truncate">
              12 × 12 km · {hud.totalRoadKm.toFixed(1)} km yol
              {atlas ? ` · ${atlas.totalBuildings} bina` : ''} · {hud.discoveredCount}/
              {hud.totalDistricts} bölge
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hud.gpsTargetName && (
              <button
                onClick={onClearGps}
                className="px-2.5 py-1.5 text-xs font-medium text-zinc-200 border border-white/15 rounded hover:bg-white/10 cursor-pointer"
              >
                Rotayı Temizle
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-zinc-300 hover:text-white rounded hover:bg-white/10 cursor-pointer"
              aria-label="Kapat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Interactive Map Canvas */}
          <div ref={wrapRef} className="relative flex-1 bg-[#090e14] min-h-[280px] overflow-hidden touch-none">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                dragRef.current = {
                  down: true,
                  moved: false,
                  startX: e.clientX,
                  startY: e.clientY,
                  lastX: e.clientX,
                  lastY: e.clientY,
                  pinchDist: null,
                };
              }}
              onMouseMove={(e) => {
                const wp = screenToWorld(e.clientX, e.clientY);
                if (wp) setCursorWorld({ x: Math.round(wp.wx), z: Math.round(wp.wz) });

                if (!dragRef.current.down) return;
                const dx = e.clientX - dragRef.current.lastX;
                const dy = e.clientY - dragRef.current.lastY;
                dragRef.current.lastX = e.clientX;
                dragRef.current.lastY = e.clientY;
                if (
                  Math.hypot(
                    e.clientX - dragRef.current.startX,
                    e.clientY - dragRef.current.startY
                  ) > 5
                ) {
                  dragRef.current.moved = true;
                }
                const scale = getScale(canvasDims.w, canvasDims.h, zoom);
                setPanX((p) => clampPan(p - dx / scale));
                setPanZ((p) => clampPan(p - dy / scale));
              }}
              onMouseUp={(e) => {
                const wasClick = dragRef.current.down && !dragRef.current.moved;
                dragRef.current.down = false;
                if (wasClick) {
                  const wp = screenToWorld(e.clientX, e.clientY);
                  if (wp) selectWorldPoint(wp.wx, wp.wz);
                }
              }}
              onMouseLeave={() => {
                dragRef.current.down = false;
                setCursorWorld(null);
              }}
              onWheel={(e) => {
                e.preventDefault();
                setZoom((z) =>
                  Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((z * (e.deltaY < 0 ? 1.18 : 0.85)).toFixed(2))))
                );
              }}
              onTouchStart={(e) => {
                if (e.touches.length === 1) {
                  const t = e.touches[0];
                  dragRef.current = {
                    down: true,
                    moved: false,
                    startX: t.clientX,
                    startY: t.clientY,
                    lastX: t.clientX,
                    lastY: t.clientY,
                    pinchDist: null,
                  };
                } else if (e.touches.length === 2) {
                  const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                  );
                  dragRef.current.pinchDist = dist;
                  dragRef.current.moved = true;
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 1 && dragRef.current.down) {
                  const t = e.touches[0];
                  const dx = t.clientX - dragRef.current.lastX;
                  const dy = t.clientY - dragRef.current.lastY;
                  dragRef.current.lastX = t.clientX;
                  dragRef.current.lastY = t.clientY;
                  if (
                    Math.hypot(
                      t.clientX - dragRef.current.startX,
                      t.clientY - dragRef.current.startY
                    ) > 6
                  ) {
                    dragRef.current.moved = true;
                  }
                  const scale = getScale(canvasDims.w, canvasDims.h, zoom);
                  setPanX((p) => clampPan(p - dx / scale));
                  setPanZ((p) => clampPan(p - dy / scale));
                } else if (e.touches.length === 2 && dragRef.current.pinchDist !== null) {
                  const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                  );
                  const ratio = dist / Math.max(10, dragRef.current.pinchDist);
                  dragRef.current.pinchDist = dist;
                  setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z * ratio)));
                }
              }}
              onTouchEnd={() => {
                if (dragRef.current.down && !dragRef.current.moved) {
                  const wp = screenToWorld(dragRef.current.lastX, dragRef.current.lastY);
                  if (wp) selectWorldPoint(wp.wx, wp.wz);
                }
                dragRef.current.down = false;
                dragRef.current.pinchDist = null;
              }}
              className="w-full h-full block cursor-grab active:cursor-grabbing"
            />

            {/* Top-left Active GPS Banner inside Map */}
            {hud.gpsTargetName && hud.gpsDistanceM !== null && (
              <div className="absolute top-3 left-3 hud-panel px-3 py-1.5 rounded flex items-center gap-2 text-xs">
                <Navigation className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span className="text-white font-medium truncate max-w-[160px] sm:max-w-[240px]">
                  {hud.gpsTargetName}
                </span>
                <span className="font-mono-num text-red-400">
                  {hud.gpsDistanceM >= 1000
                    ? `${(hud.gpsDistanceM / 1000).toFixed(1)} km`
                    : `${hud.gpsDistanceM} m`}
                </span>
                {hud.gpsEtaSec !== null && (
                  <span className="font-mono-num text-zinc-400">
                    ~{hud.gpsEtaSec >= 60 ? `${Math.ceil(hud.gpsEtaSec / 60)} dk` : `${hud.gpsEtaSec} sn`}
                  </span>
                )}
              </div>
            )}

            {/* Top-right Layers Toggle */}
            <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
              <button
                onClick={() => setLayersOpen((o) => !o)}
                className="hud-panel px-2.5 py-1.5 rounded flex items-center gap-1.5 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-red-400" />
                Katmanlar
              </button>
              {layersOpen && (
                <div className="hud-panel-solid border border-white/15 rounded p-2.5 flex flex-col gap-2 text-xs min-w-[144px]">
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-zinc-200">
                    <span>Binalar</span>
                    <input
                      type="checkbox"
                      checked={showBuildings}
                      onChange={(e) => setShowBuildings(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-zinc-200">
                    <span>Bölgeler</span>
                    <input
                      type="checkbox"
                      checked={showZones}
                      onChange={(e) => setShowZones(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-zinc-200">
                    <span>Noktalar / Araçlar</span>
                    <input
                      type="checkbox"
                      checked={showPois}
                      onChange={(e) => setShowPois(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-zinc-200">
                    <span>1 km Izgara</span>
                    <input
                      type="checkbox"
                      checked={showGrid}
                      onChange={(e) => setShowGrid(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Bottom-left Scale Bar & Cursor Coordinates */}
            <div className="absolute bottom-3 left-3 flex flex-col gap-1 pointer-events-none">
              <div className="hud-panel px-2.5 py-1.5 rounded flex items-center gap-2.5">
                <div className="flex flex-col items-start">
                  <div
                    style={{ width: `${scaleBarInfo.px}px` }}
                    className="h-1.5 border-b-2 border-l-2 border-r-2 border-white/80"
                  />
                  <span className="text-[10px] font-mono-num text-zinc-200 mt-0.5">
                    {scaleBarInfo.label}
                  </span>
                </div>
                {cursorWorld && (
                  <span className="text-[10px] font-mono-num text-zinc-400 hidden sm:inline">
                    X:{cursorWorld.x} Z:{cursorWorld.z}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-zinc-400/90 bg-black/65 px-2 py-0.5 rounded w-fit">
                Haritada herhangi bir yere tıklayarak özel rota işareti bırakabilirsiniz
              </div>
            </div>

            {/* Bottom-right Zoom & Focus Controls */}
            <div className="absolute bottom-3 right-3 flex flex-col gap-1.5">
              <button
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z * 1.32).toFixed(2))))}
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                aria-label="Yakınlaştır"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z * 0.76).toFixed(2))))}
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                aria-label="Uzaklaştır"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setPanX(hud.x);
                  setPanZ(hud.z);
                  setZoom(3.4);
                }}
                title="Oyuncuya Odaklan"
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-red-400 hover:bg-white/10 cursor-pointer"
                aria-label="Oyuncuya Odaklan"
              >
                <Crosshair className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setPanX(0);
                  setPanZ(0);
                  setZoom(1.0);
                }}
                title="Tüm Şehri Göster"
                className="w-9 h-9 hud-panel rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer text-[10px] font-mono-num font-bold"
                aria-label="Tüm Şehir"
              >
                TÜM
              </button>
            </div>
          </div>

          {/* Right Directory, Search & Selected Actions */}
          <div className="w-full lg:w-84 border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col max-h-[280px] lg:max-h-none bg-[#101319]">
            {/* Selected Card */}
            <div className="p-3.5 border-b border-white/10 bg-[#151922] shrink-0">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-red-400 font-medium">{selTarget.badge}</span>
                <span className="font-mono-num text-zinc-400">
                  {selDistM >= 1000 ? `${(selDistM / 1000).toFixed(1)} km` : `${selDistM} m`}
                </span>
              </div>
              <h3 className="font-display text-sm sm:text-base font-semibold text-white mt-0.5 truncate">
                {selTarget.title}
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">{selTarget.subtitle}</p>
              <div className="flex gap-2 mt-2.5">
                <button
                  onClick={() => {
                    onSetGps(selTarget.x, selTarget.z, selTarget.gpsLabel);
                    onClose();
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  GPS Rota Çiz
                </button>
                <button
                  onClick={() => {
                    onTeleport(selTarget.x, selTarget.z);
                    onClose();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 border border-white/15 hover:bg-white/10 rounded cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Yola Işınlan
                </button>
              </div>
            </div>

            {/* Search & Tabs */}
            <div className="px-3 py-2 border-b border-white/10 space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Bölge veya nokta ara..."
                  className="w-full bg-[#0b0e14] border border-white/10 rounded pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => setTab('districts')}
                  className={`py-1.5 text-[11px] font-medium rounded cursor-pointer ${
                    tab === 'districts'
                      ? 'bg-red-600/20 text-white border border-red-500/40'
                      : 'text-zinc-400 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  Bölgeler ({filteredDistricts.length})
                </button>
                <button
                  onClick={() => setTab('pois')}
                  className={`py-1.5 text-[11px] font-medium rounded cursor-pointer ${
                    tab === 'pois'
                      ? 'bg-red-600/20 text-white border border-red-500/40'
                      : 'text-zinc-400 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  Noktalar ({filteredPois.length})
                </button>
              </div>
            </div>

            {/* Scrollable List */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {tab === 'districts' &&
                filteredDistricts.map((d) => {
                  const isSel = selected.kind === 'district' && selected.item.id === d.id;
                  const distM = Math.round(Math.hypot(d.x - hud.x, d.z - hud.z));
                  const discovered = hud.discoveredIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      onClick={() => {
                        setSelected({ kind: 'district', item: d });
                        setPanX(d.x);
                        setPanZ(d.z);
                        setZoom((z) => Math.max(z, 2.2));
                      }}
                      className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSel ? 'bg-red-600/15 text-white' : 'text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            discovered ? 'bg-red-500' : 'bg-zinc-600'
                          }`}
                        />
                        <span className="text-xs font-medium truncate">{d.name}</span>
                      </span>
                      <span className="text-[11px] font-mono-num text-zinc-500 shrink-0">
                        {(distM / 1000).toFixed(1)} km
                      </span>
                    </button>
                  );
                })}

              {tab === 'pois' &&
                filteredPois.map((p) => {
                  const isSel = selected.kind === 'poi' && selected.item.id === p.id;
                  const distM = Math.round(Math.hypot(p.x - hud.x, p.z - hud.z));
                  const meta = POI_META[p.kind];
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        setSelected({ kind: 'poi', item: p });
                        setPanX(p.x);
                        setPanZ(p.z);
                        setZoom((z) => Math.max(z, 3.2));
                      }}
                      className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSel ? 'bg-red-600/15 text-white' : 'text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          style={{ backgroundColor: meta.color }}
                          className="w-4 h-4 rounded-full text-[9px] font-mono-num font-bold text-[#0b0e14] flex items-center justify-center shrink-0"
                        >
                          {meta.short}
                        </span>
                        <span className="text-xs font-medium truncate">{p.label}</span>
                      </span>
                      <span className="text-[11px] font-mono-num text-zinc-500 shrink-0">
                        {(distM / 1000).toFixed(1)} km
                      </span>
                    </button>
                  );
                })}
            </div>

            {/* Compact Legend Footer */}
            <div className="px-3 py-2 border-t border-white/10 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-400 shrink-0">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 bg-red-600 rounded-full" /> Rota / Sen
              </span>
              <span className="flex items-center gap-1">
                <Car className="w-3 h-3 text-zinc-200" /> Araç
              </span>
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-amber-400" /> İşaret
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
