import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const YAMAHA_R25_GLB_URL = '/models/yamaha_r25_v2.glb';

export interface MotorcycleRig {
  /** Root group attached to DrivableVehicle.group (yaw & ground pos handled by vehicle). */
  root: THREE.Group;
  /** Roll/lean pivot positioned at ground contact line (y = 0) so tires pivot naturally when banking. */
  leanPivot: THREE.Group;
  /** Pitch (dive/squat) & vertical suspension bounce pivot. */
  chassisPivot: THREE.Group;
  /** Steering stem pivot (rotates around rake axis / Y for handlebar & fork steer). */
  frontForkPivot: THREE.Group;
  /** Translates along front USD fork axis for braking dive & bump compression. */
  frontSliderPivot: THREE.Group;
  /** Clip-on handlebars + lever assembly (inside frontForkPivot). */
  handlebarPivot: THREE.Group;
  /** Front wheel spin pivot (radius ~0.32m). */
  frontWheelPivot: THREE.Group;
  /** Rear swingarm pivot (rotates X for acceleration squat & bump compression). */
  swingarmPivot: THREE.Group;
  /** Rear wheel spin pivot (radius ~0.33m). */
  rearWheelPivot: THREE.Group;
  /** Empty compatibility pivot; no side stand geometry is attached. */
  kickstandPivot: THREE.Group;

  // Dynamic light materials
  headLightMat: THREE.MeshStandardMaterial;
  drlMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  signalLMat: THREE.MeshStandardMaterial;
  signalRMat: THREE.MeshStandardMaterial;
  paintMaterials: THREE.MeshPhysicalMaterial[];
  headBeamMesh: THREE.Mesh;
  headBeamMat: THREE.MeshBasicMaterial;

  // Digital cockpit instrument cluster canvas (live speed/gear/RPM/headlight in 1st-person)
  updateDashboard: (speedKmh: number, gear: string, rpmNorm: number, engineTempC: number, highBeam: boolean) => void;

  // Exact rider alignment anchors (in chassisPivot local space, except grips inside handlebarPivot)
  seatAnchor: THREE.Object3D;
  leftGripAnchor: THREE.Object3D;
  rightGripAnchor: THREE.Object3D;
  leftPegAnchor: THREE.Object3D;
  rightPegAnchor: THREE.Object3D;
  riderEyeAnchor: THREE.Object3D;

  // Wheel radii for true rolling spin
  frontWheelRadius: number;
  rearWheelRadius: number;

  // Source diagnostic metadata
  sourceKind: 'procedural_r25' | 'glb';
  glbPartsReport: string | null;
  dispose: () => void;
}

const _plateCache = new Map<string, THREE.CanvasTexture>();

function getMotoPlateTexture(text: string): THREE.CanvasTexture {
  const existing = _plateCache.get(text);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2f2ee';
  ctx.fillRect(0, 0, 192, 112);
  ctx.fillStyle = '#1b4a9c';
  ctx.fillRect(0, 0, 28, 112);
  ctx.fillStyle = '#f2f2ee';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TR', 14, 72);
  ctx.fillStyle = '#14171d';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 188, 108);
  ctx.font = 'bold 34px monospace';
  const parts = text.split(' ');
  ctx.fillText(parts.slice(0, 2).join(' '), 110, 44);
  ctx.fillText(parts.slice(2).join(' ') || 'R25', 110, 88);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _plateCache.set(text, tex);
  return tex;
}

