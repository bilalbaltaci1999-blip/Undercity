import * as THREE from 'three';
import { NpcRole, VoiceEmotion, VoiceRole } from '../types';
import { createPoliceDoorTexture, createPoliceRoofTexture } from '../rendering/policeLivery';
import { RoadNetwork } from '../world/roadNetwork';
import { roadDeckYAt } from '../world/terrain';
import { ROAD_SURFACE_OFFSET, SIDEWALK_HEIGHT_ABOVE_ROAD } from '../world/worldConfig';
import { WorldManager } from '../world/worldManager';

type TrafficKind = 'sedan' | 'taxi' | 'suv' | 'van' | 'bus' | 'police';

interface TrafficCar {
  group: THREE.Group;
  kind: TrafficKind;
  colRadius: number;
  halfLength: number;
  a: number;
  b: number;
  t: number; // 0..1 along segment
  segWidth: number;
  speed: number;
  baseSpeed: number;
  x: number;
  z: number;
  heading: number;
  policePhase: number;
}

export interface NpcInfo {
  id: string;
  name: string;
  role: NpcRole;
  voiceRole: VoiceRole;
  x: number;
  y: number;
  z: number;
  heading: number;
}

interface Pedestrian {
  id: string;
  group: THREE.Group;
  headGroup: THREE.Group;
  jawMesh: THREE.Mesh;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  a: number;
  b: number;
  t: number;
  segWidth: number;
  side: 1 | -1;
  speed: number;
  anim: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  state: 'walk' | 'pause' | 'react' | 'talk';
  stateTimer: number;
  reactCooldown: number;
  name: string;
  role: NpcRole;
  voiceRole: VoiceRole;
  talkEmotion: VoiceEmotion;
  talkLevel: number;
  avoidX: number;
  avoidZ: number;
}

const NPC_MALE_NAMES = ['Deniz', 'Emre', 'Can', 'Burak', 'Kaan', 'Murat', 'Tarık', 'Onur', 'Selim', 'Yusuf'];
const NPC_FEMALE_NAMES = ['Ece', 'Elif', 'Zeynep', 'Buse', 'Defne', 'Derya', 'Melis', 'Cansu'];
const POLICE_NAMES = ['Memur Hakan', 'Komiser Murat', 'Memur Serkan', 'Memur Leyla'];
const SHOP_NAMES = ['Kemal Usta', 'Nihal Hanım', 'Saffet Abi', 'Metin Bey'];
const MECH_NAMES = ['Tamirci Arda', 'Usta Gökhan', 'Sinan Usta'];
const INFO_NAMES = ['Gölge', 'Ferit', 'Aylin'];

