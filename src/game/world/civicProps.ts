import * as THREE from 'three';
import { AABB2D } from '../types';
import { MaterialLibrary } from '../rendering/materials';
import { groundHeightAt } from './terrain';
import { CHUNK_SIZE } from './worldConfig';

export interface CivicLandmarkSpec {
  id: string;
  kind:
    | 'hospital'
    | 'police'
    | 'fire'
    | 'gas'
    | 'dealer'
    | 'mall'
    | 'supermarket'
    | 'parking'
    | 'construction'
    | 'cafe';
  x: number;
  z: number;
  rotY: number;
  clearRadius: number;
  halfW: number;
  halfD: number;
  height: number;
}

/**
 * Deterministic civic infrastructure placed cleanly inside downtown & district grid blocks
 * (250 m spacing => block centers at odd multiples of 125 m, avoiding the diagonal boulevards).
 */
export const CIVIC_LANDMARKS: CivicLandmarkSpec[] = [
  { id: 'hospital-main', kind: 'hospital', x: 125, z: -375, rotY: 0, clearRadius: 68, halfW: 36, halfD: 26, height: 34 },
  { id: 'police-main', kind: 'police', x: -375, z: 125, rotY: 0, clearRadius: 56, halfW: 26, halfD: 22, height: 18 },
  { id: 'fire-main', kind: 'fire', x: 375, z: 375, rotY: Math.PI, clearRadius: 54, halfW: 24, halfD: 18, height: 22 },
  { id: 'gas-downtown', kind: 'gas', x: 125, z: 125, rotY: 0, clearRadius: 42, halfW: 18, halfD: 14, height: 7 },
  { id: 'gas-east', kind: 'gas', x: 1375, z: 125, rotY: Math.PI * 0.5, clearRadius: 42, halfW: 18, halfD: 14, height: 7 },
  { id: 'gas-west', kind: 'gas', x: -1375, z: 375, rotY: -Math.PI * 0.5, clearRadius: 42, halfW: 18, halfD: 14, height: 7 },
  { id: 'cafe-plaza', kind: 'cafe', x: 125, z: -125, rotY: Math.PI, clearRadius: 44, halfW: 18, halfD: 15, height: 10 },
  { id: 'parking-core', kind: 'parking', x: 625, z: -125, rotY: 0, clearRadius: 58, halfW: 26, halfD: 20, height: 21 },
  { id: 'construction-west', kind: 'construction', x: -625, z: -125, rotY: 0.2, clearRadius: 60, halfW: 22, halfD: 18, height: 48 },
  { id: 'dealer-main', kind: 'dealer', x: -375, z: 875, rotY: 0, clearRadius: 56, halfW: 26, halfD: 18, height: 12 },
  { id: 'mall-main', kind: 'mall', x: 875, z: 1125, rotY: 0, clearRadius: 72, halfW: 40, halfD: 30, height: 18 },
  { id: 'supermarket-east', kind: 'supermarket', x: 1125, z: 625, rotY: -Math.PI * 0.5, clearRadius: 54, halfW: 28, halfD: 20, height: 11 },
];