function makeFairingProfile(
  pts: Array<[number, number]>,
  width: number,
  bevelSize = 0.03,
  bevelThickness = 0.03
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const depth = Math.max(0.05, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildSportWheel(
  radius: number,
  width: number,
  rimBlueMat: THREE.Material,
  tireMat: THREE.Material,
  metalMat: THREE.Material,
  caliperMat: THREE.Material,
  discSide: number
): THREE.Group {
  const pivot = new THREE.Group();

  // Rounded sportbike tire profile using Torus + inner sidewall drum
  const tubeR = width * 0.48;
  const majorR = Math.max(0.1, radius - tubeR * 0.85);
  const tire = new THREE.Mesh(new THREE.TorusGeometry(majorR, tubeR, 14, 28), tireMat);
  tire.rotation.y = Math.PI * 0.5;
  tire.scale.set(1, 1, 0.88);
  tire.castShadow = true;
  pivot.add(tire);

  // Outer blue racing pinstripe rim lip (Yamaha YZF-R25 signature)
  const rimOuterR = radius * 0.68;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rimOuterR * 0.96, rimOuterR * 0.96, width * 0.72, 22).rotateZ(Math.PI * 0.5),
    rimBlueMat
  );
  pivot.add(barrel);

  const darkCore = new THREE.Mesh(
    new THREE.CylinderGeometry(rimOuterR * 0.86, rimOuterR * 0.86, width * 0.74, 20).rotateZ(Math.PI * 0.5),
    tireMat
  );
  pivot.add(darkCore);

  for (const sx of [-1, 1]) {
    const lip = new THREE.Mesh(
      new THREE.TorusGeometry(rimOuterR, 0.011, 6, 24),
      rimBlueMat
    );
    lip.rotation.y = Math.PI * 0.5;
    lip.position.x = sx * (width * 0.36);
    pivot.add(lip);
  }

  // 10-spoke Y-pattern sport alloy wheel
  const spokeGeo = new THREE.BoxGeometry(width * 0.24, 0.02, rimOuterR * 1.02);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    for (const sOff of [-0.14, 0.14]) {
      const sp = new THREE.Mesh(spokeGeo, rimBlueMat);
      const a2 = ang + sOff;
      sp.position.set(0, Math.cos(a2) * rimOuterR * 0.48, Math.sin(a2) * rimOuterR * 0.48);
      sp.rotation.x = a2;
      pivot.add(sp);
    }
  }

  // Center hub
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, width * 0.95, 14).rotateZ(Math.PI * 0.5),
    metalMat
  );
  pivot.add(hub);

  // Drilled floating brake disc rotor
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.49, radius * 0.49, 0.01, 20).rotateZ(Math.PI * 0.5),
    metalMat
  );
  disc.position.x = discSide * (width * 0.46);
  pivot.add(disc);

  // Gold/silver carrier ring
  const carrier = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.29, 0.008, 6, 16),
    caliperMat
  );
  carrier.rotation.y = Math.PI * 0.5;
  carrier.position.x = discSide * (width * 0.465);
  pivot.add(carrier);

  return pivot;
}

/**
 * Builds a high-detail articulated Blue Yamaha YZF-R25 sportbike model
 * with independent steering, fork compression, rear swingarm, wheel spin,
 * no kickstand or turn signals, LED headlights, brake light, live TFT dash,
 * and rider alignment anchors.
 */
