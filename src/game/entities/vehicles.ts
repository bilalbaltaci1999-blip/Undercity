import * as THREE from 'three';
import {
  ACCENT_SWATCHES,
  CharacterAppearance,
  InputState,
  OUTFIT_PRESETS,
  VEHICLE_SPECS,
  VehicleKind,
  VehicleSpec,
} from '../types';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { ROAD_SURFACE_OFFSET, WATER_LEVEL, clampToWorld } from '../world/worldConfig';
import { WorldManager } from '../world/worldManager';

const plateTexCache = new Map<string, THREE.CanvasTexture>();

function getLicensePlateTexture(text: string): THREE.CanvasTexture {
  const existing = plateTexCache.get(text);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2f2ee';
  ctx.fillRect(0, 0, 256, 64);
  // TR-inspired left strip
  ctx.fillStyle = '#1b4a9c';
  ctx.fillRect(0, 0, 34, 64);
  ctx.fillStyle = '#f2f2ee';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('UC', 17, 42);
  // Subtle crimson corner bar
  ctx.fillStyle = '#e53945';
  ctx.fillRect(0, 0, 34, 12);
  // Outer thin border
  ctx.strokeStyle = '#171a20';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 251, 59);
  // Plate text
  ctx.fillStyle = '#171a20';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 145, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateTexCache.set(text, tex);
  return tex;
}