export function isNearCivicLandmark(wx: number, wz: number, extraMargin = 0): boolean {
  for (let i = 0; i < CIVIC_LANDMARKS.length; i++) {
    const lm = CIVIC_LANDMARKS[i];
    if (Math.hypot(wx - lm.x, wz - lm.z) < lm.clearRadius + extraMargin) return true;
  }
  return false;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
unitBox.translate(0, 0.5, 0);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
unitCyl.translate(0, 0.5, 0);
const mallDomeGeo = new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
const cafeUmbrellaGeo = new THREE.ConeGeometry(2.8, 0.85, 8, 1, true);
const helipadPlane = new THREE.PlaneGeometry(14, 14);
helipadPlane.rotateX(-Math.PI / 2);
const crossPadPlane = new THREE.PlaneGeometry(10, 10);
crossPadPlane.rotateX(-Math.PI / 2);

function addBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(unitBox, mat);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildHospital(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  // Paved medical courtyard apron
  addBox(g, mats.sidewalkMat, 0, 0, 0, 82, 0.25, 62, false);
  // Main multi-wing white clinical building
  addBox(g, mats.hospitalWallMat, 0, 0.25, -4, 62, 26, 26);
  // Side wing towers
  addBox(g, mats.hospitalWallMat, -22, 0.25, 12, 18, 18, 22);
  addBox(g, mats.hospitalWallMat, 22, 0.25, 12, 18, 16, 22);
  // Glass curtain strips on facade
  addBox(g, mats.glassTowers[0], 0, 6.5, 9.15, 48, 14, 0.5, false);
  addBox(g, mats.glassTowers[0], -22, 4.5, 23.15, 12, 9, 0.5, false);
  addBox(g, mats.glassTowers[0], 22, 4.5, 23.15, 12, 8, 0.5, false);
  // Red clinical trim bands
  addBox(g, mats.kerbRedMat, 0, 26.25, -4, 63, 1.3, 27);
  addBox(g, mats.kerbRedMat, 0, 5.4, 15.5, 24, 0.8, 14);
  // Emergency ambulance canopy & steel columns
  addBox(g, mats.concreteDarkMat, -9.5, 0.25, 21, 0.9, 5.2, 0.9);
  addBox(g, mats.concreteDarkMat, 9.5, 0.25, 21, 0.9, 5.2, 0.9);
  addBox(g, mats.hospitalSignMat, 0, 5.8, 22.6, 15, 3.1, 0.45, false);
  // Illuminated flat rooftop red cross & helipad visible from street and air
  const roofCross = new THREE.Mesh(crossPadPlane, mats.hospitalCrossMat);
  roofCross.position.set(-18, 27.68, -4);
  g.add(roofCross);
  // Standing rooftop beacon pylon sign
  addBox(g, mats.hospitalCrossMat, -18, 28.0, 7.6, 7.2, 6.2, 0.6, false);
  addBox(g, mats.metalTrimMat, -21.2, 27.55, 7.6, 0.35, 1.0, 0.35, false);
  addBox(g, mats.metalTrimMat, -14.8, 27.55, 7.6, 0.35, 1.0, 0.35, false);
  const pad = new THREE.Mesh(helipadPlane, mats.helipadMat);
  pad.position.set(14, 27.7, -4);
  g.add(pad);
  // Facade illuminated cross
  addBox(g, mats.hospitalCrossMat, 0, 19.5, 9.5, 6.4, 6.4, 0.4, false);
  // Manicured entrance hedges & rooftop HVAC units
  addBox(g, mats.hedgeMat, -18, 0.25, 25.5, 16, 0.9, 1.3, false);
  addBox(g, mats.hedgeMat, 18, 0.25, 25.5, 16, 0.9, 1.3, false);
  addBox(g, mats.metalTrimMat, -4, 27.6, -10, 6.5, 2.2, 4.5, false);
  addBox(g, mats.metalTrimMat, 2, 27.6, -10, 4.2, 2.0, 3.8, false);
  return g;
}

function buildPoliceStation(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  // Cruiser plaza apron
  addBox(g, mats.sidewalkMat, 0, 0, 0, 62, 0.25, 48, false);
  // Main fortified civic building
  addBox(g, mats.concreteDarkMat, 0, 0.25, -4, 46, 15, 26);
  addBox(g, mats.glassTowers[1], 0, 4.2, 9.2, 34, 8.2, 0.5, false);
  // Entry canopy with glowing blue law-enforcement band
  addBox(g, mats.metalTrimMat, 0, 4.6, 13.5, 18, 0.7, 9);
  addBox(g, mats.neonBlueMat, 0, 5.3, 18.0, 18, 0.45, 0.35, false);
  addBox(g, mats.neonBlueMat, 0, 15.2, -4, 46.8, 0.55, 26.8, false);
  addBox(g, mats.policeSignMat, 0, 5.5, 18.1, 14, 3.2, 0.45, false);
  // Communications antenna & roof parapet
  addBox(g, mats.roofMat, 0, 15.6, -4, 47.4, 0.9, 27.4);
  addBox(g, mats.metalTrimMat, 14, 16.5, -8, 0.55, 11, 0.55, false);
  addBox(g, mats.neonBlueMat, 14, 27.5, -8, 1.0, 1.0, 1.0, false);
  // Entry bollards
  for (const bx of [-7, -3.5, 3.5, 7]) {
    addBox(g, mats.metalTrimMat, bx, 0.25, 19.5, 0.32, 0.95, 0.32, false);
  }
  return g;
}

function buildFireStation(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 58, 0.25, 44, false);
  // Classic red-brick apparatus hall
  addBox(g, mats.fireBrickMat, -4, 0.25, -4, 36, 11.5, 24);
  addBox(g, mats.roofMat, -4, 11.75, -4, 37, 0.8, 25);
  // 3 Wide red roll-up truck bay doors with safety amber trim
  for (const bx of [-14, -4, 6]) {
    addBox(g, mats.concreteDarkMat, bx, 0.25, 8.15, 7.6, 6.2, 0.4, false);
    addBox(g, mats.kerbRedMat, bx, 0.45, 8.3, 6.8, 5.6, 0.25, false);
    addBox(g, mats.craneYellowMat, bx, 6.4, 8.45, 7.8, 0.45, 0.35, false);
  }
  // Illuminated İTFAİYE sign fascia
  addBox(g, mats.fireSignMat, -4, 7.6, 8.5, 17, 3.2, 0.45, false);
  // Tall hose-drying & watch tower
  addBox(g, mats.fireBrickMat, 18.5, 0.25, -8, 9.5, 22, 9.5);
  addBox(g, mats.glassTowers[0], 18.5, 17.5, -3.15, 6.5, 3.2, 0.35, false);
  addBox(g, mats.roofMat, 18.5, 22.25, -8, 10.6, 0.9, 10.6);
  addBox(g, mats.craneYellowMat, 18.5, 16.6, -8, 10.0, 0.55, 10.0, false);
  return g;
}