export function buildYamahaR25Rig(
  colorHex: number,
  shadowTex: THREE.Texture
): MotorcycleRig {
  const root = new THREE.Group();
  const leanPivot = new THREE.Group();
  const chassisPivot = new THREE.Group();
  root.add(leanPivot);
  leanPivot.add(chassisPivot);

  const paintMaterials: THREE.MeshPhysicalMaterial[] = [];
  const racingBlue = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.17,
    metalness: 0.68,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  paintMaterials.push(racingBlue);

  const accentDark = new THREE.MeshStandardMaterial({
    color: 0x151921,
    roughness: 0.54,
    metalness: 0.35,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1e242d,
    roughness: 0.42,
    metalness: 0.72,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1f242c,
    roughness: 0.34,
    metalness: 0.55,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9e0e8,
    roughness: 0.15,
    metalness: 0.96,
  });
  const goldForkMat = new THREE.MeshStandardMaterial({
    color: 0xc9a03d,
    roughness: 0.24,
    metalness: 0.88,
  });
  const exhaustTiMat = new THREE.MeshStandardMaterial({
    color: 0x8e96a0,
    roughness: 0.26,
    metalness: 0.88,
  });
  const rimBlueMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.24,
    metalness: 0.78,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.88,
    metalness: 0.04,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0x181b21,
    roughness: 0.82,
    metalness: 0.06,
  });
  const screenMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1624,
    roughness: 0.06,
    metalness: 0.88,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.78,
  });
  const whiteDecalMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f7,
    roughness: 0.28,
    metalness: 0.25,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xd4aa42,
    roughness: 0.32,
    metalness: 0.75,
  });

  // Dynamic light materials
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xf9fafb,
    emissive: new THREE.Color(0xeef6ff),
    emissiveIntensity: 0.75,
    roughness: 0.12,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xe6f2ff,
    emissive: new THREE.Color(0xdbeeff),
    emissiveIntensity: 0.9,
    roughness: 0.1,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x5c1111,
    emissive: new THREE.Color(0xff2233),
    emissiveIntensity: 0.32,
    roughness: 0.2,
  });
  const signalLMat = new THREE.MeshStandardMaterial({
    color: 0x5e3c09,
    emissive: new THREE.Color(0xffa500),
    emissiveIntensity: 0.0,
    roughness: 0.22,
  });
  const signalRMat = new THREE.MeshStandardMaterial({
    color: 0x5e3c09,
    emissive: new THREE.Color(0xffa500),
    emissiveIntensity: 0.0,
    roughness: 0.22,
  });

  // === 1. Diamond tubular frame & exposed twin-cylinder engine block ===
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.44), frameMat);
  engineBlock.position.set(0, 0.45, 0.06);
  engineBlock.castShadow = true;
  chassisPivot.add(engineBlock);

  const clutchCover = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.105, 0.33, 14).rotateZ(Math.PI * 0.5),
    carbonMat
  );
  clutchCover.position.set(0, 0.39, -0.02);
  chassisPivot.add(clutchCover);

  // Side frame rails
  for (const sx of [-1, 1]) {
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.055, 0.72), frameMat);
    spar.position.set(sx * 0.165, 0.62, 0.04);
    spar.rotation.x = -0.34;
    chassisPivot.add(spar);
  }

  // === 2. Sculpted Yamaha YZF-R25 Fuel Tank & Aggressive Dual-Layer Fairing ===
  const tankGeo = makeFairingProfile(
    [
      [-0.36, 0.76],
      [-0.14, 0.94],
      [0.08, 0.98],
      [0.34, 0.91],
      [0.44, 0.79],
      [0.24, 0.69],
      [-0.22, 0.69],
    ],
    0.42,
    0.04,
    0.04
  );
  const tankMesh = new THREE.Mesh(tankGeo, racingBlue);
  tankMesh.castShadow = true;
  chassisPivot.add(tankMesh);

  // Sculpted front nose cowl (R25 shark-like central M-duct + angled cheeks)
  const noseGeo = makeFairingProfile(
    [
      [0.32, 0.72],
      [0.54, 0.92],
      [0.74, 0.8],
      [0.84, 0.66],
      [0.64, 0.56],
      [0.34, 0.55],
    ],
    0.42,
    0.028,
    0.028
  );
  const noseMesh = new THREE.Mesh(noseGeo, racingBlue);
  noseMesh.castShadow = true;
  chassisPivot.add(noseMesh);

  // Central M1-style ram-air intake duct
  const intake = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.18), accentDark);
  intake.position.set(0, 0.72, 0.76);
  intake.rotation.x = 0.25;
  chassisPivot.add(intake);

  // Left & right full side fairings + lower racing belly pan + white "R25" racing stripes
  for (const sx of [-1, 1]) {
    const sideFairing = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.34, 0.58),
      racingBlue
    );
    sideFairing.position.set(sx * 0.2, 0.56, 0.36);
    sideFairing.rotation.x = 0.18;
    sideFairing.rotation.y = sx * -0.1;
    sideFairing.castShadow = true;
    chassisPivot.add(sideFairing);

    // Signature Yamaha sharp white/silver graphic slash
    const slash = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.44), whiteDecalMat);
    slash.position.set(sx * 0.205, 0.61, 0.37);
    slash.rotation.x = 0.36;
    slash.rotation.y = sx * -0.1;
    chassisPivot.add(slash);

    // Upper fairing winglet vent
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.22), accentDark);
    vent.position.set(sx * 0.205, 0.49, 0.38);
    vent.rotation.x = -0.2;
    chassisPivot.add(vent);

    // Fairing-mounted mirrors on angled stalks
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.026), accentDark);
    stalk.position.set(sx * 0.23, 0.99, 0.56);
    stalk.rotation.z = sx * -0.52;
    stalk.rotation.x = -0.22;
    chassisPivot.add(stalk);
    const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.055, 0.036), accentDark);
    mirrorHousing.position.set(sx * 0.3, 1.045, 0.54);
    mirrorHousing.rotation.y = sx * -0.18;
    chassisPivot.add(mirrorHousing);

    // Turn-signal pods intentionally omitted for clean sportbike fairings.
  }

  // Belly pan / chin spoiler
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.66), accentDark);
  belly.position.set(0, 0.32, 0.12);
  belly.rotation.x = 0.06;
  chassisPivot.add(belly);

  // Double-bubble smoked racing windscreen
  const windShield = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.28, 0.024),
    screenMat
  );
  windShield.position.set(0, 1.0, 0.59);
  windShield.rotation.x = -0.78;
  chassisPivot.add(windShield);

  // Twin aggressive angular LED headlights + DRL eyebrows
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.048, 0.06), headLightMat);
    hl.position.set(sx * 0.125, 0.72, 0.79);
    hl.rotation.y = sx * -0.22;
    hl.rotation.z = sx * 0.14;
    chassisPivot.add(hl);

    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.014, 0.04), drlMat);
    drl.position.set(sx * 0.128, 0.752, 0.795);
    drl.rotation.y = sx * -0.22;
    drl.rotation.z = sx * 0.18;
    chassisPivot.add(drl);
  }

  // === 3. Premium live digital TFT instrument cluster ===
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 384;
  dashCanvas.height = 192;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  const dashHousing = new THREE.Mesh(new THREE.BoxGeometry(0.255, 0.132, 0.038), accentDark);
  dashHousing.position.set(0, 0.948, 0.505);
  dashHousing.rotation.x = -0.58;
  dashHousing.castShadow = true;
  dashHousing.userData.preserveOnGlb = true;
  chassisPivot.add(dashHousing);
  const dashBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.226, 0.105, 0.006),
    new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.22, metalness: 0.65 })
  );
  dashBezel.position.set(0, 0.001, -0.020);
  dashBezel.userData.preserveOnGlb = true;
  dashHousing.add(dashBezel);
  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.215, 0.094),
    new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false })
  );
  dashScreen.position.set(0, 0.001, -0.024);
  dashScreen.userData.preserveOnGlb = true;
  dashScreen.rotation.y = Math.PI;
  dashHousing.add(dashScreen);

  const updateDashboard = (
    speedKmh: number,
    gear: string,
    rpmNorm: number,
    engineTempC: number,
    highBeam: boolean
  ) => {
    const w = 384;
    const h = 192;
    const bg = dashCtx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#101a27');
    bg.addColorStop(0.55, '#070b12');
    bg.addColorStop(1, '#020407');
    dashCtx.fillStyle = bg;
    dashCtx.fillRect(0, 0, w, h);
    dashCtx.strokeStyle = 'rgba(56,189,248,0.18)';
    dashCtx.lineWidth = 1;
    for (let x = 0; x < w; x += 12) {
      dashCtx.beginPath(); dashCtx.moveTo(x, 0); dashCtx.lineTo(x, h); dashCtx.stroke();
    }
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.fillRect(12, 9, 360, 3);
    const bars = 18;
    const activeBars = Math.round(THREE.MathUtils.clamp(rpmNorm, 0, 1) * bars);
    for (let i = 0; i < bars; i++) {
      dashCtx.fillStyle = i < activeBars ? (i >= 15 ? '#ef4444' : i >= 12 ? '#f59e0b' : '#38bdf8') : '#1b2734';
      dashCtx.fillRect(14 + i * 19.8, 20, 15, 12);
    }
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 76px monospace';
    dashCtx.fillText(String(Math.round(speedKmh)).padStart(3, '0'), 18, 119);
    dashCtx.fillStyle = '#8ba3b8';
    dashCtx.font = 'bold 18px sans-serif';
    dashCtx.fillText('km/h', 22, 145);
    dashCtx.fillStyle = '#0d2434';
    dashCtx.fillRect(270, 48, 92, 88);
    dashCtx.strokeStyle = '#38bdf8';
    dashCtx.lineWidth = 2;
    dashCtx.strokeRect(270, 48, 92, 88);
    dashCtx.textAlign = 'center';
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = 'bold 58px monospace';
    dashCtx.fillText(gear, 316, 112);
    dashCtx.fillStyle = '#a9c2d4';
    dashCtx.font = 'bold 13px sans-serif';
    dashCtx.fillText('VİTES', 316, 129);
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = '#c3d4e3';
    dashCtx.font = 'bold 13px sans-serif';
    dashCtx.fillText('MOTOR', 18, 174);
    dashCtx.fillStyle = engineTempC >= 110 ? '#fb7185' : engineTempC >= 96 ? '#fbbf24' : '#22c55e';
    dashCtx.font = 'bold 15px monospace';
    dashCtx.fillText(String(Math.round(engineTempC)).padStart(2, '0') + '°C', 78, 174);
    dashCtx.fillStyle = '#9ab1c4';
    dashCtx.font = 'bold 12px sans-serif';
    dashCtx.fillText('R25  •  SPORT', 188, 174);
    dashCtx.fillStyle = highBeam ? '#60a5fa' : '#344455';
    dashCtx.beginPath(); dashCtx.arc(354, 20, 6, 0, Math.PI * 2); dashCtx.fill();
    dashTex.needsUpdate = true;
  };
  updateDashboard(0, 'N', 0.1, 64, false);

  // === 4. Stepped Sport Seat, Sharp Tail Section, Brake Light & Rear Signals ===
  const riderSeat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.085, 0.44), seatMat);
  riderSeat.position.set(0, 0.77, -0.34);
  chassisPivot.add(riderSeat);

  const pillionSeat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.3), seatMat);
  pillionSeat.position.set(0, 0.92, -0.71);
  pillionSeat.rotation.x = 0.24;
  chassisPivot.add(pillionSeat);

  const tailGeo = makeFairingProfile(
    [
      [-1.02, 0.93],
      [-0.52, 0.84],
      [-0.28, 0.72],
      [-0.54, 0.69],
      [-0.98, 0.86],
    ],
    0.31,
    0.025,
    0.025
  );
  const tailMesh = new THREE.Mesh(tailGeo, racingBlue);
  tailMesh.castShadow = true;
  chassisPivot.add(tailMesh);

  // Vertical signature R-series LED brake bar
  const brakeBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.065, 0.04), brakeLightMat);
  brakeBar.position.set(0, 0.89, -1.035);
  chassisPivot.add(brakeBar);

  // Rear fender stalk + license plate + L/R rear turn signals
  const fender = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.28, 0.04), accentDark);
  fender.position.set(0, 0.74, -1.02);
  fender.rotation.x = 0.52;
  chassisPivot.add(fender);

  const plateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.13, 0.018),
    new THREE.MeshStandardMaterial({
      map: getMotoPlateTexture('34 UC R25'),
      roughness: 0.45,
      metalness: 0.15,
    })
  );
  plateMesh.position.set(0, 0.67, -1.11);
  plateMesh.rotation.x = 0.38;
  plateMesh.rotation.y = Math.PI;
  chassisPivot.add(plateMesh);

  // Rear turn-signal pods intentionally omitted.
  // Right-side upswept brushed-titanium muffler (authentic R25 single side exhaust)
  const midPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.028, 0.48, 10).rotateX(Math.PI * 0.5),
    exhaustTiMat
  );
  midPipe.position.set(0.165, 0.34, -0.34);
  midPipe.rotation.x = -0.18;
  chassisPivot.add(midPipe);
  const muffler = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.042, 0.44, 12).rotateX(Math.PI * 0.5),
    exhaustTiMat
  );
  muffler.position.set(0.205, 0.44, -0.66);
  muffler.rotation.x = -0.36;
  muffler.castShadow = true;
  chassisPivot.add(muffler);
  const endCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.048, 0.06, 12).rotateX(Math.PI * 0.5),
    carbonMat
  );
  endCap.position.set(0.205, 0.515, -0.86);
  endCap.rotation.x = -0.36;
  chassisPivot.add(endCap);

  // Rider footpegs (left gear shifter & right rear brake lever)
  for (const sx of [-1, 1]) {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.06, 0.18), frameMat);
    bracket.position.set(sx * 0.2, 0.41, -0.28);
    chassisPivot.add(bracket);
    const peg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.1, 8).rotateZ(Math.PI * 0.5),
      chromeMat
    );
    peg.position.set(sx * 0.255, 0.39, -0.34);
    chassisPivot.add(peg);
  }
  const shiftLever = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.016, 0.12), chromeMat);
  shiftLever.position.set(-0.24, 0.385, -0.26);
  chassisPivot.add(shiftLever);

  // === 5. Front Steering Assembly: Triple Clamp, Clip-On Handlebars, USD Gold Forks & Front Wheel ===
  const frontForkPivot = new THREE.Group();
  frontForkPivot.position.set(0, 0.87, 0.42);
  chassisPivot.add(frontForkPivot);

  const handlebarPivot = new THREE.Group();
  frontForkPivot.add(handlebarPivot);

  // Top triple clamp
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.036, 0.09), frameMat);
  clamp.position.set(0, 0.01, 0.02);
  handlebarPivot.add(clamp);

  // Clip-on handlebars angled slightly down/back like Yamaha R25
  for (const sx of [-1, 1]) {
    const bar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 0.27, 8).rotateZ(Math.PI * 0.5),
      carbonMat
    );
    bar.position.set(sx * 0.2, -0.01, -0.01);
    bar.rotation.y = sx * -0.28;
    bar.rotation.z = sx * -0.1;
    handlebarPivot.add(bar);

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 0.12, 8).rotateZ(Math.PI * 0.5),
      tireMat
    );
    grip.position.set(sx * 0.295, -0.02, -0.038);
    grip.rotation.y = sx * -0.28;
    handlebarPivot.add(grip);

    // Clutch / brake levers
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.01, 0.016), chromeMat);
    lever.position.set(sx * 0.275, -0.02, 0.022);
    lever.rotation.y = sx * -0.18;
    handlebarPivot.add(lever);

    // Upper USD gold fork tubes (fixed to triple clamp)
    const upperFork = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.023, 0.36, 10),
      goldForkMat
    );
    upperFork.position.set(sx * 0.105, -0.17, 0.09);
    upperFork.rotation.x = -0.43;
    frontForkPivot.add(upperFork);
  }

  // Front lower slider assembly (compresses along fork rake on bumps & braking!)
  const frontSliderPivot = new THREE.Group();
  frontForkPivot.add(frontSliderPivot);

  for (const sx of [-1, 1]) {
    const lowerFork = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.018, 0.34, 10),
      chromeMat
    );
    lowerFork.position.set(sx * 0.105, -0.41, 0.21);
    lowerFork.rotation.x = -0.43;
    frontSliderPivot.add(lowerFork);
  }

  // Front brake caliper (mounted on left fork leg)
  const frontCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.075), caliperMat);
  frontCaliper.position.set(-0.085, -0.5, 0.18);
  frontSliderPivot.add(frontCaliper);

  // Sculpted blue front fender hugging front tire
  const frontFender = new THREE.Mesh(
    new THREE.TorusGeometry(0.35, 0.07, 8, 16, Math.PI * 0.55),
    racingBlue
  );
  frontFender.rotation.y = Math.PI * 0.5;
  frontFender.rotation.x = Math.PI * 0.23;
  frontFender.position.set(0, -0.55, 0.27);
  frontFender.scale.set(0.95, 1, 0.72);
  frontSliderPivot.add(frontFender);

  // Front wheel pivot
  const frontWheelRadius = 0.32;
  const frontWheelPivot = buildSportWheel(
    frontWheelRadius,
    0.135,
    rimBlueMat,
    tireMat,
    chromeMat,
    caliperMat,
    -1
  );
  frontWheelPivot.position.set(0, -0.55, 0.27);
  frontSliderPivot.add(frontWheelPivot);

  // === 6. Rear Swingarm, Monoshock & Wide Rear Wheel ===
  const swingarmPivot = new THREE.Group();
  swingarmPivot.position.set(0, 0.39, -0.17);
  chassisPivot.add(swingarmPivot);

  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.068, 0.56), frameMat);
    arm.position.set(sx * 0.125, -0.02, -0.27);
    arm.rotation.x = 0.09;
    arm.castShadow = true;
    swingarmPivot.add(arm);
  }
  const shock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.24, 10),
    caliperMat
  );
  shock.position.set(0, 0.14, -0.12);
  shock.rotation.x = 0.38;
  swingarmPivot.add(shock);

  const rearWheelRadius = 0.33;
  const rearWheelPivot = buildSportWheel(
    rearWheelRadius,
    0.185,
    rimBlueMat,
    tireMat,
    chromeMat,
    caliperMat,
    1
  );
  rearWheelPivot.position.set(0, -0.06, -0.56);
  swingarmPivot.add(rearWheelPivot);

  // Empty compatibility pivot: this build deliberately has no visible side stand.
  const kickstandPivot = new THREE.Group();
  chassisPivot.add(kickstandPivot);

  // === 8. Rider Alignment Anchors ===
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(0, 0.8, -0.31);
  chassisPivot.add(seatAnchor);

  const leftGripAnchor = new THREE.Object3D();
  leftGripAnchor.position.set(0.295, -0.02, -0.038);
  handlebarPivot.add(leftGripAnchor);

  const rightGripAnchor = new THREE.Object3D();
  rightGripAnchor.position.set(-0.295, -0.02, -0.038);
  handlebarPivot.add(rightGripAnchor);

  const leftPegAnchor = new THREE.Object3D();
  leftPegAnchor.position.set(0.255, 0.39, -0.34);
  chassisPivot.add(leftPegAnchor);

  const rightPegAnchor = new THREE.Object3D();
  rightPegAnchor.position.set(-0.255, 0.39, -0.34);
  chassisPivot.add(rightPegAnchor);

  // 1st-person rider helmet/cockpit camera point (sees windshield, LCD dash & animated bars)
  const riderEyeAnchor = new THREE.Object3D();
  riderEyeAnchor.position.set(0, 1.38, -0.04);
  chassisPivot.add(riderEyeAnchor);

  // === 9. Ground Headlight Beam & Soft Contact Shadow ===
  const headBeamMat = new THREE.MeshBasicMaterial({
    color: 0xe6f2ff,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const headBeamMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 18), headBeamMat);
  headBeamMesh.rotation.x = -Math.PI / 2;
  headBeamMesh.position.set(0, 0.16, 9.8);
  root.add(headBeamMesh);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 2.75),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.56,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.035;
  root.add(shadow);

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        if (obj.userData.sharedGlbBuffer === true) return;
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
    dashTex.dispose();
  };

  return {
    root,
    leanPivot,
    chassisPivot,
    frontForkPivot,
    frontSliderPivot,
    handlebarPivot,
    frontWheelPivot,
    swingarmPivot,
    rearWheelPivot,
    kickstandPivot,
    headLightMat,
    drlMat,
    brakeLightMat,
    signalLMat,
    signalRMat,
    paintMaterials,
    headBeamMesh,
    headBeamMat,
    updateDashboard,
    seatAnchor,
    leftGripAnchor,
    rightGripAnchor,
    leftPegAnchor,
    rightPegAnchor,
    riderEyeAnchor,
    frontWheelRadius,
    rearWheelRadius,
    sourceKind: 'procedural_r25',
    glbPartsReport: null,
    dispose,
  };
}

