import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  Crosshair,
  Flag,
  Layers,
  Maximize2,
  Minus,
  Mountain,
  Navigation,
  Package,
  PanelRight,
  Plane,
  Plus,
  Search,
  Ship,
  Trees,
  Umbrella,
  X,
} from 'lucide-react';
import { DistrictDef, HudSnapshot, InteractablePOI } from '../game/types';
import {
  DISTRICTS,
  DISTRICT_SHORT_LABELS,
  INTERACTABLE_POIS,
  MAP_FEATURE_BADGES,
  MapFeatureBadge,
  getDistrictAt,
} from '../game/world/districts';
import { PROPERTIES, SHOPS } from '../game/systems/economy';
import { CIVIC_LANDMARKS } from '../game/world/civicProps';
import {
  CIVIC_LANDMARK_META,
  CityMapAtlas,
  MAP_BUILDINGS_SIZE,
  MAP_OCEAN_DEEP,
  MAP_TERRAIN_SIZE,
  drawRoadSegmentCased,
  sortRoadsByTier,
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

function BadgeIcon({ icon }: { icon: MapFeatureBadge['icon'] }) {
  const cls = 'w-3.5 h-3.5 text-white shrink-0';
  switch (icon) {
    case 'plane':
      return <Plane className={cls} />;
    case 'mountain':
      return <Mountain className={cls} />;
    case 'tree':
      return <Trees className={cls} />;
    case 'flag':
      return <Flag className={cls} />;
    case 'package':
      return <Package className={cls} />;
    case 'ship':
      return <Ship className={cls} />;
    case 'building':
      return <Building2 className={cls} />;
    case 'umbrella':
      return <Umbrella className={cls} />;
  }
}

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

  const [canvasDims, setCanvasDims] = useState({ w: 960, h: 640 });
  const [zoom, setZoom] = useState(1.0);
  const [panX, setPanX] = useState(0);
  const [panZ, setPanZ] = useState(-160);
  const [selected, setSelected] = useState<Selection>({
    kind: 'district',
    item: DISTRICTS.find((d) => d.id === hud.districtId) ?? DISTRICTS[0],
  });
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'districts' | 'pois'>('districts');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showBuildings, setShowBuildings] = useState(true);
  const [showPois, setShowPois] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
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

  // Frame the entire organic island cleanly across any phone, tablet or desktop viewport
  const getScale = (w: number, h: number, z: number) =>
    Math.min(w / (WORLD_SIZE * 0.94), h / (WORLD_SIZE * 0.8)) * z;

  const clampPan = (v: number) => Math.max(-WORLD_HALF + 250, Math.min(WORLD_HALF - 250, v));

  const scale = getScale(canvasDims.w, canvasDims.h, zoom);
  const toScreenX = (wx: number) => canvasDims.w * 0.5 + (wx - panX) * scale;
  const toScreenY = (wz: number) => canvasDims.h * 0.5 + (wz - panZ) * scale;

  // Graduated metric scale bar matching screenshot (0  1  2   5 km)
  const scaleTicks = useMemo(() => {
    const maxPx = 5000 * scale;
    if (maxPx >= 95 && maxPx <= 320) {
      return { totalPx: maxPx, labels: [{ m: 0, text: '0' }, { m: 1000, text: '1' }, { m: 2000, text: '2' }, { m: 5000, text: '5 km' }] };
    }
    const candidates = [5000, 2000, 1000, 500, 250];
    for (const meters of candidates) {
      const px = meters * scale;
      if (px >= 70 && px <= 220) {
        return {
          totalPx: px,
          labels: [
            { m: 0, text: '0' },
            { m: meters, text: meters >= 1000 ? `${meters / 1000} km` : `${meters} m` },
          ],
        };
      }
    }
    return {
      totalPx: 100,
      labels: [
        { m: 0, text: '0' },
        { m: Math.round(100 / Math.max(0.001, scale)), text: `${Math.round(100 / Math.max(0.001, scale))} m` },
      ],
    };
  }, [scale]);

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

  // Main high-DPI satellite island canvas pass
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

    const curScale = getScale(w, h, zoom);
    const sxFn = (wx: number) => w * 0.5 + (wx - panX) * curScale;
    const syFn = (wz: number) => h * 0.5 + (wz - panZ) * curScale;

    // Seamless deep oceanic navy backdrop
    ctx.fillStyle = MAP_OCEAN_DEEP;
    ctx.fillRect(0, 0, w, h);

    const mapLeft = sxFn(-WORLD_HALF);
    const mapTop = syFn(-WORLD_HALF);
    const mapPx = WORLD_SIZE * curScale;

    // 1. Baked satellite terrain heightfield + surf foam + desert canyons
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

    // 2. Optional 1 km coordinate grid
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (let g = -WORLD_HALF; g <= WORLD_HALF; g += 1000) {
        const gx = sxFn(g);
        const gy = syFn(g);
        if (gx >= 0 && gx <= w) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        if (gy >= 0 && gy <= h) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }
      }
    }

    // 3. Baked airport aprons, container port yards & shadow-extruded buildings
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

    // 4. Double-pass cased satellite road network
    const minVisX = panX - (w * 0.5) / curScale - 120;
    const maxVisX = panX + (w * 0.5) / curScale + 120;
    const minVisZ = panZ - (h * 0.5) / curScale - 120;
    const maxVisZ = panZ + (h * 0.5) / curScale + 120;

    const visRoads = sortRoadsByTier(
      roads.segments.filter(
        (s) => !(s.maxX < minVisX || s.minX > maxVisX || s.maxZ < minVisZ || s.minZ > maxVisZ)
      )
    );
    for (let i = 0; i < visRoads.length; i++) {
      const s = visRoads[i];
      drawRoadSegmentCased(ctx, s, sxFn(s.ax), syFn(s.az), sxFn(s.bx), syFn(s.bz), curScale, 'casing');
    }
    for (let i = 0; i < visRoads.length; i++) {
      const s = visRoads[i];
      drawRoadSegmentCased(ctx, s, sxFn(s.ax), syFn(s.az), sxFn(s.bx), syFn(s.bz), curScale, 'fill');
    }
    if (zoom >= 1.9) {
      for (let i = 0; i < visRoads.length; i++) {
        const s = visRoads[i];
        if (s.kind !== 'highway' && s.kind !== 'runway') continue;
        drawRoadSegmentCased(ctx, s, sxFn(s.ax), syFn(s.az), sxFn(s.bx), syFn(s.bz), curScale, 'center');
      }
    }

    // 5. Active A* GPS route ribbon
    if (hud.gpsRoute.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hud.gpsRoute.length; i++) {
        const pt = hud.gpsRoute[i];
        if (i === 0) ctx.moveTo(sxFn(pt.x), syFn(pt.z));
        else ctx.lineTo(sxFn(pt.x), syFn(pt.z));
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.stroke();
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }

    // 6. Active GPS destination beacon
    if (hud.gpsTargetPos) {
      const tx = sxFn(hud.gpsTargetPos.x);
      const ty = syFn(hud.gpsTargetPos.z);
      ctx.strokeStyle = 'rgba(239,68,68,0.68)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(tx, ty, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 7. Custom dropped pin preview
    if (selected.kind === 'pin') {
      const px = sxFn(selected.x);
      const py = syFn(selected.z);
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#0c0f14';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 8. Zoom-tiered POI dots & nearby vehicles (hidden at full overview so island stays clean & spacious!)
    if (showPois && zoom >= 1.55) {
      if (zoom >= 2.2) {
        for (const v of hud.nearbyVehicles) {
          const vx = sxFn(v.x);
          const vy = syFn(v.z);
          ctx.fillStyle = '#0c0f14';
          ctx.fillRect(vx - 3, vy - 3, 6, 6);
          ctx.fillStyle = v.kind === 'moto' ? '#f59e0b' : '#f3f4f6';
          ctx.fillRect(vx - 1.9, vy - 1.9, 3.8, 3.8);
        }
      }

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const poi of INTERACTABLE_POIS) {
        const px = sxFn(poi.x);
        const py = syFn(poi.z);
        const meta = POI_META[poi.kind];
        const isSel = selected.kind === 'poi' && selected.item.id === poi.id;
        const r = isSel ? 8.5 : 6.8;
        ctx.fillStyle = '#0b0e14';
        ctx.beginPath();
        ctx.arc(px, py, r + 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isSel ? '#ef4444' : meta.color;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0b0e14';
        ctx.fillText(meta.short, px, py + 0.4);
      }
    }

    // 8b. Shops (emerald) & Safe-Zone Properties (sky blue / white)
    if (showPois) {
      for (const s of SHOPS) {
        const sx = sxFn(s.x);
        const sy = syFn(s.z);
        ctx.fillStyle = '#0b0e14';
        ctx.fillRect(sx - 6, sy - 6, 12, 12);
        ctx.fillStyle = '#10b981';
        ctx.fillRect(sx - 4.2, sy - 4.2, 8.4, 8.4);
      }
      for (const p of PROPERTIES) {
        const px = sxFn(p.x);
        const py = syFn(p.z);
        const owned = hud.ownedProperties.includes(p.id);
        ctx.fillStyle = '#0b0e14';
        ctx.beginPath();
        ctx.arc(px, py, 6.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = owned ? '#38bdf8' : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(px, py, 4.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8c. Active Random Event marker
    if (hud.activeEvent) {
      const ex = sxFn(hud.activeEvent.x);
      const ey = syFn(hud.activeEvent.z);
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8d. Active Mission target marker
    if (hud.activeMission) {
      const mx = sxFn(hud.activeMission.targetX);
      const my = syFn(hud.activeMission.targetZ);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(mx, my, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(mx, my, 5.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8e. Pursuing police units (high-contrast dual red/blue siren ring)
    for (const pu of hud.policeUnitPositions) {
      const ux = sxFn(pu.x);
      const uy = syFn(pu.z);
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(ux, uy, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ff2233';
      ctx.beginPath();
      ctx.arc(ux, uy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // 9. Secondary district labels only when zoomed in close (keeps overview super clean!)
    if (zoom >= 2.35) {
      const badgeIds = new Set(MAP_FEATURE_BADGES.map((b) => b.districtId));
      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const d of DISTRICTS) {
        if (badgeIds.has(d.id)) continue;
        const sx = sxFn(d.x);
        const sy = syFn(d.z);
        if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) continue;
        const label = DISTRICT_SHORT_LABELS[d.id];
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(12,16,22,0.78)';
        ctx.beginPath();
        ctx.roundRect(sx - tw * 0.5 - 6, sy - 9, tw + 12, 18, 3);
        ctx.fill();
        ctx.fillStyle = '#e5e7eb';
        ctx.fillText(label, sx, sy);
      }
    }

    // 10. Player live heading marker
    const px = sxFn(hud.x);
    const py = syFn(hud.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-hud.heading + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22, -Math.PI * 0.5 - 0.36, -Math.PI * 0.5 + 0.36);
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
    showPois,
    showGrid,
    hud.x,
    hud.z,
    hud.heading,
    hud.gpsRoute,
    hud.gpsTargetPos,
    hud.nearbyVehicles,
    hud.ownedProperties,
    hud.activeEvent,
    hud.activeMission,
    hud.policeUnitPositions,
    roads,
    atlas,
  ]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const curScale = getScale(canvasDims.w, canvasDims.h, zoom);
    return {
      wx: (sx - canvasDims.w * 0.5) / curScale + panX,
      wz: (sy - canvasDims.h * 0.5) / curScale + panZ,
    };
  };

  const selectWorldPoint = (wx: number, wz: number) => {
    const curScale = getScale(canvasDims.w, canvasDims.h, zoom);
    const hitRadius = 22 / curScale;

    let bestPoi: InteractablePOI | null = null;
    let bestPoiDist = hitRadius;
    for (const p of INTERACTABLE_POIS) {
      const d = Math.hypot(p.x - wx, p.z - wz);
      if (d < bestPoiDist) {
        bestPoiDist = d;
        bestPoi = p;
      }
    }
    if (bestPoi) {
      setSelected({ kind: 'poi', item: bestPoi });
      setDrawerOpen(true);
      return;
    }

    // Also allow clicking directly on Shops, Safehouse Properties, and Civic Landmarks
    for (const s of SHOPS) {
      if (Math.hypot(s.x - wx, s.z - wz) < hitRadius) {
        setSelected({ kind: 'pin', x: s.x, z: s.z, label: s.name, districtName: 'Mağaza' });
        setDrawerOpen(true);
        return;
      }
    }
    for (const prop of PROPERTIES) {
      if (Math.hypot(prop.x - wx, prop.z - wz) < hitRadius) {
        setSelected({
          kind: 'pin',
          x: prop.x,
          z: prop.z,
          label: prop.name,
          districtName: hud.ownedProperties.includes(prop.id) ? 'Mülkünüz (Güvenli Bölge)' : 'Satılık Mülk',
        });
        setDrawerOpen(true);
        return;
      }
    }
    for (const lm of CIVIC_LANDMARKS) {
      if (Math.hypot(lm.x - wx, lm.z - wz) < Math.max(hitRadius, lm.clearRadius * 0.6)) {
        const meta = CIVIC_LANDMARK_META[lm.kind];
        setSelected({ kind: 'pin', x: lm.x, z: lm.z, label: meta.label, districtName: meta.desc });
        setDrawerOpen(true);
        return;
      }
    }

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
    setDrawerOpen(true);
  };

  const selTarget =
    selected.kind === 'district'
      ? {
          x: selected.item.x,
          z: selected.item.z,
          title: selected.item.name,
          subtitle: selected.item.shortDesc,
          badge: hud.discoveredIds.includes(selected.item.id) ? 'Keşfedildi' : 'Bölge',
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
            subtitle: `${selected.districtName} · ${selected.x}, ${selected.z}`,
            badge: 'Seçilen Konum',
            gpsLabel: selected.label,
          };

  const selDistM = Math.round(Math.hypot(selTarget.x - hud.x, selTarget.z - hud.z));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0a3352]">
      <div className="w-full h-full relative flex overflow-hidden">
        {/* Full-Bleed Interactive Satellite Map Viewport */}
        <div ref={wrapRef} className="relative flex-1 bg-[#0a3352] overflow-hidden touch-none">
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
              if (!dragRef.current.down) return;
              const dx = e.clientX - dragRef.current.lastX;
              const dy = e.clientY - dragRef.current.lastY;
              dragRef.current.lastX = e.clientX;
              dragRef.current.lastY = e.clientY;
              if (
                Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 5
              ) {
                dragRef.current.moved = true;
              }
              const curScale = getScale(canvasDims.w, canvasDims.h, zoom);
              setPanX((p) => clampPan(p - dx / curScale));
              setPanZ((p) => clampPan(p - dy / curScale));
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
            }}
            onWheel={(e) => {
              e.preventDefault();
              const rect = canvasRef.current?.getBoundingClientRect();
              if (!rect) return;
              const mx = e.clientX - rect.left;
              const my = e.clientY - rect.top;
              const factor = e.deltaY < 0 ? 1.18 : 0.85;
              const oldScale = getScale(canvasDims.w, canvasDims.h, zoom);
              const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((zoom * factor).toFixed(2))));
              const newScale = getScale(canvasDims.w, canvasDims.h, nextZoom);
              const wx = (mx - canvasDims.w * 0.5) / oldScale + panX;
              const wz = (my - canvasDims.h * 0.5) / oldScale + panZ;
              setZoom(nextZoom);
              setPanX(clampPan(wx - (mx - canvasDims.w * 0.5) / newScale));
              setPanZ(clampPan(wz - (my - canvasDims.h * 0.5) / newScale));
            }}
            onDoubleClick={(e) => {
              const wp = screenToWorld(e.clientX, e.clientY);
              if (!wp) return;
              setPanX(clampPan(wp.wx));
              setPanZ(clampPan(wp.wz));
              setZoom((z) => Math.min(MAX_ZOOM, Number((z * 1.6).toFixed(2))));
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
                dragRef.current.pinchDist = Math.hypot(
                  e.touches[0].clientX - e.touches[1].clientX,
                  e.touches[0].clientY - e.touches[1].clientY
                );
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
                  Math.hypot(t.clientX - dragRef.current.startX, t.clientY - dragRef.current.startY) > 6
                ) {
                  dragRef.current.moved = true;
                }
                const curScale = getScale(canvasDims.w, canvasDims.h, zoom);
                setPanX((p) => clampPan(p - dx / curScale));
                setPanZ((p) => clampPan(p - dy / curScale));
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

          {/* Crisp Interactive Icon + Uppercase Landmark Badges (collision-culled for zero overlap!) */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {(() => {
              const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
              return MAP_FEATURE_BADGES.map((badge) => {
                const sx = toScreenX(badge.x);
                const sy = toScreenY(badge.z);
                if (sx < -80 || sx > canvasDims.w + 80 || sy < -40 || sy > canvasDims.h + 40) {
                  return null;
                }
                const isSel = selected.kind === 'district' && selected.item.id === badge.districtId;
                const estW = Math.max(82, badge.label.length * 7.2 + 28);
                const estH = 24;
                const box = { x0: sx - estW * 0.5, x1: sx + estW * 0.5, y0: sy - estH * 0.5, y1: sy + estH * 0.5 };
                if (
                  !isSel &&
                  placed.some((p) => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0)
                ) {
                  return null;
                }
                placed.push(box);
                return (
                  <button
                    key={badge.districtId}
                    onClick={() => {
                      const d = DISTRICTS.find((item) => item.id === badge.districtId);
                      if (!d) return;
                      setSelected({ kind: 'district', item: d });
                      setDrawerOpen(true);
                    }}
                    style={{ transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%)` }}
                    className={`pointer-events-auto absolute top-0 left-0 flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] sm:text-[11px] font-display font-bold tracking-wide text-white shadow-lg transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-red-700/95 border-red-400'
                        : 'bg-[#11161d]/86 border-white/25 hover:bg-[#1a222c]/95'
                    }`}
                  >
                    <BadgeIcon icon={badge.icon} />
                    <span className="whitespace-nowrap">{badge.label}</span>
                  </button>
                );
              });
            })()}
          </div>

          {/* Top-Left Crisp North Compass Arrow */}
          <div className="pointer-events-none absolute top-3.5 left-4 flex flex-col items-center drop-shadow-md">
            <svg width="20" height="22" viewBox="0 0 20 22" fill="none" aria-hidden="true">
              <path d="M10 1L18 19L10 14.5L2 19L10 1Z" fill="#FFFFFF" />
            </svg>
            <span className="text-[11px] font-display font-bold text-white leading-none mt-0.5">
              K
            </span>
          </div>

          {/* Active GPS Route Pill */}
          {hud.gpsTargetName && hud.gpsDistanceM !== null && (
            <div className="absolute top-3.5 left-14 bg-[#10151c]/90 border border-white/15 px-3 py-1.5 rounded flex items-center gap-2 text-xs shadow-lg">
              <Navigation className="w-3.5 h-3.5 text-red-500 shrink-0" />
              <span className="text-white font-medium truncate max-w-[140px] sm:max-w-[200px]">
                {hud.gpsTargetName}
              </span>
              <span className="font-mono-num text-red-400">
                {hud.gpsDistanceM >= 1000
                  ? `${(hud.gpsDistanceM / 1000).toFixed(1)} km`
                  : `${hud.gpsDistanceM} m`}
              </span>
              <button
                onClick={onClearGps}
                className="ml-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Rotayı Sil"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Top-Right Compact Utility Controls */}
          <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
            <div className="relative">
              <button
                onClick={() => setLayersOpen((o) => !o)}
                className="w-9 h-9 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-[#1a222c] cursor-pointer"
                title="Katmanlar"
                aria-label="Katmanlar"
              >
                <Layers className="w-4 h-4" />
              </button>
              {layersOpen && (
                <div className="absolute right-0 mt-1.5 bg-[#10151c]/95 border border-white/15 rounded p-2.5 flex flex-col gap-2 text-xs min-w-[136px] shadow-xl">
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
                    <span>Noktalar</span>
                    <input
                      type="checkbox"
                      checked={showPois}
                      onChange={(e) => setShowPois(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-zinc-200">
                    <span>Izgara</span>
                    <input
                      type="checkbox"
                      checked={showGrid}
                      onChange={(e) => setShowGrid(e.target.checked)}
                      className="accent-red-600"
                    />
                  </label>
                  <div className="border-t border-white/10 pt-2 mt-0.5 space-y-1 text-[10px] text-zinc-400">
                    <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-yellow-400 shrink-0" /><span>Görev</span></div>
                    <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" /><span>Mağaza</span></div>
                    <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" /><span>Güvenli Ev</span></div>
                    <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" /><span>Etkinlik</span></div>
                    <div className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-red-600 shrink-0" /><span>Rota / Polis</span></div>
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setDrawerOpen((o) => !o)}
              className="w-9 h-9 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-[#1a222c] cursor-pointer"
              title="Bölgeler ve GPS"
              aria-label="Bölgeler ve GPS"
            >
              <PanelRight className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="w-9 h-9 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-red-600 cursor-pointer"
              title="Kapat"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Bottom-Left Graduated Metric Scale Bar (0  1  2   5 km) */}
          <div className="pointer-events-none absolute bottom-4 left-4 drop-shadow-md">
            <div className="relative mb-1" style={{ width: `${scaleTicks.totalPx}px`, height: '12px' }}>
              {scaleTicks.labels.map((tick) => {
                const maxM = scaleTicks.labels[scaleTicks.labels.length - 1].m || 1;
                const leftPct = (tick.m / maxM) * 100;
                return (
                  <span
                    key={tick.text}
                    style={{ left: `${leftPct}%` }}
                    className={`absolute top-0 text-[10px] font-mono-num text-white whitespace-nowrap ${
                      tick.m === 0 ? 'translate-x-0' : '-translate-x-1/2'
                    }`}
                  >
                    {tick.text}
                  </span>
                );
              })}
            </div>
            <div className="relative h-2 border-b-[1.5px] border-white" style={{ width: `${scaleTicks.totalPx}px` }}>
              {scaleTicks.labels.map((tick) => {
                const maxM = scaleTicks.labels[scaleTicks.labels.length - 1].m || 1;
                const leftPct = (tick.m / maxM) * 100;
                return (
                  <span
                    key={tick.m}
                    style={{ left: `${leftPct}%` }}
                    className="absolute bottom-0 w-[1.5px] h-2 bg-white"
                  />
                );
              })}
            </div>
          </div>

          {/* Bottom-Right Stacked Map Controls (+, -, Crosshair, Fit Island) */}
          <div className="absolute bottom-4 right-4 flex flex-col gap-1.5">
            <button
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z * 1.32).toFixed(2))))}
              className="w-10 h-10 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-[#1a222c] cursor-pointer"
              aria-label="Yakınlaştır"
            >
              <Plus className="w-5 h-5" />
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z * 0.76).toFixed(2))))}
              className="w-10 h-10 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-[#1a222c] cursor-pointer"
              aria-label="Uzaklaştır"
            >
              <Minus className="w-5 h-5" />
            </button>
            <button
              onClick={() => {
                setPanX(hud.x);
                setPanZ(hud.z);
                setZoom(3.2);
              }}
              title="Konumuma Odaklan"
              className="w-10 h-10 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-white hover:bg-[#1a222c] cursor-pointer"
              aria-label="Oyuncuya Odaklan"
            >
              <Crosshair className="w-5 h-5" />
            </button>
            <button
              onClick={() => {
                setPanX(0);
                setPanZ(-160);
                setZoom(1.0);
              }}
              title="Tüm Ada"
              className="w-10 h-10 bg-[#10151c]/88 border border-white/20 rounded flex items-center justify-center text-zinc-300 hover:bg-[#1a222c] cursor-pointer"
              aria-label="Tüm Ada"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Clean Directory & GPS Drawer (keeps map 100% panoramic until opened!) */}
        {drawerOpen && (
          <div className="w-72 sm:w-80 border-l border-white/15 flex flex-col bg-[#0e1218] shrink-0 shadow-2xl">
            <div className="p-4 border-b border-white/10 bg-[#141922] shrink-0">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span className="text-red-400 font-medium">{selTarget.badge}</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num">
                    {selDistM >= 1000 ? `${(selDistM / 1000).toFixed(1)} km` : `${selDistM} m`}
                  </span>
                  <button
                    onClick={() => setDrawerOpen(false)}
                    className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Paneli Gizle"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <h3 className="font-display text-sm font-semibold text-white mt-1 truncate">
                {selTarget.title}
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5 truncate">{selTarget.subtitle}</p>
              <div className="flex gap-2 mt-3">
                <button
                  onClick={() => {
                    onSetGps(selTarget.x, selTarget.z, selTarget.gpsLabel);
                    onClose();
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Rota Çiz
                </button>
                <button
                  onClick={() => {
                    onTeleport(selTarget.x, selTarget.z);
                    onClose();
                  }}
                  className="px-3 flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-zinc-200 border border-white/15 hover:bg-white/10 rounded cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Git
                </button>
              </div>
            </div>

            <div className="px-3 py-2.5 border-b border-white/10 space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Bölge veya nokta ara..."
                  className="w-full bg-[#0a0d12] border border-white/10 rounded pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
              <div className="flex gap-4 text-[11px] px-1">
                <button
                  onClick={() => setTab('districts')}
                  className={`pb-1 border-b-2 transition-colors cursor-pointer ${
                    tab === 'districts'
                      ? 'border-red-500 text-white font-medium'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Bölgeler ({hud.discoveredCount}/{hud.totalDistricts})
                </button>
                <button
                  onClick={() => setTab('pois')}
                  className={`pb-1 border-b-2 transition-colors cursor-pointer ${
                    tab === 'pois'
                      ? 'border-red-500 text-white font-medium'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Noktalar
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
              {tab === 'districts' &&
                filteredDistricts.map((d) => {
                  const isSel = selected.kind === 'district' && selected.item.id === d.id;
                  const distM = Math.round(Math.hypot(d.x - hud.x, d.z - hud.z));
                  return (
                    <button
                      key={d.id}
                      onClick={() => {
                        setSelected({ kind: 'district', item: d });
                        setPanX(d.x);
                        setPanZ(d.z);
                        setZoom((z) => Math.max(z, 2.2));
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSel ? 'bg-red-600/15 text-white' : 'text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="text-xs font-medium truncate">{d.name}</span>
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
                        setZoom((z) => Math.max(z, 3.0));
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSel ? 'bg-red-600/15 text-white' : 'text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          style={{ backgroundColor: meta.color }}
                          className="w-2 h-2 rounded-full shrink-0"
                        />
                        <span className="text-xs font-medium truncate">{p.label}</span>
                      </span>
                      <span className="text-[11px] font-mono-num text-zinc-500 shrink-0">
                        {(distM / 1000).toFixed(1)} km
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