const SEDAN_COLORS = [0x252b35, 0x7c2525, 0x4b5563, 0xd8dce2, 0x1e334a, 0x5c4f41, 0x3b4d3e, 0x62666d];
const SUV_COLORS = [0x171a20, 0x2f3b4a, 0x8b8f94, 0x5e2828, 0x384438, 0xd4d4d0];
const VAN_COLORS = [0xf2f2ee, 0x252b35, 0x475569];
const NPC_SHIRTS = [0x252b35, 0x7a2e2e, 0x3b4f6b, 0x4b5c49, 0x8f8578, 0x6e262e, 0xd4d4cf, 0x1e2430];
const NPC_PANTS = [0x171a20, 0x202736, 0x353942, 0x4c463d];
const NPC_SKINS = [0xe2b89b, 0xd1a384, 0xb88663, 0x8c6144, 0xedd0bc];
const NPC_HAIR = [0x181617, 0x3b281e, 0x5c4028, 0x8a6d4b, 0x70757a];

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, 1 - Math.exp(-lambda * dt));
}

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
  private npcSeq = 0;
  private trafficLightTimer = 0;
  public trafficPhase = 0; // 0=NS green, 1=NS yellow, 2=EW green, 3=EW yellow
  private frameTick = 0;
  private sirenClock = 0;
  private activeDialogueNpcId: string | null = null;
  private activeNpcSpeaking = false;
  private activeNpcEmotion: VoiceEmotion = 'neutral';
  private activeNpcLipLevel = 0;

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
  private readonly npcEyeGeo = new THREE.SphereGeometry(0.018, 6, 6);
  private readonly npcJawGeo = new THREE.BoxGeometry(0.075, 0.022, 0.03);
  private readonly npcCapGeo = new THREE.CylinderGeometry(0.135, 0.14, 0.08, 10);
  private readonly npcBrimGeo = new THREE.BoxGeometry(0.19, 0.018, 0.14);
  private readonly npcBadgeGeo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  private readonly npcApronGeo = new THREE.BoxGeometry(0.28, 0.42, 0.06);
  private readonly npcLegGeo = new THREE.CylinderGeometry(0.072, 0.056, 0.74, 8);
  private readonly npcShoeGeo = new THREE.BoxGeometry(0.1, 0.07, 0.2);
  private readonly npcArmGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.52, 8);
  private readonly npcHandGeo = new THREE.SphereGeometry(0.042, 6, 6);
  private readonly npcPackGeo = new THREE.BoxGeometry(0.24, 0.32, 0.12);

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
  private readonly policeDoorPanelGeo = new THREE.PlaneGeometry(1.92, 0.52);
  private readonly policeRoofBadgeGeo = new THREE.PlaneGeometry(1.42, 1.36);
  private readonly policePushBarCrossGeo = new THREE.BoxGeometry(1.22, 0.08, 0.1);
  private readonly policePushBarPostGeo = new THREE.BoxGeometry(0.1, 0.42, 0.14);
  private readonly policeAntGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.88, 5);
  private readonly policeBarBaseGeo = new THREE.BoxGeometry(1.22, 0.06, 0.28);
  private readonly policeLightGeo = new THREE.BoxGeometry(0.46, 0.11, 0.24);
  private readonly policeCenterLampGeo = new THREE.BoxGeometry(0.24, 0.1, 0.22);
  private readonly policeHlGeo = new THREE.BoxGeometry(0.42, 0.13, 0.08);
  private readonly policeTlGeo = new THREE.BoxGeometry(0.44, 0.11, 0.08);
  private readonly policeVestBandGeo = new THREE.CylinderGeometry(0.195, 0.172, 0.28, 10);
  private readonly policeVestStripeGeo = new THREE.CylinderGeometry(0.2, 0.196, 0.045, 10);

  private readonly matCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d1 });
  private lastHeadNight = true;
  private readonly glassMat = new THREE.MeshStandardMaterial({ color: 0x101822, roughness: 0.1, metalness: 0.9, envMapIntensity: 1.5 });
  private readonly trimMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.65, metalness: 0.35 });
  private readonly chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8d0da, roughness: 0.2, metalness: 0.9, envMapIntensity: 1.35 });
  private readonly tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.05 });
  private readonly rimMat = new THREE.MeshStandardMaterial({ color: 0xaeb5be, roughness: 0.28, metalness: 0.85 });
  private readonly eyeMat = new THREE.MeshBasicMaterial({ color: 0x14161a });
  private readonly mouthMat = new THREE.MeshBasicMaterial({ color: 0x3b1818 });
  private readonly badgeMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.85 });
  private readonly policeVestMat = new THREE.MeshStandardMaterial({ color: 0xd4e21a, roughness: 0.68, metalness: 0.08 });
  private readonly policeReflectMat = new THREE.MeshStandardMaterial({ color: 0xeef6ff, roughness: 0.35, metalness: 0.35 });
  private readonly tailMat = new THREE.MeshBasicMaterial({ color: 0xd9262e });
  private readonly policeRedMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  private readonly policeBlueMat = new THREE.MeshBasicMaterial({ color: 0x1e6fff });
  private readonly policeWhiteStrobeMat = new THREE.MeshBasicMaterial({ color: 0xe8f3ff });
  private readonly policeDoorTex: THREE.CanvasTexture;
  private readonly policeRoofTex: THREE.CanvasTexture;
  private readonly policeDoorLiveryMat: THREE.MeshStandardMaterial;
  private readonly policeRoofLiveryMat: THREE.MeshStandardMaterial;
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

  private readonly segWidthMap = new Map<string, number>();

  private getSegKey(a: number, b: number): string {
    return a < b ? `${a}_${b}` : `${b}_${a}`;
  }

  constructor(private readonly roads: RoadNetwork, scene: THREE.Scene) {
    for (let i = 0; i < roads.segments.length; i++) {
      const s = roads.segments[i];
      this.segWidthMap.set(this.getSegKey(s.a, s.b), s.width);
    }
    this.wheelGeo.rotateZ(Math.PI * 0.5);
    this.wheelRimGeo.rotateZ(Math.PI * 0.5);
    this.busWheelGeo.rotateZ(Math.PI * 0.5);
    this.npcShoulderGeo.rotateZ(Math.PI * 0.5);
    this.npcLegGeo.translate(0, -0.37, 0);
    this.npcArmGeo.translate(0, -0.24, 0);
    this.policeRoofBadgeGeo.rotateX(-Math.PI * 0.5);

    this.policeDoorTex = createPoliceDoorTexture();
    this.policeRoofTex = createPoliceRoofTexture();
    this.policeDoorLiveryMat = new THREE.MeshStandardMaterial({
      map: this.policeDoorTex,
      roughness: 0.28,
      metalness: 0.35,
    });
    this.policeRoofLiveryMat = new THREE.MeshStandardMaterial({
      map: this.policeRoofTex,
      roughness: 0.32,
      metalness: 0.25,
    });

    this.taxiSignTex = makeSignTex('#fbbf24', '#171a20', 'TAKSİ');
    this.taxiSignMat = new THREE.MeshBasicMaterial({ map: this.taxiSignTex });
    this.busSignTex = makeSignTex('#171a20', '#fbbf24', '01 MERKEZ');
    this.busSignMat = new THREE.MeshBasicMaterial({ map: this.busSignTex });

    scene.add(this.group);
  }

  public setDialogueTarget(
    npcId: string | null,
    speaking: boolean,
    emotion: VoiceEmotion,
    lipLevel: number
  ): void {
    this.activeDialogueNpcId = npcId;
    this.activeNpcSpeaking = Boolean(npcId) && speaking;
    this.activeNpcEmotion = emotion;
    this.activeNpcLipLevel = lipLevel;
  }

  public getNpcById(npcId: string): NpcInfo | null {
    const p = this.npcs.find((n) => n.id === npcId);
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      voiceRole: p.voiceRole,
      x: p.x,
      y: p.y,
      z: p.z,
      heading: p.heading,
    };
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
      const lastIdx = this.npcs.length - 1;
      if (this.npcs[lastIdx].id === this.activeDialogueNpcId && this.npcs.length > 1) {
        break;
      }
      const p = this.npcs.pop()!;
      this.group.remove(p.group);
    }

    // Ensure the first batch of NPCs spawns right in sight along nearby sidewalks (diverse roles)
    const starterRoles: NpcRole[] = ['citizen', 'shopkeeper', 'mechanic', 'police', 'informant', 'citizen'];
    let nearCount = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      if (Math.hypot(this.npcs[i].x - focusX, this.npcs[i].z - focusZ) < 58) nearCount++;
    }
    const desiredNear = Math.min(8, Math.max(4, Math.floor(targetNpcs * 0.45)));
    while (this.npcs.length < targetNpcs) {
      const preferNear = nearCount < desiredNear;
      const forcedRole = preferNear ? starterRoles[nearCount % starterRoles.length] : undefined;
      this.spawnNpc(focusX, focusZ, preferNear, forcedRole);
      if (preferNear) nearCount++;
    }
  }

  /** Pulls distant NPCs into visible sidewalks around focusX/focusZ (called on boot & teleport). */
  public ensureNearbyNpcs(focusX: number, focusZ: number, minNearby = 6, world?: WorldManager): void {
    if (this.npcs.length === 0) return;
    const target = Math.min(minNearby, this.npcs.length);
    let nearby = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      if (Math.hypot(this.npcs[i].x - focusX, this.npcs[i].z - focusZ) < 55) nearby++;
    }
    if (nearby >= target) return;

    const candidates = this.npcs
      .filter((p) => p.id !== this.activeDialogueNpcId && Math.hypot(p.x - focusX, p.z - focusZ) >= 55)
      .sort((a, b) => Math.hypot(b.x - focusX, b.z - focusZ) - Math.hypot(a.x - focusX, a.z - focusZ));

    const spots = this.findNearbySidewalkSpots(focusX, focusZ, 10, 46, target - nearby);
    for (let i = 0; i < candidates.length && nearby < target; i++) {
      const p = candidates[i];
      const spot = spots[i % Math.max(1, spots.length)];
      if (!spot) break;
      p.a = spot.a;
      p.b = spot.b;
      p.t = spot.t;
      p.side = spot.side;
      p.segWidth = this.findSegmentWidth(p.a, p.b);
      p.state = i % 3 === 0 ? 'pause' : 'walk';
      p.stateTimer = 4 + Math.random() * 8;
      p.reactCooldown = 0;
      this.snapNpcToSegment(p);
      if (world) {
        const col = world.resolveCollisions(p.x, p.z, 0.5, p.y);
        p.x = col.x;
        p.z = col.z;
        p.y = roadDeckYAt(p.x, p.z) + ROAD_SURFACE_OFFSET + SIDEWALK_HEIGHT_ABOVE_ROAD;
        p.group.position.set(p.x, p.y, p.z);
      }
      nearby++;
    }
  }

  private findNearbySidewalkSpots(
    fx: number,
    fz: number,
    minDist: number,
    maxDist: number,
    count: number
  ): Array<{ a: number; b: number; t: number; side: 1 | -1 }> {
    const scored: Array<{ a: number; b: number; t: number; dist: number }> = [];
    for (let i = 0; i < this.roads.segments.length; i++) {
      const s = this.roads.segments[i];
      const na = this.roads.nodes[s.a];
      const nb = this.roads.nodes[s.b];
      if (!na || !nb) continue;
      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1) continue;
      const tProj = Math.max(0.08, Math.min(0.92, ((fx - na.x) * dx + (fz - na.z) * dz) / lenSq));
      const px = na.x + dx * tProj;
      const pz = na.z + dz * tProj;
      const d = Math.hypot(px - fx, pz - fz);
      if (d <= maxDist + 16) {
        scored.push({ a: s.a, b: s.b, t: tProj, dist: d });
      }
    }
    scored.sort((u, v) => u.dist - v.dist);
    const out: Array<{ a: number; b: number; t: number; side: 1 | -1 }> = [];
    const usable = scored.slice(0, Math.max(6, count * 2));
    if (usable.length === 0) {
      const near = this.roads.findNearestNode(fx, fz);
      const b = near.neighbors[0] ?? near.id;
      for (let i = 0; i < Math.max(1, count); i++) {
        out.push({ a: near.id, b, t: 0.15 + (i % 4) * 0.2, side: i % 2 === 0 ? 1 : -1 });
      }
      return out;
    }
    for (let i = 0; i < Math.max(1, count); i++) {
      const seg = usable[i % usable.length];
      // Spread along the segment so NPCs don't stack on top of each other
      const spread = (i % 2 === 0 ? 1 : -1) * (0.08 + ((i * 0.11) % 0.34));
      const t = Math.max(0.08, Math.min(0.92, seg.t + spread));
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const na = this.roads.nodes[seg.a];
      const nb = this.roads.nodes[seg.b];
      const dCheck = na && nb ? Math.hypot(na.x + (nb.x - na.x) * t - fx, na.z + (nb.z - na.z) * t - fz) : minDist;
      const finalT =
        dCheck < minDist
          ? Math.max(0.08, Math.min(0.92, seg.t + (seg.t < 0.5 ? 0.22 : -0.22)))
          : t;
      out.push({ a: seg.a, b: seg.b, t: finalT, side });
    }
    return out;
  }

  private pickSpawnNodeInRing(fx: number, fz: number, minDist: number, maxDist: number): number {
    const ring: number[] = [];
    const fallback: number[] = [];
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      if (n.neighbors.length === 0) continue;
      const d = Math.hypot(n.x - fx, n.z - fz);
      if (d >= minDist && d <= maxDist) {
        ring.push(i);
      } else if (d > Math.min(28, minDist * 0.6) && d <= maxDist * 1.2) {
        fallback.push(i);
      }
    }
    const pool = ring.length > 0 ? ring : fallback;
    if (pool.length === 0) return this.roads.findNearestNode(fx, fz).id;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private findSegmentWidth(a: number, b: number): number {
    return this.segWidthMap.get(this.getSegKey(a, b)) ?? 12;
  }

  private snapCarToSegment(c: TrafficCar): void {
    const na = this.roads.nodes[c.a];
    const nb = this.roads.nodes[c.b];
    if (!na || !nb) return;
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const fx = dx / segLen;
    const fz = dz / segLen;
    const maxLane = Math.max(2.0, c.segWidth * 0.27);
    const laneOff = Math.min(maxLane, c.kind === 'bus' ? 3.4 : 3.0);
    c.x = na.x + dx * c.t - fz * laneOff;
    c.z = na.z + dz * c.t + fx * laneOff;
    const y = roadDeckYAt(c.x, c.z) + ROAD_SURFACE_OFFSET;
    c.heading = Math.atan2(dx, dz);
    c.group.position.set(c.x, y, c.z);
    c.group.rotation.y = c.heading;
  }

  private snapNpcToSegment(p: Pedestrian): void {
    const na = this.roads.nodes[p.a];
    const nb = this.roads.nodes[p.b];
    if (!na || !nb) return;
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const fx = dx / segLen;
    const fz = dz / segLen;
    const sidewalkOff = (p.segWidth * 0.5 + 2.0) * p.side;
    p.x = na.x + dx * p.t - fz * sidewalkOff;
    p.z = na.z + dz * p.t + fx * sidewalkOff;
    p.y = roadDeckYAt(p.x, p.z) + ROAD_SURFACE_OFFSET + SIDEWALK_HEIGHT_ABOVE_ROAD;
    p.heading = Math.atan2(dx, dz);
    p.avoidX = 0;
    p.avoidZ = 0;
    p.group.position.set(p.x, p.y, p.z);
    p.group.rotation.y = p.heading;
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

  private pickNpcRole(forcedRole?: NpcRole): { role: NpcRole; name: string; voiceRole: VoiceRole } {
    if (forcedRole === 'police') {
      return {
        role: 'police',
        name: POLICE_NAMES[Math.floor(Math.random() * POLICE_NAMES.length)],
        voiceRole: 'police',
      };
    }
    if (forcedRole === 'shopkeeper') {
      return {
        role: 'shopkeeper',
        name: SHOP_NAMES[Math.floor(Math.random() * SHOP_NAMES.length)],
        voiceRole: 'shopkeeper',
      };
    }
    if (forcedRole === 'mechanic') {
      return {
        role: 'mechanic',
        name: MECH_NAMES[Math.floor(Math.random() * MECH_NAMES.length)],
        voiceRole: 'mechanic',
      };
    }
    if (forcedRole === 'informant') {
      return {
        role: 'informant',
        name: INFO_NAMES[Math.floor(Math.random() * INFO_NAMES.length)],
        voiceRole: 'informant',
      };
    }
    if (forcedRole === 'citizen') {
      const female = Math.random() < 0.46;
      return {
        role: 'citizen',
        name: female
          ? NPC_FEMALE_NAMES[Math.floor(Math.random() * NPC_FEMALE_NAMES.length)]
          : NPC_MALE_NAMES[Math.floor(Math.random() * NPC_MALE_NAMES.length)],
        voiceRole: female ? 'citizen_f' : 'citizen_m',
      };
    }
    const r = Math.random();
    if (r < 0.14) {
      return {
        role: 'police',
        name: POLICE_NAMES[Math.floor(Math.random() * POLICE_NAMES.length)],
        voiceRole: 'police',
      };
    }
    if (r < 0.28) {
      return {
        role: 'shopkeeper',
        name: SHOP_NAMES[Math.floor(Math.random() * SHOP_NAMES.length)],
        voiceRole: 'shopkeeper',
      };
    }
    if (r < 0.38) {
      return {
        role: 'mechanic',
        name: MECH_NAMES[Math.floor(Math.random() * MECH_NAMES.length)],
        voiceRole: 'mechanic',
      };
    }
    if (r < 0.46) {
      return {
        role: 'informant',
        name: INFO_NAMES[Math.floor(Math.random() * INFO_NAMES.length)],
        voiceRole: 'informant',
      };
    }
    const female = Math.random() < 0.46;
    return {
      role: 'citizen',
      name: female
        ? NPC_FEMALE_NAMES[Math.floor(Math.random() * NPC_FEMALE_NAMES.length)]
        : NPC_MALE_NAMES[Math.floor(Math.random() * NPC_MALE_NAMES.length)],
      voiceRole: female ? 'citizen_f' : 'citizen_m',
    };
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
    let colRadius = 1.95;
    let halfLength = 1.3;
    let baseSpeed = 9.5 + Math.random() * 10;

    if (kind === 'bus') {
      colRadius = 1.45;
      halfLength = 3.6;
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
      colRadius = 1.25;
      halfLength = 1.75;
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
      colRadius = 1.2;
      halfLength = 1.5;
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
      colRadius = 1.1;
      halfLength = 1.35;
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
      colRadius = 1.12;
      halfLength = 1.38;
      baseSpeed = 12 + Math.random() * 10;
      const navyPaint = this.getCachedMat(0x0f2547, 0.26, 0.62);
      const whitePaint = this.getCachedMat(0xf2f4f8, 0.3, 0.35);
      const body = new THREE.Mesh(this.sedanBodyGeo, navyPaint);
      body.position.y = 0.6;
      body.castShadow = true;
      const doorBand = new THREE.Mesh(this.policeDoorGeo, whitePaint);
      doorBand.position.set(0, 0.61, -0.15);
      const doorR = new THREE.Mesh(this.policeDoorPanelGeo, this.policeDoorLiveryMat);
      doorR.position.set(0.972, 0.61, -0.15);
      doorR.rotation.y = Math.PI * 0.5;
      const doorL = new THREE.Mesh(this.policeDoorPanelGeo, this.policeDoorLiveryMat);
      doorL.position.set(-0.972, 0.61, -0.15);
      doorL.rotation.y = -Math.PI * 0.5;
      const cab = new THREE.Mesh(this.sedanCabGeo, this.glassMat);
      cab.position.set(0, 1.1, -0.2);
      const roof = new THREE.Mesh(this.sedanRoofGeo, whitePaint);
      roof.position.set(0, 1.36, -0.2);
      const roofBadge = new THREE.Mesh(this.policeRoofBadgeGeo, this.policeRoofLiveryMat);
      roofBadge.position.set(0, 1.406, -0.2);
      const barBase = new THREE.Mesh(this.policeBarBaseGeo, this.trimMat);
      barBase.position.set(0, 1.44, -0.16);
      const lightR = new THREE.Mesh(this.policeLightGeo, this.policeRedMat);
      lightR.position.set(-0.34, 1.49, -0.16);
      const lightC = new THREE.Mesh(this.policeCenterLampGeo, this.policeWhiteStrobeMat);
      lightC.position.set(0, 1.49, -0.16);
      const lightB = new THREE.Mesh(this.policeLightGeo, this.policeBlueMat);
      lightB.position.set(0.34, 1.49, -0.16);
      const ant = new THREE.Mesh(this.policeAntGeo, this.chromeMat);
      ant.position.set(-0.56, 1.38, -1.78);
      ant.rotation.x = -0.12;
      const bumperF = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperF.position.set(0, 0.36, 2.2);
      const bumperR = new THREE.Mesh(this.bumperGeo, this.trimMat);
      bumperR.position.set(0, 0.36, -2.2);
      const pushTop = new THREE.Mesh(this.policePushBarCrossGeo, this.chromeMat);
      pushTop.position.set(0, 0.68, 2.34);
      const pushMid = new THREE.Mesh(this.policePushBarCrossGeo, this.trimMat);
      pushMid.position.set(0, 0.44, 2.34);
      const pushPostL = new THREE.Mesh(this.policePushBarPostGeo, this.trimMat);
      pushPostL.position.set(-0.44, 0.56, 2.29);
      const pushPostR = new THREE.Mesh(this.policePushBarPostGeo, this.trimMat);
      pushPostR.position.set(0.44, 0.56, 2.29);
      const hlL = new THREE.Mesh(this.policeHlGeo, this.headMat);
      hlL.position.set(-0.66, 0.66, 2.22);
      const hlR = new THREE.Mesh(this.policeHlGeo, this.headMat);
      hlR.position.set(0.66, 0.66, 2.22);
      const tlL = new THREE.Mesh(this.policeTlGeo, this.tailMat);
      tlL.position.set(-0.64, 0.68, -2.22);
      const tlR = new THREE.Mesh(this.policeTlGeo, this.tailMat);
      tlR.position.set(0.64, 0.68, -2.22);
      this.addFourWheels(g, 0.92, 1.38, 0.35);
      g.add(
        body,
        doorBand,
        doorR,
        doorL,
        cab,
        roof,
        roofBadge,
        barBase,
        lightR,
        lightC,
        lightB,
        ant,
        bumperF,
        bumperR,
        pushTop,
        pushMid,
        pushPostL,
        pushPostR,
        hlL,
        hlR,
        tlL,
        tlR
      );
    } else {
      colRadius = 1.1;
      halfLength = 1.35;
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

    const a = this.pickSpawnNodeInRing(fx, fz, 130, 460);
    const nodeA = this.roads.nodes[a];
    const b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;
    const car: TrafficCar = {
      group: g,
      kind,
      colRadius,
      halfLength,
      a,
      b,
      t: Math.random(),
      segWidth: this.findSegmentWidth(a, b),
      speed: baseSpeed,
      baseSpeed,
      x: nodeA.x,
      z: nodeA.z,
      heading: 0,
      policePhase: Math.random() * 10,
    };
    this.snapCarToSegment(car);
    this.cars.push(car);
  }

  private spawnNpc(fx: number, fz: number, preferNear = false, forcedRole?: NpcRole): void {
    const g = new THREE.Group();
    const identity = this.pickNpcRole(forcedRole);

    let shirtHex = NPC_SHIRTS[Math.floor(Math.random() * NPC_SHIRTS.length)];
    let pantHex = NPC_PANTS[Math.floor(Math.random() * NPC_PANTS.length)];
    if (identity.role === 'police') {
      shirtHex = 0x16294a;
      pantHex = 0x101829;
    } else if (identity.role === 'shopkeeper') {
      shirtHex = 0x7a3e28;
    } else if (identity.role === 'mechanic') {
      shirtHex = 0x2f4358;
      pantHex = 0x1f252e;
    } else if (identity.role === 'informant') {
      shirtHex = 0x15181e;
      pantHex = 0x0f1115;
    }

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

    // Articulated headGroup for smooth look-at, nods & talking lip-sync
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.49, 0);

    const head = new THREE.Mesh(this.npcHeadGeo, skinMat);
    head.castShadow = true;
    const hair = new THREE.Mesh(this.npcHairGeo, hairMat);
    hair.position.set(0, 0.02, -0.01);

    const eyeL = new THREE.Mesh(this.npcEyeGeo, this.eyeMat);
    eyeL.position.set(-0.044, 0.018, 0.112);
    const eyeR = new THREE.Mesh(this.npcEyeGeo, this.eyeMat);
    eyeR.position.set(0.044, 0.018, 0.112);

    const jawMesh = new THREE.Mesh(this.npcJawGeo, this.mouthMat);
    jawMesh.position.set(0, -0.048, 0.114);
    jawMesh.scale.set(0.9, 0.45, 1);

    headGroup.add(head, hair, eyeL, eyeR, jawMesh);

    // Role-specific silhouette accessories
    if (identity.role === 'police') {
      const capMat = this.getCachedMat(0x101c34, 0.7, 0.1);
      const cap = new THREE.Mesh(this.npcCapGeo, capMat);
      cap.position.set(0, 0.095, 0);
      const brim = new THREE.Mesh(this.npcBrimGeo, this.trimMat);
      brim.position.set(0, 0.068, 0.095);
      headGroup.add(cap, brim);
      const vest = new THREE.Mesh(this.policeVestBandGeo, this.policeVestMat);
      vest.scale.set(1.06, 1, 0.73);
      vest.position.set(0, 1.07, 0);
      const stripeLo = new THREE.Mesh(this.policeVestStripeGeo, this.policeReflectMat);
      stripeLo.scale.set(1.05, 1, 0.73);
      stripeLo.position.set(0, 0.98, 0);
      const badge = new THREE.Mesh(this.npcBadgeGeo, this.badgeMat);
      badge.position.set(0.09, 1.15, 0.145);
      g.add(vest, stripeLo, badge);
    } else if (identity.role === 'mechanic') {
      const cap = new THREE.Mesh(this.npcCapGeo, this.getCachedMat(0x991b1b, 0.8, 0));
      cap.position.set(0, 0.095, 0);
      const brim = new THREE.Mesh(this.npcBrimGeo, this.getCachedMat(0x7f1d1d, 0.8, 0));
      brim.position.set(0, 0.065, 0.09);
      headGroup.add(cap, brim);
    } else if (identity.role === 'shopkeeper') {
      const apron = new THREE.Mesh(this.npcApronGeo, this.getCachedMat(0xd6d3c7, 0.88, 0));
      apron.position.set(0, 0.92, 0.115);
      g.add(apron);
    }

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

    g.add(torso, shoulders, neck, headGroup, legL, legR, armL, armR);

    if (identity.role === 'citizen' && Math.random() < 0.32) {
      const pack = new THREE.Mesh(
        this.npcPackGeo,
        this.getCachedMat(Math.random() > 0.5 ? 0x1e232a : 0x5d4a3a, 0.86, 0)
      );
      pack.position.set(0, 1.08, -0.16);
      g.add(pack);
    }

    const scale = 1.05 + Math.random() * 0.12;
    g.scale.setScalar(scale);

    this.group.add(g);

    let a: number;
    let b: number;
    let t: number;
    let side: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
    if (preferNear) {
      const spots = this.findNearbySidewalkSpots(fx, fz, 10, 44, this.npcs.length + 4);
      const chosen = spots[this.npcs.length % spots.length];
      a = chosen.a;
      b = chosen.b;
      t = chosen.t;
      side = chosen.side;
    } else {
      a = this.pickSpawnNodeInRing(fx, fz, 42, 145);
      const nodeA = this.roads.nodes[a];
      b = nodeA.neighbors[Math.floor(Math.random() * nodeA.neighbors.length)] ?? a;
      t = Math.random();
    }
    const nodeA = this.roads.nodes[a];
    const id = `npc_${++this.npcSeq}`;
    const ped: Pedestrian = {
      id,
      group: g,
      headGroup,
      jawMesh,
      legL,
      legR,
      armL,
      armR,
      a,
      b,
      t,
      segWidth: this.findSegmentWidth(a, b),
      side,
      speed: 1.15 + Math.random() * 0.72,
      anim: Math.random() * 10,
      x: nodeA.x,
      y: roadDeckYAt(nodeA.x, nodeA.z) + ROAD_SURFACE_OFFSET + SIDEWALK_HEIGHT_ABOVE_ROAD,
      z: nodeA.z,
      heading: 0,
      state: 'walk',
      stateTimer: 4 + Math.random() * 10,
      reactCooldown: 0,
      name: identity.name,
      role: identity.role,
      voiceRole: identity.voiceRole,
      talkEmotion: 'neutral',
      talkLevel: 0,
      avoidX: 0,
      avoidZ: 0,
    };
    this.snapNpcToSegment(ped);
    this.npcs.push(ped);
  }

  public update(
    dt: number,
    focusX: number,
    focusZ: number,
    nightFactor: number,
    world?: WorldManager
  ): number {
    this.frameTick++;
    this.sirenClock += dt;

    const strobeCycle = (this.sirenClock * 5.2) % 2;
    const redOn = (strobeCycle >= 0 && strobeCycle < 0.35) || (strobeCycle >= 0.45 && strobeCycle < 0.8);
    const blueOn = (strobeCycle >= 1.0 && strobeCycle < 1.35) || (strobeCycle >= 1.45 && strobeCycle < 1.8);
    this.policeRedMat.color.setHex(redOn ? 0xff1e2d : 0x3b0c10);
    this.policeBlueMat.color.setHex(blueOn ? 0x2280ff : 0x0c2142);
    this.policeWhiteStrobeMat.color.setHex(redOn && blueOn ? 0xffffff : 0x334155);

    const isNightHead = nightFactor > 0.3;
    if (isNightHead !== this.lastHeadNight) {
      this.lastHeadNight = isNightHead;
      this.headMat.color.setHex(isNightHead ? 0xfff6d1 : 0xc5ccd6);
    }

    this.trafficLightTimer += dt;
    const cycle = this.trafficLightTimer % 22;
    this.trafficPhase = cycle < 9 ? 0 : cycle < 11 ? 1 : cycle < 20 ? 2 : 3;

    // 1. Update traffic vehicles aligned cleanly to road surface top
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const na = this.roads.nodes[c.a];
      const nb = this.roads.nodes[c.b];
      if (!na || !nb) continue;

      const distToFocus = Math.hypot(c.x - focusX, c.z - focusZ);
      if (distToFocus > 660) {
        c.a = this.pickSpawnNodeInRing(focusX, focusZ, 210, 460);
        const newA = this.roads.nodes[c.a];
        c.b = newA.neighbors[Math.floor(Math.random() * newA.neighbors.length)] ?? c.a;
        c.t = Math.random() * 0.45;
        c.segWidth = this.findSegmentWidth(c.a, c.b);
        c.speed = c.baseSpeed;
        this.snapCarToSegment(c);
        continue;
      }

      const isFar = distToFocus > 260;
      const stepDt = dt;

      let dx = nb.x - na.x;
      let dz = nb.z - na.z;
      let segLen = Math.hypot(dx, dz) || 1;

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
          const safeGap = c.kind === 'bus' || o.kind === 'bus' ? 18 : 13.5;
          if (dist < safeGap && (odx * fx + odz * fz) / (dist || 1) > 0.72) {
            targetSpeed = Math.min(targetSpeed, o.speed * 0.55);
          }
        }
        // Yield politely if player or NPC stands directly ahead
        const pdx = focusX - c.x;
        const pdz = focusZ - c.z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist < 11 && (pdx * fx + pdz * fz) / (pDist || 1) > 0.8) {
          targetSpeed = Math.min(targetSpeed, Math.max(0, (pDist - 4.5) * 1.4));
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
        c.segWidth = this.findSegmentWidth(c.a, c.b);
      }

      const curA = this.roads.nodes[c.a];
      const curB = this.roads.nodes[c.b];
      if (!curA || !curB) continue;
      dx = curB.x - curA.x;
      dz = curB.z - curA.z;
      segLen = Math.hypot(dx, dz) || 1;
      const fx = dx / segLen;
      const fz = dz / segLen;
      const maxLane = Math.max(2.0, c.segWidth * 0.27);
      const laneOff = Math.min(maxLane, c.kind === 'bus' ? 3.4 : 3.0);
      const perpX = -fz * laneOff;
      const perpZ = fx * laneOff;
      c.x = curA.x + dx * c.t + perpX;
      c.z = curA.z + dz * c.t + perpZ;
      const y = roadDeckYAt(c.x, c.z) + ROAD_SURFACE_OFFSET;
      const targetHeading = Math.atan2(dx, dz);
      c.heading = dampAngle(c.heading, targetHeading, 8.5, stepDt);

      c.group.position.set(c.x, y, c.z);
      c.group.rotation.y = c.heading;
    }

    // 2. Update pedestrians with cached sidewalk widths, outer-ring recycle snapping, separation & smooth motion
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      const na = this.roads.nodes[p.a];
      const nb = this.roads.nodes[p.b];
      if (!na || !nb) continue;

      const isDialogueNpc = p.id === this.activeDialogueNpcId;
      let dx = nb.x - na.x;
      let dz = nb.z - na.z;
      let segLen = Math.hypot(dx, dz) || 1;
      const dist = Math.hypot(p.x - focusX, p.z - focusZ);

      // Never recycle the NPC actively engaged in dialogue with the player!
      if (!isDialogueNpc && dist > 205) {
        p.a = this.pickSpawnNodeInRing(focusX, focusZ, 48, 140);
        const newA = this.roads.nodes[p.a];
        p.b = newA.neighbors[Math.floor(Math.random() * newA.neighbors.length)] ?? p.a;
        p.t = Math.random();
        p.segWidth = this.findSegmentWidth(p.a, p.b);
        p.state = 'walk';
        p.stateTimer = 5 + Math.random() * 8;
        p.reactCooldown = 0;
        this.snapNpcToSegment(p);
        continue;
      }

      const stepDt = dt;
      if (p.reactCooldown > 0) p.reactCooldown = Math.max(0, p.reactCooldown - stepDt);

      if (isDialogueNpc) {
        p.state = 'talk';
        p.talkEmotion = this.activeNpcEmotion;
        p.talkLevel = this.activeNpcSpeaking ? this.activeNpcLipLevel : 0;
      } else {
        p.talkLevel = 0;
        p.stateTimer -= stepDt;
        if (dist < 3.4 && p.state !== 'react' && p.reactCooldown <= 0) {
          p.state = 'react';
          p.stateTimer = 1.6;
        } else if (p.state === 'react' && (dist > 5.0 || p.stateTimer <= 0)) {
          p.state = 'walk';
          p.stateTimer = 5 + Math.random() * 8;
          p.reactCooldown = 6.0;
        } else if (p.state === 'talk') {
          p.state = 'walk';
          p.stateTimer = 4 + Math.random() * 6;
        } else if (p.state === 'walk' && p.stateTimer <= 0 && Math.random() < 0.22) {
          p.state = 'pause';
          p.stateTimer = 2.0 + Math.random() * 2.5;
        } else if (p.state === 'pause' && p.stateTimer <= 0) {
          p.state = 'walk';
          p.stateTimer = 6 + Math.random() * 10;
        }
      }

      if (p.state === 'walk') {
        p.t += (p.speed * stepDt) / segLen;
        if (p.t >= 1) {
          const prev = p.a;
          p.a = p.b;
          const cur = this.roads.nodes[p.a];
          const options = cur.neighbors.filter((n) => n !== prev);
          const nextB = options.length > 0 ? options[Math.floor(Math.random() * options.length)] : prev;
          // Preserve physical sidewalk side when reversing at dead ends!
          if (nextB === prev) {
            p.side = p.side === 1 ? -1 : 1;
          }
          p.b = nextB;
          p.t = 0;
          p.segWidth = this.findSegmentWidth(p.a, p.b);
        }
      }

      const curA = this.roads.nodes[p.a];
      const curB = this.roads.nodes[p.b];
      if (!curA || !curB) continue;
      dx = curB.x - curA.x;
      dz = curB.z - curA.z;
      segLen = Math.hypot(dx, dz) || 1;

      // Exact cached sidewalk center offset derived from actual road segment width
      const fx = dx / segLen;
      const fz = dz / segLen;
      const sidewalkOff = (p.segWidth * 0.5 + 2.0) * p.side;
      let targetX = curA.x + dx * p.t - fz * sidewalkOff;
      let targetZ = curA.z + dz * p.t + fx * sidewalkOff;

      // Soft NPC-vs-NPC social separation (prevents clumping/overlapping)
      let sepX = 0;
      let sepZ = 0;
      const nearCheck = dist < 95 && !isDialogueNpc;
      if (nearCheck) {
        for (let j = 0; j < this.npcs.length; j++) {
          if (i === j) continue;
          const o = this.npcs[j];
          const ox = p.x - o.x;
          const oz = p.z - o.z;
          const od = Math.hypot(ox, oz);
          if (od > 0.001 && od < 1.35) {
            const push = (1.35 - od) * 0.55;
            sepX += (ox / od) * push;
            sepZ += (oz / od) * push;
          }
        }
      }
      p.avoidX = THREE.MathUtils.damp(p.avoidX, sepX, 5, stepDt);
      p.avoidZ = THREE.MathUtils.damp(p.avoidZ, sepZ, 5, stepDt);

      targetX += p.avoidX;
      targetZ += p.avoidZ;

      const wy = roadDeckYAt(targetX, targetZ) + ROAD_SURFACE_OFFSET + SIDEWALK_HEIGHT_ABOVE_ROAD;
      if (world && nearCheck) {
        const col = world.resolveCollisions(targetX, targetZ, 0.46, wy);
        targetX = col.x;
        targetZ = col.z;
      }

      if (!isDialogueNpc) {
        p.x = THREE.MathUtils.damp(p.x, targetX, 10, stepDt);
        p.z = THREE.MathUtils.damp(p.z, targetZ, 10, stepDt);
        p.y = wy;
      }

      if (p.state === 'walk') {
        p.anim += stepDt * (4.6 + p.speed * 1.9);
        const swing = Math.sin(p.anim) * 0.48;
        p.legL.rotation.x = swing;
        p.legR.rotation.x = -swing;
        p.armL.rotation.x = -swing * 0.72;
        p.armR.rotation.x = swing * 0.72;
        p.headGroup.rotation.x = THREE.MathUtils.damp(p.headGroup.rotation.x, 0, 8, stepDt);
        p.headGroup.rotation.y = THREE.MathUtils.damp(p.headGroup.rotation.y, 0, 8, stepDt);
        p.jawMesh.scale.y = THREE.MathUtils.damp(p.jawMesh.scale.y, 0.42, 16, stepDt);
        p.heading = dampAngle(p.heading, Math.atan2(dx, dz), 9.0, stepDt);
      } else if (p.state === 'talk') {
        p.anim += stepDt * 4.2;
        const lvl = p.talkLevel;
        const emoAmp = p.talkEmotion === 'angry' || p.talkEmotion === 'excited' ? 1.45 : p.talkEmotion === 'sad' ? 0.5 : 1.0;
        p.legL.rotation.x = THREE.MathUtils.damp(p.legL.rotation.x, 0, 10, stepDt);
        p.legR.rotation.x = THREE.MathUtils.damp(p.legR.rotation.x, 0, 10, stepDt);
        if (lvl > 0.04) {
          p.armR.rotation.x = THREE.MathUtils.damp(
            p.armR.rotation.x,
            -0.52 - Math.sin(p.anim * 1.4) * 0.25 * lvl * emoAmp,
            10,
            stepDt
          );
          p.armL.rotation.x = THREE.MathUtils.damp(
            p.armL.rotation.x,
            -0.3 - Math.cos(p.anim * 1.1) * 0.18 * lvl * emoAmp,
            10,
            stepDt
          );
          p.headGroup.rotation.x = THREE.MathUtils.damp(
            p.headGroup.rotation.x,
            Math.sin(p.anim * 1.7) * 0.08 * lvl * emoAmp,
            10,
            stepDt
          );
          p.headGroup.rotation.y = THREE.MathUtils.damp(
            p.headGroup.rotation.y,
            Math.sin(p.anim * 0.85) * 0.07,
            8,
            stepDt
          );
          p.jawMesh.scale.y = 0.45 + lvl * 1.85;
        } else {
          // Attentive listening nod
          p.armR.rotation.x = THREE.MathUtils.damp(p.armR.rotation.x, -0.06, 8, stepDt);
          p.armL.rotation.x = THREE.MathUtils.damp(p.armL.rotation.x, 0.04, 8, stepDt);
          p.headGroup.rotation.x = THREE.MathUtils.damp(p.headGroup.rotation.x, Math.sin(p.anim * 0.5) * 0.045, 6, stepDt);
          p.jawMesh.scale.y = THREE.MathUtils.damp(p.jawMesh.scale.y, 0.4, 16, stepDt);
        }
        p.heading = dampAngle(p.heading, Math.atan2(focusX - p.x, focusZ - p.z), 8.5, stepDt);
      } else {
        p.anim += stepDt * 1.8;
        p.legL.rotation.x = THREE.MathUtils.damp(p.legL.rotation.x, 0, 10, stepDt);
        p.legR.rotation.x = THREE.MathUtils.damp(p.legR.rotation.x, 0, 10, stepDt);
        p.jawMesh.scale.y = THREE.MathUtils.damp(p.jawMesh.scale.y, 0.4, 16, stepDt);
        const nearIntersection = p.state === 'pause' && (na.isIntersection || nb.isIntersection);
        if (p.role === 'police' && nearIntersection) {
          // Subtle traffic-directing right-arm wave gesture at intersections
          p.armL.rotation.x = THREE.MathUtils.damp(p.armL.rotation.x, 0.08, 8, stepDt);
          p.armR.rotation.x = THREE.MathUtils.damp(p.armR.rotation.x, -1.65 - Math.sin(p.anim * 2.2) * 0.42, 8, stepDt);
          p.headGroup.rotation.y = THREE.MathUtils.damp(p.headGroup.rotation.y, Math.sin(p.anim * 0.9) * 0.35, 5, stepDt);
        } else {
          p.armL.rotation.x = THREE.MathUtils.damp(p.armL.rotation.x, Math.sin(p.anim) * 0.03, 10, stepDt);
          p.armR.rotation.x = THREE.MathUtils.damp(p.armR.rotation.x, -Math.sin(p.anim) * 0.03, 10, stepDt);
          if (p.state === 'react') {
            p.heading = dampAngle(p.heading, Math.atan2(focusX - p.x, focusZ - p.z), 7.5, stepDt);
          } else {
            p.headGroup.rotation.y = THREE.MathUtils.damp(p.headGroup.rotation.y, Math.sin(p.anim * 0.65) * 0.25, 4, stepDt);
          }
        }
      }

      p.group.rotation.y = p.heading;
      p.group.position.set(p.x, p.y, p.z);
    }

    return this.trafficPhase;
  }

  public getNearbyNpc(px: number, pz: number, radius = 4.2): NpcInfo | null {
    let best: NpcInfo | null = null;
    let bestD = radius;
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < bestD) {
        bestD = d;
        best = {
          id: p.id,
          name: p.name,
          role: p.role,
          voiceRole: p.voiceRole,
          x: p.x,
          y: p.y,
          z: p.z,
          heading: p.heading,
        };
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

  private resolveDualSphereCar(
    vx: number,
    vz: number,
    radius: number,
    c: TrafficCar
  ): { hit: boolean; pushX: number; pushZ: number } {
    const sinH = Math.sin(c.heading);
    const cosH = Math.cos(c.heading);
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    // Check front and rear spheres so long buses/vans don't clip at bumpers
    for (const s of [-c.halfLength * 0.68, c.halfLength * 0.68]) {
      const sx = c.x + sinH * s;
      const sz = c.z + cosH * s;
      const dx = vx - sx;
      const dz = vz - sz;
      const minDist = radius + c.colRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        hit = true;
        pushX += (dx / dist) * push;
        pushZ += (dz / dist) * push;
      }
    }
    return { hit, pushX, pushZ };
  }

  public checkVehicleCollision(vx: number, vz: number, radius: number): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const res = this.resolveDualSphereCar(vx + pushX, vz + pushZ, radius, c);
      if (res.hit) {
        c.speed *= 0.2;
        hit = true;
        pushX += res.pushX;
        pushZ += res.pushZ;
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
      const res = this.resolveDualSphereCar(px + pushX, pz + pushZ, radius, c);
      if (res.hit) {
        hit = true;
        pushX += res.pushX;
        pushZ += res.pushZ;
        c.speed *= 0.72;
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
    this.npcEyeGeo.dispose();
    this.npcJawGeo.dispose();
    this.npcCapGeo.dispose();
    this.npcBrimGeo.dispose();
    this.npcBadgeGeo.dispose();
    this.npcApronGeo.dispose();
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
    this.policeDoorPanelGeo.dispose();
    this.policeRoofBadgeGeo.dispose();
    this.policePushBarCrossGeo.dispose();
    this.policePushBarPostGeo.dispose();
    this.policeAntGeo.dispose();
    this.policeBarBaseGeo.dispose();
    this.policeLightGeo.dispose();
    this.policeCenterLampGeo.dispose();
    this.policeHlGeo.dispose();
    this.policeTlGeo.dispose();
    this.policeVestBandGeo.dispose();
    this.policeVestStripeGeo.dispose();
    for (const m of this.matCache.values()) m.dispose();
    this.matCache.clear();
    this.headMat.dispose();
    this.glassMat.dispose();
    this.trimMat.dispose();
    this.chromeMat.dispose();
    this.tireMat.dispose();
    this.rimMat.dispose();
    this.eyeMat.dispose();
    this.mouthMat.dispose();
    this.badgeMat.dispose();
    this.policeVestMat.dispose();
    this.policeReflectMat.dispose();
    this.tailMat.dispose();
    this.policeRedMat.dispose();
    this.policeBlueMat.dispose();
    this.policeWhiteStrobeMat.dispose();
    this.policeDoorTex.dispose();
    this.policeRoofTex.dispose();
    this.policeDoorLiveryMat.dispose();
    this.policeRoofLiveryMat.dispose();
    this.taxiSignTex.dispose();
    this.taxiSignMat.dispose();
    this.busSignTex.dispose();
    this.busSignMat.dispose();
  }
}