// Pivot points measured on the split model (metres; +Z forward, +X rider's left, ground at y = 0).
const STEER_PIVOT = new THREE.Vector3(0, 0.88, 0.48);
const FRONT_AXLE = new THREE.Vector3(0, 0.321, 0.74);
const REAR_AXLE = new THREE.Vector3(0, 0.344, -0.68);

// One download and one set of GPU buffers shared by every motorcycle in the world.
let glbPromise: Promise<THREE.Group> | null = null;

function loadBikeModel(url: string): Promise<THREE.Group> {
  if (!glbPromise) {
    glbPromise = new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene);
    glbPromise.catch(() => {
      glbPromise = null; // allow a retry on the next spawn (e.g. flaky mobile network)
    });
  }
  return glbPromise;
}

/**
 * Loads the split Yamaha model (body, front_wheel, rear_wheel, front_fork)
 * and mounts each part on the rig pivot that animates it. The procedural bike stays
 * visible until the model is ready, and remains if loading fails.
 */
export async function tryAttachYamahaR25Glb(
  rig: MotorcycleRig,
  maxAnisotropy = 4,
  url = YAMAHA_R25_GLB_URL
): Promise<{ loaded: boolean; report: string }> {
  if (rig.sourceKind === 'glb') {
    return { loaded: true, report: rig.glbPartsReport ?? 'GLB zaten yüklü.' };
  }
  try {
    const model = (await loadBikeModel(url)).clone(true);

    // Strip separate accessory meshes that are intentionally not part of this bike setup.
    const removedAccessoryTokens = [
      'kickstand', 'kick_stand', 'side_stand', 'sidestand', 'stand_leg',
      'turn_signal', 'turnsignal', 'indicator_l', 'indicator_r',
      'front_indicator', 'rear_indicator', 'signal_left', 'signal_right',
    ];
    model.traverse((obj) => {
      const normalizedName = obj.name.toLowerCase().replace(/[\s.-]+/g, '_');
      if (removedAccessoryTokens.some((token) => normalizedName.includes(token))) {
        obj.visible = false;
      }
    });

    const names = ['body', 'front_wheel', 'rear_wheel', 'front_fork'];
    const parts = names.map((name) => model.getObjectByName(name));
    if (parts.some((part) => !part)) throw new Error('motorcycle model is missing parts');
    const [body, frontWheel, rearWheel, fork] = parts as THREE.Object3D[];

    // Mark GLB meshes as shared so disposing one motorcycle never destroys GPU buffers used by others
    for (const part of parts as THREE.Object3D[]) {
      part.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData.sharedGlbBuffer = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (!mat) continue;
            const std = mat as THREE.MeshStandardMaterial;
            if (std.map) {
              std.map.colorSpace = THREE.SRGBColorSpace;
              std.map.anisotropy = maxAnisotropy;
            }
            if (std.normalMap) std.normalMap.anisotropy = maxAnisotropy;
            if (std.roughnessMap) std.roughnessMap.anisotropy = maxAnisotropy;
            if (std.metalnessMap) std.metalnessMap.anisotropy = maxAnisotropy;
            std.side = THREE.DoubleSide;
            std.needsUpdate = true;
          }
        }
      });
    }

    // Hide the procedural shells; pivots, TFT dashboard, and rider anchors stay active.
    rig.chassisPivot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.userData.preserveOnGlb !== true) obj.visible = false;
    });

    rig.frontForkPivot.position.copy(STEER_PIVOT);
    rig.frontSliderPivot.position.set(0, 0, 0);
    rig.handlebarPivot.position.set(0, 0, 0);
    rig.frontWheelPivot.position.copy(FRONT_AXLE).sub(STEER_PIVOT);
    rig.rearWheelPivot.position.copy(REAR_AXLE).sub(rig.swingarmPivot.position);
    rig.frontWheelRadius = 0.321;
    rig.rearWheelRadius = 0.335;

    // Geometry is authored in bike space, so each mesh is offset by minus its pivot.
    body.position.set(0, 0, 0);
    frontWheel.position.copy(FRONT_AXLE).negate();
    rearWheel.position.copy(REAR_AXLE).negate();
    fork.position.copy(STEER_PIVOT).negate();
    rig.chassisPivot.add(body);
    rig.frontWheelPivot.add(frontWheel);
    rig.rearWheelPivot.add(rearWheel);
    rig.frontForkPivot.add(fork);

    // Rider contact points on this model (+X = rider's left, +Z = forward).
    rig.seatAnchor.position.set(0, 0.9, -0.3);
    rig.leftGripAnchor.position.set(0.33, 0.97, 0.38).sub(STEER_PIVOT);
    rig.rightGripAnchor.position.set(-0.33, 0.97, 0.38).sub(STEER_PIVOT);
    rig.leftPegAnchor.position.set(0.24, 0.4, -0.25);
    rig.rightPegAnchor.position.set(-0.24, 0.4, -0.25);
    rig.riderEyeAnchor.position.set(0, 1.5, 0.05);

    rig.sourceKind = 'glb';
    rig.glbPartsReport = 'GLB yüklendi; tekerlekler ve maşa ayrı, sinyal/ayaklık aksesuarları gizli.';
    return { loaded: true, report: rig.glbPartsReport };
  } catch (err) {
    console.warn('[YamahaR25] GLB yüklenemedi, prosedürel model kullanılıyor:', err);
    return { loaded: false, report: 'GLB yükleme hatası.' };
  }
}
