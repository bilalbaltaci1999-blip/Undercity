import * as THREE from 'three';
import { RoadNetwork } from '../world/roadNetwork';
import { groundHeightAt } from '../world/terrain';
import { WATER_LEVEL } from '../world/worldConfig';

interface TrafficCar {
  group: THREE.Group;
  a: number;
  b: number;
  t: number; // 0..1 along segment
  dir: 1 | -1;
  speed: number;
  baseSpeed: number;
  x: number;
  z: number;
  heading: number;
  headMat: THREE.MeshBasicMaterial;
}

interface Pedestrian {
  group: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  a: number;
  b: number;
  t: number;
  side: 1 | -1;
  speed: number;
  anim: number;
}

const CAR_COLORS = [0x2f3742, 0x7c2525, 0x4b5563, 0xc7ccd4, 0x20324a, 0x5c4f41, 0x3b4d3e];

export class LivingCitySystem {
  public readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private npcs: Pedestrian[] = [];
  private trafficLightTimer = 0;
  public trafficPhase = 0; // 0=NS green, 1=NS yellow, 2=EW green, 3=EW yellow

  private readonly carBodyGeo = new THREE.BoxGeometry(1.9, 0.65, 4.35);
  private readonly carCabGeo = new THREE.BoxGeometry(1.62, 0.52, 2.15);
  private readonly npcTorsoGeo = new THREE.BoxGeometry(0.4, 0.58, 0.24);
  private readonly npcHeadGeo = new THREE.BoxGeometry(0.22, 0.24, 0.22);
  private readonly npcLegGeo = new THREE.BoxGeometry(0.14, 0.68, 0.14);

  constructor(private readonly roads: RoadNetwork, scene: THREE.Scene) {
    this.carBodyGeo.translate(0, 0.6, 0);
    this.carCabGeo.translate(0, 1.15, -0.2);
    this.npcLegGeo.translate(0, -0.34, 0);
    scene.add(this.group);
  }

  public setCounts(targetCars: number, targetNpcs: number, focusX: number, focusZ: number): void {
    // Adjust traffic cars pool cleanly
    while (this.cars.length > targetCars) {
      const c = this.cars.pop()!;
      this.group.remove(c.group);
    }
    while (this.cars.length < targetCars) {
      this.spawnCar(focusX, focusZ);
    }

    // Adjust sidewalk pedestrians pool cleanly
    while (this.npcs.length > targetNpcs) {
      const p = this.npcs.pop()!;
      this.group.remove(p.group);
    }
    while (this.npcs.length < targetNpcs) {
      this.spawnNpc(focusX, focusZ);
    }
  }