function buildGasStation(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  // Clean concrete forecourt apron
  addBox(g, mats.sidewalkMat, 0, 0, 0, 44, 0.22, 34, false);
  // Rear 24/7 convenience store building
  addBox(g, mats.storefronts[0], 0, 0.22, -10.5, 22, 5.0, 8.5);
  addBox(g, mats.roofMat, 0, 5.22, -10.5, 23, 0.7, 9.5);
  // Wide fuel canopy with steel support columns
  addBox(g, mats.kerbWhiteMat, 0, 5.6, 3.5, 28, 1.3, 14.5);
  addBox(g, mats.kerbRedMat, 0, 6.1, 10.85, 28.4, 0.75, 0.35, false);
  addBox(g, mats.kerbRedMat, 0, 6.1, -3.85, 28.4, 0.75, 0.35, false);
  addBox(g, mats.gasSignMat, 0, 5.7, 10.95, 13, 2.35, 0.3, false);
  // Recessed canopy ceiling light strips
  addBox(g, mats.lampBulbMat, -6, 5.45, 3.5, 0.8, 0.15, 10.5, false);
  addBox(g, mats.lampBulbMat, 6, 5.45, 3.5, 0.8, 0.15, 10.5, false);
  // 4 Structural steel columns + 4 multi-part fuel pump islands
  for (const px of [-9, 9]) {
    addBox(g, mats.metalTrimMat, px, 0.22, 0.2, 0.7, 5.4, 0.7);
    addBox(g, mats.metalTrimMat, px, 0.22, 6.8, 0.7, 5.4, 0.7);
  }
  for (const ix of [-5.2, 5.2]) {
    for (const iz of [0.2, 6.8]) {
      addBox(g, mats.concreteDarkMat, ix, 0.22, iz, 1.8, 0.25, 3.8, false);
      addBox(g, mats.kerbRedMat, ix, 0.47, iz, 0.85, 1.9, 1.35);
      addBox(g, mats.kerbWhiteMat, ix, 1.55, iz, 0.9, 0.55, 1.05, false);
    }
  }
  // Tall illuminated price pylon sign at street corner
  addBox(g, mats.metalTrimMat, 17.5, 0.22, 11.5, 0.75, 9.5, 0.75);
  addBox(g, mats.gasPylonMat, 17.5, 4.4, 11.5, 3.4, 5.1, 0.55, false);
  return g;
}

