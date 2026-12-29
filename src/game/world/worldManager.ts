import * as THREE from 'three';
import { AABB2D, WorldPoint } from '../types';
import { MaterialLibrary } from '../rendering/materials';
import { INTERACTABLE_POIS, getDistrictAt } from './districts';
import { RoadNetwork } from './roadNetwork';
import { groundHeightAt, roadDeckYAt, terrainColorAt } from './terrain';
import {
  WATER_LEVEL,
  WORLD_SIZE,
  chunkKey,
  isValidChunk,
  mulberry32,
  worldToChunk,
} from './worldConfig';
import { BuiltChunk, buildChunk } from './chunkBuilder';
import { isNearCivicLandmark } from './civicProps';
import { CityMapAtlas } from './mapRenderer';
import { PROPERTIES, SHOPS } from '../systems/economy';

/**
 * Manages the seamless 12 × 12 km (576 chunk) streaming world:
 * - Continuous macro terrain horizon (15 × 15 km) so no void ever appears
 * - Ocean surface plane
 * - Distant LOD2 city skyline silhouettes for metropolitan depth
 * - Chunk streaming queue (max 1 chunk generated per frame for smooth frame pacing)
 * - Fast spatial AABB collision queries
 * - 3D GPS route ribbon rendered on the road network
 */
