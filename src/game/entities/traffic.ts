import * as THREE from 'three';
import { RoadNetwork } from '../world/roadNetwork';
import { roadDeckYAt } from '../world/terrain';

type TrafficKind = 'sedan' | 'taxi' | 'suv' | 'van' | 'bus' | 'police';

interface TrafficCar {
  group: THREE.Group;
  kind: TrafficKind;
  colRadius: number;
  a: number;
  b: number;
  t: number; // 0..1 along segment
  speed: number;
  baseSpeed: number;
  x: number;
  z: number;
  heading: number;
  policePhase: number;
}

interface Pedestrian {
  group: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  a: number;
  b: number;
  t: number;
  side: 1 | -1;
  speed: number;
  anim: number;
  x: number;
  z: number;
  state: 'walk' | 'pause' | 'react';
  stateTimer: number;
  name: string;
}

const NPC_NAMES = ['Deniz', 'Emre', 'Can', 'Ece', 'Burak', 'Elif', 'Kaan', 'Zeynep', 'Murat', 'Buse'];

const SEDAN_COLORS = [0x252b35, 0x7c2525, 0x4b5563, 0xd8dce2, 0x1e334a, 0x5c4f41, 0x3b4d3e, 0x62666d];
const SUV_COLORS = [0x171a20, 0x2f3b4a, 0x8b8f94, 0x5e2828, 0x384438, 0xd4d4d0];
const VAN_COLORS = [0xf2f2ee, 0x252b35, 0x475569];
const NPC_SHIRTS = [0x252b35, 0x7a2e2e, 0x3b4f6b, 0x4b5c49, 0x8f8578, 0x6e262e, 0xd4d4cf, 0x1e2430];
const NPC_PANTS = [0x171a20, 0x202736, 0x353942, 0x4c463d];
const NPC_SKINS = [0xe2b89b, 0xd1a384, 0xb88663, 0x8c6144, 0xedd0bc];
const NPC_HAIR = [0x181617, 0x3b281e, 0x5c4028, 0x8a6d4b, 0x70757a];