function buildDealer(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 62, 0.25, 42, false);
  // Sleek glass automotive showroom pavilion
  addBox(g, mats.concreteDarkMat, 0, 0.25, -4, 44, 1.0, 22);
  addBox(g, mats.glassTowers[2], 0, 1.25, -4, 42, 8.2, 20, false);
  addBox(g, mats.roofMat, 0, 9.45, -1, 46, 1.2, 27);
  addBox(g, mats.neonAmberMat, 0, 9.6, 12.6, 46.2, 0.4, 0.35, false);
  addBox(g, mats.dealerSignMat, 0, 10.6, 12.4, 16, 3.4, 0.45, false);
  // Exterior steel overhang columns
  for (const cx of [-18, -6, 6, 18]) {
    addBox(g, mats.metalTrimMat, cx, 0.25, 11.2, 0.65, 9.2, 0.65);
  }
  // Display plinth cars inside/outside
  addBox(g, mats.kerbRedMat, -10, 0.5, 13.5, 2.0, 0.9, 4.2);
  addBox(g, mats.neonCyanMat, 10, 0.5, 13.5, 2.0, 0.9, 4.2);
  return g;
}

function buildMall(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 96, 0.25, 76, false);
  // Expansive shopping center podium
  addBox(g, mats.commercials[0], 0, 0.25, -4, 72, 13.5, 44);
  addBox(g, mats.storefronts[1], 0, 0.25, 18.2, 66, 5.2, 0.6, false);
  addBox(g, mats.storefronts[2], -36.2, 0.25, -4, 0.6, 5.2, 34, false);
  addBox(g, mats.roofMat, 0, 13.75, -4, 74, 1.1, 46);
  // Central glowing skylight atrium dome (true hemispherical glass dome + structural frame ring)
  const domeRing = new THREE.Mesh(unitCyl, mats.metalTrimMat);
  domeRing.position.set(0, 14.8, -4);
  domeRing.scale.set(24.5, 0.9, 18.5);
  const domeMesh = new THREE.Mesh(mallDomeGeo, mats.shelterGlassMat);
  domeMesh.position.set(0, 15.2, -4);
  domeMesh.scale.set(23.5, 8.2, 17.5);
  const domeArchA = new THREE.Mesh(unitBox, mats.metalTrimMat);
  domeArchA.position.set(0, 15.2, -4);
  domeArchA.scale.set(0.55, 4.2, 17.6);
  const domeArchB = new THREE.Mesh(unitBox, mats.metalTrimMat);
  domeArchB.position.set(0, 15.2, -4);
  domeArchB.scale.set(23.6, 4.2, 0.55);
  g.add(domeRing, domeMesh, domeArchA, domeArchB);
  // Grand entrance archway & sign
  addBox(g, mats.concreteDarkMat, 0, 0.25, 21, 28, 10.5, 6);
  addBox(g, mats.glassTowers[0], 0, 0.25, 24.15, 20, 6.2, 0.4, false);
  addBox(g, mats.mallSignMat, 0, 11.1, 23.6, 22, 4.2, 0.55, false);
  addBox(g, mats.neonCyanMat, 0, 14.2, 19.2, 74.2, 0.5, 0.4, false);
  return g;
}

