import * as THREE from 'three';
import { CrimeCategory, CrimeLogEntry, WorldPoint } from '../types';
import {
  createLightHaloTexture,
  createPoliceDoorTexture,
  createPoliceRoofTexture,
} from '../rendering/policeLivery';
import { RoadNetwork } from '../world/roadNetwork';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { ROAD_SURFACE_OFFSET, WATER_LEVEL, clampToWorld } from '../world/worldConfig';

interface PoliceUnit {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  haloRed: THREE.Sprite;
  haloBlue: THREE.Sprite;
  groundPoolRed: THREE.Mesh;
  groundPoolBlue: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  prevSpeed: number;
  roll: number;
  pitch: number;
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
  route: WorldPoint[];
  routeIdx: number;
  routeTimer: number;
}

/**
 * Central Crime, Wanted Level (0..5), and 3D Police Pursuit System.
 * - Realistic Turkish "POLİS" cruisers with push-bar, roof badge, LED lightbar & night halos.
 * - Grounded accurately on ROAD_SURFACE_OFFSET (+0.26m) with zero wheel sinking.
 * - Uses road-aware A* pathing across bridges & blocks when far or obstructed; avoids deep water.
 * - Returns spatial siren telemetry (nearest distance & stereo pan relative to camera heading).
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
  private readonly bodyGeo = new THREE.BoxGeometry(1.94, 0.56, 4.48);
  private readonly doorBaseGeo = new THREE.BoxGeometry(1.97, 0.52, 1.94);
  private readonly doorPanelGeo = new THREE.PlaneGeometry(1.96, 0.54);
  private readonly cabGeo = new THREE.BoxGeometry(1.66, 0.48, 2.2);
  private readonly roofGeo = new THREE.BoxGeometry(1.56, 0.08, 1.5);
  private readonly roofBadgeGeo = new THREE.PlaneGeometry(1.44, 1.38);
  private readonly bumperGeo = new THREE.BoxGeometry(1.98, 0.16, 0.18);
  private readonly pushBarCrossGeo = new THREE.BoxGeometry(1.24, 0.08, 0.1);
  private readonly pushBarPostGeo = new THREE.BoxGeometry(0.1, 0.44, 0.14);
  private readonly barGeo = new THREE.BoxGeometry(1.24, 0.07, 0.28);
  private readonly lampGeo = new THREE.BoxGeometry(0.46, 0.12, 0.24);
  private readonly centerLampGeo = new THREE.BoxGeometry(0.24, 0.1, 0.22);
  private readonly headLightGeo = new THREE.BoxGeometry(0.42, 0.13, 0.08);
  private readonly tailLightGeo = new THREE.BoxGeometry(0.46, 0.12, 0.08);
  private readonly antennaGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.92, 5);
  private readonly wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 12);
  private readonly rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.28, 8);
  private readonly groundPoolGeo = new THREE.PlaneGeometry(7.2, 7.2);

  private readonly doorTex: THREE.CanvasTexture;
  private readonly roofTex: THREE.CanvasTexture;
  private readonly haloTex: THREE.CanvasTexture;

  private readonly navyMat = new THREE.MeshStandardMaterial({ color: 0x0f2547, roughness: 0.26, metalness: 0.62 });
  private readonly whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.3, metalness: 0.35 });
  private readonly doorLiveryMat: THREE.MeshStandardMaterial;
  private readonly roofLiveryMat: THREE.MeshStandardMaterial;
  private readonly glassMat = new THREE.MeshStandardMaterial({ color: 0x0c1624, roughness: 0.1, metalness: 0.9 });
  private readonly trimMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.58, metalness: 0.45 });
  private readonly chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8d0da, roughness: 0.22, metalness: 0.88 });
  private readonly tireMat = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.88 });
  private readonly headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  private readonly tailMat = new THREE.MeshBasicMaterial({ color: 0xe11d2e });
  private readonly redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  private readonly blueMat = new THREE.MeshBasicMaterial({ color: 0x1e88ff });
  private readonly whiteStrobeMat = new THREE.MeshBasicMaterial({ color: 0xe8f3ff });
  private readonly redHaloMat: THREE.SpriteMaterial;
  private readonly blueHaloMat: THREE.SpriteMaterial;
  private readonly redPoolMat: THREE.MeshBasicMaterial;
  private readonly bluePoolMat: THREE.MeshBasicMaterial;

  constructor(
    private readonly roads: RoadNetwork,
    scene: THREE.Scene,
    initialCrimeCount = 0
  ) {
    this.wheelGeo.rotateZ(Math.PI * 0.5);
    this.rimGeo.rotateZ(Math.PI * 0.5);
    this.roofBadgeGeo.rotateX(-Math.PI * 0.5);
    this.groundPoolGeo.rotateX(-Math.PI * 0.5);

    this.doorTex = createPoliceDoorTexture();
    this.roofTex = createPoliceRoofTexture();
    this.haloTex = createLightHaloTexture();

    this.doorLiveryMat = new THREE.MeshStandardMaterial({
      map: this.doorTex,
      roughness: 0.28,
      metalness: 0.35,
    });
    this.roofLiveryMat = new THREE.MeshStandardMaterial({
      map: this.roofTex,
      roughness: 0.32,
      metalness: 0.25,
    });
    this.redHaloMat = new THREE.SpriteMaterial({
      map: this.haloTex,
      color: 0xff2438,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.blueHaloMat = new THREE.SpriteMaterial({
      map: this.haloTex,
      color: 0x2288ff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.redPoolMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: 0xff1f30,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bluePoolMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: 0x1e80ff,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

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
    // Reject invalid world coordinates before they can poison pursuit routes or crime telemetry.
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return { escalated: false, newLevel: this.wantedLevel };
    }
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

  private buildCruiserVisual(): {
    group: THREE.Group;
    bodyPivot: THREE.Group;
    haloRed: THREE.Sprite;
    haloBlue: THREE.Sprite;
    groundPoolRed: THREE.Mesh;
    groundPoolBlue: THREE.Mesh;
  } {
    const g = new THREE.Group();
    const bodyPivot = new THREE.Group();
    g.add(bodyPivot);

    // Main navy interceptor chassis
    const body = new THREE.Mesh(this.bodyGeo, this.navyMat);
    body.position.y = 0.6;
    body.castShadow = true;

    // White door base wrap + crisp POLİS side decals on both flanks
    const doorBase = new THREE.Mesh(this.doorBaseGeo, this.whiteMat);
    doorBase.position.set(0, 0.61, -0.1);
    const doorR = new THREE.Mesh(this.doorPanelGeo, this.doorLiveryMat);
    doorR.position.set(0.992, 0.61, -0.1);
    doorR.rotation.y = Math.PI * 0.5;
    const doorL = new THREE.Mesh(this.doorPanelGeo, this.doorLiveryMat);
    doorL.position.set(-0.992, 0.61, -0.1);
    doorL.rotation.y = -Math.PI * 0.5;

    // Glass cabin, white roof + top POLİS 112 badge
    const cab = new THREE.Mesh(this.cabGeo, this.glassMat);
    cab.position.set(0, 1.12, -0.2);
    const roof = new THREE.Mesh(this.roofGeo, this.whiteMat);
    roof.position.set(0, 1.38, -0.2);
    const roofBadge = new THREE.Mesh(this.roofBadgeGeo, this.roofLiveryMat);
    roofBadge.position.set(0, 1.425, -0.2);

    // Front & rear bumpers + heavy interceptor front push-bar (ram bumper)
    const bumperF = new THREE.Mesh(this.bumperGeo, this.trimMat);
    bumperF.position.set(0, 0.36, 2.24);
    const bumperR = new THREE.Mesh(this.bumperGeo, this.trimMat);
    bumperR.position.set(0, 0.36, -2.24);
    const pbPostL = new THREE.Mesh(this.pushBarPostGeo, this.trimMat);
    pbPostL.position.set(-0.46, 0.5, 2.38);
    const pbPostR = new THREE.Mesh(this.pushBarPostGeo, this.trimMat);
    pbPostR.position.set(0.46, 0.5, 2.38);
    const pbTop = new THREE.Mesh(this.pushBarCrossGeo, this.chromeMat);
    pbTop.position.set(0, 0.68, 2.42);
    const pbMid = new THREE.Mesh(this.pushBarCrossGeo, this.trimMat);
    pbMid.position.set(0, 0.44, 2.42);

    // Twin headlights & crimson taillights
    const hlL = new THREE.Mesh(this.headLightGeo, this.headMat);
    hlL.position.set(-0.62, 0.66, 2.25);
    const hlR = hlL.clone();
    hlR.position.x = 0.62;
    const tlL = new THREE.Mesh(this.tailLightGeo, this.tailMat);
    tlL.position.set(-0.6, 0.69, -2.25);
    const tlR = tlL.clone();
    tlR.position.x = 0.6;

    // Aerodynamic LED lightbar (red / white center / blue) + additive strobe halos
    const bar = new THREE.Mesh(this.barGeo, this.trimMat);
    bar.position.set(0, 1.47, -0.1);
    const red = new THREE.Mesh(this.lampGeo, this.redMat);
    red.position.set(-0.36, 1.52, -0.1);
    const mid = new THREE.Mesh(this.centerLampGeo, this.whiteStrobeMat);
    mid.position.set(0, 1.52, -0.1);
    const blue = new THREE.Mesh(this.lampGeo, this.blueMat);
    blue.position.set(0.36, 1.52, -0.1);

    const haloRed = new THREE.Sprite(this.redHaloMat);
    haloRed.position.set(-0.38, 1.56, -0.1);
    haloRed.scale.set(2.4, 2.4, 1);
    const haloBlue = new THREE.Sprite(this.blueHaloMat);
    haloBlue.position.set(0.38, 1.56, -0.1);
    haloBlue.scale.set(2.4, 2.4, 1);

    // Whip VHF police antenna
    const ant = new THREE.Mesh(this.antennaGeo, this.chromeMat);
    ant.position.set(0, 1.84, -1.48);

    // Four wheels with alloy rims grounded at y = 0 (center y = 0.35, radius = 0.35)
    for (const sx of [-0.94, 0.94]) {
      for (const sz of [-1.42, 1.42]) {
        const w = new THREE.Mesh(this.wheelGeo, this.tireMat);
        w.position.set(sx, 0.35, sz);
        const rim = new THREE.Mesh(this.rimGeo, this.chromeMat);
        w.add(rim);
        g.add(w);
      }
    }

    // Subtle ground strobe reflection pools
    const groundPoolRed = new THREE.Mesh(this.groundPoolGeo, this.redPoolMat);
    groundPoolRed.position.set(-2.2, 0.08, -0.1);
    const groundPoolBlue = new THREE.Mesh(this.groundPoolGeo, this.bluePoolMat);
    groundPoolBlue.position.set(2.2, 0.08, -0.1);
    g.add(groundPoolRed, groundPoolBlue);

    bodyPivot.add(
      body,
      doorBase,
      doorR,
      doorL,
      cab,
      roof,
      roofBadge,
      bumperF,
      bumperR,
      pbPostL,
      pbPostR,
      pbTop,
      pbMid,
      hlL,
      hlR,
      tlL,
      tlR,
      bar,
      red,
      mid,
      blue,
      haloRed,
      haloBlue,
      ant
    );

    return { group: g, bodyPivot, haloRed, haloBlue, groundPoolRed, groundPoolBlue };
  }

  private spawnPoliceUnit(
    px: number,
    pz: number,
    resolveWorldCollision?: (x: number, z: number, radius: number, entityY: number) => { x: number; z: number; collided: boolean }
  ): void {
    // Pick a dry connected road node between 110m and 320m away, spaced apart from existing units & clear of walls
    let chosenX = px + 180;
    let chosenZ = pz + 120;
    let bestScore = Infinity;
    for (let i = 0; i < this.roads.nodes.length; i++) {
      const n = this.roads.nodes[i];
      if (n.neighbors.length === 0) continue;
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
      const ny = roadDeckYAt(n.x, n.z) + ROAD_SURFACE_OFFSET;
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

    const visual = this.buildCruiserVisual();
    const wy = roadDeckYAt(chosenX, chosenZ) + ROAD_SURFACE_OFFSET;
    visual.group.position.set(chosenX, wy, chosenZ);
    this.group.add(visual.group);

    const initRoute = this.roads.findRoute(chosenX, chosenZ, px, pz);
    this.units.push({
      group: visual.group,
      bodyPivot: visual.bodyPivot,
      haloRed: visual.haloRed,
      haloBlue: visual.haloBlue,
      groundPoolRed: visual.groundPoolRed,
      groundPoolBlue: visual.groundPoolBlue,
      x: chosenX,
      y: Number.isFinite(wy) ? wy : WATER_LEVEL + 0.5,
      z: chosenZ,
      heading: Math.atan2(px - chosenX, pz - chosenZ),
      speed: 14,
      prevSpeed: 14,
      roll: 0,
      pitch: 0,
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
      route: initRoute,
      routeIdx: initRoute.length > 1 ? 1 : 0,
      routeTimer: 1.8,
    });
  }

  public update(
    dt: number,
    px: number,
    pz: number,
    inSafeZone: boolean,
    maxUnitsAllowed: number,
    resolveWorldCollision?: (x: number, z: number, radius: number, entityY: number) => { x: number; z: number; collided: boolean },
    playerHeading = 0
  ): { clearedWanted: boolean; playerHitIntensity: number; nearestUnitDist: number; nearestUnitPan: number } {
    // A transient invalid player transform should not propagate NaNs into police steering.
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      return { clearedWanted: false, playerHitIntensity: 0, nearestUnitDist: Infinity, nearestUnitPan: 0 };
    }
    const safeHeading = Number.isFinite(playerHeading) ? playerHeading : 0;
    const safeMaxUnits = Number.isFinite(maxUnitsAllowed) ? Math.max(0, Math.min(3, Math.floor(maxUnitsAllowed))) : 0;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    this.sirenClock += safeDt;

    // Rapid twin-pulse European/Turkish LED strobe cadence
    const cycle = (this.sirenClock * 5.2) % 2;
    const redOn = (cycle >= 0 && cycle < 0.35) || (cycle >= 0.45 && cycle < 0.8);
    const blueOn = (cycle >= 1.0 && cycle < 1.35) || (cycle >= 1.45 && cycle < 1.8);
    this.redMat.color.setHex(redOn ? 0xff1e2d : 0x3b0c10);
    this.blueMat.color.setHex(blueOn ? 0x2288ff : 0x0c2142);
    this.whiteStrobeMat.color.setHex(redOn && blueOn ? 0xffffff : 0x334155);
    this.redHaloMat.opacity = redOn ? 0.85 : 0.08;
    this.blueHaloMat.opacity = blueOn ? 0.85 : 0.08;
    this.redPoolMat.opacity = redOn ? 0.28 : 0.02;
    this.bluePoolMat.opacity = blueOn ? 0.28 : 0.02;

    if (this.wantedLevel === 0) {
      if (this.units.length > 0) this.despawnAllUnits();
      this.policeChasing = false;
      return { clearedWanted: false, playerHitIntensity: 0, nearestUnitDist: Infinity, nearestUnitPan: 0 };
    }

    if (inSafeZone) {
      this.wantedHeat = Math.max(0, this.wantedHeat - safeDt * 55);
      if (this.wantedHeat <= 1) {
        this.clearWanted();
        return { clearedWanted: true, playerHitIntensity: 0, nearestUnitDist: Infinity, nearestUnitPan: 0 };
      }
      this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
      return { clearedWanted: false, playerHitIntensity: 0, nearestUnitDist: Infinity, nearestUnitPan: 0 };
    }

    const targetUnits = Math.min(safeMaxUnits, this.wantedLevel <= 1 ? 1 : this.wantedLevel <= 3 ? 2 : 3);
    this.spawnCooldown -= safeDt;
    if (this.units.length < targetUnits && this.spawnCooldown <= 0) {
      this.spawnPoliceUnit(px, pz, resolveWorldCollision);
      this.spawnCooldown = 3.2;
    }

    let anyHasLos = false;
    let playerHitIntensity = 0;
    let nearestUnitDist = Infinity;
    let nearestUnitPan = 0;

    // Right vector perpendicular to player camera/heading for stereo siren panning [-1..1]
    const rightX = Math.cos(safeHeading);
    const rightZ = -Math.sin(safeHeading);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!Number.isFinite(u.x) || !Number.isFinite(u.z) || !Number.isFinite(u.heading) || !Number.isFinite(u.speed)) {
        const safe = this.roads.findSafeRoadPoint(px + 120, pz + 120);
        u.x = safe.x;
        u.z = safe.z;
        u.heading = safe.heading;
        u.speed = 10;
        u.prevSpeed = 10;
        u.avoidTimer = 0;
        u.wallHits = 0;
        u.detourX = null;
        u.detourZ = null;
        u.route = [];
        u.routeIdx = 0;
      }

      const dist = Math.hypot(px - u.x, pz - u.z);
      if (dist < nearestUnitDist) {
        nearestUnitDist = dist;
        const ux = (u.x - px) / Math.max(1, dist);
        const uz = (u.z - pz) / Math.max(1, dist);
        nearestUnitPan = ux * rightX + uz * rightZ;
      }

      const unitHasLos = dist < 155;
      if (unitHasLos) {
        anyHasLos = true;
        u.lastKnownX = px;
        u.lastKnownZ = pz;
        this.lastKnownX = px;
        this.lastKnownZ = pz;
      }

      const targetX = unitHasLos ? px : u.lastKnownX;
      const targetZ = unitHasLos ? pz : u.lastKnownZ;

      // Periodically refresh road-aware A* route across rivers/bridges/blocks when not directly next to player
      u.routeTimer -= safeDt;
      if (dist > 55 && (u.routeTimer <= 0 || u.route.length < 2)) {
        u.route = this.roads.findRoute(u.x, u.z, targetX, targetZ);
        u.routeIdx = u.route.length > 1 ? 1 : 0;
        u.routeTimer = 1.6 + Math.random() * 0.6;
      }
      while (u.routeIdx < u.route.length - 1) {
        const wp = u.route[u.routeIdx];
        if (Math.hypot(wp.x - u.x, wp.z - u.z) < 22) u.routeIdx++;
        else break;
      }

      if (u.detourX !== null && u.detourZ !== null) {
        if (Math.hypot(u.detourX - u.x, u.detourZ - u.z) < 12 || u.avoidTimer <= 0) {
          u.detourX = null;
          u.detourZ = null;
        }
      }

      // Direct intercept when close (<55m); road-following route when far or crossing water
      let goalX = targetX;
      let goalZ = targetZ;
      if (u.detourX !== null && u.detourZ !== null) {
        goalX = u.detourX;
        goalZ = u.detourZ;
      } else if (dist > 55 && u.route.length > 1 && u.routeIdx < u.route.length) {
        goalX = u.route[u.routeIdx].x;
        goalZ = u.route[u.routeIdx].z;
      }

      const dx = goalX - u.x;
      const dz = goalZ - u.z;
      const dGoal = Math.hypot(dx, dz) || 1;

      let targetYaw = Math.atan2(dx, dz);
      if (unitHasLos && this.units.length > 1 && dist > 18 && dist < 60 && u.detourX === null) {
        const flank = (i % 2 === 0 ? 1 : -1) * Math.min(0.26, 11 / dist);
        targetYaw += flank;
      }

      // Forward obstacle feeler probe before accelerating straight into a wall or deep water
      if (u.avoidTimer <= 0 && u.speed > 4) {
        const lookDist = Math.min(10, 4.8 + u.speed * 0.25);
        const fxProbe = u.x + Math.sin(u.heading) * lookDist;
        const fzProbe = u.z + Math.cos(u.heading) * lookDist;
        const probeWater = groundHeightAt(fxProbe, fzProbe) < WATER_LEVEL + 0.08 && !this.roads.isPointOnRoad(fxProbe, fzProbe, 3.0);
        const probeWall = resolveWorldCollision ? resolveWorldCollision(fxProbe, fzProbe, 1.55, u.y).collided : false;
        if (probeWall || probeWater) {
          const leftX = u.x + Math.sin(u.heading + 0.85) * (lookDist * 0.9);
          const leftZ = u.z + Math.cos(u.heading + 0.85) * (lookDist * 0.9);
          const rightXProbe = u.x + Math.sin(u.heading - 0.85) * (lookDist * 0.9);
          const rightZProbe = u.z + Math.cos(u.heading - 0.85) * (lookDist * 0.9);
          const leftBlocked =
            (resolveWorldCollision ? resolveWorldCollision(leftX, leftZ, 1.55, u.y).collided : false) ||
            (groundHeightAt(leftX, leftZ) < WATER_LEVEL + 0.08 && !this.roads.isPointOnRoad(leftX, leftZ, 3.0));
          const rightBlocked =
            (resolveWorldCollision ? resolveWorldCollision(rightXProbe, rightZProbe, 1.55, u.y).collided : false) ||
            (groundHeightAt(rightXProbe, rightZProbe) < WATER_LEVEL + 0.08 && !this.roads.isPointOnRoad(rightXProbe, rightZProbe, 3.0));
          u.avoidSide = !leftBlocked && rightBlocked ? 1 : !rightBlocked && leftBlocked ? -1 : u.avoidSide;
          u.avoidTimer = 0.65;
          if (probeWater) u.routeTimer = 0; // force re-route across bridge!
        }
      }

      if (u.avoidTimer > 0) {
        u.avoidTimer = Math.max(0, u.avoidTimer - safeDt);
        targetYaw = u.heading + u.avoidSide * 1.1;
      }

      let diff = targetYaw - u.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnCap = u.avoidTimer > 0 ? 3.4 * safeDt : 2.9 * safeDt;
      const yawDelta = Math.max(-turnCap, Math.min(turnCap, diff * 3.9 * safeDt));
      u.heading += yawDelta;

      const maxSpd = 18.5 + this.wantedLevel * 4.2;
      const sharpTurn = Math.abs(diff) > 0.75;
      const targetSpd = u.avoidTimer > 0 ? maxSpd * 0.56 : dGoal < 8 ? 5 : sharpTurn ? maxSpd * 0.7 : maxSpd;
      u.prevSpeed = u.speed;
      u.speed += (targetSpd - u.speed) * Math.min(1, safeDt * 3.6);

      let nextX = u.x + Math.sin(u.heading) * u.speed * safeDt;
      let nextZ = u.z + Math.cos(u.heading) * u.speed * safeDt;

      // Never allow police cruisers to plunge into open water off a pier/coastline
      if (groundHeightAt(nextX, nextZ) < WATER_LEVEL + 0.05 && !this.roads.isPointOnRoad(nextX, nextZ, 3.2)) {
        const safe = this.roads.findSafeRoadPoint(u.x, u.z);
        u.detourX = safe.x;
        u.detourZ = safe.z;
        u.avoidTimer = 1.6;
        u.routeTimer = 0;
        u.speed *= 0.2;
        nextX = u.x;
        nextZ = u.z;
      } else if (resolveWorldCollision) {
        const col = resolveWorldCollision(nextX, nextZ, 1.55, u.y);
        if (col.collided) {
          nextX = col.x;
          nextZ = col.z;
          u.speed *= 0.35;
          u.wallHits++;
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
          if (u.wallHits >= 6) {
            const probe = this.roads.findSafeRoadPoint(
              nextX + Math.sin(u.heading + u.avoidSide * 1.4) * 26,
              nextZ + Math.cos(u.heading + u.avoidSide * 1.4) * 26
            );
            u.detourX = probe.x;
            u.detourZ = probe.z;
            u.avoidTimer = 2.4;
            u.wallHits = 0;
            u.routeTimer = 0;
          }
        } else if (u.wallHits > 0) {
          u.wallHits = Math.max(0, u.wallHits - 1);
        }
      }

      u.x = clampToWorld(nextX, 8);
      u.z = clampToWorld(nextZ, 8);

      // Multi-unit separation so patrol cars fan out cleanly
      for (let j = 0; j < this.units.length; j++) {
        if (i === j) continue;
        const other = this.units[j];
        const sdx = u.x - other.x;
        const sdz = u.z - other.z;
        const sd = Math.hypot(sdx, sdz);
        const minSep = 4.8;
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

      // Ground accurately on canonical ROAD_SURFACE_OFFSET (+0.26m) — zero sunken wheels!
      const onRoad = this.roads.isPointOnRoad(u.x, u.z, 3.2);
      const targetY = onRoad
        ? roadDeckYAt(u.x, u.z) + ROAD_SURFACE_OFFSET
        : Math.max(WATER_LEVEL + 0.25, groundHeightAt(u.x, u.z));
      u.y = Number.isFinite(targetY) ? targetY : WATER_LEVEL + 0.35;

      // Safe stuck recovery onto nearest road segment
      const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
      if (moved < 0.05) {
        u.stuckTimer += safeDt;
        if (u.stuckTimer > 2.2) {
          const safe = this.roads.findSafeRoadPoint(u.x, u.z);
          u.x = safe.x;
          u.z = safe.z;
          u.heading = safe.heading;
          u.stuckTimer = 0;
          u.wallHits = 0;
          u.detourX = null;
          u.detourZ = null;
          u.routeTimer = 0;
        }
      } else {
        u.stuckTimer = 0;
      }
      u.prevX = u.x;
      u.prevZ = u.z;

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

      // Subtle realistic suspension pitch & body roll during turns/braking
      const accel = (u.speed - u.prevSpeed) / safeDt;
      const targetPitch = Math.max(-0.055, Math.min(0.055, -accel * 0.0045));
      const targetRoll = Math.max(-0.07, Math.min(0.07, (yawDelta / safeDt) * Math.min(1, u.speed / 16) * 0.045));
      u.pitch = THREE.MathUtils.damp(u.pitch, targetPitch, 9, safeDt);
      u.roll = THREE.MathUtils.damp(u.roll, targetRoll, 9, safeDt);
      u.bodyPivot.rotation.set(u.pitch, 0, u.roll);
      u.haloRed.visible = redOn;
      u.haloBlue.visible = blueOn;
      u.groundPoolRed.visible = redOn;
      u.groundPoolBlue.visible = blueOn;

      u.group.position.set(u.x, u.y, u.z);
      u.group.rotation.y = u.heading;
    }

    this.policeChasing = anyHasLos;

    if (anyHasLos) {
      this.losTimer = 0;
    } else {
      this.losTimer += safeDt;
      if (this.losTimer > 3.5) {
        this.wantedHeat = Math.max(0, this.wantedHeat - safeDt * (11 + (6 - this.wantedLevel) * 2));
        if (this.wantedHeat <= 1) {
          this.clearWanted();
          return { clearedWanted: true, playerHitIntensity: 0, nearestUnitDist: Infinity, nearestUnitPan: 0 };
        }
        this.wantedLevel = Math.max(1, Math.min(5, Math.ceil(this.wantedHeat / 100)));
      }
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      if (Math.hypot(this.units[i].x - px, this.units[i].z - pz) > 620) {
        const removed = this.units.splice(i, 1)[0];
        this.group.remove(removed.group);
      }
    }

    return { clearedWanted: false, playerHitIntensity, nearestUnitDist, nearestUnitPan };
  }

  public getLastKnownPos(): { x: number; z: number } {
    return { x: this.lastKnownX, z: this.lastKnownZ };
  }

  public dispose(): void {
    this.despawnAllUnits();
    this.bodyGeo.dispose();
    this.doorBaseGeo.dispose();
    this.doorPanelGeo.dispose();
    this.cabGeo.dispose();
    this.roofGeo.dispose();
    this.roofBadgeGeo.dispose();
    this.bumperGeo.dispose();
    this.pushBarCrossGeo.dispose();
    this.pushBarPostGeo.dispose();
    this.barGeo.dispose();
    this.lampGeo.dispose();
    this.centerLampGeo.dispose();
    this.headLightGeo.dispose();
    this.tailLightGeo.dispose();
    this.antennaGeo.dispose();
    this.wheelGeo.dispose();
    this.rimGeo.dispose();
    this.groundPoolGeo.dispose();
    this.doorTex.dispose();
    this.roofTex.dispose();
    this.haloTex.dispose();
    this.navyMat.dispose();
    this.whiteMat.dispose();
    this.doorLiveryMat.dispose();
    this.roofLiveryMat.dispose();
    this.glassMat.dispose();
    this.trimMat.dispose();
    this.chromeMat.dispose();
    this.tireMat.dispose();
    this.headMat.dispose();
    this.tailMat.dispose();
    this.redMat.dispose();
    this.blueMat.dispose();
    this.whiteStrobeMat.dispose();
    this.redHaloMat.dispose();
    this.blueHaloMat.dispose();
    this.redPoolMat.dispose();
    this.bluePoolMat.dispose();
  }
}
