import * as THREE from 'three';
import { AABB2D, WorldPoint } from '../types';
import { MaterialLibrary } from '../rendering/materials';
import { INTERACTABLE_POIS, getDistrictAt } from './districts';
import { RoadNetwork } from './roadNetwork';
import { groundHeightAt, terrainColorAt } from './terrain';
import {
  WATER_LEVEL,
  WORLD_SIZE,
  chunkKey,
  isValidChunk,
  mulberry32,
  worldToChunk,
} from './worldConfig';
import { BuiltChunk, buildChunk } from './chunkBuilder';
import { CityMapAtlas } from './mapRenderer';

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
  private gpsMesh: THREE.Mesh | null = null;
  private skylineMesh: THREE.InstancedMesh | null = null;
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

  public getMapAtlas(): CityMapAtlas {
    if (!this.mapAtlas) {
      this.mapAtlas = new CityMapAtlas(this.roads);
    }
    return this.mapAtlas;
  }

  private buildMacroHorizon(): void {
    // Low-poly 16 km × 16 km macro terrain strictly below detailed chunk patches (-0.6 m offset)
    const size = WORLD_SIZE + 4000;
    const segs = 68;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = groundHeightAt(x, z) - 0.55;
      pos.setY(i, y);
      const rgb = terrainColorAt(x, z, y + 0.55);
      colors[i * 3] = rgb[0] * 0.92;
      colors[i * 3 + 1] = rgb[1] * 0.92;
      colors[i * 3 + 2] = rgb[2] * 0.92;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.mats.terrainMat);
    mesh.receiveShadow = false;
    this.root.add(mesh);
  }

  private buildOcean(): void {
    const seaGeo = new THREE.PlaneGeometry(WORLD_SIZE + 12000, WORLD_SIZE + 12000);
    seaGeo.rotateX(-Math.PI / 2);
    const sea = new THREE.Mesh(seaGeo, this.mats.waterMat);
    sea.position.set(0, WATER_LEVEL, 4200);
    this.root.add(sea);
  }

  private buildDistantSkylineLOD(): void {
    // Distant simplified towers visible beyond the detailed streaming radius for realistic scale
    const rng = mulberry32(424242);
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a313e,
      roughness: 0.65,
      metalness: 0.35,
    });

    const towers: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [];
    for (let i = 0; i < 680; i++) {
      const r = 350 + rng() * 3200;
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = getDistrictAt(x, z);
      if (d.buildingDensity < 0.32) continue;
      const y = groundHeightAt(x, z);
      if (y < WATER_LEVEL + 1.0) continue;
      const h = d.minHeight + rng() * (d.maxHeight - d.minHeight) * 0.9;
      const w = 18 + rng() * 28;
      const dep = 18 + rng() * 28;
      towers.push({ x, y, z, w, h, d: dep });
    }

    const im = new THREE.InstancedMesh(box, mat, towers.length);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      pos.set(t.x, t.y - 0.5, t.z);
      scl.set(t.w, t.h, t.d);
      m4.compose(pos, quat, scl);
      im.setMatrixAt(i, m4);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    this.skylineMesh = im;
    this.root.add(im);
  }

  private buildPoiMarkers(): void {
    const ringGeo = new THREE.RingGeometry(4.2, 5.1, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (const poi of INTERACTABLE_POIS) {
      const y = groundHeightAt(poi.x, poi.z) + 0.35;
      const ring = new THREE.Mesh(ringGeo, this.mats.poiRingMat);
      ring.position.set(poi.x, y, poi.z);
      this.poiMarkers.add(ring);
    }
    this.root.add(this.poiMarkers);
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

    // Build flat ribbon along the road graph elevated slightly above asphalt
    const verts: number[] = [];
    const halfW = 1.6;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;
      const ya = Math.max(WATER_LEVEL + 0.9, groundHeightAt(a.x, a.z)) + 0.55;
      const yb = Math.max(WATER_LEVEL + 0.9, groundHeightAt(b.x, b.z)) + 0.55;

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
    if (this.gpsMesh) this.gpsMesh.geometry.dispose();
    if (this.skylineMesh) {
      this.skylineMesh.geometry.dispose();
      (this.skylineMesh.material as THREE.Material).dispose();
    }
  }
}