function buildSupermarket(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 66, 0.22, 48, false);
  addBox(g, mats.concreteDarkMat, 0, 0.22, -4, 48, 8.8, 28);
  addBox(g, mats.storefronts[0], 0, 0.22, 10.15, 40, 4.8, 0.45, false);
  addBox(g, mats.neonGreenMat, 0, 8.4, 10.35, 48.2, 0.55, 0.35, false);
  addBox(g, mats.supermarketSignMat, 0, 9.2, 10.4, 20, 3.6, 0.45, false);
  addBox(g, mats.roofMat, 0, 9.02, -4, 49.4, 0.85, 29.4);
  // Parking cart return shelter & painted parking stalls
  addBox(g, mats.metalTrimMat, -16, 0.22, 16, 3.5, 2.2, 7.5);
  for (let px = -6; px <= 22; px += 4.5) {
    addBox(g, mats.stopLineMat, px, 0.23, 17.5, 0.22, 0.04, 5.2, false);
  }
  addBox(g, mats.parkedCarMat, -3.7, 0.52, 17.5, 1.9, 0.72, 4.2);
  addBox(g, mats.tintedGlassMat, -3.7, 1.12, 17.2, 1.58, 0.52, 2.0, false);
  addBox(g, mats.parkedCarMat, 9.8, 0.52, 17.5, 1.9, 0.72, 4.2);
  addBox(g, mats.tintedGlassMat, 9.8, 1.12, 17.2, 1.58, 0.52, 2.0, false);
  // Rooftop HVAC units
  addBox(g, mats.metalTrimMat, -10, 9.87, -8, 4.8, 1.9, 4.2, false);
  addBox(g, mats.metalTrimMat, 12, 9.87, -2, 5.2, 1.8, 3.6, false);
  return g;
}

function buildParkingGarage(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 62, 0.25, 48, false);
  // 4 Open concrete parking decks with horizontal parapet bands
  for (let i = 0; i < 4; i++) {
    const dy = 0.25 + i * 4.4;
    addBox(g, mats.concreteDarkMat, 0, dy, 0, 46, 0.65, 34, false);
    addBox(g, mats.roofMat, 0, dy + 0.65, 16.6, 46, 1.35, 0.75);
    addBox(g, mats.roofMat, 0, dy + 0.65, -16.6, 46, 1.35, 0.75);
    addBox(g, mats.roofMat, 22.6, dy + 0.65, 0, 0.75, 1.35, 34);
    addBox(g, mats.roofMat, -22.6, dy + 0.65, 0, 0.75, 1.35, 34);
  }
  // Structural corner columns
  for (const cx of [-22, -7, 7, 22]) {
    for (const cz of [-16, 16]) {
      addBox(g, mats.concreteDarkMat, cx, 0.25, cz, 1.1, 18.2, 1.1);
    }
  }
  // Glass stairwell core & iconic blue illuminated 'P' sign
  addBox(g, mats.glassTowers[1], -21.5, 0.25, 14.5, 7.5, 21, 7.5);
  addBox(g, mats.parkingSignMat, -21.5, 16.5, 18.5, 4.8, 4.8, 0.55, false);
  addBox(g, mats.parkingSignMat, 14, 18.5, 17.2, 4.8, 4.8, 0.55, false);
  // Rooftop parked cars silhouette
  for (const rx of [-12, -4, 4, 12]) {
    addBox(g, mats.parkedCarMat, rx, 14.1, -6, 2.0, 1.2, 4.3);
  }
  return g;
}

function buildConstructionSite(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 62, 0.22, 48, false);
  // Exposed concrete skeleton floors + vertical steel columns
  for (let i = 0; i < 6; i++) {
    const dy = 0.22 + i * 4.5;
    addBox(g, mats.concreteDarkMat, 0, dy, 0, 32, 0.55, 24);
  }
  for (const cx of [-15, -5, 5, 15]) {
    for (const cz of [-11, 0, 11]) {
      addBox(g, mats.metalTrimMat, cx, 0.22, cz, 0.95, 27.5, 0.95);
    }
  }
  // Tall yellow lattice tower crane beside building
  addBox(g, mats.concreteDarkMat, 20, 0.22, 6, 4.5, 1.5, 4.5);
  addBox(g, mats.craneYellowMat, 20, 1.72, 6, 1.8, 46, 1.8);
  // Horizontal jib boom & counterweight
  addBox(g, mats.craneYellowMat, 4, 45.2, 6, 42, 1.6, 1.6);
  addBox(g, mats.concreteDarkMat, 24.5, 43.8, 6, 4.8, 2.6, 2.8);
  // Operator cab
  addBox(g, mats.glassTowers[0], 18.8, 43.5, 7.2, 2.2, 2.4, 2.0, false);
  // Orange safety perimeter jersey barriers
  for (let bx = -26; bx <= 26; bx += 7) {
    addBox(g, mats.barrierOrangeMat, bx, 0.22, 21.5, 4.2, 1.15, 0.75, false);
    addBox(g, mats.barrierOrangeMat, bx, 0.22, -21.5, 4.2, 1.15, 0.75, false);
  }
  return g;
}