  private pickNearbyNode(fx: number, fz: number, maxDist: number): number {
    const candidates: number[] = [];
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      if (n.neighbors.length === 0) continue;
      const d = Math.hypot(n.x - fx, n.z - fz);
      if (d < maxDist && d > 45) candidates.push(i);
    }
    if (candidates.length === 0) return this.roads.findNearestNode(fx, fz).id;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  private spawnCar(fx: number, fz: number): void {
    const g = new THREE.Group();
    const color = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
    const body = new THREE.Mesh(
      this.carBodyGeo,
      new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.65 })
    );
    const cab = new THREE.Mesh(
      this.carCabGeo,
      new THREE.MeshStandardMaterial({ color: 0x161c24, roughness: 0.14, metalness: 0.85 })
    );
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c4 });
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.08), headMat);
    hl.position.set(0, 0.65, 2.18);
    const tl = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.1, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xb91c1c })
    );
    tl.position.set(0, 0.68, -2.18);
    g.add(body, cab, hl, tl);
    this.group.add(g);

    const a = this.pickNearbyNode(fx, fz, 520);
    const nodeA = this.roads.nodes[a];
    const b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;
    const baseSpeed = 9 + Math.random() * 11;

    this.cars.push({
      group: g,
      a,
      b,
      t: Math.random(),
      dir: 1,
      speed: baseSpeed,
      baseSpeed,
      x: nodeA.x,
      z: nodeA.z,
      heading: 0,
      headMat,
    });
  }

  private spawnNpc(fx: number, fz: number): void {
    const g = new THREE.Group();
    const palette = [0x3b4252, 0x7a2e2e, 0x4c566a, 0x5c6454, 0x8f8578];
    const shirt = palette[Math.floor(Math.random() * palette.length)];
    const torso = new THREE.Mesh(
      this.npcTorsoGeo,
      new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.85 })
    );
    torso.position.y = 0.98;
    const head = new THREE.Mesh(
      this.npcHeadGeo,
      new THREE.MeshStandardMaterial({ color: 0xd1a384, roughness: 0.8 })
    );
    head.position.y = 1.4;
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1e2128, roughness: 0.9 });
    const legL = new THREE.Mesh(this.npcLegGeo, legMat);
    legL.position.set(-0.1, 0.68, 0);
    const legR = new THREE.Mesh(this.npcLegGeo, legMat);
    legR.position.set(0.1, 0.68, 0);
    g.add(torso, head, legL, legR);
    this.group.add(g);

    const a = this.pickNearbyNode(fx, fz, 260);
    const nodeA = this.roads.nodes[a];
    const b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;
    this.npcs.push({
      group: g,
      legL,
      legR,
      a,
      b,
      t: Math.random(),
      side: Math.random() > 0.5 ? 1 : -1,
      speed: 1.2 + Math.random() * 0.7,
      anim: Math.random() * 10,
    });
  }

  private frameTick = 0;

  public update(dt: number, focusX: number, focusZ: number, nightFactor: number): number {
    this.frameTick++;
    // Traffic light cycle (~9s green, ~2s yellow per axis)
    this.trafficLightTimer += dt;
    const cycle = this.trafficLightTimer % 22;
    this.trafficPhase = cycle < 9 ? 0 : cycle < 11 ? 1 : cycle < 20 ? 2 : 3;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const na = this.roads.nodes[c.a];
      const nb = this.roads.nodes[c.b];
      if (!na || !nb) continue;

      const distToFocus = Math.hypot(c.x - focusX, c.z - focusZ);

      // Recycle cars that drift too far from player
      if (distToFocus > 780) {
        c.a = this.pickNearbyNode(focusX, focusZ, 520);
        const newA = this.roads.nodes[c.a];
        c.b = newA.neighbors[Math.floor(Math.random() * newA.neighbors.length)] ?? c.a;
        c.t = Math.random() * 0.5;
        continue;
      }

      // Distance-scaled optimization: distant traffic cars skip heavy headway checks & alternate frames
      const isFar = distToFocus > 290;
      const stepDt = isFar ? dt * 2 : dt;
      if (isFar && (i + this.frameTick) % 2 !== 0) {
        continue;
      }

      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const segLen = Math.hypot(dx, dz) || 1;

      // Check red traffic light approaching node b
      let targetSpeed = c.baseSpeed;
      const isNS = Math.abs(dz) > Math.abs(dx);
      if (nb.hasTrafficLight && c.t > 0.8 && c.t < 0.94) {
        const stopNS = isNS && (this.trafficPhase === 2 || this.trafficPhase === 3);
        const stopEW = !isNS && (this.trafficPhase === 0 || this.trafficPhase === 1);
        if (stopNS || stopEW) targetSpeed = 0;
      }

      // Full headway spacing check only for nearby cars
      if (!isFar) {
        const fx = dx / segLen;
        const fz = dz / segLen;
        for (let j = 0; j < this.cars.length; j++) {
          if (i === j) continue;
          const o = this.cars[j];
          const odx = o.x - c.x;
          const odz = o.z - c.z;
          const dist = Math.hypot(odx, odz);
          if (dist < 13 && (odx * fx + odz * fz) / (dist || 1) > 0.72) {
            targetSpeed = Math.min(targetSpeed, o.speed * 0.6);
          }
        }
      }

      c.speed += (targetSpeed - c.speed) * Math.min(1, stepDt * 4.5);
      c.t += (c.speed * stepDt) / segLen;

      if (c.t >= 1) {
        const prev = c.a;
        c.a = c.b;
        const cur = this.roads.nodes[c.a];
        const options = cur.neighbors.filter((n) => n !== prev);
        c.b = options.length > 0 ? options[Math.floor(Math.random() * options.length)] : prev;
        c.t = 0;
      }

      // Right-hand lane offset
      const fx = dx / segLen;
      const fz = dz / segLen;
      const perpX = -fz * 3.1;
      const perpZ = fx * 3.1;
      c.x = na.x + dx * c.t + perpX;
      c.z = na.z + dz * c.t + perpZ;
      const y = Math.max(WATER_LEVEL + 0.5, groundHeightAt(c.x, c.z)) + 0.24;
      c.heading = Math.atan2(dx, dz);

      c.group.position.set(c.x, y, c.z);
      c.group.rotation.y = c.heading;
      c.headMat.color.setHex(nightFactor > 0.3 ? 0xfff6d1 : 0xbfc7d2);
    }

    // Update sidewalk pedestrian NPCs (throttled when far)
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      const na = this.roads.nodes[p.a];
      const nb = this.roads.nodes[p.b];
      if (!na || !nb) continue;

      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const segLen = Math.hypot(dx, dz) || 1;
      const px = na.x + dx * p.t;
      const pz = na.z + dz * p.t;
      const dist = Math.hypot(px - focusX, pz - focusZ);

      if (dist > 360) {
        p.a = this.pickNearbyNode(focusX, focusZ, 240);
        const newA = this.roads.nodes[p.a];
        p.b = newA.neighbors[Math.floor(Math.random() * newA.neighbors.length)] ?? p.a;
        p.t = Math.random();
        continue;
      }
      if (dist > 140 && (i + this.frameTick) % 2 !== 0) {
        continue;
      }

      p.t += (p.speed * (dist > 140 ? dt * 2 : dt)) / segLen;
      if (p.t >= 1) {
        const prev = p.a;
        p.a = p.b;
        const cur = this.roads.nodes[p.a];
        const options = cur.neighbors.filter((n) => n !== prev);
        p.b = options.length > 0 ? options[Math.floor(Math.random() * options.length)] : prev;
        p.t = 0;
      }

      const fx = dx / segLen;
      const fz = dz / segLen;
      const sidewalkOff = 8.4 * p.side;
      const wx = na.x + dx * p.t - fz * sidewalkOff;
      const wz = na.z + dz * p.t + fx * sidewalkOff;
      const wy = Math.max(WATER_LEVEL + 0.5, groundHeightAt(wx, wz)) + 0.2;

      p.anim += dt * 7.5;
      p.legL.rotation.x = Math.sin(p.anim) * 0.5;
      p.legR.rotation.x = -Math.sin(p.anim) * 0.5;
      p.group.position.set(wx, wy, wz);
      p.group.rotation.y = Math.atan2(dx, dz);
    }

    return this.trafficPhase;
  }

  /**
   * Physical collision check against live AI traffic cars.
   * Returns push vector { dx, dz, hit } when overlapping.
   */
  public checkVehicleCollision(vx: number, vz: number, radius: number): { hit: boolean; pushX: number; pushZ: number } {
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const dx = vx - c.x;
      const dz = vz - c.z;
      const minDist = radius + 1.95;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        c.speed = 0; // momentarily brake struck traffic vehicle
        return {
          hit: true,
          pushX: (dx / dist) * push,
          pushZ: (dz / dist) * push,
        };
      }
    }
    return { hit: false, pushX: 0, pushZ: 0 };
  }

  public getCounts(): { traffic: number; npcs: number } {
    return { traffic: this.cars.length, npcs: this.npcs.length };
  }

  public dispose(): void {
    this.carBodyGeo.dispose();
    this.carCabGeo.dispose();
    this.npcTorsoGeo.dispose();
    this.npcHeadGeo.dispose();
    this.npcLegGeo.dispose();
  }
}
