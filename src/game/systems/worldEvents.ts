import * as THREE from 'three';
import { CityEventHud, CityEventKind } from '../types';
import { RoadNetwork } from '../world/roadNetwork';
import { roadDeckYAt } from '../world/terrain';

interface EventTemplate {
  kind: CityEventKind;
  title: string;
  description: string;
  actionLabel: string;
  rewardCash: number;
  rewardRep: number;
  durationSec: number;
  beaconColor: number;
}

const EVENT_TEMPLATES: EventTemplate[] = [
  {
    kind: 'accident',
    title: 'Küçük Trafik Kazası',
    description: 'Kavşakta araç arızalandı. Sürücüye yardım et veya alanı güvenli hâle getir.',
    actionLabel: 'Yardım Et',
    rewardCash: 320,
    rewardRep: 35,
    durationSec: 160,
    beaconColor: 0xf59e0b,
  },
  {
    kind: 'stranded',
    title: 'Yolda Kalan Vatandaş',
    description: 'Acil yardıma ihtiyacı olan bir vatandaş bekliyor. Yanına git ve destek ol.',
    actionLabel: 'Destek Ver',
    rewardCash: 420,
    rewardRep: 45,
    durationSec: 150,
    beaconColor: 0x38bdf8,
  },
  {
    kind: 'argument',
    title: 'Sokak Tartışması',
    description: 'İki sürücü arasında gerginlik var. Müdahale edip durumu sakinleştir.',
    actionLabel: 'Sakinleştir',
    rewardCash: 360,
    rewardRep: 40,
    durationSec: 140,
    beaconColor: 0xe53945,
  },
  {
    kind: 'cache',
    title: 'Kayıp Çanta',
    description: 'Sokak kenarında unutulmuş değerli bir evrak çantası tespit edildi.',
    actionLabel: 'Teslim Al',
    rewardCash: 550,
    rewardRep: 50,
    durationSec: 145,
    beaconColor: 0x10b981,
  },
  {
    kind: 'street_race',
    title: 'Sokak Buluşması',
    description: 'Bölgede kısa süreli bir sokak etkinliği başladı. Katılıp ödülü kap.',
    actionLabel: 'Katıl ve Bitir',
    rewardCash: 680,
    rewardRep: 65,
    durationSec: 180,
    beaconColor: 0xa855f7,
  },
];

interface ActiveEventInternal {
  id: string;
  template: EventTemplate;
  x: number;
  y: number;
  z: number;
  timeLeft: number;
  stage: 'active' | 'resolved';
}

/**
 * Controlled Random City Events System with real 3D world beacons & roadside props.
 * - Spawns events on actual nearby road segments.
 * - Avoids immediately repeating the same event type.
 * - Has full lifecycle: spawn -> active -> resolved or expired -> cooldown -> next event.
 */
export class WorldEventsSystem {
  public readonly group = new THREE.Group();
  private active: ActiveEventInternal | null = null;
  private cooldownTimer = 18;
  private lastKind: CityEventKind | null = null;
  private completedCount: number;
  private pulseClock = 0;