export class WorldManager {
  public readonly roads: RoadNetwork;
  public readonly root = new THREE.Group();
  private readonly loaded = new Map<string, BuiltChunk>();
  private readonly poiMarkers = new THREE.Group();
  private readonly shopRingMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.78 });
  private readonly propRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.82 });
  private readonly missionMarkerGroup = new THREE.Group();
  private readonly missionRingMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  private readonly missionBeamMat = new THREE.MeshBasicMaterial({ color: 0xe53945, side: THREE.DoubleSide, transparent: true, opacity: 0.24, depthWrite: false });
  private gpsMesh: THREE.Mesh | null = null;
  private skylineMesh: THREE.InstancedMesh | null = null;
  private skylineCrownMesh: THREE.InstancedMesh | null = null;
  private readonly staticGeometries: THREE.BufferGeometry[] = [];
  private mapAtlas: CityMapAtlas | null = null;
  private lastCenterKey = '';

  constructor(private readonly scene: THREE.Scene, private readonly mats: MaterialLibrary) {
    this.roads = new RoadNetwork();
    this.scene.add(this.root);
    this.buildMacroHorizon();
    this.buildOcean();
    this.buildDistantSkylineLOD();
    this.buildPoiMarkers();
  }

  public hasMapAtlas(): boolean {
    return this.mapAtlas !== null;
  }

  public getMapAtlas(): CityMapAtlas {
    if (!this.mapAtlas) {
      this.mapAtlas = new CityMapAtlas(this.roads);
    }
    return this.mapAtlas;
  }

  private buildMacroHorizon(): void {
    // Smooth 16 km × 16 km macro terrain strictly below detailed chunk patches (-0.95 m offset)
    const size = WORLD_SIZE + 4000;
    const segs = 96;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = groundHeightAt(x, z) - 0.95;
      pos.setY(i, y);
      const rgb = terrainColorAt(x, z, y + 0.95);
      // Slight atmospheric darkening on distant peaks for depth separation
      const ridgeTint = y > 28 ? 0.82 : 0.93;
      colors[i * 3] = rgb[0] * ridgeTint;
      colors[i * 3 + 1] = rgb[1] * ridgeTint;
      colors[i * 3 + 2] = rgb[2] * (ridgeTint + 0.04);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.staticGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, this.mats.terrainMat);
    mesh.receiveShadow = false;
    this.root.add(mesh);
  }

  private buildOcean(): void {
    const seaGeo = new THREE.PlaneGeometry(WORLD_SIZE + 12000, WORLD_SIZE + 12000);
    seaGeo.rotateX(-Math.PI / 2);
    this.staticGeometries.push(seaGeo);
    const sea = new THREE.Mesh(seaGeo, this.mats.waterMat);
    sea.position.set(0, WATER_LEVEL, 0);
    this.root.add(sea);
  }

  private buildDistantSkylineLOD(): void {
    // 2-tier textured metropolitan skyline LOD2 visible beyond streaming radius (day reflections + night glow)
    const rng = mulberry32(424242);
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);

    const towers: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; rot: number; tint: number }> = [];
    for (let i = 0; i < 1200; i++) {
      const r = 380 + rng() * 4850;
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = getDistrictAt(x, z);
      if (d.buildingDensity < 0.35) continue;
      const y = groundHeightAt(x, z);
      if (y < WATER_LEVEL + 1.2 || y > 48) continue;
      // Exclude roads, airport, raceway, stadium, crater lake, harbor & civic landmarks
      if (this.roads.isPointOnRoad(x, z, 28)) continue;
      if (wxInAirport(x, z)) continue;
      if (Math.hypot((x - 3750) * 0.9, z + 380) < 760) continue;
      if (Math.hypot(x + 950, z - 1250) < 175) continue;
      if (Math.hypot(x, z + 3320) < 500) continue;
      if (Math.hypot(x + 2650, z - 2660) < 190) continue;
      if (isNearCivicLandmark(x, z, 24)) continue;

      const h = d.minHeight + rng() * (d.maxHeight - d.minHeight) * 0.92;
      const w = d.zoneType === 'industrial' || d.zoneType === 'logistics' ? 28 + rng() * 24 : 18 + rng() * 24;
      const dep = 18 + rng() * 24;
      const tints = [0xc2cedc, 0x9aaec2, 0xbdb4a6, 0x8ea0b2, 0xa8b0ba, 0xd0c6b8];
      towers.push({
        x,
        y,
        z,
        w,
        h,
        d: dep,
        rot: Math.floor(rng() * 4) * (Math.PI * 0.5),
        tint: tints[Math.floor(rng() * tints.length)],
      });
    }

    const im = new THREE.InstancedMesh(box, this.mats.distantSkylineMat, towers.length);
    const crownIm = new THREE.InstancedMesh(box, this.mats.distantSkylineMat, towers.length);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    const crownCol = new THREE.Color();

    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      euler.set(0, t.rot, 0);
      quat.setFromEuler(euler);
      col.setHex(t.tint);

      pos.set(t.x, t.y - 2.0, t.z);
      scl.set(t.w, t.h * 0.8 + 2.0, t.d);
      m4.compose(pos, quat, scl);
      im.setMatrixAt(i, m4);
      im.setColorAt(i, col);

      pos.set(t.x, t.y + t.h * 0.8, t.z);
      scl.set(t.w * 0.68, Math.max(4, t.h * 0.2), t.d * 0.68);
      m4.compose(pos, quat, scl);
      crownIm.setMatrixAt(i, m4);
      crownCol.copy(col).multiplyScalar(1.06);
      crownIm.setColorAt(i, crownCol);
    }
    im.instanceMatrix.needsUpdate = true;
    crownIm.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    if (crownIm.instanceColor) crownIm.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    crownIm.computeBoundingSphere();
    this.skylineMesh = im;
    this.skylineCrownMesh = crownIm;
    this.root.add(im, crownIm);
  }

  private buildPoiMarkers(): void {
    const ringGeo = new THREE.RingGeometry(4.2, 5.1, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.staticGeometries.push(ringGeo);
    const markerY = (x: number, z: number, offset: number) =>
      Math.max(groundHeightAt(x, z), this.roads.isPointOnRoad(x, z, 2) ? roadDeckYAt(x, z) : -999) + offset;

    for (const poi of INTERACTABLE_POIS) {
      const y = markerY(poi.x, poi.z, 0.35);
      const ring = new THREE.Mesh(ringGeo, this.mats.poiRingMat);
      ring.position.set(poi.x, y, poi.z);
      this.poiMarkers.add(ring);
    }
    // Shop entrance rings (emerald)
    for (const shop of SHOPS) {
      const y = markerY(shop.x, shop.z, 0.32);
      const ring = new THREE.Mesh(ringGeo, this.shopRingMat);
      ring.position.set(shop.x, y, shop.z);
      ring.scale.setScalar(0.85);
      this.poiMarkers.add(ring);
    }
    // Ownable safe-zone property entrance rings (sky blue)
    for (const prop of PROPERTIES) {
      const y = markerY(prop.x, prop.z, 0.32);
      const ring = new THREE.Mesh(ringGeo, this.propRingMat);
      ring.position.set(prop.x, y, prop.z);
      ring.scale.setScalar(0.95);
      this.poiMarkers.add(ring);
    }
    this.root.add(this.poiMarkers);

    // Dynamic active mission beacon (moved whenever mission step changes)
    const mRingGeo = new THREE.RingGeometry(5.2, 6.4, 32);
    mRingGeo.rotateX(-Math.PI / 2);
    const mRing = new THREE.Mesh(mRingGeo, this.missionRingMat);
    mRing.position.y = 0.42;
    const mBeamGeo = new THREE.CylinderGeometry(0.65, 0.65, 52, 10, 1, true);
    this.staticGeometries.push(mRingGeo, mBeamGeo);
    const mBeam = new THREE.Mesh(mBeamGeo, this.missionBeamMat);
    mBeam.position.y = 26;
    this.missionMarkerGroup.add(mRing, mBeam);
    this.missionMarkerGroup.visible = false;
    this.root.add(this.missionMarkerGroup);
  }

  public setMissionMarker(x: number | null, z: number | null): void {
    if (x === null || z === null) {
      this.missionMarkerGroup.visible = false;
      return;
    }
    const y = Math.max(
      groundHeightAt(x, z),
      this.roads.isPointOnRoad(x, z, 2) ? roadDeckYAt(x, z) : -999
    );
    this.missionMarkerGroup.position.set(x, y, z);
    this.missionMarkerGroup.visible = true;
  }

  public updateStreaming(
    playerX: number,
    playerZ: number,
    chunkRadius: number,
    treeFactor: number,
    buildAllImmediate = false
  ): void {
    const { cx, cz } = worldToChunk(playerX, playerZ);
    const centerKey = `${cx}_${cz}_${chunkRadius}`;

    // Build list of needed chunk coordinates sorted closest first
    const needed = new Set<string>();
    const pending: Array<{ cx: number; cz: number; distSq: number }> = [];

    for (let dx = -chunkRadius; dx <= chunkRadius; dx++) {
      for (let dz = -chunkRadius; dz <= chunkRadius; dz++) {
        const ncx = cx + dx;
        const ncz = cz + dz;
        if (!isValidChunk(ncx, ncz)) continue;
        const key = chunkKey(ncx, ncz);
        needed.add(key);
        if (!this.loaded.has(key)) {
          pending.push({ cx: ncx, cz: ncz, distSq: dx * dx + dz * dz });
        }
      }
    }

    // Build immediate chunks on initial load, or 1 chunk per frame while exploring so frames stay silky
    if (pending.length > 0) {
      pending.sort((a, b) => a.distSq - b.distSq);
      const count = buildAllImmediate ? pending.length : 1;
      for (let i = 0; i < count; i++) {
        const item = pending[i];
        const built = buildChunk(item.cx, item.cz, this.roads, this.mats, treeFactor);
        this.loaded.set(built.key, built);
        this.root.add(built.group);
      }
    }

    // Unload distant chunks beyond radius + 1 buffer (hysteresis prevents thrashing)
    if (centerKey !== this.lastCenterKey) {
      this.lastCenterKey = centerKey;
      for (const [key, chunk] of this.loaded) {
        if (Math.abs(chunk.cx - cx) > chunkRadius + 1 || Math.abs(chunk.cz - cz) > chunkRadius + 1) {
          this.root.remove(chunk.group);
          chunk.dispose();
          this.loaded.delete(key);
        }
      }
    }
  }

  public getActiveChunkCount(): number {
    return this.loaded.size;
  }

  public getPendingChunkCoords(
    playerX: number,
    playerZ: number,
    chunkRadius: number
  ): Array<{ cx: number; cz: number; distSq: number }> {
    const { cx, cz } = worldToChunk(playerX, playerZ);
    const pending: Array<{ cx: number; cz: number; distSq: number }> = [];
    for (let dx = -chunkRadius; dx <= chunkRadius; dx++) {
      for (let dz = -chunkRadius; dz <= chunkRadius; dz++) {
        const ncx = cx + dx;
        const ncz = cz + dz;
        if (!isValidChunk(ncx, ncz)) continue;
        const key = chunkKey(ncx, ncz);
        if (!this.loaded.has(key)) {
          pending.push({ cx: ncx, cz: ncz, distSq: dx * dx + dz * dz });
        }
      }
    }
    pending.sort((a, b) => a.distSq - b.distSq);
    return pending;
  }

  public buildSingleChunk(ncx: number, ncz: number, treeFactor: number): void {
    const key = chunkKey(ncx, ncz);
    if (this.loaded.has(key)) return;
    const built = buildChunk(ncx, ncz, this.roads, this.mats, treeFactor);
    this.loaded.set(built.key, built);
    this.root.add(built.group);
  }

  /**
   * Resolves horizontal circle-vs-AABB collision against loaded buildings.
   * Returns adjusted { x, z, collided } so entities slide cleanly along walls.
   */
  public resolveCollisions(
    x: number,
    z: number,
    radius: number,
    entityY: number
  ): { x: number; z: number; collided: boolean } {
    const { cx, cz } = worldToChunk(x, z);
    let rx = x;
    let rz = z;
    let collided = false;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const chunk = this.loaded.get(chunkKey(cx + dx, cz + dz));
        if (!chunk) continue;
        const boxes: AABB2D[] = chunk.colliders;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (entityY > b.maxY + 0.2) continue;
          const closestX = Math.max(b.minX, Math.min(rx, b.maxX));
          const closestZ = Math.max(b.minZ, Math.min(rz, b.maxZ));
          const distX = rx - closestX;
          const distZ = rz - closestZ;
          const distSq = distX * distX + distZ * distZ;
          if (distSq < radius * radius) {
            collided = true;
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) {
              const push = radius - dist;
              rx += (distX / dist) * push;
              rz += (distZ / dist) * push;
            } else {
              // Inside box fallback: push out along nearest axis
              const dl = Math.abs(rx - b.minX);
              const dr = Math.abs(b.maxX - rx);
              const dt = Math.abs(rz - b.minZ);
              const db = Math.abs(b.maxZ - rz);
              const m = Math.min(dl, dr, dt, db);
              if (m === dl) rx = b.minX - radius;
              else if (m === dr) rx = b.maxX + radius;
              else if (m === dt) rz = b.minZ - radius;
              else rz = b.maxZ + radius;
            }
          }
        }
      }
    }

    return { x: rx, z: rz, collided };
  }

  public setGpsRoute(points: WorldPoint[]): void {
    if (this.gpsMesh) {
      this.root.remove(this.gpsMesh);
      this.gpsMesh.geometry.dispose();
      this.gpsMesh = null;
    }
    if (points.length < 2) return;

    // Subdivide long segments so GPS ribbon smoothly hugs hills, valleys, and bridges without clipping
    const dense: WorldPoint[] = [points[0]];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.min(18, Math.ceil(dist / 36)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }

    const verts: number[] = [];
    const halfW = 1.75;
    for (let i = 0; i < dense.length - 1; i++) {
      const a = dense[i];
      const b = dense[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;
      const ya = Math.max(groundHeightAt(a.x, a.z), roadDeckYAt(a.x, a.z)) + 0.44;
      const yb = Math.max(groundHeightAt(b.x, b.z), roadDeckYAt(b.x, b.z)) + 0.44;

      verts.push(
        a.x + px, ya, a.z + pz,
        a.x - px, ya, a.z - pz,
        b.x + px, yb, b.z + pz,

        a.x - px, ya, a.z - pz,
        b.x - px, yb, b.z - pz,
        b.x + px, yb, b.z + pz
      );
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    this.gpsMesh = new THREE.Mesh(geo, this.mats.gpsLineMat);
    this.gpsMesh.frustumCulled = false;
    this.gpsMesh.renderOrder = 2;
    this.root.add(this.gpsMesh);
  }

  public rebuildAllLoaded(chunkRadius: number, treeFactor: number, px: number, pz: number): void {
    for (const chunk of this.loaded.values()) {
      this.root.remove(chunk.group);
      chunk.dispose();
    }
    this.loaded.clear();
    this.lastCenterKey = '';
    this.updateStreaming(px, pz, chunkRadius, treeFactor, true);
  }

  public dispose(): void {
    for (const chunk of this.loaded.values()) {
      chunk.dispose();
    }
    this.loaded.clear();
    for (const g of this.staticGeometries) g.dispose();
    this.staticGeometries.length = 0;
    if (this.gpsMesh) this.gpsMesh.geometry.dispose();
    if (this.skylineMesh) {
      this.skylineMesh.geometry.dispose();
    }
    this.skylineCrownMesh?.geometry.dispose();
    this.shopRingMat.dispose();
    this.propRingMat.dispose();
    this.missionRingMat.dispose();
    this.missionBeamMat.dispose();
  }
}

function wxInAirport(x: number, z: number): boolean {
  return x > -4720 && x < -2480 && z > -1080 && z < 200;
}
