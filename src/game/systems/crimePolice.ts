import * as THREE from 'three';
import { CrimeCategory, CrimeLogEntry } from '../types';
import { RoadNetwork } from '../world/roadNetwork';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { WATER_LEVEL, clampToWorld } from '../world/worldConfig';

interface PoliceUnit {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  lastKnownX: number;
  lastKnownZ: number;
  stuckTimer: number;
  prevX: number;
  prevZ: number;
  avoidTimer: number;
  avoidSide: number;
  wallHits: number;
  detourX: number | null;
  detourZ: number | null;
}

/**
 * Central Crime, Wanted Level (0..5), and 3D Police Pursuit System.
 * - Deduplicates rapid crime triggers.
 * - Requires witness / proximity rules (no accidental wanted level while walking).
 * - Spawns road-following police pursuit units nearby (never teleports onto player).
 * - Searches last known position when sight is broken and clears wanted cleanly when hidden or in safe zone.
 */
export class CrimePoliceSystem {
  public readonly group = new THREE.Group();
  public wantedLevel = 0; // 0..5
  public wantedHeat = 0; // 0..100 continuous cooldown bar
  public crimeCount: number;
  public policeChasing = false;
  public readonly crimeLog: CrimeLogEntry[] = [];

  private readonly units: PoliceUnit[] = [];
  private readonly lastCrimeByKey = new Map<string, number>();
  private lastKnownX = 0;
  private lastKnownZ = 0;
  private losTimer = 0;
  private sirenClock = 0;
  private spawnCooldown = 0;