function makeSignTex(bg: string, fg: string, text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 48);
  ctx.fillStyle = fg;
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LivingCitySystem {
  public readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private npcs: Pedestrian[] = [];
  private trafficLightTimer = 0;
  public trafficPhase = 0; // 0=NS green, 1=NS yellow, 2=EW green, 3=EW yellow
  private frameTick = 0;
  private sirenClock = 0;

  // Shared geometries for zero-allocation spawns & light GPU footprint
  private readonly wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 12);
  private readonly wheelRimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 8);
  private readonly busWheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.32, 12);
  private readonly bumperGeo = new THREE.BoxGeometry(1.94, 0.16, 0.16);

  private readonly sedanBodyGeo = new THREE.BoxGeometry(1.9, 0.56, 4.4);
  private readonly sedanCabGeo = new THREE.BoxGeometry(1.62, 0.48, 2.15);
  private readonly sedanRoofGeo = new THREE.BoxGeometry(1.52, 0.08, 1.5);

  private readonly suvBodyGeo = new THREE.BoxGeometry(2.04, 0.72, 4.75);
  private readonly suvCabGeo = new THREE.BoxGeometry(1.82, 0.62, 2.9);
  private readonly suvRoofGeo = new THREE.BoxGeometry(1.74, 0.08, 2.55);

  private readonly vanCabGeo = new THREE.BoxGeometry(2.02, 1.15, 1.45);
  private readonly vanCargoGeo = new THREE.BoxGeometry(2.12, 1.68, 3.65);

  private readonly busBodyGeo = new THREE.BoxGeometry(2.45, 2.5, 9.6);
  private readonly busWindowBandGeo = new THREE.BoxGeometry(2.49, 0.92, 8.7);
  private readonly busStripeGeo = new THREE.BoxGeometry(2.48, 0.24, 9.62);

  private readonly npcTorsoGeo = new THREE.CylinderGeometry(0.185, 0.155, 0.54, 10);
  private readonly npcShoulderGeo = new THREE.CapsuleGeometry(0.105, 0.22, 4, 8);
  private readonly npcNeckGeo = new THREE.CylinderGeometry(0.052, 0.06, 0.1, 7);
  private readonly npcHeadGeo = new THREE.SphereGeometry(0.125, 12, 10);
  private readonly npcHairGeo = new THREE.SphereGeometry(0.132, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.6);
  private readonly npcLegGeo = new THREE.CylinderGeometry(0.072, 0.056, 0.74, 8);
  private readonly npcShoeGeo = new THREE.BoxGeometry(0.1, 0.07, 0.2);
  private readonly npcArmGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.52, 8);
  private readonly npcHandGeo = new THREE.SphereGeometry(0.042, 6, 6);
  private readonly npcPackGeo = new THREE.BoxGeometry(0.24, 0.32, 0.12);

  // Shared small geometries (avoids allocating dozens of BoxGeometries per spawned car)
  private readonly busDestGeo = new THREE.BoxGeometry(1.7, 0.34, 0.08);
  private readonly busHlGeo = new THREE.BoxGeometry(1.9, 0.16, 0.08);
  private readonly busTlGeo = new THREE.BoxGeometry(1.9, 0.18, 0.08);
  private readonly vanWindGeo = new THREE.BoxGeometry(1.88, 0.56, 0.08);
  private readonly vanHlGeo = new THREE.BoxGeometry(1.66, 0.14, 0.08);
  private readonly vanTlGeo = new THREE.BoxGeometry(1.78, 0.16, 0.08);
  private readonly suvHlGeo = new THREE.BoxGeometry(1.64, 0.14, 0.08);
  private readonly suvTlGeo = new THREE.BoxGeometry(1.68, 0.13, 0.08);
  private readonly sedanHlGeo = new THREE.BoxGeometry(1.48, 0.12, 0.08);
  private readonly sedanTlGeo = new THREE.BoxGeometry(1.52, 0.11, 0.08);
  private readonly taxiSignGeo = new THREE.BoxGeometry(0.68, 0.2, 0.22);
  private readonly taxiStripeGeo = new THREE.BoxGeometry(1.94, 0.1, 4.3);
  private readonly policeDoorGeo = new THREE.BoxGeometry(1.93, 0.54, 1.9);
  private readonly policeBarBaseGeo = new THREE.BoxGeometry(1.1, 0.06, 0.28);
  private readonly policeLightGeo = new THREE.BoxGeometry(0.46, 0.11, 0.24);

  // Shared materials + color material cache
  private readonly matCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d1 });
  private lastHeadNight = true;
  private readonly glassMat = new THREE.MeshStandardMaterial({ color: 0x101822, roughness: 0.12, metalness: 0.88 });
  private readonly trimMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.65, metalness: 0.35 });
  private readonly tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.05 });
  private readonly rimMat = new THREE.MeshStandardMaterial({ color: 0xaeb5be, roughness: 0.28, metalness: 0.85 });
  private readonly tailMat = new THREE.MeshBasicMaterial({ color: 0xd9262e });
  private readonly policeRedMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  private readonly policeBlueMat = new THREE.MeshBasicMaterial({ color: 0x1e6fff });
  private readonly taxiSignTex: THREE.CanvasTexture;
  private readonly taxiSignMat: THREE.MeshBasicMaterial;
  private readonly busSignTex: THREE.CanvasTexture;
  private readonly busSignMat: THREE.MeshBasicMaterial;

  private getCachedMat(color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
    const key = `${color}_${roughness}_${metalness}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.matCache.set(key, m);
    }
    return m;
  }

  constructor(private readonly roads: RoadNetwork, scene: THREE.Scene) {
    this.wheelGeo.rotateZ(Math.PI * 0.5);
    this.wheelRimGeo.rotateZ(Math.PI * 0.5);
    this.busWheelGeo.rotateZ(Math.PI * 0.5);
    this.npcShoulderGeo.rotateZ(Math.PI * 0.5);
    this.npcLegGeo.translate(0, -0.37, 0);
    this.npcArmGeo.translate(0, -0.24, 0);

    this.taxiSignTex = makeSignTex('#fbbf24', '#171a20', 'TAKSİ');
    this.taxiSignMat = new THREE.MeshBasicMaterial({ map: this.taxiSignTex });
    this.busSignTex = makeSignTex('#171a20', '#fbbf24', '01 MERKEZ');
    this.busSignMat = new THREE.MeshBasicMaterial({ map: this.busSignTex });

    scene.add(this.group);
  }

  public setCounts(targetCars: number, targetNpcs: number, focusX: number, focusZ: number): void {
    while (this.cars.length > targetCars) {
      const c = this.cars.pop()!;
      this.group.remove(c.group);
    }
    while (this.cars.length < targetCars) {
      this.spawnCar(focusX, focusZ);
    }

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

  private pickTrafficKind(): TrafficKind {
    const r = Math.random();
    if (r < 0.34) return 'sedan';
    if (r < 0.52) return 'taxi';
    if (r < 0.7) return 'suv';
    if (r < 0.82) return 'van';
    if (r < 0.91) return 'police';
    return 'bus';
  }

  private addFourWheels(g: THREE.Group, xOff: number, zOff: number, yOff: number, isBus = false): void {
    const wGeo = isBus ? this.busWheelGeo : this.wheelGeo;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const w = new THREE.Mesh(wGeo, this.tireMat);
        w.position.set(sx * xOff, yOff, sz * zOff);
        if (!isBus) {
          const rim = new THREE.Mesh(this.wheelRimGeo, this.rimMat);
          w.add(rim);
        }
        g.add(w);
      }
    }
  }

  private spawnCar(fx: number, fz: number): void {
    const g = new THREE.Group();
    const kind = this.pickTrafficKind();
    let colRadius = 2.0;
    let baseSpeed = 9.5 + Math.random() * 10;

    if (kind === 'bus') {
      colRadius = 3.4;
      baseSpeed = 7.5 + Math.random() * 4.5;
      const isCrimson = Math.random() > 0.45;
      const body = new THREE.Mesh(this.busBodyGeo, this.getCachedMat(0xf2f2ee, 0.42, 0.2));
      body.position.y = 1.68;
      body.castShadow = true;
      const band = new THREE.Mesh(this.busWindowBandGeo, this.glassMat);
      band.position.y = 2.08;
      const stripe = new THREE.Mesh(
        this.busStripeGeo,
        this.getCachedMat(isCrimson ? 0xe53945 : 0x1d4e89, 0.45, 0)
      );
      stripe.position.y = 1.05;
      const dest = new THREE.Mesh(this.busDestGeo, this.busSignMat);
      dest.position.set(0, 2.74, 4.82);
      const hl = new THREE.Mesh(this.busHlGeo, this.headMat);
      hl.position.set(0, 0.85, 4.82);
      const tl = new THREE.Mesh(this.busTlGeo, this.tailMat);
      tl.position.set(0, 0.88, -4.82);
      this.addFourWheels(g, 1.18, 2.95, 0.46, true);
      g.add(body, band, stripe, dest, hl, tl);
    } else if (kind === 'van') {
      colRadius = 2.3;
      baseSpeed = 8.5 + Math.random() * 7;
      const color = VAN_COLORS[Math.floor(Math.random() * VAN_COLORS.length)];
      const paint = this.getCachedMat(color, 0.38, 0.35);
      const cargo = new THREE.Mesh(this.vanCargoGeo, paint);
      cargo.position.set(0, 1.38, -0.78);
      cargo.castShadow = true;
      const cab = new THREE.Mesh(this.vanCabGeo, paint);
      cab.position.set(0, 1.1, 1.66);
      cab.castShadow = true;
      const wind = new THREE.Mesh(this.vanWindGeo, this.glassMat);
      wind.position.set(0, 1.4, 2.38);
      const hl = new THREE.Mesh(this.vanHlGeo, this.headMat);
      hl.position.set(0, 0.72, 2.4);
      const tl = new THREE.Mesh(this.vanTlGeo, this.tailMat);
      tl.position.set(0, 0.78, -2.62);
      this.addFourWheels(g, 0.96, 1.56, 0.35);
      g.add(cargo, cab, wind, hl, tl);
    } else if (kind === 'suv') {
      colRadius = 2.15;
      baseSpeed = 9.5 + Math.random() * 9.5;
      const color = SUV_COLORS[Math.floor(Math.random() * SUV_COLORS.length)];
      const paint = this.getCachedMat(color, 0.3, 0.62);
      const body = new THREE.Mesh(this.suvBodyGeo, paint);
      body.position.y = 0.7;
      body.castShadow = true;
      const cab = new THREE.Mesh(this.suvCabGeo, this.glassMat);
      cab.position.set(0, 1.3, -0.35);
      const roof = new THREE.Mesh(this.suvRoofGeo, paint);
      roof.position.set(0, 1.64, -0.35);
      const bumperF = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperF.position.set(0, 0.42, 2.36);
      const bumperR = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperR.position.set(0, 0.42, -2.36);
      const hl = new THREE.Mesh(this.suvHlGeo, this.headMat);
      hl.position.set(0, 0.76, 2.39);
      const tl = new THREE.Mesh(this.suvTlGeo, this.tailMat);
      tl.position.set(0, 0.82, -2.39);
      this.addFourWheels(g, 0.96, 1.48, 0.35);
      g.add(body, cab, roof, bumperF, bumperR, hl, tl);
    } else if (kind === 'taxi') {
      const paint = this.getCachedMat(0xe5a000, 0.28, 0.45);
      const body = new THREE.Mesh(this.sedanBodyGeo, paint);
      body.position.y = 0.6;
      body.castShadow = true;
      const cab = new THREE.Mesh(this.sedanCabGeo, this.glassMat);
      cab.position.set(0, 1.1, -0.2);
      const roof = new THREE.Mesh(this.sedanRoofGeo, paint);
      roof.position.set(0, 1.36, -0.2);
      const sign = new THREE.Mesh(this.taxiSignGeo, this.taxiSignMat);
      sign.position.set(0, 1.5, -0.15);
      const stripe = new THREE.Mesh(this.taxiStripeGeo, this.trimMat);
      stripe.position.y = 0.62;
      const hl = new THREE.Mesh(this.sedanHlGeo, this.headMat);
      hl.position.set(0, 0.65, 2.21);
      const tl = new THREE.Mesh(this.sedanTlGeo, this.tailMat);
      tl.position.set(0, 0.68, -2.21);
      this.addFourWheels(g, 0.92, 1.38, 0.35);
      g.add(body, cab, roof, sign, stripe, hl, tl);
    } else if (kind === 'police') {
      baseSpeed = 12 + Math.random() * 10;
      const darkPaint = this.getCachedMat(0x171a20, 0.26, 0.68);
      const whitePaint = this.getCachedMat(0xf2f2ee, 0.3, 0.4);
      const body = new THREE.Mesh(this.sedanBodyGeo, darkPaint);
      body.position.y = 0.6;
      body.castShadow = true;
      const doorBand = new THREE.Mesh(this.policeDoorGeo, whitePaint);
      doorBand.position.set(0, 0.61, -0.15);
      const cab = new THREE.Mesh(this.sedanCabGeo, this.glassMat);
      cab.position.set(0, 1.1, -0.2);
      const roof = new THREE.Mesh(this.sedanRoofGeo, whitePaint);
      roof.position.set(0, 1.36, -0.2);
      // Flashing red / blue roof lightbar
      const barBase = new THREE.Mesh(this.policeBarBaseGeo, this.trimMat);
      barBase.position.set(0, 1.43, -0.15);
      const lightR = new THREE.Mesh(this.policeLightGeo, this.policeRedMat);
      lightR.position.set(-0.28, 1.48, -0.15);
      const lightB = new THREE.Mesh(this.policeLightGeo, this.policeBlueMat);
      lightB.position.set(0.28, 1.48, -0.15);
      const hl = new THREE.Mesh(this.sedanHlGeo, this.headMat);
      hl.position.set(0, 0.65, 2.21);
      const tl = new THREE.Mesh(this.sedanTlGeo, this.tailMat);
      tl.position.set(0, 0.68, -2.21);
      this.addFourWheels(g, 0.92, 1.38, 0.35);
      g.add(body, doorBand, cab, roof, barBase, lightR, lightB, hl, tl);
    } else {
      // Modern Sedan
      const color = SEDAN_COLORS[Math.floor(Math.random() * SEDAN_COLORS.length)];
      const paint = this.getCachedMat(color, 0.28, 0.68);
      const body = new THREE.Mesh(this.sedanBodyGeo, paint);
      body.position.y = 0.6;
      body.castShadow = true;
      const cab = new THREE.Mesh(this.sedanCabGeo, this.glassMat);
      cab.position.set(0, 1.1, -0.2);
      const roof = new THREE.Mesh(this.sedanRoofGeo, paint);
      roof.position.set(0, 1.36, -0.2);
      const bumperF = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperF.position.set(0, 0.38, 2.18);
      const bumperR = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperR.position.set(0, 0.38, -2.18);
      const hl = new THREE.Mesh(this.sedanHlGeo, this.headMat);
      hl.position.set(0, 0.65, 2.21);
      const tl = new THREE.Mesh(this.sedanTlGeo, this.tailMat);
      tl.position.set(0, 0.68, -2.21);
      this.addFourWheels(g, 0.92, 1.38, 0.35);
      g.add(body, cab, roof, bumperF, bumperR, hl, tl);
    }

    this.group.add(g);

    const a = this.pickNearbyNode(fx, fz, 520);
    const nodeA = this.roads.nodes[a];
    const b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;

    this.cars.push({
      group: g,
      kind,
      colRadius,
      a,
      b,
      t: Math.random(),
      speed: baseSpeed,
      baseSpeed,
      x: nodeA.x,
      z: nodeA.z,
      heading: 0,
      policePhase: Math.random() * 10,
    });
  }

  private spawnNpc(fx: number, fz: number): void {
    const g = new THREE.Group();
    const shirtHex = NPC_SHIRTS[Math.floor(Math.random() * NPC_SHIRTS.length)];
    const pantHex = NPC_PANTS[Math.floor(Math.random() * NPC_PANTS.length)];
    const skinHex = NPC_SKINS[Math.floor(Math.random() * NPC_SKINS.length)];
    const hairHex = NPC_HAIR[Math.floor(Math.random() * NPC_HAIR.length)];

    const shirtMat = this.getCachedMat(shirtHex, 0.85, 0);
    const legMat = this.getCachedMat(pantHex, 0.9, 0);
    const skinMat = this.getCachedMat(skinHex, 0.72, 0);
    const hairMat = this.getCachedMat(hairHex, 0.82, 0);

    const torso = new THREE.Mesh(this.npcTorsoGeo, shirtMat);
    torso.scale.set(1.06, 1, 0.72);
    torso.position.y = 1.04;
    torso.castShadow = true;

    const shoulders = new THREE.Mesh(this.npcShoulderGeo, shirtMat);
    shoulders.position.set(0, 1.26, 0);
    shoulders.scale.set(1, 0.72, 0.78);
    shoulders.castShadow = true;

    const neck = new THREE.Mesh(this.npcNeckGeo, skinMat);
    neck.position.y = 1.35;

    const head = new THREE.Mesh(this.npcHeadGeo, skinMat);
    head.position.y = 1.49;
    head.castShadow = true;
    const hair = new THREE.Mesh(this.npcHairGeo, hairMat);
    hair.position.set(0, 1.51, -0.01);

    const shoeMat = this.getCachedMat(0x1b1f26, 0.78, 0);
    const legL = new THREE.Mesh(this.npcLegGeo, legMat);
    legL.position.set(-0.095, 0.78, 0);
    const shoeL = new THREE.Mesh(this.npcShoeGeo, shoeMat);
    shoeL.position.set(0, -0.74, 0.04);
    legL.add(shoeL);

    const legR = new THREE.Mesh(this.npcLegGeo, legMat);
    legR.position.set(0.095, 0.78, 0);
    const shoeR = new THREE.Mesh(this.npcShoeGeo, shoeMat);
    shoeR.position.set(0, -0.74, 0.04);
    legR.add(shoeR);

    const armL = new THREE.Mesh(this.npcArmGeo, shirtMat);
    armL.position.set(-0.23, 1.27, 0);
    const handL = new THREE.Mesh(this.npcHandGeo, skinMat);
    handL.position.set(0, -0.51, 0);
    armL.add(handL);

    const armR = new THREE.Mesh(this.npcArmGeo, shirtMat);
    armR.position.set(0.23, 1.27, 0);
    const handR = new THREE.Mesh(this.npcHandGeo, skinMat);
    handR.position.set(0, -0.51, 0);
    armR.add(handR);

    g.add(torso, shoulders, neck, head, hair, legL, legR, armL, armR);

    // Optional casual backpack for ~35% of pedestrians
    if (Math.random() < 0.35) {
      const pack = new THREE.Mesh(
        this.npcPackGeo,
        this.getCachedMat(Math.random() > 0.5 ? 0x1e232a : 0x5d4a3a, 0.86, 0)
      );
      pack.position.set(0, 1.08, -0.16);
      g.add(pack);
    }

    // Natural adult height matching the Meshy player character (~1.75–1.90m)
    const scale = 1.06 + Math.random() * 0.12;
    g.scale.setScalar(scale);

    this.group.add(g);

    const a = this.pickNearbyNode(fx, fz, 260);
    const nodeA = this.roads.nodes[a];
    const b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;
    this.npcs.push({
      group: g,
      legL,
      legR,
      armL,
      armR,
      a,
      b,
      t: Math.random(),
      side: Math.random() > 0.5 ? 1 : -1,
      speed: 1.15 + Math.random() * 0.78,
      anim: Math.random() * 10,
      x: nodeA.x,
      z: nodeA.z,
      state: 'walk',
      stateTimer: 4 + Math.random() * 10,
      name: NPC_NAMES[Math.floor(Math.random() * NPC_NAMES.length)],
    });
  }

  public update(dt: number, focusX: number, focusZ: number, nightFactor: number): number {
    this.frameTick++;
    this.sirenClock += dt;

    // Alternating red/blue police lightbar strobe
    const strobe = Math.floor(this.sirenClock * 6.5) % 2 === 0;
    this.policeRedMat.color.setHex(strobe ? 0xff1e2d : 0x3b0c10);
    this.policeBlueMat.color.setHex(strobe ? 0x0c2142 : 0x2280ff);

    const isNightHead = nightFactor > 0.3;
    if (isNightHead !== this.lastHeadNight) {
      this.lastHeadNight = isNightHead;
      this.headMat.color.setHex(isNightHead ? 0xfff6d1 : 0xc5ccd6);
    }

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

      const isFar = distToFocus > 290;
      const stepDt = isFar ? dt * 2 : dt;
      if (isFar && (i + this.frameTick) % 2 !== 0) {
        continue;
      }

      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const segLen = Math.hypot(dx, dz) || 1;

      let targetSpeed = c.baseSpeed;
      const isNS = Math.abs(dz) > Math.abs(dx);
      if (nb.hasTrafficLight && c.t > 0.8 && c.t < 0.94) {
        const stopNS = isNS && (this.trafficPhase === 2 || this.trafficPhase === 3);
        const stopEW = !isNS && (this.trafficPhase === 0 || this.trafficPhase === 1);
        if (stopNS || stopEW) targetSpeed = 0;
      }

      if (!isFar) {
        const fx = dx / segLen;
        const fz = dz / segLen;
        for (let j = 0; j < this.cars.length; j++) {
          if (i === j) continue;
          const o = this.cars[j];
          const odx = o.x - c.x;
          const odz = o.z - c.z;
          const dist = Math.hypot(odx, odz);
          const safeGap = c.kind === 'bus' || o.kind === 'bus' ? 17 : 13;
          if (dist < safeGap && (odx * fx + odz * fz) / (dist || 1) > 0.72) {
            targetSpeed = Math.min(targetSpeed, o.speed * 0.58);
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

      const fx = dx / segLen;
      const fz = dz / segLen;
      const laneOff = c.kind === 'bus' ? 3.4 : 3.1;
      const perpX = -fz * laneOff;
      const perpZ = fx * laneOff;
      c.x = na.x + dx * c.t + perpX;
      c.z = na.z + dz * c.t + perpZ;
      const y = roadDeckYAt(c.x, c.z) + 0.08;
      c.heading = Math.atan2(dx, dz);

      c.group.position.set(c.x, y, c.z);
      c.group.rotation.y = c.heading;
    }

    // Update varied articulated pedestrians (swinging arms & legs)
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

      const stepDt = dist > 140 ? dt * 2 : dt;

      // Lightweight NPC state machine: walk -> occasional pause -> react/yield to close player
      p.stateTimer -= stepDt;
      if (dist < 4.5 && p.state !== 'react') {
        p.state = 'react';
        p.stateTimer = 2.0;
      } else if (p.state === 'react' && dist > 6.5) {
        p.state = 'walk';
        p.stateTimer = 5 + Math.random() * 8;
      } else if (p.state === 'walk' && p.stateTimer <= 0 && Math.random() < 0.25) {
        p.state = 'pause';
        p.stateTimer = 2.0 + Math.random() * 2.5;
      } else if (p.state === 'pause' && p.stateTimer <= 0) {
        p.state = 'walk';
        p.stateTimer = 6 + Math.random() * 10;
      }

      if (p.state === 'walk') {
        p.t += (p.speed * stepDt) / segLen;
        if (p.t >= 1) {
          const prev = p.a;
          p.a = p.b;
          const cur = this.roads.nodes[p.a];
          const options = cur.neighbors.filter((n) => n !== prev);
          p.b = options.length > 0 ? options[Math.floor(Math.random() * options.length)] : prev;
          p.t = 0;
        }
      }

      const fx = dx / segLen;
      const fz = dz / segLen;
      const sidewalkOff = 8.4 * p.side;
      const wx = na.x + dx * p.t - fz * sidewalkOff;
      const wz = na.z + dz * p.t + fx * sidewalkOff;
      const wy = roadDeckYAt(wx, wz) + 0.08;
      p.x = wx;
      p.z = wz;

      if (p.state === 'walk') {
        p.anim += stepDt * (4.6 + p.speed * 1.9);
        const swing = Math.sin(p.anim) * 0.48;
        p.legL.rotation.x = swing;
        p.legR.rotation.x = -swing;
        p.armL.rotation.x = -swing * 0.72;
        p.armR.rotation.x = swing * 0.72;
        p.group.rotation.y = Math.atan2(dx, dz);
      } else {
        // Gentle idle stance facing player when reacting
        p.legL.rotation.x *= 0.85;
        p.legR.rotation.x *= 0.85;
        p.armL.rotation.x *= 0.85;
        p.armR.rotation.x *= 0.85;
        if (p.state === 'react') {
          p.group.rotation.y = Math.atan2(focusX - wx, focusZ - wz);
        }
      }
      p.group.position.set(wx, wy, wz);
    }

    return this.trafficPhase;
  }

  public getNearbyNpc(px: number, pz: number, radius = 3.8): { name: string; x: number; z: number } | null {
    let best: { name: string; x: number; z: number } | null = null;
    let bestD = radius;
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < bestD) {
        bestD = d;
        best = { name: p.name, x: p.x, z: p.z };
      }
    }
    return best;
  }

  public hasNearbyWitness(px: number, pz: number, radius = 65): boolean {
    for (let i = 0; i < this.npcs.length; i++) {
      if (Math.hypot(this.npcs[i].x - px, this.npcs[i].z - pz) < radius) return true;
    }
    for (let i = 0; i < this.cars.length; i++) {
      if (Math.hypot(this.cars[i].x - px, this.cars[i].z - pz) < radius) return true;
    }
    return false;
  }

  public checkVehicleCollision(vx: number, vz: number, radius: number): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const dx = vx - c.x;
      const dz = vz - c.z;
      const minDist = radius + c.colRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        c.speed *= 0.2;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
      }
    }
    return { hit, pushX, pushZ };
  }

  public checkPlayerCollision(px: number, pz: number, radius: number): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const dx = px - c.x;
      const dz = pz - c.z;
      const minDist = radius + c.colRadius * 0.92;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
        c.speed *= 0.85;
      }
    }
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      const dx = px - p.x;
      const dz = pz - p.z;
      const minDist = radius + 0.48;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.65;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
      }
    }
    return { hit, pushX, pushZ };
  }

  public getCounts(): { traffic: number; npcs: number } {
    return { traffic: this.cars.length, npcs: this.npcs.length };
  }

  public dispose(): void {
    this.wheelGeo.dispose();
    this.wheelRimGeo.dispose();
    this.busWheelGeo.dispose();
    this.bumperGeo.dispose();
    this.sedanBodyGeo.dispose();
    this.sedanCabGeo.dispose();
    this.sedanRoofGeo.dispose();
    this.suvBodyGeo.dispose();
    this.suvCabGeo.dispose();
    this.suvRoofGeo.dispose();
    this.vanCabGeo.dispose();
    this.vanCargoGeo.dispose();
    this.busBodyGeo.dispose();
    this.busWindowBandGeo.dispose();
    this.busStripeGeo.dispose();
    this.npcTorsoGeo.dispose();
    this.npcShoulderGeo.dispose();
    this.npcNeckGeo.dispose();
    this.npcHeadGeo.dispose();
    this.npcHairGeo.dispose();
    this.npcLegGeo.dispose();
    this.npcShoeGeo.dispose();
    this.npcArmGeo.dispose();
    this.npcHandGeo.dispose();
    this.npcPackGeo.dispose();
    this.busDestGeo.dispose();
    this.busHlGeo.dispose();
    this.busTlGeo.dispose();
    this.vanWindGeo.dispose();
    this.vanHlGeo.dispose();
    this.vanTlGeo.dispose();
    this.suvHlGeo.dispose();
    this.suvTlGeo.dispose();
    this.sedanHlGeo.dispose();
    this.sedanTlGeo.dispose();
    this.taxiSignGeo.dispose();
    this.taxiStripeGeo.dispose();
    this.policeDoorGeo.dispose();
    this.policeBarBaseGeo.dispose();
    this.policeLightGeo.dispose();
    for (const m of this.matCache.values()) m.dispose();
    this.matCache.clear();
    this.headMat.dispose();
    this.glassMat.dispose();
    this.trimMat.dispose();
    this.tireMat.dispose();
    this.rimMat.dispose();
    this.tailMat.dispose();
    this.policeRedMat.dispose();
    this.policeBlueMat.dispose();
    this.taxiSignTex.dispose();
    this.taxiSignMat.dispose();
    this.busSignTex.dispose();
    this.busSignMat.dispose();
  }
}