function buildCafeTerrace(mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  addBox(g, mats.sidewalkMat, 0, 0, 0, 44, 0.24, 34, false);
  addBox(g, mats.storefronts[2], 0, 0.24, -6, 28, 5.2, 14);
  addBox(g, mats.commercials[1], 0, 5.44, -6, 28, 4.8, 14);
  addBox(g, mats.roofMat, 0, 10.24, -6, 29.2, 0.7, 15.2);
  addBox(g, mats.cafeSignMat, 0, 5.7, 1.35, 16, 2.9, 0.35, false);
  // Wooden outdoor dining terrace pergola
  addBox(g, mats.woodDeckMat, 0, 0.24, 6.5, 26, 0.25, 11, false);
  for (const ux of [-8, 0, 8]) {
    addBox(g, mats.metalTrimMat, ux, 0.49, 6.5, 0.14, 2.8, 0.14, false);
    const umb = new THREE.Mesh(
      cafeUmbrellaGeo,
      ux === 0 ? mats.kerbRedMat : mats.kerbWhiteMat
    );
    umb.position.set(ux, 3.25, 6.5);
    g.add(umb);
    addBox(g, mats.woodDeckMat, ux, 0.49, 6.5, 2.0, 0.82, 2.0, false);
  }
  addBox(g, mats.hedgeMat, 0, 0.24, 13.5, 24, 0.88, 1.1, false);
  return g;
}

export function addCivicLandmarksToChunk(
  group: THREE.Group,
  mats: MaterialLibrary,
  colliders: AABB2D[],
  centerX: number,
  centerZ: number
): void {
  for (let i = 0; i < CIVIC_LANDMARKS.length; i++) {
    const lm = CIVIC_LANDMARKS[i];
    const lx = lm.x - centerX;
    const lz = lm.z - centerZ;
    if (Math.abs(lx) > CHUNK_SIZE * 0.52 || Math.abs(lz) > CHUNK_SIZE * 0.52) continue;

    let built: THREE.Group;
    switch (lm.kind) {
      case 'hospital':
        built = buildHospital(mats);
        break;
      case 'police':
        built = buildPoliceStation(mats);
        break;
      case 'fire':
        built = buildFireStation(mats);
        break;
      case 'gas':
        built = buildGasStation(mats);
        break;
      case 'dealer':
        built = buildDealer(mats);
        break;
      case 'mall':
        built = buildMall(mats);
        break;
      case 'supermarket':
        built = buildSupermarket(mats);
        break;
      case 'parking':
        built = buildParkingGarage(mats);
        break;
      case 'construction':
        built = buildConstructionSite(mats);
        break;
      case 'cafe':
        built = buildCafeTerrace(mats);
        break;
    }

    const wy = groundHeightAt(lm.x, lm.z);
    // Deep slope-safe foundation skirt so civic plazas never expose floating corners on hills
    addBox(built, mats.concreteDarkMat, 0, -1.8, 0, lm.halfW * 2.1, 1.95, lm.halfD * 2.1, false);
    built.position.set(lx, wy - 0.12, lz);
    built.rotation.y = lm.rotY;
    group.add(built);

    const cosR = Math.cos(lm.rotY);
    const sinR = Math.sin(lm.rotY);
    const pushLocalOBB = (
      lxOff: number,
      lzOff: number,
      w: number,
      d: number,
      hTop: number,
      layer: 'building' | 'barrier' | 'prop' | 'solid' = 'building'
    ) => {
      const wx = lm.x + lxOff * cosR + lzOff * sinR;
      const wz = lm.z - lxOff * sinR + lzOff * cosR;
      const hw = w * 0.5;
      const hd = d * 0.5;
      const absC = Math.abs(cosR);
      const absS = Math.abs(sinR);
      colliders.push({
        minX: wx - (absC * hw + absS * hd),
        maxX: wx + (absC * hw + absS * hd),
        minZ: wz - (absS * hw + absC * hd),
        maxZ: wz + (absS * hw + absC * hd),
        maxY: wy + hTop,
        layer,
        cx: wx,
        cz: wz,
        hw,
        hd,
        cosY: cosR,
        sinY: sinR,
      });
    };

    if (lm.kind === 'cafe') {
      // Main indoor building solid; outdoor seating terrace stays walkable
      pushLocalOBB(0, -6, 28.4, 14.4, lm.height, 'building');
    } else if (lm.kind === 'construction') {
      // Perimeter orange jersey safety barriers
      for (const side of [-21.5, 21.5]) {
        for (let bx = -26; bx <= 26; bx += 7) {
          pushLocalOBB(bx, side, 4.3, 1.1, 1.5, 'barrier');
        }
      }
      // Core building tower inside construction yard
      pushLocalOBB(0, 0, lm.halfW * 1.3, lm.halfD * 1.1, lm.height, 'building');
    } else if (lm.kind === 'gas') {
      // Rear 24/7 convenience store building (solid!)
      pushLocalOBB(0, -10.5, 22, 8.5, 5.8, 'building');
      // 4 Structural steel canopy columns (solid — drive-through lanes remain wide open!)
      for (const px of [-9, 9]) {
        pushLocalOBB(px, 0.2, 0.85, 0.85, 5.6, 'solid');
        pushLocalOBB(px, 6.8, 0.85, 0.85, 5.6, 'solid');
      }
      // 4 Multi-part fuel pump islands (solid so vehicles cannot pass through pumps!)
      for (const ix of [-5.2, 5.2]) {
        for (const iz of [0.2, 6.8]) {
          pushLocalOBB(ix, iz, 1.6, 3.6, 2.2, 'solid');
        }
      }
      // Tall corner illuminated price pylon sign
      pushLocalOBB(17.5, 11.5, 1.1, 1.1, 9.8, 'prop');
    } else {
      // Tight exact OBB matching rotated civic landmark footprint
      pushLocalOBB(0, 0, lm.halfW * 2, lm.halfD * 2, lm.height, 'building');
    }
  }
}