  // Shared geometries & materials for light mobile draw overhead
  private readonly bodyGeo = new THREE.BoxGeometry(1.94, 0.58, 4.45);
  private readonly doorGeo = new THREE.BoxGeometry(1.98, 0.52, 1.9);
  private readonly cabGeo = new THREE.BoxGeometry(1.66, 0.48, 2.2);
  private readonly roofGeo = new THREE.BoxGeometry(1.56, 0.08, 1.5);
  private readonly barGeo = new THREE.BoxGeometry(1.12, 0.08, 0.28);
  private readonly lampGeo = new THREE.BoxGeometry(0.48, 0.14, 0.24);
  private readonly wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 10);

  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.28, metalness: 0.65 });
  private readonly whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.32, metalness: 0.35 });
  private readonly glassMat = new THREE.MeshStandardMaterial({ color: 0x0f1824, roughness: 0.12, metalness: 0.88 });
  private readonly tireMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.88 });
  private readonly redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  private readonly blueMat = new THREE.MeshBasicMaterial({ color: 0x1e88ff });

  constructor(
    private readonly roads: RoadNetwork,
    scene: THREE.Scene,
    initialCrimeCount = 0
  ) {
    this.wheelGeo.rotateZ(Math.PI * 0.5);
    this.crimeCount = Math.max(0, initialCrimeCount);
    scene.add(this.group);
  }

  public reportCrime(
    category: CrimeCategory,
    severity: number,
    x: number,
    z: number,
    witnessed: boolean,
    inSafeZone: boolean
  ): { escalated: boolean; newLevel: number } {
    if (inSafeZone) return { escalated: false, newLevel: this.wantedLevel };
    const now = performance.now();
    // Deduplicate identical crimes within a short window
    const key = `${category}`;
    const lastAt = this.lastCrimeByKey.get(key);
    const minInterval = category === 'speeding' ? 6000 : category === 'collision_traffic' ? 2800 : 3500;
    if (lastAt !== undefined && now - lastAt < minInterval) return { escalated: false, newLevel: this.wantedLevel };
    this.lastCrimeByKey.set(key, now);

    const entry: CrimeLogEntry = {
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      category,
      severity: Math.max(1, Math.min(3, severity)),
      timestamp: Date.now(),
      x,
      z,
      witnessed,
    };
    this.crimeLog.unshift(entry);
    if (this.crimeLog.length > 50) this.crimeLog.length = 50;

    if (!witnessed && this.wantedLevel === 0) {
      return { escalated: false, newLevel: 0 };
    }

    const prevLevel = this.wantedLevel;
    this.crimeCount++;
    const heatAdd = entry.severity * 32;
    this.wantedHeat = Math.min(500, this.wantedHeat + heatAdd);
    this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
    this.lastKnownX = x;
    this.lastKnownZ = z;
    this.losTimer = 0;

    return { escalated: this.wantedLevel > prevLevel, newLevel: this.wantedLevel };
  }

  public clearWanted(): void {
    this.wantedLevel = 0;
    this.wantedHeat = 0;
    this.policeChasing = false;
    this.losTimer = 0;
    this.despawnAllUnits();
  }

  public getUnitCount(): number {
    return this.units.length;
  }

  public getUnitPositions(): Array<{ x: number; z: number }> {
    return this.units.map((u) => ({ x: u.x, z: u.z }));
  }

  private despawnAllUnits(): void {
    while (this.units.length > 0) {
      const u = this.units.pop()!;
      this.group.remove(u.group);
    }
  }

  private spawnPoliceUnit(
    px: number,
    pz: number,
    resolveWorldCollision?: (x: number, z: number, radius: number, entityY: number) => { x: number; z: number; collided: boolean }
  ): void {
    // Pick a real road node between 110m and 320m away, spaced apart from existing units & clear of walls
    let chosenX = px + 180;
    let chosenZ = pz + 120;
    let bestScore = Infinity;
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d <= 110 || d >= 320) continue;
      let tooCloseToUnit = false;
      for (let j = 0; j < this.units.length; j++) {
        if (Math.hypot(n.x - this.units[j].x, n.z - this.units[j].z) < 42) {
          tooCloseToUnit = true;
          break;
        }
      }
      if (tooCloseToUnit) continue;
      const ny = roadDeckYAt(n.x, n.z) + 0.06;
      if (resolveWorldCollision && resolveWorldCollision(n.x, n.z, 1.8, ny).collided) continue;
      const score = Math.abs(d - 185) + Math.random() * 45;
      if (score < bestScore) {
        bestScore = score;
        chosenX = n.x;
        chosenZ = n.z;
      }
    }
    chosenX = clampToWorld(chosenX, 12);
    chosenZ = clampToWorld(chosenZ, 12);

    const g = new THREE.Group();
    const body = new THREE.Mesh(this.bodyGeo, this.darkMat);
    body.position.y = 0.6;
    const door = new THREE.Mesh(this.doorGeo, this.whiteMat);
    door.position.set(0, 0.62, -0.1);
    const cab = new THREE.Mesh(this.cabGeo, this.glassMat);
    cab.position.set(0, 1.12, -0.2);
    const roof = new THREE.Mesh(this.roofGeo, this.whiteMat);
    roof.position.set(0, 1.38, -0.2);
    const bar = new THREE.Mesh(this.barGeo, this.darkMat);
    bar.position.set(0, 1.46, -0.15);
    const red = new THREE.Mesh(this.lampGeo, this.redMat);
    red.position.set(-0.29, 1.52, -0.15);
    const blue = new THREE.Mesh(this.lampGeo, this.blueMat);
    blue.position.set(0.29, 1.52, -0.15);
    for (const sx of [-0.94, 0.94]) {
      for (const sz of [-1.42, 1.42]) {
        const w = new THREE.Mesh(this.wheelGeo, this.tireMat);
        w.position.set(sx, 0.35, sz);
        g.add(w);
      }
    }
    g.add(body, door, cab, roof, bar, red, blue);

    const wy = roadDeckYAt(chosenX, chosenZ) + 0.06;
    g.position.set(chosenX, wy, chosenZ);
    this.group.add(g);

    this.units.push({
      group: g,
      x: chosenX,
      y: Number.isFinite(wy) ? wy : WATER_LEVEL + 0.3,
      z: chosenZ,
      heading: Math.atan2(px - chosenX, pz - chosenZ),
      speed: 14,
      lastKnownX: px,
      lastKnownZ: pz,
      stuckTimer: 0,
      prevX: chosenX,
      prevZ: chosenZ,
      avoidTimer: 0,
      avoidSide: this.units.length % 2 === 0 ? 1 : -1,
      wallHits: 0,
      detourX: null,
      detourZ: null,
    });
  }

  public update(
    dt: number,
    px: number,
    pz: number,
    inSafeZone: boolean,
    maxUnitsAllowed: number,
    resolveWorldCollision?: (x: number, z: number, radius: number, entityY: number) => { x: number; z: number; collided: boolean }
  ): { clearedWanted: boolean; playerHitIntensity: number } {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    this.sirenClock += safeDt;
    const strobe = Math.floor(this.sirenClock * 8.5) % 2 === 0;
    this.redMat.color.setHex(strobe ? 0xff1e2d : 0x3b0c10);
    this.blueMat.color.setHex(strobe ? 0x0c2142 : 0x2288ff);

    if (this.wantedLevel === 0) {
      if (this.units.length > 0) this.despawnAllUnits();
      this.policeChasing = false;
      return { clearedWanted: false, playerHitIntensity: 0 };
    }

    if (inSafeZone) {
      // Safe zone rapidly drops wanted level
      this.wantedHeat = Math.max(0, this.wantedHeat - safeDt * 55);
      if (this.wantedHeat <= 1) {
        this.clearWanted();
        return { clearedWanted: true, playerHitIntensity: 0 };
      }
      this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
      return { clearedWanted: false, playerHitIntensity: 0 };
    }

    // Desired number of pursuing patrol units scaled by wanted level and device cap
    const targetUnits = Math.min(maxUnitsAllowed, this.wantedLevel <= 1 ? 1 : this.wantedLevel <= 3 ? 2 : 3);
    this.spawnCooldown -= safeDt;
    if (this.units.length < targetUnits && this.spawnCooldown <= 0) {
      this.spawnPoliceUnit(px, pz, resolveWorldCollision);
      this.spawnCooldown = 3.2;
    }

    let anyHasLos = false;
    let playerHitIntensity = 0;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!Number.isFinite(u.x) || !Number.isFinite(u.z) || !Number.isFinite(u.heading) || !Number.isFinite(u.speed)) {
        const safe = this.roads.findSafeRoadPoint(px + 120, pz + 120);
        u.x = safe.x;
        u.z = safe.z;
        u.heading = safe.heading;
        u.speed = 10;
        u.avoidTimer = 0;
        u.wallHits = 0;
        u.detourX = null;
        u.detourZ = null;
      }

      const dist = Math.hypot(px - u.x, pz - u.z);
      const unitHasLos = dist < 145;
      if (unitHasLos) {
        anyHasLos = true;
        u.lastKnownX = px;
        u.lastKnownZ = pz;
        this.lastKnownX = px;
        this.lastKnownZ = pz;
      }

      // If unit is following a temporary road detour around a block, release once reached
      if (u.detourX !== null && u.detourZ !== null) {
        if (Math.hypot(u.detourX - u.x, u.detourZ - u.z) < 12 || u.avoidTimer <= 0) {
          u.detourX = null;
          u.detourZ = null;
        }
      }

      const goalX = u.detourX !== null ? u.detourX : unitHasLos ? px : u.lastKnownX;
      const goalZ = u.detourZ !== null ? u.detourZ : unitHasLos ? pz : u.lastKnownZ;
      const dx = goalX - u.x;
      const dz = goalZ - u.z;
      const dGoal = Math.hypot(dx, dz) || 1;

      // Subtle flanking offset when multiple units have LOS so they fan out instead of single-file stacking
      let targetYaw = Math.atan2(dx, dz);
      if (unitHasLos && this.units.length > 1 && dist > 18 && u.detourX === null) {
        const flank = ((i % 2 === 0 ? 1 : -1) * Math.min(0.28, 12 / dist));
        targetYaw += flank;
      }

      // Forward obstacle feeler probe before accelerating straight into a wall
      if (resolveWorldCollision && u.avoidTimer <= 0 && u.speed > 4) {
        const lookDist = Math.min(9.5, 4.5 + u.speed * 0.25);
        const fxProbe = u.x + Math.sin(u.heading) * lookDist;
        const fzProbe = u.z + Math.cos(u.heading) * lookDist;
        if (resolveWorldCollision(fxProbe, fzProbe, 1.55, u.y).collided) {
          const leftClear = !resolveWorldCollision(
            u.x + Math.sin(u.heading + 0.85) * (lookDist * 0.9),
            u.z + Math.cos(u.heading + 0.85) * (lookDist * 0.9),
            1.55,
            u.y
          ).collided;
          const rightClear = !resolveWorldCollision(
            u.x + Math.sin(u.heading - 0.85) * (lookDist * 0.9),
            u.z + Math.cos(u.heading - 0.85) * (lookDist * 0.9),
            1.55,
            u.y
          ).collided;
          u.avoidSide = leftClear && !rightClear ? 1 : rightClear && !leftClear ? -1 : u.avoidSide;
          u.avoidTimer = 0.65;
        }
      }

      if (u.avoidTimer > 0) {
        u.avoidTimer = Math.max(0, u.avoidTimer - safeDt);
        targetYaw = u.heading + u.avoidSide * 1.1;
      }

      let diff = targetYaw - u.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnCap = u.avoidTimer > 0 ? 3.4 * safeDt : 2.8 * safeDt;
      u.heading += Math.max(-turnCap, Math.min(turnCap, diff * 3.8 * safeDt));

      const maxSpd = 18 + this.wantedLevel * 4.2;
      const targetSpd = u.avoidTimer > 0 ? maxSpd * 0.58 : dGoal < 8 ? 5 : maxSpd;
      u.speed += (targetSpd - u.speed) * Math.min(1, safeDt * 3.5);

      let nextX = u.x + Math.sin(u.heading) * u.speed * safeDt;
      let nextZ = u.z + Math.cos(u.heading) * u.speed * safeDt;
      if (resolveWorldCollision) {
        const col = resolveWorldCollision(nextX, nextZ, 1.55, u.y);
        if (col.collided) {
          nextX = col.x;
          nextZ = col.z;
          u.speed *= 0.35;
          u.wallHits++;
          // Probe left/right to choose the clearer escape angle
          const leftHit = resolveWorldCollision(
            nextX + Math.sin(u.heading + 0.9) * 4.2,
            nextZ + Math.cos(u.heading + 0.9) * 4.2,
            1.55,
            u.y
          ).collided;
          const rightHit = resolveWorldCollision(
            nextX + Math.sin(u.heading - 0.9) * 4.2,
            nextZ + Math.cos(u.heading - 0.9) * 4.2,
            1.55,
            u.y
          ).collided;
          if (leftHit && !rightHit) u.avoidSide = -1;
          else if (rightHit && !leftHit) u.avoidSide = 1;
          else u.avoidSide = -u.avoidSide;
          u.heading += u.avoidSide * Math.min(0.65, 2.2 * safeDt);
          u.avoidTimer = Math.max(u.avoidTimer, 0.9);
          // After repeated wall impacts, pick a road detour point to clear the block
          if (u.wallHits >= 6) {
            const sideDist = 26;
            const probe = this.roads.findSafeRoadPoint(
              nextX + Math.sin(u.heading + u.avoidSide * 1.4) * sideDist,
              nextZ + Math.cos(u.heading + u.avoidSide * 1.4) * sideDist
            );
            u.detourX = probe.x;
            u.detourZ = probe.z;
            u.avoidTimer = 2.4;
            u.wallHits = 0;
          }
        } else if (u.wallHits > 0) {
          u.wallHits = Math.max(0, u.wallHits - 1);
        }
      }

      u.x = clampToWorld(nextX, 8);
      u.z = clampToWorld(nextZ, 8);

      // Multi-unit separation so patrol cars never stack inside each other
      for (let j = 0; j < this.units.length; j++) {
        if (i === j) continue;
        const other = this.units[j];
        const sdx = u.x - other.x;
        const sdz = u.z - other.z;
        const sd = Math.hypot(sdx, sdz);
        const minSep = 4.6;
        if (sd < minSep && sd > 0.001) {
          const push = (minSep - sd) * 0.5;
          const sepX = u.x + (sdx / sd) * push;
          const sepZ = u.z + (sdz / sd) * push;
          if (resolveWorldCollision) {
            const sc = resolveWorldCollision(sepX, sepZ, 1.55, u.y);
            u.x = sc.x;
            u.z = sc.z;
          } else {
            u.x = sepX;
            u.z = sepZ;
          }
        }
      }

      const onRoad = this.roads.isPointOnRoad(u.x, u.z, 3.2);
      const targetY = onRoad
        ? roadDeckYAt(u.x, u.z) + 0.06
        : Math.max(WATER_LEVEL + 0.25, groundHeightAt(u.x, u.z));
      u.y = Number.isFinite(targetY) ? targetY : WATER_LEVEL + 0.3;

      // Safe stuck detection: gently snap onto nearest road segment direction without teleporting near player
      const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
      if (moved < 0.05) {
        u.stuckTimer += safeDt;
        if (u.stuckTimer > 2.0) {
          const safe = this.roads.findSafeRoadPoint(u.x, u.z);
          u.x = safe.x;
          u.z = safe.z;
          u.heading = safe.heading;
          u.stuckTimer = 0;
          u.wallHits = 0;
          u.detourX = null;
          u.detourZ = null;
        }
      } else {
        u.stuckTimer = 0;
      }
      u.prevX = u.x;
      u.prevZ = u.z;

      // Keep units gently separated from player on bump (re-check walls)
      const postDist = Math.hypot(px - u.x, pz - u.z);
      if (postDist < 3.6 && postDist > 0.01) {
        const push = (3.6 - postDist) * 0.5;
        u.x -= ((px - u.x) / postDist) * push;
        u.z -= ((pz - u.z) / postDist) * push;
        if (resolveWorldCollision) {
          const colAfter = resolveWorldCollision(u.x, u.z, 1.55, u.y);
          u.x = colAfter.x;
          u.z = colAfter.z;
        }
        u.speed *= 0.45;
        playerHitIntensity = Math.max(playerHitIntensity, 0.55);
      }

      u.group.position.set(u.x, u.y, u.z);
      u.group.rotation.y = u.heading;
    }

    this.policeChasing = anyHasLos;

    // Evasion cooldown when out of police line of sight
    if (anyHasLos) {
      this.losTimer = 0;
    } else {
      this.losTimer += safeDt;
      if (this.losTimer > 3.5) {
        this.wantedHeat = Math.max(0, this.wantedHeat - safeDt * (11 + (6 - this.wantedLevel) * 2));
        if (this.wantedHeat <= 1) {
          this.clearWanted();
          return { clearedWanted: true, playerHitIntensity: 0 };
        }
        this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
      }
    }

    // Recycle overly distant police units safely onto road ring around last known spot
    for (let i = this.units.length - 1; i >= 0; i--) {
      if (Math.hypot(this.units[i].x - px, this.units[i].z - pz) > 620) {
        const removed = this.units.splice(i, 1)[0];
        this.group.remove(removed.group);
      }
    }

    return { clearedWanted: false, playerHitIntensity };
  }

  public getLastKnownPos(): { x: number; z: number } {
    return { x: this.lastKnownX, z: this.lastKnownZ };
  }

  public dispose(): void {
    this.despawnAllUnits();
    this.bodyGeo.dispose();
    this.doorGeo.dispose();
    this.cabGeo.dispose();
    this.roofGeo.dispose();
    this.barGeo.dispose();
    this.lampGeo.dispose();
    this.wheelGeo.dispose();
    this.darkMat.dispose();
    this.whiteMat.dispose();
    this.glassMat.dispose();
    this.tireMat.dispose();
    this.redMat.dispose();
    this.blueMat.dispose();
  }
}
