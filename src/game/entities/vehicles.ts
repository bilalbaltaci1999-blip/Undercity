import * as THREE from 'three';
import { InputState, VEHICLE_SPECS, VehicleKind, VehicleSpec } from '../types';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { WATER_LEVEL, clampToWorld } from '../world/worldConfig';
import { WorldManager } from '../world/worldManager';

export class DrivableVehicle {
  public readonly id: string;
  public readonly kind: VehicleKind;
  public readonly spec: VehicleSpec;
  public readonly group = new THREE.Group();
  public x: number;
  public y: number;
  public z: number;
  public heading: number;
  public speed = 0; // signed forward m/s
  public steerAngle = 0;
  public leanAngle = 0; // dedicated motorcycle bank/lean
  public pitchAngle = 0;
  public rollAngle = 0;
  public occupied = false;
  public surfaceLabel = 'Asfalt';

  private readonly bodyTiltGroup = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly frontWheelPivots: THREE.Group[] = [];
  private readonly handlebarPivot = new THREE.Group();
  private readonly paintMaterials: THREE.MeshPhysicalMaterial[] = [];
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly headLightMat: THREE.MeshStandardMaterial;
  private readonly headBeamMat: THREE.MeshBasicMaterial;
  private readonly headBeams: THREE.Mesh[] = [];
  private paintHex: number;