export function addHighwayGantrySign(
  group: THREE.Group,
  mats: MaterialLibrary,
  lx: number,
  wy: number,
  lz: number,
  roadWidth: number,
  angle: number,
  variant: number,
  colliders?: AABB2D[],
  chunkCenterX = 0,
  chunkCenterZ = 0
): void {
  const g = new THREE.Group();
  g.position.set(lx, wy, lz);
  g.rotation.y = angle;
  const span = roadWidth + 3.0;
  // Twin steel legs
  addBox(g, mats.metalTrimMat, -span * 0.5, 0, 0, 0.55, 7.6, 0.55, false);
  addBox(g, mats.metalTrimMat, span * 0.5, 0, 0, 0.55, 7.6, 0.55, false);
  // Overhead steel truss beam
  addBox(g, mats.metalTrimMat, 0, 7.1, 0, span + 0.6, 0.65, 0.65, false);
  // Illuminated green directional highway sign board
  const signMat = mats.gantrySignMats[variant % mats.gantrySignMats.length];
  addBox(g, signMat, 0, 5.7, 0.35, Math.min(13.5, roadWidth * 0.78), 3.1, 0.28, false);
  addBox(g, signMat, 0, 5.7, -0.35, Math.min(13.5, roadWidth * 0.78), 3.1, 0.28, false);
  group.add(g);

  if (colliders) {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    for (const side of [-1, 1]) {
      const ox = side * span * 0.5;
      const wx = chunkCenterX + lx + ox * cosA;
      const wz = chunkCenterZ + lz - ox * sinA;
      colliders.push({
        minX: wx - 0.42,
        maxX: wx + 0.42,
        minZ: wz - 0.42,
        maxZ: wz + 0.42,
        maxY: wy + 7.6,
        layer: 'solid',
      });
    }
  }
}