  private readonly beaconGeo = new THREE.CylinderGeometry(0.45, 0.45, 22, 10, 1, true);
  private readonly ringGeo = new THREE.RingGeometry(4.4, 5.4, 28);
  private readonly coneGeo = new THREE.ConeGeometry(0.42, 0.95, 6);
  private readonly crateGeo = new THREE.BoxGeometry(1.1, 0.72, 0.85);
  private readonly beaconMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly ringMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  private readonly propMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });

  private readonly markerGroup = new THREE.Group();
  private readonly ringMesh: THREE.Mesh;

  constructor(
    private readonly roads: RoadNetwork,
    scene: THREE.Scene,
    initialCompletedCount = 0
  ) {
    this.completedCount = Math.max(0, initialCompletedCount);
    this.ringGeo.rotateX(-Math.PI * 2 * 0.25);

    const beam = new THREE.Mesh(this.beaconGeo, this.beaconMat);
    beam.position.y = 11;
    this.ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.28;

    const coneA = new THREE.Mesh(this.coneGeo, this.propMat);
    coneA.position.set(-2.6, 0.48, 0.4);
    const coneB = new THREE.Mesh(this.coneGeo, this.propMat);
    coneB.position.set(2.5, 0.48, -0.5);
    const crate = new THREE.Mesh(this.crateGeo, this.propMat);
    crate.position.set(0, 0.36, 0);

    this.markerGroup.add(beam, this.ringMesh, coneA, coneB, crate);
    this.markerGroup.visible = false;
    this.group.add(this.markerGroup);
    scene.add(this.group);
  }

  public getCompletedCount(): number {
    return this.completedCount;
  }

  public getActiveEvent(): ActiveEventInternal | null {
    return this.active;
  }

  public getActiveHud(px: number, pz: number): CityEventHud | null {
    if (!this.active) return null;
    return {
      id: this.active.id,
      kind: this.active.template.kind,
      title: this.active.template.title,
      description: this.active.template.description,
      actionLabel: this.active.template.actionLabel,
      x: this.active.x,
      z: this.active.z,
      distanceM: Math.round(Math.hypot(px - this.active.x, pz - this.active.z)),
      rewardCash: this.active.template.rewardCash,
      timeLeftSec: Math.max(0, Math.ceil(this.active.timeLeft)),
      stage: this.active.stage,
    };
  }

  public spawnNearby(px: number, pz: number): EventTemplate | null {
    const pool = EVENT_TEMPLATES.filter((t) => t.kind !== this.lastKind);
    const template = pool[Math.floor(Math.random() * pool.length)] ?? EVENT_TEMPLATES[0];

    // Pick a real road node 110m..380m away from player
    let chosenX = px + 160;
    let chosenZ = pz + 110;
    const candidates: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d > 105 && d < 420) candidates.push({ x: n.x, z: n.z });
    }
    if (candidates.length > 0) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      chosenX = pick.x;
      chosenZ = pick.z;
    }

    const y = roadDeckYAt(chosenX, chosenZ) + 0.08;
    this.lastKind = template.kind;
    this.active = {
      id: `evt-${Date.now()}-${template.kind}`,
      template,
      x: chosenX,
      y,
      z: chosenZ,
      timeLeft: template.durationSec,
      stage: 'active',
    };

    this.beaconMat.color.setHex(template.beaconColor);
    this.ringMat.color.setHex(template.beaconColor);
    this.propMat.color.setHex(template.beaconColor);
    this.markerGroup.position.set(chosenX, y, chosenZ);
    this.markerGroup.visible = true;
    return template;
  }

  public isNearActiveEvent(px: number, pz: number, radius = 16): boolean {
    if (!this.active || this.active.stage !== 'active') return false;
    return Math.hypot(px - this.active.x, pz - this.active.z) <= radius;
  }

  public resolveActiveEvent(): {
    ok: boolean;
    id?: string;
    title?: string;
    rewardCash?: number;
    rewardRep?: number;
  } {
    if (!this.active || this.active.stage !== 'active') return { ok: false };
    const evt = this.active;
    evt.stage = 'resolved';
    this.completedCount++;
    this.markerGroup.visible = false;
    this.active = null;
    this.cooldownTimer = 38;
    return {
      ok: true,
      id: evt.id,
      title: evt.template.title,
      rewardCash: evt.template.rewardCash,
      rewardRep: evt.template.rewardRep,
    };
  }

  public update(dt: number, px: number, pz: number, activePlay: boolean): {
    spawned?: EventTemplate;
    expiredTitle?: string;
  } {
    if (!activePlay) return {};
    this.pulseClock += dt;

    if (!this.active) {
      this.cooldownTimer -= dt;
      if (this.cooldownTimer <= 0) {
        const spawned = this.spawnNearby(px, pz);
        return spawned ? { spawned } : {};
      }
      return {};
    }

    // Animate subtle pulsing beacon ring
    const pulse = 1 + Math.sin(this.pulseClock * 3.8) * 0.14;
    this.ringMesh.scale.set(pulse, pulse, 1);

    this.active.timeLeft -= dt;
    if (this.active.timeLeft <= 0) {
      const title = this.active.template.title;
      this.active = null;
      this.markerGroup.visible = false;
      this.cooldownTimer = 26;
      return { expiredTitle: title };
    }

    return {};
  }

  public dispose(): void {
    this.beaconGeo.dispose();
    this.ringGeo.dispose();
    this.coneGeo.dispose();
    this.crateGeo.dispose();
    this.beaconMat.dispose();
    this.ringMat.dispose();
    this.propMat.dispose();
  }
}