  constructor(
    id: string,
    kind: VehicleKind,
    x: number,
    z: number,
    heading: number,
    colorHex: number,
    contactShadowTex: THREE.Texture
  ) {
    this.id = id;
    this.kind = kind;
    this.spec = VEHICLE_SPECS[kind];
    this.x = x;
    this.z = z;
    this.y = Math.max(WATER_LEVEL + 0.3, groundHeightAt(x, z)) + 0.25;
    this.heading = heading;
    this.paintHex = colorHex;

    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x5c1111,
      emissive: new THREE.Color(0xff1e1e),
      emissiveIntensity: 0.2,
      roughness: 0.3,
    });
    this.headLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: new THREE.Color(0xfff0c4),
      emissiveIntensity: 0.4,
      roughness: 0.15,
    });
    this.headBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfff0c4,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.group.add(this.bodyTiltGroup);
    this.buildModel(colorHex, contactShadowTex);
    this.syncTransform();
  }

  private createWheel(radius: number, width: number): THREE.Mesh {
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 16);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x181a1e,
      roughness: 0.88,
      metalness: 0.08,
    });
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.02, 10).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xaab2bd, roughness: 0.28, metalness: 0.88 })
    );
    tire.add(rim);
    tire.castShadow = true;
    return tire;
  }

  private buildModel(colorHex: number, shadowTex: THREE.Texture): void {
    const paint = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.24,
      metalness: 0.68,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    this.paintMaterials.push(paint);

    const trim = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.6, metalness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x121b26,
      roughness: 0.08,
      metalness: 0.92,
      transparent: true,
      opacity: 0.88,
    });

    if (this.kind === 'moto') {
      // Dedicated multi-part Street Motorcycle (Apex R1)
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 1.38), trim);
      frame.position.set(0, 0.54, 0);
      frame.castShadow = true;
      this.bodyTiltGroup.add(frame);

      const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.82), paint);
      fairing.position.set(0, 0.72, 0.34);
      fairing.rotation.x = 0.16;
      fairing.castShadow = true;
      this.bodyTiltGroup.add(fairing);

      const tank = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.58), paint);
      tank.position.set(0, 0.82, -0.02);
      this.bodyTiltGroup.add(tank);

      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.62), trim);
      seat.position.set(0, 0.74, -0.45);
      this.bodyTiltGroup.add(seat);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.44), paint);
      tail.position.set(0, 0.84, -0.82);
      tail.rotation.x = -0.25;
      this.bodyTiltGroup.add(tail);

      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.65, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8f98a6, roughness: 0.25, metalness: 0.9 }));
      exhaust.position.set(0.22, 0.42, -0.58);
      this.bodyTiltGroup.add(exhaust);

      // Windshield
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.04), glass);
      shield.position.set(0, 0.96, 0.58);
      shield.rotation.x = -0.55;
      this.bodyTiltGroup.add(shield);

      // Headlight & brake light
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.06), this.headLightMat);
      hl.position.set(0, 0.76, 0.76);
      this.bodyTiltGroup.add(hl);
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.05), this.brakeLightMat);
      bl.position.set(0, 0.85, -1.04);
      this.bodyTiltGroup.add(bl);

      // Handlebar pivot
      this.handlebarPivot.position.set(0, 0.9, 0.48);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.05), trim);
      this.handlebarPivot.add(bar);
      this.bodyTiltGroup.add(this.handlebarPivot);

      // Front & rear wheels
      const fwPivot = new THREE.Group();
      fwPivot.position.set(0, 0.34, 0.74);
      const fw = this.createWheel(0.34, 0.14);
      fwPivot.add(fw);
      this.wheels.push(fw);
      this.frontWheelPivots.push(fwPivot);
      this.bodyTiltGroup.add(fwPivot);

      const rw = this.createWheel(0.35, 0.19);
      rw.position.set(0, 0.35, -0.74);
      this.wheels.push(rw);
      this.bodyTiltGroup.add(rw);

      // Single headlight beam cone
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 16), this.headBeamMat);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(0, 0.18, 8.8);
      this.headBeams.push(beam);
      this.group.add(beam);

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 2.7),
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      this.group.add(shadow);
      return;
    }

    // Coupe / Sedan composite body
    const isCoupe = this.kind === 'coupe';
    const len = this.spec.length;
    const wid = this.spec.width;

    // 1. Lower chassis skirt
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(wid, 0.36, len), trim);
    chassis.position.y = 0.44;
    chassis.castShadow = true;
    this.bodyTiltGroup.add(chassis);

    // 2. Sculpted main body hull
    const hull = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.04, isCoupe ? 0.44 : 0.52, len - 0.12), paint);
    hull.position.y = isCoupe ? 0.72 : 0.78;
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.bodyTiltGroup.add(hull);

    // 3. Cabin greenhouse & roof
    const cabLen = isCoupe ? len * 0.46 : len * 0.55;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.24, isCoupe ? 0.42 : 0.5, cabLen), glass);
    cab.position.set(0, isCoupe ? 1.1 : 1.24, isCoupe ? -0.26 : -0.14);
    cab.castShadow = true;
    this.bodyTiltGroup.add(cab);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.3, 0.08, cabLen - 0.34), paint);
    roof.position.set(0, isCoupe ? 1.32 : 1.5, isCoupe ? -0.28 : -0.14);
    this.bodyTiltGroup.add(roof);

    // 4. Coupe rear spoiler
    if (isCoupe) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.16, 0.06, 0.28), trim);
      wing.position.set(0, 1.1, -len * 0.45);
      this.bodyTiltGroup.add(wing);
      const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.16), trim);
      strutL.position.set(-0.55, 0.98, -len * 0.45);
      const strutR = strutL.clone();
      strutR.position.x = 0.55;
      this.bodyTiltGroup.add(strutL, strutR);
    }

    // 5. Front & rear bumpers / grille accents
    const grille = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.62, 0.22, 0.08), trim);
    grille.position.set(0, 0.55, len * 0.5 - 0.04);
    this.bodyTiltGroup.add(grille);

    // 6. Headlights & taillights
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.08), this.headLightMat);
      hl.position.set(sx * (wid * 0.35), 0.72, len * 0.495);
      this.bodyTiltGroup.add(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.08), this.brakeLightMat);
      tl.position.set(sx * (wid * 0.32), 0.76, -len * 0.495);
      this.bodyTiltGroup.add(tl);
    }

    // 7. Side mirrors
    for (const sx of [-1, 1]) {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.14), paint);
      mir.position.set(sx * (wid * 0.5 + 0.04), 0.98, 0.45);
      this.bodyTiltGroup.add(mir);
    }

    // 8. Four Wheels (front pair pivoted for steering)
    const wheelZ = len * 0.31;
    const wheelX = wid * 0.48;
    const wRad = 0.36;
    for (const sx of [-1, 1]) {
      const fwPivot = new THREE.Group();
      fwPivot.position.set(sx * wheelX, wRad, wheelZ);
      const fw = this.createWheel(wRad, 0.24);
      fwPivot.add(fw);
      this.wheels.push(fw);
      this.frontWheelPivots.push(fwPivot);
      this.group.add(fwPivot);

      const rw = this.createWheel(wRad, 0.26);
      rw.position.set(sx * wheelX, wRad, -wheelZ);
      this.wheels.push(rw);
      this.group.add(rw);
    }

    // 9. Nighttime headlight beam planes
    for (const sx of [-0.62, 0.62]) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 18), this.headBeamMat);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(sx, 0.18, len * 0.5 + 9);
      this.headBeams.push(beam);
      this.group.add(beam);
    }

    // 10. Ground contact shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(wid + 1.2, len + 1.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.58 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.group.add(shadow);
  }

  public setPaint(hex: number): void {
    this.paintHex = hex;
    for (const m of this.paintMaterials) {
      m.color.setHex(hex);
    }
  }

  public getPaint(): number {
    return this.paintHex;
  }

  public update(
    dt: number,
    input: InputState | null,
    world: WorldManager,
    nightFactor: number,
    isRaining: boolean,
    trafficCheck?: (x: number, z: number, radius: number) => { hit: boolean; pushX: number; pushZ: number }
  ): { impact: number; isDrifting: boolean; isOffroad: boolean } {
    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let handbrake = false;

    if (this.occupied && input) {
      throttle = Math.max(input.forward, Math.max(0, input.joyY));
      brake = Math.max(input.backward, Math.max(0, -input.joyY));
      steerInput = input.left - input.right - input.joyX;
      steerInput = Math.max(-1, Math.min(1, steerInput));
      handbrake = input.handbrake;
    }

    // Surface type detection (Raceway / Asphalt / Wet Asphalt / Off-road)
    const roadInfo = world.roads.distanceToNearestRoad(this.x, this.z);
    const onRoad = roadInfo.dist <= 3.5;
    const isRace = onRoad && roadInfo.segment?.kind === 'race';
    const isOffroad = !onRoad;
    this.surfaceLabel = isRace
      ? 'Yarış Pisti'
      : isOffroad
        ? 'Toprak / Kumsal'
        : isRaining
          ? 'Islak Asfalt'
          : 'Asfalt';

    const surfaceGrip = isRace ? 1.12 : isOffroad ? 0.68 : isRaining ? 0.78 : 1.0;

    // Longitudinal acceleration / reverse / braking
    let accel = 0;
    if (throttle > 0.05) {
      accel = this.spec.accel * throttle * surfaceGrip;
    } else if (brake > 0.05) {
      if (this.speed > 1.2) {
        accel = -this.spec.brake * brake * surfaceGrip;
      } else {
        accel = -this.spec.accel * 0.48 * brake; // reverse gear
      }
    }

    this.speed += accel * dt;

    // Aerodynamic + rolling drag
    const baseDrag = isOffroad ? 1.85 : 0.85;
    const drag = this.occupied ? (handbrake ? 4.8 : baseDrag) : 3.2;
    if (throttle < 0.05 && brake < 0.05) {
      this.speed = THREE.MathUtils.damp(this.speed, 0, drag, dt);
    } else if (handbrake) {
      this.speed = THREE.MathUtils.damp(this.speed, 0, 3.6, dt);
    }
    const maxAllowed = isOffroad ? this.spec.maxSpeed * 0.78 : this.spec.maxSpeed;
    this.speed = Math.max(-14, Math.min(maxAllowed, this.speed));

    // Steering & motorcycle lean physics
    const targetSteer = steerInput * (this.kind === 'moto' ? 0.48 : 0.54);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 9, dt);

    const speedRatio = Math.min(1, Math.abs(this.speed) / 28);
    const turnDir = this.speed >= -0.2 ? 1 : -1;
    const minTurnFactor = Math.min(1, Math.abs(this.speed) / 2.2);
    const turnRate =
      this.spec.turnRate *
      (handbrake ? 1.48 : 1.0) *
      (1 - speedRatio * (this.kind === 'moto' ? 0.25 : 0.38));

    this.heading += this.steerAngle * turnRate * minTurnFactor * turnDir * dt;

    // Move along heading
    const vx = Math.sin(this.heading) * this.speed;
    const vz = Math.cos(this.heading) * this.speed;
    let nextX = clampToWorld(this.x + vx * dt, 90);
    let nextZ = clampToWorld(this.z + vz * dt, 90);

    // Building AABB + Live AI Traffic collision response
    let impact = 0;
    const colRadius = this.kind === 'moto' ? 0.72 : 1.48;
    const col = world.resolveCollisions(nextX, nextZ, colRadius, this.y);
    if (col.collided) {
      impact = Math.max(impact, Math.min(1, Math.abs(this.speed) / 26));
      this.speed *= -0.28;
    }
    nextX = col.x;
    nextZ = col.z;

    if (this.occupied && trafficCheck) {
      const tCol = trafficCheck(nextX, nextZ, colRadius);
      if (tCol.hit) {
        impact = Math.max(impact, Math.min(1, Math.abs(this.speed) / 22));
        nextX += tCol.pushX;
        nextZ += tCol.pushZ;
        this.speed *= 0.45;
      }
    }

    this.x = nextX;
    this.z = nextZ;

    // Ground & bridge deck height follow
    const targetY = onRoad
      ? roadDeckYAt(this.x, this.z) + 0.1
      : Math.max(WATER_LEVEL + 0.2, groundHeightAt(this.x, this.z));
    this.y = THREE.MathUtils.damp(this.y, targetY, 16, dt);

    const isDrifting =
      this.occupied &&
      Math.abs(this.speed) > 9 &&
      (handbrake || Math.abs(this.steerAngle) > 0.36 || isOffroad);

    // Suspension pitch/roll & dedicated motorcycle banking lean
    if (this.kind === 'moto') {
      const targetLean = -this.steerAngle * (0.35 + speedRatio * 0.75) * minTurnFactor;
      this.leanAngle = THREE.MathUtils.damp(this.leanAngle, targetLean, 9.5, dt);
      this.rollAngle = this.leanAngle;
      this.pitchAngle = THREE.MathUtils.damp(this.pitchAngle, -accel * 0.0045, 7, dt);
    } else {
      this.rollAngle = THREE.MathUtils.damp(
        this.rollAngle,
        -this.steerAngle * speedRatio * 0.075,
        8,
        dt
      );
      this.pitchAngle = THREE.MathUtils.damp(this.pitchAngle, -accel * 0.0038, 7, dt);
    }

    // Rotate wheels & steer front wheel pivots/handlebars
    const wheelSpin = (this.speed * dt) / 0.36;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotation.x += wheelSpin;
    }
    for (let i = 0; i < this.frontWheelPivots.length; i++) {
      this.frontWheelPivots[i].rotation.y = this.steerAngle * 0.78;
    }
    this.handlebarPivot.rotation.y = this.steerAngle * 0.82;

    // Headlights & brake lights
    const braking = (this.occupied && (brake > 0.1 || handbrake)) || (!this.occupied && Math.abs(this.speed) > 0.5);
    this.brakeLightMat.emissiveIntensity = braking ? 2.8 : 0.25 + nightFactor * 0.55;
    this.headLightMat.emissiveIntensity = 0.25 + nightFactor * 2.6;
    this.headBeamMat.opacity = this.occupied && nightFactor > 0.25 ? (nightFactor - 0.25) * 0.19 : 0;

    this.syncTransform();
    return { impact, isDrifting, isOffroad };
  }

  public syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.heading;
    this.bodyTiltGroup.rotation.x = this.pitchAngle;
    this.bodyTiltGroup.rotation.z = this.rollAngle;
  }

  public getGearLabel(): string {
    if (this.speed < -0.5) return 'R';
    const kmh = Math.abs(this.speed * 3.6);
    if (kmh < 2) return 'N';
    if (kmh < 32) return '1';
    if (kmh < 68) return '2';
    if (kmh < 105) return '3';
    if (kmh < 148) return '4';
    if (kmh < 185) return '5';
    return '6';
  }
}
