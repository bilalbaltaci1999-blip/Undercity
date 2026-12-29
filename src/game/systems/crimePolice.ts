import * as THREE from 'three';
import { CrimeCategory, CrimeLogEntry } from '../types';
import { RoadNetwork } from '../world/roadNetwork';
import { roadDeckYAt } from '../world/terrain';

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
    const lastAt = this.lastCrimeByKey.get(key) ?? 0;
    const minInterval = category === 'speeding' ? 6000 : category === 'collision_traffic' ? 2800 : 3500;
    if (now - lastAt < minInterval) return { escalated: false, newLevel: this.wantedLevel };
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

  private spawnPoliceUnit(px: number, pz: number): void {
    // Pick a real road node between 120m and 290m away so police NEVER teleport on top of player
    let chosenX = px + 180;
    let chosenZ = pz + 120;
    let bestDelta = Infinity;
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d > 110 && d < 320) {
        const delta = Math.abs(d - 185) + Math.random() * 45;
        if (delta < bestDelta) {
          bestDelta = delta;
          chosenX = n.x;
          chosenZ = n.z;
        }
      }
    }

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
      y: wy,
      z: chosenZ,
      heading: Math.atan2(px - chosenX, pz - chosenZ),
      speed: 14,
      lastKnownX: px,
      lastKnownZ: pz,
      stuckTimer: 0,
      prevX: chosenX,
      prevZ: chosenZ,
    });
  }

  public update(
    dt: number,
    px: number,
    pz: number,
    inSafeZone: boolean,
    maxUnitsAllowed: number
  ): { clearedWanted: boolean; playerHitIntensity: number } {
    this.sirenClock += dt;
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
      this.wantedHeat = Math.max(0, this.wantedHeat - dt * 55);
      if (this.wantedHeat <= 1) {
        this.clearWanted();
        return { clearedWanted: true, playerHitIntensity: 0 };
      }
      this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
      return { clearedWanted: false, playerHitIntensity: 0 };
    }

    // Desired number of pursuing patrol units scaled by wanted level and device cap
    const targetUnits = Math.min(maxUnitsAllowed, this.wantedLevel <= 1 ? 1 : this.wantedLevel <= 3 ? 2 : 3);
    this.spawnCooldown -= dt;
    if (this.units.length < targetUnits && this.spawnCooldown <= 0) {
      this.spawnPoliceUnit(px, pz);
      this.spawnCooldown = 3.2;
    }

    let anyHasLos = false;
    let playerHitIntensity = 0;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const dist = Math.hypot(px - u.x, pz - u.z);
      if (dist < 145) {
        anyHasLos = true;
        u.lastKnownX = px;
        u.lastKnownZ = pz;
        this.lastKnownX = px;
        this.lastKnownZ = pz;
      }

      const goalX = anyHasLos ? px : u.lastKnownX;
      const goalZ = anyHasLos ? pz : u.lastKnownZ;
      const dx = goalX - u.x;
      const dz = goalZ - u.z;
      const dGoal = Math.hypot(dx, dz) || 1;

      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - u.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      u.heading += Math.max(-2.6 * dt, Math.min(2.6 * dt, diff * 3.4 * dt));

      const maxSpd = 18 + this.wantedLevel * 4.2;
      const targetSpd = dGoal < 8 ? 5 : maxSpd;
      u.speed += (targetSpd - u.speed) * Math.min(1, dt * 3.5);

      u.x += Math.sin(u.heading) * u.speed * dt;
      u.z += Math.cos(u.heading) * u.speed * dt;
      u.y = roadDeckYAt(u.x, u.z) + 0.06;

      // Safe stuck detection: gently snap onto nearest road segment direction without teleporting near player
      const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
      if (moved < 0.05) {
        u.stuckTimer += dt;
        if (u.stuckTimer > 2.0) {
          const safe = this.roads.findSafeRoadPoint(u.x, u.z);
          u.x = safe.x;
          u.z = safe.z;
          u.heading = safe.heading;
          u.stuckTimer = 0;
        }
      } else {
        u.stuckTimer = 0;
      }
      u.prevX = u.x;
      u.prevZ = u.z;

      // Keep units gently separated from player on bump
      if (dist < 3.6 && dist > 0.01) {
        const push = (3.6 - dist) * 0.5;
        u.x -= ((px - u.x) / dist) * push;
        u.z -= ((pz - u.z) / dist) * push;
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
      this.losTimer += dt;
      if (this.losTimer > 3.5) {
        this.wantedHeat = Math.max(0, this.wantedHeat - dt * (11 + (6 - this.wantedLevel) * 2));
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