function makeExtrudedSideProfile(
  pts: Array<[number, number]>,
  width: number,
  bevelSize = 0.05,
  bevelThickness = 0.05
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const depth = Math.max(0.08, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });
  // Center extrusion thickness on X=0 and map shape +X to vehicle forward (+Z)
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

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
  public health = 100;

  private readonly bodyTiltGroup = new THREE.Group();
  private damageRollBias = 0;
  private damagePitchBias = 0;
  private riderGroup: THREE.Group | null = null;
  private riderJacketMat: THREE.MeshStandardMaterial | null = null;
  private riderPantsMat: THREE.MeshStandardMaterial | null = null;
  private riderAccentMat: THREE.MeshStandardMaterial | null = null;
  private damageFlickerClock = 0;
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
      emissive: new THREE.Color(0xe53945),
      emissiveIntensity: 0.28,
      roughness: 0.22,
    });
    this.headLightMat = new THREE.MeshStandardMaterial({
      color: 0xf9fafb,
      emissive: new THREE.Color(0xfff4d6),
      emissiveIntensity: 0.55,
      roughness: 0.12,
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
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x171a20,
      roughness: 0.86,
      metalness: 0.06,
    });
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xaeb5be,
      roughness: 0.22,
      metalness: 0.9,
    });
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0x1e232b,
      roughness: 0.45,
      metalness: 0.75,
    });
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x6c737d,
      roughness: 0.35,
      metalness: 0.85,
    });
    const caliperMat = new THREE.MeshStandardMaterial({
      color: 0xe53945,
      roughness: 0.32,
      metalness: 0.5,
    });

    // Dark recessed wheel barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width * 0.96, 16).rotateZ(Math.PI / 2),
      barrelMat
    );
    tire.add(barrel);

    // Metallic rim outer lip ring (both faces)
    for (const sx of [-1, 1]) {
      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.63, radius * 0.055, 6, 18),
        rimMat
      );
      lip.rotation.y = Math.PI * 0.5;
      lip.position.x = sx * (width * 0.48);
      tire.add(lip);
    }

    // Brake disc rotor inside rim
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, width * 0.25, 14).rotateZ(Math.PI / 2),
      rotorMat
    );
    tire.add(rotor);

    // 5-spoke alloy rim crossbars
    const spokeGeo = new THREE.BoxGeometry(width + 0.015, radius * 0.13, radius * 1.18);
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.rotation.x = (i / 5) * Math.PI * 2;
      sp.scale.set(1, 1, 0.52);
      const ang = (i / 5) * Math.PI * 2;
      sp.position.set(0, Math.cos(ang) * radius * 0.31, Math.sin(ang) * radius * 0.31);
      sp.rotation.x = ang;
      tire.add(sp);
    }

    // Center hub cap + subtle crimson bolt dot
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.17, radius * 0.17, width + 0.03, 12).rotateZ(Math.PI / 2),
      barrelMat
    );
    tire.add(hub);
    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.08, radius * 0.08, width + 0.04, 10).rotateZ(Math.PI / 2),
      caliperMat
    );
    tire.add(badge);

    return tire;
  }

  private addLicensePlate(parent: THREE.Object3D, text: string, x: number, y: number, z: number, facingFront: boolean, scale = 1): void {
    const tex = getLicensePlateTexture(text);
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.54 * scale, 0.14 * scale, 0.025),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.15 })
    );
    plate.position.set(x, y, z);
    if (!facingFront) plate.rotation.y = Math.PI;
    parent.add(plate);
  }

  private buildModel(colorHex: number, shadowTex: THREE.Texture): void {
    const paint = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.2,
      metalness: 0.72,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    this.paintMaterials.push(paint);

    const trim = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.56, metalness: 0.45 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x20252d, roughness: 0.36, metalness: 0.62 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.16, metalness: 0.96 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x101822,
      roughness: 0.06,
      metalness: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.9,
    });

    if (this.kind === 'moto') {
      // Sculpted Street Superbike (Apex R1)
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 1.32), carbon);
      chassis.position.set(0, 0.54, -0.04);
      chassis.castShadow = true;
      this.bodyTiltGroup.add(chassis);

      // Sculpted aerodynamic fairing + fuel tank profile
      const bodyGeo = makeExtrudedSideProfile(
        [
          [-0.95, 0.76],
          [-0.55, 0.7],
          [-0.22, 0.7],
          [-0.08, 0.88],
          [0.24, 0.92],
          [0.54, 0.82],
          [0.72, 0.66],
          [0.45, 0.46],
          [-0.1, 0.42],
          [-0.45, 0.62],
          [-0.98, 0.86],
        ],
        0.38,
        0.045,
        0.045
      );
      const bodyMesh = new THREE.Mesh(bodyGeo, paint);
      bodyMesh.castShadow = true;
      this.bodyTiltGroup.add(bodyMesh);

      // Lower belly pan
      const belly = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.84), trim);
      belly.position.set(0, 0.4, 0.08);
      this.bodyTiltGroup.add(belly);

      // Stepped rider seat
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.52), trim);
      seat.position.set(0, 0.74, -0.4);
      this.bodyTiltGroup.add(seat);

      // Seated 3D Motorcycle Rider (visible when mounted; leans dynamically with bike)
      const rider = new THREE.Group();
      const riderJacketMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.56, metalness: 0.14 });
      const riderPantsMat = new THREE.MeshStandardMaterial({ color: 0x202736, roughness: 0.84, metalness: 0.05 });
      const riderAccentMat = new THREE.MeshStandardMaterial({ color: 0xe53945, roughness: 0.4, metalness: 0.28 });
      const helmetMat = new THREE.MeshStandardMaterial({ color: 0x12151b, roughness: 0.2, metalness: 0.65 });
      const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x090d14, roughness: 0.06, metalness: 0.92, clearcoat: 1.0 });
      const gloveMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.7 });
      this.riderJacketMat = riderJacketMat;
      this.riderPantsMat = riderPantsMat;
      this.riderAccentMat = riderAccentMat;

      // Pelvis & forward-leaning athletic torso
      const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.26), riderPantsMat);
      pelvis.position.set(0, 0.84, -0.34);
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.48, 10), riderJacketMat);
      torso.scale.set(1.18, 1, 0.82);
      torso.position.set(0, 1.09, -0.17);
      torso.rotation.x = 0.58;
      torso.castShadow = true;
      const spineStripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.04), riderAccentMat);
      spineStripe.position.set(0, 1.12, -0.29);
      spineStripe.rotation.x = 0.58;

      // Helmet + reflective visor + racing accent crest
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), helmetMat);
      helmet.scale.set(0.96, 1.04, 1.12);
      helmet.position.set(0, 1.38, -0.02);
      helmet.castShadow = true;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.095, 0.1), visorMat);
      visor.position.set(0, 1.37, 0.09);
      visor.rotation.x = 0.25;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, 0.24), riderAccentMat);
      crest.position.set(0, 1.5, -0.04);
      crest.rotation.x = 0.35;

      // Arms reaching forward onto handlebars + gloved hands
      for (const sx of [-1, 1]) {
        const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.32, 8), riderJacketMat);
        upperArm.position.set(sx * 0.22, 1.15, 0.04);
        upperArm.rotation.x = 0.92;
        upperArm.rotation.z = sx * 0.2;
        const foreArm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.28, 8), riderJacketMat);
        foreArm.position.set(sx * 0.28, 1.0, 0.29);
        foreArm.rotation.x = 1.25;
        foreArm.rotation.z = sx * -0.15;
        const glove = new THREE.Mesh(new THREE.SphereGeometry(0.048, 7, 6), gloveMat);
        glove.position.set(sx * 0.31, 0.92, 0.44);

        // Thigh, shin & riding boot on footpeg
        const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.38, 8), riderPantsMat);
        thigh.position.set(sx * 0.18, 0.77, -0.16);
        thigh.rotation.x = -1.18;
        thigh.rotation.z = sx * -0.22;
        const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.052, 0.36, 8), riderPantsMat);
        shin.position.set(sx * 0.23, 0.56, -0.2);
        shin.rotation.x = 0.62;
        const boot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.22), gloveMat);
        boot.position.set(sx * 0.24, 0.41, -0.29);

        rider.add(upperArm, foreArm, glove, thigh, shin, boot);
      }

      rider.add(pelvis, torso, spineStripe, helmet, visor, crest);
      rider.visible = false;
      this.riderGroup = rider;
      this.bodyTiltGroup.add(rider);

      // Dual brushed-steel angled exhausts
      for (const sx of [-1, 1]) {
        const exhaust = new THREE.Mesh(
          new THREE.CylinderGeometry(0.048, 0.062, 0.62, 10).rotateX(Math.PI * 0.5),
          chrome
        );
        exhaust.position.set(sx * 0.21, 0.46, -0.56);
        exhaust.rotation.x = -0.22;
        this.bodyTiltGroup.add(exhaust);

        // Side engine slider / mirror stalk
        const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.03), trim);
        stalk.position.set(sx * 0.24, 0.95, 0.5);
        stalk.rotation.z = sx * -0.45;
        this.bodyTiltGroup.add(stalk);
        const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.04), paint);
        mirror.position.set(sx * 0.3, 1.0, 0.5);
        this.bodyTiltGroup.add(mirror);
      }

      // Rear fender hugger + license plate
      const hugger = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.38), trim);
      hugger.position.set(0, 0.68, -0.96);
      hugger.rotation.x = 0.55;
      this.bodyTiltGroup.add(hugger);
      this.addLicensePlate(this.bodyTiltGroup, 'UC 34 R1', 0, 0.63, -1.12, false, 0.52);

      // Tinted curved windscreen
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.035), glass);
      shield.position.set(0, 0.98, 0.54);
      shield.rotation.x = -0.62;
      this.bodyTiltGroup.add(shield);

      // Split LED headlights & sleek tail light bar
      for (const sx of [-1, 1]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.065, 0.06), this.headLightMat);
        hl.position.set(sx * 0.11, 0.72, 0.73);
        this.bodyTiltGroup.add(hl);
      }
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.05), this.brakeLightMat);
      bl.position.set(0, 0.84, -1.01);
      this.bodyTiltGroup.add(bl);

      // Handlebar pivot with dual chrome front forks turning together
      this.handlebarPivot.position.set(0, 0.9, 0.46);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.76, 8).rotateZ(Math.PI * 0.5), trim);
      this.handlebarPivot.add(bar);
      for (const sx of [-1, 1]) {
        const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.64, 8), chrome);
        fork.position.set(sx * 0.11, -0.28, 0.15);
        fork.rotation.x = -0.44;
        this.handlebarPivot.add(fork);
      }
      const fwPivot = new THREE.Group();
      fwPivot.position.set(0, -0.56, 0.28);
      const fw = this.createWheel(0.34, 0.14);
      fwPivot.add(fw);
      this.wheels.push(fw);
      this.handlebarPivot.add(fwPivot);
      this.bodyTiltGroup.add(this.handlebarPivot);

      const rw = this.createWheel(0.35, 0.2);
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

    // Sleek Aerodynamic Coupe / Executive Sedan
    const isCoupe = this.kind === 'coupe';
    const len = this.spec.length;
    const wid = this.spec.width;
    const halfL = len * 0.5;

    // 1. Sculpted main body shell (beveled ExtrudeGeometry side profile)
    const bodyProfile: Array<[number, number]> = isCoupe
      ? [
          [-halfL, 0.36],
          [-halfL + 0.06, 0.86],
          [-halfL + 0.55, 0.94],
          [0.35, 0.96],
          [halfL - 0.7, 0.85],
          [halfL - 0.12, 0.66],
          [halfL, 0.44],
          [halfL - 0.08, 0.29],
          [-halfL + 0.12, 0.29],
        ]
      : [
          [-halfL, 0.38],
          [-halfL + 0.08, 0.94],
          [-halfL + 0.72, 1.0],
          [0.65, 1.01],
          [halfL - 0.58, 0.92],
          [halfL - 0.08, 0.72],
          [halfL, 0.46],
          [halfL - 0.08, 0.32],
          [-halfL + 0.1, 0.32],
        ];
    const bodyMesh = new THREE.Mesh(makeExtrudedSideProfile(bodyProfile, wid - 0.04, 0.055, 0.055), paint);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.bodyTiltGroup.add(bodyMesh);

    // 2. Sculpted dark glass greenhouse cabin (fastback coupe vs executive sedan)
    const cabProfile: Array<[number, number]> = isCoupe
      ? [
          [-halfL + 0.68, 0.92],
          [-halfL + 1.35, 1.31],
          [0.12, 1.33],
          [halfL - 0.85, 0.91],
        ]
      : [
          [-halfL + 0.78, 0.98],
          [-halfL + 1.18, 1.48],
          [0.42, 1.48],
          [halfL - 0.82, 0.96],
        ];
    const cabMesh = new THREE.Mesh(makeExtrudedSideProfile(cabProfile, wid - 0.28, 0.045, 0.045), glass);
    cabMesh.castShadow = true;
    this.bodyTiltGroup.add(cabMesh);

    // Painted sleek roof panel on top of greenhouse
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(wid - 0.4, 0.065, isCoupe ? len * 0.28 : len * 0.34),
      paint
    );
    roof.position.set(0, isCoupe ? 1.34 : 1.5, isCoupe ? -0.32 : -0.14);
    this.bodyTiltGroup.add(roof);

    // 3. Lower aerodynamic side skirts, front splitter & rear diffuser
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(wid + 0.02, 0.1, len - 0.36), carbon);
    skirt.position.set(0, 0.31, 0);
    this.bodyTiltGroup.add(skirt);

    const splitter = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.06, 0.07, 0.24), carbon);
    splitter.position.set(0, 0.3, halfL - 0.04);
    this.bodyTiltGroup.add(splitter);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.22, 0.16, 0.14), carbon);
    diffuser.position.set(0, 0.36, -halfL + 0.02);
    this.bodyTiltGroup.add(diffuser);

    // 4. Twin chrome exhaust tips
    for (const sx of [-0.52, -0.38, 0.38, 0.52]) {
      if (!isCoupe && Math.abs(sx) === 0.38) continue;
      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10).rotateX(Math.PI * 0.5),
        chrome
      );
      tip.position.set(sx, 0.36, -halfL - 0.02);
      this.bodyTiltGroup.add(tip);
    }

    // 5. Rear wing (coupe GT) or subtle trunk lip spoiler (sedan)
    if (isCoupe) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.12, 0.055, 0.28), carbon);
      wing.position.set(0, 1.15, -halfL + 0.22);
      wing.rotation.x = 0.1;
      wing.castShadow = true;
      this.bodyTiltGroup.add(wing);
      for (const sx of [-0.52, 0.52]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.25, 0.16), carbon);
        strut.position.set(sx, 1.0, -halfL + 0.24);
        this.bodyTiltGroup.add(strut);
      }
      // Subtle wing endplates in signature red
      const endMat = new THREE.MeshStandardMaterial({ color: 0xe53945, roughness: 0.35, metalness: 0.5 });
      for (const sx of [-1, 1]) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.34), endMat);
        plate.position.set(sx * (wid * 0.5 - 0.06), 1.16, -halfL + 0.22);
        this.bodyTiltGroup.add(plate);
      }
    } else {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.26, 0.06, 0.14), paint);
      lip.position.set(0, 0.99, -halfL + 0.12);
      this.bodyTiltGroup.add(lip);
      // Chrome window beltline trim strips on sedan
      for (const sx of [-1, 1]) {
        const belt = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.03, len * 0.52), chrome);
        belt.position.set(sx * (wid * 0.5 - 0.12), 0.99, -0.05);
        this.bodyTiltGroup.add(belt);
      }
    }

    // 6. Front grille + chrome accents
    const grille = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.58, 0.22, 0.07), trim);
    grille.position.set(0, 0.48, halfL - 0.01);
    this.bodyTiltGroup.add(grille);
    if (!isCoupe) {
      for (const gy of [0.43, 0.49, 0.55]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.55, 0.018, 0.08), chrome);
        slat.position.set(0, gy, halfL - 0.005);
        this.bodyTiltGroup.add(slat);
      }
    }

    // 7. Sleek LED DRL headlights & full-width taillight bar
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.08), this.headLightMat);
      hl.position.set(sx * (wid * 0.34), 0.64, halfL - 0.02);
      hl.rotation.y = sx * -0.14;
      this.bodyTiltGroup.add(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.08), this.brakeLightMat);
      tl.position.set(sx * (wid * 0.32), 0.74, -halfL + 0.015);
      this.bodyTiltGroup.add(tl);
    }
    // Signature rear LED connecting bar
    const rearBar = new THREE.Mesh(new THREE.BoxGeometry(wid - 0.3, 0.04, 0.06), this.brakeLightMat);
    rearBar.position.set(0, 0.74, -halfL + 0.01);
    this.bodyTiltGroup.add(rearBar);

    // 8. Front & rear license plates (UC 34 GT / UC 01 EX)
    const plateText = isCoupe ? 'UC 34 GT' : 'UC 01 EX';
    this.addLicensePlate(this.bodyTiltGroup, plateText, 0, 0.41, halfL + 0.025, true);
    this.addLicensePlate(this.bodyTiltGroup, plateText, 0, 0.57, -halfL - 0.01, false);

    // 9. Sculpted side mirrors on angled stalks
    for (const sx of [-1, 1]) {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.095, 0.14), paint);
      mir.position.set(sx * (wid * 0.5 + 0.06), 0.96, 0.44);
      this.bodyTiltGroup.add(mir);
    }

    // 10. Four Wheels with alloy rims & brake discs (front pair pivoted for steering)
    const wheelZ = len * 0.31;
    const wheelX = wid * 0.47;
    const wRad = 0.37;
    for (const sx of [-1, 1]) {
      const fwPivot = new THREE.Group();
      fwPivot.position.set(sx * wheelX, wRad, wheelZ);
      const fw = this.createWheel(wRad, 0.25);
      fwPivot.add(fw);
      this.wheels.push(fw);
      this.frontWheelPivots.push(fwPivot);
      this.group.add(fwPivot);

      const rw = this.createWheel(wRad, 0.28);
      rw.position.set(sx * wheelX, wRad, -wheelZ);
      this.wheels.push(rw);
      this.group.add(rw);
    }

    // 11. Nighttime headlight beam planes
    for (const sx of [-0.62, 0.62]) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 18), this.headBeamMat);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(sx, 0.18, halfL + 9);
      this.headBeams.push(beam);
      this.group.add(beam);
    }

    // 12. Ground contact shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(wid + 1.25, len + 1.45),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.58 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.group.add(shadow);
  }

  public setPaint(hex: number): void {
    this.paintHex = hex;
    const scorch = 1 - (1 - this.health / 100) * 0.42;
    for (const m of this.paintMaterials) {
      m.color.setHex(hex).multiplyScalar(scorch);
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
    // Bound frame time so a stalled mobile frame cannot cause a large physics teleport.
    const frameDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.08)) : 0;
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

    this.speed += accel * frameDt;

    // Aerodynamic + rolling drag
    const baseDrag = isOffroad ? 1.85 : 0.85;
    const drag = this.occupied ? (handbrake ? 4.8 : baseDrag) : 3.2;
    if (throttle < 0.05 && brake < 0.05) {
      this.speed = THREE.MathUtils.damp(this.speed, 0, drag, frameDt);
    } else if (handbrake) {
      this.speed = THREE.MathUtils.damp(this.speed, 0, 3.6, frameDt);
    }
    const maxAllowed = isOffroad ? this.spec.maxSpeed * 0.78 : this.spec.maxSpeed;
    this.speed = Math.max(-14, Math.min(maxAllowed, this.speed));

    // Steering & motorcycle lean physics
    const targetSteer = steerInput * (this.kind === 'moto' ? 0.48 : 0.54);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 9, frameDt);

    const speedRatio = Math.min(1, Math.abs(this.speed) / 28);
    const turnDir = this.speed >= -0.2 ? 1 : -1;
    const minTurnFactor = Math.min(1, Math.abs(this.speed) / 2.2);
    const turnRate =
      this.spec.turnRate *
      (handbrake ? 1.48 : 1.0) *
      (1 - speedRatio * (this.kind === 'moto' ? 0.25 : 0.38));

    this.heading += this.steerAngle * turnRate * minTurnFactor * turnDir * frameDt;

    // Safety guard against non-finite numeric state
    if (!Number.isFinite(this.speed)) this.speed = 0;
    if (!Number.isFinite(this.heading)) this.heading = 0;
    if (!Number.isFinite(this.x) || !Number.isFinite(this.z) || !Number.isFinite(this.y)) {
      this.x = 0;
      this.z = 12;
      this.y = Math.max(WATER_LEVEL + 0.3, groundHeightAt(0, 12)) + 0.25;
      this.speed = 0;
    }

    // Substepped swept horizontal move + Building AABB + Vehicle/Traffic collision response
    const colRadius = this.kind === 'moto' ? 0.72 : 1.48;
    const vx = Math.sin(this.heading) * this.speed;
    const vz = Math.cos(this.heading) * this.speed;
    const dxTotal = vx * frameDt;
    const dzTotal = vz * frameDt;
    const stepDist = Math.hypot(dxTotal, dzTotal);
    const substeps = Math.max(1, Math.min(6, Math.ceil(stepDist / 0.85)));

    let impact = 0;
    let nextX = this.x;
    let nextZ = this.z;
    let hitWall = false;
    let hitTraffic = false;

    for (let s = 0; s < substeps; s++) {
      nextX = clampToWorld(nextX + dxTotal / substeps, 90);
      nextZ = clampToWorld(nextZ + dzTotal / substeps, 90);

      const col = world.resolveCollisions(nextX, nextZ, colRadius, this.y);
      if (col.collided) {
        hitWall = true;
        impact = Math.max(impact, Math.min(1, Math.abs(this.speed) / 26));
        nextX = col.x;
        nextZ = col.z;
      }

      if (this.occupied && trafficCheck) {
        const tCol = trafficCheck(nextX, nextZ, colRadius);
        if (tCol.hit) {
          hitTraffic = true;
          impact = Math.max(impact, Math.min(1, Math.abs(this.speed) / 22));
          nextX = clampToWorld(nextX + tCol.pushX, 90);
          nextZ = clampToWorld(nextZ + tCol.pushZ, 90);
          // Re-resolve walls so bumping another car never shoves vehicle inside a building
          const colAfter = world.resolveCollisions(nextX, nextZ, colRadius, this.y);
          if (colAfter.collided) {
            hitWall = true;
            nextX = colAfter.x;
            nextZ = colAfter.z;
          }
        }
      }

      if (hitWall && Math.abs(this.speed) > 10) {
        break;
      }
    }

    if (hitWall) {
      // Controlled impact response: damp forward momentum without launching or jittering
      this.speed = Math.abs(this.speed) > 6 ? this.speed * -0.18 : 0;
    } else if (hitTraffic) {
      this.speed *= 0.48;
    }

    // Final corner relaxation pass
    const relax = world.resolveCollisions(nextX, nextZ, colRadius, this.y);
    this.x = clampToWorld(relax.x, 90);
    this.z = clampToWorld(relax.z, 90);

    // Ground & bridge deck height follow aligned to exact rendered road top (+ROAD_SURFACE_OFFSET)
    const rawTargetY = onRoad
      ? roadDeckYAt(this.x, this.z) + ROAD_SURFACE_OFFSET
      : Math.max(WATER_LEVEL + 0.2, groundHeightAt(this.x, this.z));
    const targetY = Number.isFinite(rawTargetY) ? rawTargetY : WATER_LEVEL + 0.3;
    this.y = Math.max(targetY - 0.12, THREE.MathUtils.damp(this.y, targetY, 18, frameDt));

    const isDrifting =
      this.occupied &&
      Math.abs(this.speed) > 9 &&
      (handbrake || Math.abs(this.steerAngle) > 0.36 || isOffroad);

    // Suspension pitch/roll & dedicated motorcycle banking lean
    if (this.kind === 'moto') {
      const targetLean = -this.steerAngle * (0.35 + speedRatio * 0.75) * minTurnFactor;
      this.leanAngle = THREE.MathUtils.damp(this.leanAngle, targetLean, 9.5, frameDt);
      this.rollAngle = this.leanAngle;
      this.pitchAngle = THREE.MathUtils.damp(this.pitchAngle, -accel * 0.0045, 7, frameDt);
    } else {
      this.rollAngle = THREE.MathUtils.damp(
        this.rollAngle,
        -this.steerAngle * speedRatio * 0.075,
        8,
        frameDt
      );
      this.pitchAngle = THREE.MathUtils.damp(this.pitchAngle, -accel * 0.0038, 7, frameDt);
    }

    // Rotate wheels & steer front wheel pivots/handlebars
    const wheelSpin = (this.speed * frameDt) / 0.37;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotation.x += wheelSpin;
    }
    for (let i = 0; i < this.frontWheelPivots.length; i++) {
      this.frontWheelPivots[i].rotation.y = this.steerAngle * 0.78;
    }
    this.handlebarPivot.rotation.y = this.steerAngle * 0.82;

    // Update motorcycle rider visibility dynamically when mounted
    if (this.riderGroup) {
      this.riderGroup.visible = this.occupied;
    }

    // Headlights & brake lights (with flicker / dim on severe crash damage)
    this.damageFlickerClock += frameDt;
    const braking = (this.occupied && (brake > 0.1 || handbrake)) || (!this.occupied && Math.abs(this.speed) > 0.5);
    this.brakeLightMat.emissiveIntensity = braking ? 3.0 : 0.32 + nightFactor * 0.6;
    const dmgRatio = 1 - this.health / 100;
    const flicker = this.health < 35 && Math.sin(this.damageFlickerClock * 28) > 0.35 ? 0.12 : 1.0;
    this.headLightMat.emissiveIntensity = (0.4 + nightFactor * 2.8) * Math.max(0.25, 1 - dmgRatio * 0.65) * flicker;
    this.headBeamMat.opacity =
      this.occupied && nightFactor > 0.25
        ? (nightFactor - 0.25) * 0.21 * Math.max(0.25, 1 - dmgRatio * 0.65) * flicker
        : 0;

    this.syncTransform();
    return { impact, isDrifting, isOffroad };
  }

  public syncRiderAppearance(appearance: CharacterAppearance): void {
    if (!this.riderJacketMat || !this.riderPantsMat || !this.riderAccentMat) return;
    const preset = OUTFIT_PRESETS.find((p) => p.id === appearance.outfitId) ?? OUTFIT_PRESETS[0];
    const accent = ACCENT_SWATCHES.find((a) => a.id === appearance.accentId) ?? ACCENT_SWATCHES[0];
    this.riderJacketMat.color.setHex(preset.jacketHex);
    this.riderPantsMat.color.setHex(preset.pantsHex);
    this.riderAccentMat.color.setHex(accent.hex);
  }

  /**
   * Applies visible crash damage: health loss, slight body crumple tilt, and scorched paint tint.
   */
  public applyImpactDamage(intensity: number): number {
    const safeInt = Math.max(0, Math.min(1.2, intensity));
    if (safeInt < 0.22) return 0;
    const dmg = safeInt * (this.kind === 'moto' ? 28 : 22);
    this.health = Math.max(5, this.health - dmg);
    const dmgFrac = 1 - this.health / 100;
    // Subtle crumpled hood/body skew after heavy hits
    this.damagePitchBias = Math.min(0.085, dmgFrac * 0.085);
    const side = (Math.random() > 0.5 ? 1 : -1) * 0.015 * safeInt;
    this.damageRollBias = Math.max(-0.07, Math.min(0.07, this.damageRollBias + side));
    // Darken/scorch body paint slightly as damage accumulates
    const scorch = 1 - dmgFrac * 0.42;
    for (const m of this.paintMaterials) {
      m.color.setHex(this.paintHex).multiplyScalar(scorch);
    }
    return dmg;
  }

  public repair(): void {
    this.health = 100;
    this.damagePitchBias = 0;
    this.damageRollBias = 0;
    for (const m of this.paintMaterials) {
      m.color.setHex(this.paintHex);
    }
  }

  public syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.heading;
    this.bodyTiltGroup.rotation.x = this.pitchAngle + this.damagePitchBias;
    this.bodyTiltGroup.rotation.z = this.rollAngle + this.damageRollBias;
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
