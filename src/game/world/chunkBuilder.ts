import * as THREE from 'three';
import { AABB2D, DistrictDef } from '../types';
import { MaterialLibrary } from '../rendering/materials';
import { getDistrictAt } from './districts';
import { RoadNetwork } from './roadNetwork';
import { coastZAt, groundHeightAt, roadDeckYAt, terrainColorAt } from './terrain';
import { CHUNK_SIZE, WATER_LEVEL, chunkCenter, mulberry32 } from './worldConfig';
import {
  addCivicLandmarksToChunk,
  addHighwayGantrySign,
  isNearCivicLandmark,
} from './civicProps';

export interface BuildingLot {
  wx: number;
  wz: number;
  lx: number;
  lz: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  zone: DistrictDef['zoneType'];
  seed: number;
}

export interface BuiltChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  colliders: AABB2D[];
  geometries: THREE.BufferGeometry[];
  dispose: () => void;
}

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

// Shared low-overhead unit primitives reused by instanced props & buildings
const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
sharedUnitBox.translate(0, 0.5, 0); // Bottom-center pivot for crisp grounding!

const sharedLampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 6);
sharedLampPoleGeo.translate(0, 3.8, 0);
const sharedLampArmGeo = new THREE.BoxGeometry(2.1, 0.12, 0.14);
sharedLampArmGeo.translate(0.95, 7.5, 0);
const sharedLampBulbGeo = new THREE.BoxGeometry(0.75, 0.16, 0.3);
sharedLampBulbGeo.translate(1.65, 7.36, 0);

const sharedTrunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 3.8, 6);
sharedTrunkGeo.translate(0, 1.9, 0);
const sharedFoliageConeGeo = new THREE.ConeGeometry(2.6, 5.8, 7);
sharedFoliageConeGeo.translate(0, 5.6, 0);
const sharedFoliageCrownGeo = new THREE.DodecahedronGeometry(2.4, 0);
sharedFoliageCrownGeo.translate(0, 5.1, 0);

const sharedParkedBodyGeo = new THREE.BoxGeometry(1.9, 0.65, 4.2);
sharedParkedBodyGeo.translate(0, 0.6, 0);
const sharedParkedCabinGeo = new THREE.BoxGeometry(1.62, 0.52, 2.05);
sharedParkedCabinGeo.translate(0, 1.18, -0.2);

// Procedural 7-frond arched palm crown (1 draw call for all instanced palms)
function createPalmCrownGeometry(): THREE.BufferGeometry {
  const fronds = 7;
  const segs = 3;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  for (let f = 0; f < fronds; f++) {
    const yaw = (f / fronds) * Math.PI * 2 + (f % 2) * 0.14;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const length = 3.5 + (f % 3) * 0.35;
    const baseY = 9.0 + (f % 2) * 0.28;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = 0.25 + t * length;
      const archY = baseY + Math.sin(t * Math.PI * 0.78) * 1.15 - t * t * 1.85;
      const halfW = s === segs ? 0.06 : 0.42 + Math.sin(t * Math.PI) * 0.34;
      const lx = r * cosY;
      const lz = r * sinY;
      const px = -sinY * halfW;
      const pz = cosY * halfW;

      positions.push(lx - px, archY, lz - pz);
      positions.push(lx + px, archY, lz + pz);
      uvs.push(0, t, 1, t);
    }

    for (let s = 0; s < segs; s++) {
      const a = vBase + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vBase += (segs + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const sharedPalmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.35, 9.2, 6);
sharedPalmTrunkGeo.translate(0, 4.6, 0);
const sharedPalmCrownGeo = createPalmCrownGeometry();

const sharedHydrantGeo = new THREE.CylinderGeometry(0.17, 0.21, 0.82, 6);
sharedHydrantGeo.translate(0, 0.41, 0);
const sharedBollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.88, 6);
sharedBollardGeo.translate(0, 0.44, 0);
const sharedPlanterGeo = new THREE.BoxGeometry(1.7, 0.62, 1.7);
sharedPlanterGeo.translate(0, 0.31, 0);
const sharedPlanterShrubGeo = new THREE.DodecahedronGeometry(0.76, 0);
sharedPlanterShrubGeo.translate(0, 0.94, 0);
const sharedBenchGeo = new THREE.BoxGeometry(2.2, 0.48, 0.68);
sharedBenchGeo.translate(0, 0.32, 0);

const sharedBusPostGeo = new THREE.BoxGeometry(0.14, 2.55, 0.14);
sharedBusPostGeo.translate(0, 1.27, 0);
const sharedBusGlassGeo = new THREE.BoxGeometry(0.1, 2.28, 4.5);
sharedBusGlassGeo.translate(0, 1.28, 0);
const sharedBusRoofGeo = new THREE.BoxGeometry(1.85, 0.16, 4.9);
sharedBusRoofGeo.translate(0.65, 2.56, 0);
const sharedBusAdGeo = new THREE.BoxGeometry(0.16, 1.85, 1.15);
sharedBusAdGeo.translate(0.55, 1.25, 2.38);

const sharedContainerGeo = new THREE.BoxGeometry(2.5, 2.6, 11.8);
sharedContainerGeo.translate(0, 1.3, 0);

const sharedUmbrellaPoleGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.45, 5);
sharedUmbrellaPoleGeo.translate(0, 1.22, 0);
const sharedUmbrellaTopGeo = new THREE.ConeGeometry(2.3, 0.72, 8, 1, true);
sharedUmbrellaTopGeo.translate(0, 2.4, 0);

const sharedRoofTankGeo = new THREE.CylinderGeometry(1.65, 1.65, 3.1, 10);
sharedRoofTankGeo.translate(0, 1.55, 0);
const sharedHelipadPlaneGeo = new THREE.PlaneGeometry(11, 11);
sharedHelipadPlaneGeo.rotateX(-Math.PI / 2);

const sharedTrashBinGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.96, 8);
sharedTrashBinGeo.translate(0, 0.48, 0);
const sharedAtmBodyGeo = new THREE.BoxGeometry(0.92, 1.95, 0.65);
sharedAtmBodyGeo.translate(0, 0.975, 0);
const sharedAtmFaceGeo = new THREE.PlaneGeometry(0.76, 1.24);
sharedAtmFaceGeo.translate(0, 1.18, 0.34);
const sharedSignPostGeo = new THREE.CylinderGeometry(0.055, 0.065, 3.1, 6);
sharedSignPostGeo.translate(0, 1.55, 0);
const sharedSpeedDiscGeo = new THREE.CircleGeometry(0.46, 16);
sharedSpeedDiscGeo.translate(0, 2.95, 0.06);

function makeBuildingVariant(
  parent: THREE.Group,
  mats: MaterialLibrary,
  district: DistrictDef,
  lx: number,
  wy: number,
  lz: number,
  w: number,
  d: number,
  h: number,
  rotY: number,
  rng: () => number
): void {
  const bGroup = new THREE.Group();
  bGroup.position.set(lx, wy - 0.3, lz); // slight skirt embed for sloped hills
  bGroup.rotation.y = rotY;

  const zone = district.zoneType;
  const neonMats = [mats.neonCyanMat, mats.neonAmberMat, mats.billboardAccentMat];

  if (zone === 'highrise' || (zone === 'core' && h > 52) || (zone === 'commercial' && h > 58)) {
    const facade = mats.glassTowers[Math.floor(rng() * mats.glassTowers.length)];
    const storefront = mats.storefronts[Math.floor(rng() * mats.storefronts.length)];
    const accent = neonMats[Math.floor(rng() * neonMats.length)];

    // 1. Illuminated retail lobby podium base + cornice overhang
    const podH = Math.min(10.5, Math.max(5.5, h * 0.14));
    const podium = new THREE.Mesh(sharedUnitBox, storefront);
    podium.scale.set(w * 1.04, podH, d * 1.04);
    podium.castShadow = true;
    podium.receiveShadow = true;
    bGroup.add(podium);

    const podCornice = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    podCornice.position.y = podH;
    podCornice.scale.set(w * 1.08, 0.65, d * 1.08);
    bGroup.add(podCornice);

    // 2. Main curtain-wall shaft
    const shaftH = h * 0.68;
    const shaftW = w * 0.92;
    const shaftD = d * 0.92;
    const shaft = new THREE.Mesh(sharedUnitBox, facade);
    shaft.position.y = podH + 0.65;
    shaft.scale.set(shaftW, shaftH, shaftD);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    bGroup.add(shaft);

    // Corner vertical architectural fins for crisp sunlit skyline depth
    const finW = Math.max(0.7, shaftW * 0.045);
    const finD = Math.max(0.7, shaftD * 0.045);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const fin = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
        fin.position.set(sx * shaftW * 0.49, podH + 0.65, sz * shaftD * 0.49);
        fin.scale.set(finW, shaftH + 0.5, finD);
        bGroup.add(fin);
      }
    }

    // 3. Setback upper tier
    const tierY = podH + 0.65 + shaftH;
    const tierH = h * 0.18;
    const tierW = w * 0.68;
    const tierD = d * 0.68;
    const tier = new THREE.Mesh(sharedUnitBox, facade);
    tier.position.y = tierY;
    tier.scale.set(tierW, tierH, tierD);
    tier.castShadow = true;
    bGroup.add(tier);

    // 4. Parapet crown + glowing neon skyline accent band
    const crownY = tierY + tierH;
    const crown = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    crown.position.y = crownY;
    crown.scale.set(tierW + 1.1, 1.35, tierD + 1.1);
    bGroup.add(crown);

    if (rng() > 0.25) {
      const glowBand = new THREE.Mesh(sharedUnitBox, accent);
      glowBand.position.y = crownY - 0.55;
      glowBand.scale.set(tierW + 1.35, 0.55, tierD + 1.35);
      bGroup.add(glowBand);
    }

    // 5. Mechanical penthouse, helipad (on wide tall towers), water tank & spire
    const roofY = crownY + 1.35;
    if (w > 20 && d > 20 && h > 68 && rng() > 0.35) {
      const heli = new THREE.Mesh(sharedHelipadPlaneGeo, mats.helipadMat);
      heli.position.set(0, roofY + 0.12, 0);
      const padScale = Math.min(tierW, tierD) * 0.072;
      heli.scale.set(padScale, 1, padScale);
      bGroup.add(heli);
    } else {
      const pent = new THREE.Mesh(sharedUnitBox, mats.roofMat);
      pent.position.set(w * 0.08, roofY, -d * 0.06);
      pent.scale.set(w * 0.28, 3.8, d * 0.28);
      bGroup.add(pent);

      if (rng() > 0.45) {
        const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
        tank.position.set(-w * 0.14, roofY, d * 0.1);
        bGroup.add(tank);
      }
    }

    if (rng() > 0.42) {
      const spireH = 14 + rng() * 16;
      const spire = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
      spire.position.set(tierW * 0.22, roofY, -tierD * 0.22);
      spire.scale.set(0.55, spireH, 0.55);
      bGroup.add(spire);
      const beacon = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
      beacon.position.set(tierW * 0.22, roofY + spireH, -tierD * 0.22);
      beacon.scale.set(0.95, 0.95, 0.95);
      bGroup.add(beacon);
    }
  } else if (zone === 'industrial' || zone === 'logistics' || zone === 'marina') {
    // 1. Corrugated steel hall
    const hall = new THREE.Mesh(sharedUnitBox, mats.industrialMat);
    hall.scale.set(w, h, d);
    hall.castShadow = true;
    hall.receiveShadow = true;
    bGroup.add(hall);

    // 2. Roof deck parapet
    const roof = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    roof.position.y = h;
    roof.scale.set(w + 0.6, 0.9, d + 0.6);
    bGroup.add(roof);

    // 3. Loading dock awning + safety accent stripe
    const awning = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    awning.position.set(0, Math.min(5.2, h * 0.45), d * 0.5 + 1.3);
    awning.scale.set(w * 0.68, 0.45, 2.6);
    bGroup.add(awning);

    const stripe = new THREE.Mesh(sharedUnitBox, zone === 'marina' ? mats.neonCyanMat : mats.craneYellowMat);
    stripe.position.set(0, h - 0.6, d * 0.5 + 0.14);
    stripe.scale.set(w * 0.92, 0.55, 0.22);
    bGroup.add(stripe);

    // 4. Smokestack or cylindrical roof silo
    if (rng() > 0.45) {
      const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
      tank.position.set(-w * 0.24, h + 0.9, -d * 0.2);
      tank.scale.set(1.25, 1.35, 1.25);
      bGroup.add(tank);
    }
    if (zone === 'industrial' && rng() > 0.55) {
      const stack = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      stack.position.set(w * 0.32, h, -d * 0.28);
      stack.scale.set(2.2, 14 + rng() * 10, 2.2);
      bGroup.add(stack);
    }
  } else if (zone === 'villa') {
    const wall = mats.residentials[Math.floor(rng() * mats.residentials.length)];
    // 1. Ground wing
    const base = new THREE.Mesh(sharedUnitBox, wall);
    base.scale.set(w, h * 0.58, d);
    base.castShadow = true;
    base.receiveShadow = true;
    bGroup.add(base);

    // Ground patio glass strip
    const patio = new THREE.Mesh(sharedUnitBox, mats.storefronts[0]);
    patio.position.set(-w * 0.1, 0, d * 0.51);
    patio.scale.set(w * 0.62, Math.min(3.1, h * 0.48), 0.2);
    bGroup.add(patio);

    // 2. Cantilevered upper floor
    const upper = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    upper.position.set(w * 0.14, h * 0.58, 0);
    upper.scale.set(w * 0.68, h * 0.42, d * 0.72);
    upper.castShadow = true;
    bGroup.add(upper);

    // Terrace balcony slab + slim rail
    const terr = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    terr.position.set(-w * 0.14, h * 0.58, d * 0.48);
    terr.scale.set(w * 0.55, 0.35, 2.2);
    bGroup.add(terr);

    // 3. Wide modern overhanging roof slab
    const slab = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    slab.position.set(w * 0.14, h, 0);
    slab.scale.set(w * 0.86, 0.72, d * 0.9);
    bGroup.add(slab);
  } else {
    // Commercial / Residential / Old Town / Nightlife / Mall / Dealership / Tuning / Village
    const list =
      zone === 'oldtown' || zone === 'village'
        ? mats.oldtowns
        : zone === 'residential'
          ? mats.residentials
          : mats.commercials;
    const mat = list[Math.floor(rng() * list.length)];
    const hasStorefront =
      zone === 'core' ||
      zone === 'commercial' ||
      zone === 'mall' ||
      zone === 'nightlife' ||
      zone === 'dealership' ||
      zone === 'tuning' ||
      rng() > 0.35;

    // 1. Ground floor illuminated storefront OR concrete plinth
    const baseH = Math.min(5.0, Math.max(3.6, h * 0.25));
    const plinthMat = hasStorefront
      ? mats.storefronts[Math.floor(rng() * mats.storefronts.length)]
      : mats.concreteDarkMat;
    const plinth = new THREE.Mesh(sharedUnitBox, plinthMat);
    plinth.scale.set(w * 1.02, baseH, d * 1.02);
    plinth.receiveShadow = true;
    bGroup.add(plinth);

    // 2. Main facade body
    const body = new THREE.Mesh(sharedUnitBox, mat);
    body.position.y = baseH;
    body.scale.set(w, Math.max(2, h - baseH), d);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // 3. Projecting colorful shop awning along street frontage
    if (hasStorefront && zone !== 'village') {
      const awningMat = mats.awningMats[Math.floor(rng() * mats.awningMats.length)];
      const awning = new THREE.Mesh(sharedUnitBox, awningMat);
      awning.position.set(0, baseH - 0.55, d * 0.52 + 0.95);
      awning.rotation.x = 0.22;
      awning.scale.set(w * 0.88, 0.28, 2.0);
      bGroup.add(awning);
    }

    // 4. Staggered 3D protruding balconies on residential & oldtown mid-rise
    if ((zone === 'residential' || zone === 'oldtown') && h > 10) {
      const floors = Math.min(4, Math.floor((h - baseH) / 4.2));
      for (let f = 0; f < floors; f++) {
        const by = baseH + 2.8 + f * 4.0;
        if (by > h - 1.8) break;
        const bx = (f % 2 === 0 ? -1 : 1) * w * 0.2;
        const slab = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
        slab.position.set(bx, by, d * 0.5 + 0.72);
        slab.scale.set(Math.min(5.2, w * 0.36), 0.26, 1.45);
        bGroup.add(slab);

        const rail = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
        rail.position.set(bx, by + 0.95, d * 0.5 + 1.38);
        rail.scale.set(Math.min(5.2, w * 0.36), 0.14, 0.12);
        bGroup.add(rail);
      }
    }

    // 5. Projecting vertical neon side sign & fascia band for commercial districts
    if (
      zone === 'dealership' ||
      zone === 'tuning' ||
      zone === 'nightlife' ||
      zone === 'mall' ||
      zone === 'core' ||
      (zone === 'commercial' && rng() > 0.38)
    ) {
      const accent = neonMats[Math.floor(rng() * neonMats.length)];
      const band = new THREE.Mesh(sharedUnitBox, accent);
      band.position.set(0, baseH - 0.15, d * 0.53);
      band.scale.set(w * 0.86, 0.52, 0.32);
      bGroup.add(band);

      if (h > 9 && rng() > 0.35) {
        const sideSign = new THREE.Mesh(sharedUnitBox, accent);
        sideSign.position.set((rng() > 0.5 ? 1 : -1) * (w * 0.5 + 0.65), baseH + 1.6, d * 0.42);
        sideSign.scale.set(0.32, Math.min(7.5, h * 0.38), 1.45);
        bGroup.add(sideSign);
      }
    }

    // 6. Parapet cornice
    const parapet = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    parapet.position.y = h;
    parapet.scale.set(w + 0.55, 0.9, d + 0.55);
    bGroup.add(parapet);

    // 7. Rooftop HVAC / skylight box or iconic water tank
    if (h > 14 && rng() > 0.3) {
      if (rng() > 0.62) {
        const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
        tank.position.set((rng() - 0.5) * w * 0.36, h + 0.9, (rng() - 0.5) * d * 0.36);
        bGroup.add(tank);
      } else {
        const hvac = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
        hvac.position.set((rng() - 0.5) * w * 0.3, h + 0.9, (rng() - 0.5) * d * 0.3);
        hvac.scale.set(w * 0.28, 2.1, d * 0.28);
        bGroup.add(hvac);
      }
    }
  }

  parent.add(bGroup);
}

function addAirportLandmarks(group: THREE.Group, mats: MaterialLibrary, centerX: number, centerZ: number): void {
  const towerX = -3320 - centerX;
  const towerZ = -520 - centerZ;
  if (Math.abs(towerX) < CHUNK_SIZE * 0.65 && Math.abs(towerZ) < CHUNK_SIZE * 0.65) {
    const wy = groundHeightAt(-3320, -520);
    const tower = new THREE.Group();
    tower.position.set(towerX, wy, towerZ);

    const base = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    base.scale.set(16, 8, 16);
    tower.add(base);

    const shaft = new THREE.Mesh(sharedUnitBox, mats.commercials[0]);
    shaft.position.y = 8;
    shaft.scale.set(7.5, 36, 7.5);
    tower.add(shaft);

    const cab = new THREE.Mesh(sharedUnitBox, mats.glassTowers[0]);
    cab.position.y = 44;
    cab.scale.set(14, 6.5, 14);
    tower.add(cab);

    const roof = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    roof.position.y = 50.5;
    roof.scale.set(15.5, 1.2, 15.5);
    tower.add(roof);

    const beacon = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
    beacon.position.y = 51.7;
    beacon.scale.set(0.8, 8, 0.8);
    tower.add(beacon);

    // Modern International Terminal Concourse & Hangar flanking Control Tower
    const concourse = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    concourse.position.set(0, 0, -48);
    concourse.scale.set(92, 14, 28);
    const glassFront = new THREE.Mesh(sharedUnitBox, mats.glassTowers[1]);
    glassFront.position.set(0, 2, -33.8);
    glassFront.scale.set(82, 9.5, 0.5);
    const terminalRoof = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    terminalRoof.position.set(0, 14, -48);
    terminalRoof.scale.set(98, 1.4, 34);
    const hangar = new THREE.Mesh(sharedUnitBox, mats.industrialMat);
    hangar.position.set(-76, 0, -52);
    hangar.scale.set(44, 16, 36);
    const hangarRoof = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    hangarRoof.position.set(-76, 16, -52);
    hangarRoof.scale.set(45, 1.0, 37);
    tower.add(concourse, glassFront, terminalRoof, hangar, hangarRoof);

    group.add(tower);
  }
}

function addSpecialDistrictLandmarks(
  group: THREE.Group,
  mats: MaterialLibrary,
  geometries: THREE.BufferGeometry[],
  centerX: number,
  centerZ: number
): void {
  // 1. SW Harbor Piers, Boats & Yellow Gantry Cranes at (-2650, 2660)
  const marinaLx = -2650 - centerX;
  const marinaLz = 2660 - centerZ;
  if (Math.abs(marinaLx) < CHUNK_SIZE * 0.7 && Math.abs(marinaLz) < CHUNK_SIZE * 0.7) {
    const deckY = 0.6;
    for (let i = -1; i <= 1; i++) {
      const px = marinaLx + i * 76;
      const pier = new THREE.Mesh(sharedUnitBox, mats.woodDeckMat);
      pier.position.set(px, deckY - 1.2, marinaLz + 42);
      pier.scale.set(10, 1.5, 130);
      group.add(pier);

      // Moored yachts/boats beside each pier
      const boatHull = new THREE.Mesh(sharedUnitBox, mats.kerbWhiteMat);
      boatHull.position.set(px + 14, WATER_LEVEL + 0.35, marinaLz + 30 + i * 18);
      boatHull.scale.set(5.2, 2.2, 16);
      const boatCab = new THREE.Mesh(sharedUnitBox, mats.glassTowers[0]);
      boatCab.position.set(px + 14, WATER_LEVEL + 2.4, marinaLz + 28 + i * 18);
      boatCab.scale.set(3.8, 1.7, 7);
      group.add(boatHull, boatCab);
    }

    // Two Port Gantry Cranes
    for (const cxOff of [-130, 145]) {
      const craneX = marinaLx + cxOff;
      const craneZ = marinaLz - 40;
      const legL = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      legL.position.set(craneX - 8, deckY, craneZ);
      legL.scale.set(2.2, 34, 2.2);
      const legR = legL.clone();
      legR.position.x = craneX + 8;
      const boom = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      boom.position.set(craneX, deckY + 26, craneZ + 12);
      boom.scale.set(20, 2.4, 48);
      group.add(legL, legR, boom);
    }
  }

  // 2. Raceway Start/Finish Gantry Arch & Grandstand at (3610, -35)
  const archWorldX = 3610;
  const archWorldZ = -35;
  const ax = archWorldX - centerX;
  const az = archWorldZ - centerZ;
  if (Math.abs(ax) < CHUNK_SIZE * 0.65 && Math.abs(az) < CHUNK_SIZE * 0.65) {
    const wy = groundHeightAt(archWorldX, archWorldZ);
    const arch = new THREE.Group();
    arch.position.set(ax, wy, az);

    const pL = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    pL.position.set(-14, 0, 0);
    pL.scale.set(2.4, 11.5, 2.4);
    const pR = pL.clone();
    pR.position.x = 14;
    const beam = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
    beam.position.set(0, 10, 0);
    beam.scale.set(32, 2.6, 2.8);
    const banner = new THREE.Mesh(sharedUnitBox, mats.billboardAdMats[0]);
    banner.position.set(0, 10.1, 1.5);
    banner.scale.set(22, 2.1, 0.25);
    arch.add(pL, pR, beam, banner);

    const stand = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    stand.position.set(0, 0, -28);
    stand.scale.set(78, 8.5, 16);
    const standRoof = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    standRoof.position.set(0, 13.5, -26);
    standRoof.scale.set(82, 0.9, 20);
    arch.add(stand, standRoof);
    group.add(arch);
  }

  // 3. Natural Crater Lake exists in terrain.ts at (0, -3320); skip legacy downtown pond

  // 4. Downtown Central Obelisk Monument at (0, -28)
  const monLx = 0 - centerX;
  const monLz = -28 - centerZ;
  if (Math.abs(monLx) < CHUNK_SIZE * 0.6 && Math.abs(monLz) < CHUNK_SIZE * 0.6) {
    const wy = groundHeightAt(0, -28);
    const mon = new THREE.Group();
    mon.position.set(monLx, wy, monLz);
    const step1 = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    step1.scale.set(16, 1.0, 16);
    const step2 = new THREE.Mesh(sharedUnitBox, mats.sidewalkMat);
    step2.position.y = 1.0;
    step2.scale.set(11, 1.2, 11);
    const obelisk = new THREE.Mesh(sharedUnitBox, mats.glassTowers[0]);
    obelisk.position.y = 2.2;
    obelisk.scale.set(3.2, 26, 3.2);
    const cap = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
    cap.position.y = 28.2;
    cap.scale.set(1.8, 3.4, 1.8);
    mon.add(step1, step2, obelisk, cap);
    group.add(mon);
  }

  // 5. UNDERCITY Stadium / Arena at (-950, 1250)
  const stdLx = -950 - centerX;
  const stdLz = 1250 - centerZ;
  if (Math.abs(stdLx) < CHUNK_SIZE * 0.7 && Math.abs(stdLz) < CHUNK_SIZE * 0.7) {
    const wy = groundHeightAt(-950, 1250);
    const std = new THREE.Group();
    std.position.set(stdLx, wy, stdLz);

    const pitch = new THREE.Mesh(sharedUnitBox, mats.foliageMat);
    pitch.position.y = 0.05;
    pitch.scale.set(92, 0.4, 134);
    std.add(pitch);

    // Solid 16-segment radial stadium bowl & roof canopy (visible from both inside & outside)
    const segs = 16;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const sx = Math.sin(a) * 82;
      const sz = Math.cos(a) * 104;
      const bay = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      bay.position.set(sx, 0, sz);
      bay.rotation.y = a;
      bay.scale.set(42, 20, 22);
      std.add(bay);

      const canopy = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
      canopy.position.set(sx * 0.96, 20.2, sz * 0.96);
      canopy.rotation.y = a;
      canopy.scale.set(44, 1.4, 28);
      std.add(canopy);
    }

    for (const sx of [-68, 68]) {
      for (const sz of [-90, 90]) {
        const pylon = new THREE.Mesh(sharedUnitBox, mats.lampPoleMat);
        pylon.position.set(sx, 0, sz);
        pylon.scale.set(2.0, 44, 2.0);
        const lamp = new THREE.Mesh(sharedUnitBox, mats.lampBulbMat);
        lamp.position.set(sx, 43.2, sz);
        lamp.scale.set(7.5, 2.2, 2.2);
        std.add(pylon, lamp);
      }
    }
    group.add(std);
  }

  // 6. Coastal Lighthouse on SE Beach Islet at (3650, 3180)
  const lhLx = 3650 - centerX;
  const lhLz = 3180 - centerZ;
  if (Math.abs(lhLx) < CHUNK_SIZE * 0.65 && Math.abs(lhLz) < CHUNK_SIZE * 0.65) {
    const wy = Math.max(WATER_LEVEL + 0.5, groundHeightAt(3650, 3180));
    const lh = new THREE.Group();
    lh.position.set(lhLx, wy - 0.5, lhLz);
    const deck = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    deck.scale.set(18, 2.2, 18);
    const towerGeo = new THREE.CylinderGeometry(3.2, 5.1, 30, 14);
    const stripeGeo = new THREE.CylinderGeometry(3.8, 4.4, 7.5, 14);
    geometries.push(towerGeo, stripeGeo);
    const tower = new THREE.Mesh(towerGeo, mats.kerbWhiteMat);
    tower.position.y = 17.2;
    const stripe = new THREE.Mesh(stripeGeo, mats.kerbRedMat);
    stripe.position.y = 19.5;
    const lantern = new THREE.Mesh(sharedUnitBox, mats.lampBulbMat);
    lantern.position.y = 32.5;
    lantern.scale.set(4.6, 4.0, 4.6);
    const dome = new THREE.Mesh(sharedUnitBox, mats.kerbRedMat);
    dome.position.y = 36.5;
    dome.scale.set(5.4, 1.8, 5.4);
    lh.add(deck, tower, stripe, lantern, dome);
    group.add(lh);
  }
}

function addTrafficLightGantry(
  group: THREE.Group,
  mats: MaterialLibrary,
  lx: number,
  wy: number,
  lz: number,
  rotY: number
): void {
  const g = new THREE.Group();
  g.position.set(lx, wy, lz);
  g.rotation.y = rotY;

  const pole = new THREE.Mesh(sharedUnitBox, mats.lampPoleMat);
  pole.scale.set(0.26, 6.2, 0.26);
  const arm = new THREE.Mesh(sharedUnitBox, mats.lampPoleMat);
  arm.position.set(2.8, 5.8, 0);
  arm.scale.set(5.8, 0.22, 0.22);
  const box = new THREE.Mesh(sharedUnitBox, mats.trafficHousingMat);
  box.position.set(4.8, 5.15, 0);
  box.scale.set(0.55, 1.35, 0.42);
  const red = new THREE.Mesh(sharedUnitBox, mats.trafficRedMat);
  red.position.set(4.8, 6.08, 0.22);
  red.scale.set(0.28, 0.28, 0.08);
  const yel = new THREE.Mesh(sharedUnitBox, mats.trafficYellowMat);
  yel.position.set(4.8, 5.68, 0.22);
  yel.scale.set(0.28, 0.28, 0.08);
  const grn = new THREE.Mesh(sharedUnitBox, mats.trafficGreenMat);
  grn.position.set(4.8, 5.28, 0.22);
  grn.scale.set(0.28, 0.28, 0.08);
  g.add(pole, arm, box, red, yel, grn);
  group.add(g);
}

function addBillboard(
  group: THREE.Group,
  mats: MaterialLibrary,
  lx: number,
  wy: number,
  lz: number,
  rotY: number,
  variant: number
): void {
  const g = new THREE.Group();
  g.position.set(lx, wy, lz);
  g.rotation.y = rotY;

  const pylon = new THREE.Mesh(sharedUnitBox, mats.lampPoleMat);
  pylon.scale.set(0.75, 10.5, 0.75);
  const frame = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
  frame.position.set(0, 10.2, 0);
  frame.scale.set(14.6, 5.6, 0.65);
  const adMat = mats.billboardAdMats[variant % mats.billboardAdMats.length];
  const faceF = new THREE.Mesh(sharedUnitBox, adMat);
  faceF.position.set(0, 10.5, 0.36);
  faceF.scale.set(13.8, 5.0, 0.08);
  const faceB = faceF.clone();
  faceB.position.z = -0.36;
  g.add(pylon, frame, faceF, faceB);
  group.add(g);
}

export function computeChunkBuildingLots(
  cx: number,
  cz: number,
  roads: RoadNetwork
): BuildingLot[] {
  const center = chunkCenter(cx, cz);
  const district = getDistrictAt(center.x, center.z);
  const rng = mulberry32(cx * 73856093 ^ cz * 19349663 ^ 918273);
  const lots: BuildingLot[] = [];

  const isUrban = district.buildingDensity > 0.15;
  const lotStep =
    district.zoneType === 'highrise' || district.zoneType === 'core'
      ? 48
      : district.zoneType === 'industrial' || district.zoneType === 'logistics' || district.zoneType === 'mall'
        ? 64
        : district.zoneType === 'villa'
          ? 58
          : 44;

  const half = CHUNK_SIZE * 0.5 - 22;
  for (let gx = -half; gx <= half; gx += lotStep) {
    for (let gz = -half; gz <= half; gz += lotStep) {
      if (!isUrban && rng() > 0.08) continue;
      if (rng() > district.buildingDensity) continue;

      const lx = gx + (rng() - 0.5) * 9;
      const lz = gz + (rng() - 0.5) * 9;
      const wx = center.x + lx;
      const wz = center.z + lz;

      // Skip ocean, steep peaks, and special landmark clearzones
      const wy = groundHeightAt(wx, wz);
      if (wy < WATER_LEVEL + 1.0 || wy > 52) continue;
      if (Math.hypot(wx, wz + 3320) < 480) continue; // Crater Lake clearzone
      if (Math.hypot((wx - 3750) * 0.9, wz + 380) < 760) continue; // Raceway track area
      if (Math.hypot(wx + 950, wz - 1250) < 165) continue; // Stadium arena
      if (Math.hypot(wx - 3650, wz - 3180) < 52) continue; // Lighthouse islet
      if (wx > -4680 && wx < -2520 && wz > -1060 && wz < 180) continue; // Twin-runway Airport clearzone
      if (Math.hypot(wx + 2650, wz - 2660) < 180) continue; // SW Harbor piers clearzone
      if (Math.hypot(wx, wz + 12) < 52) continue; // Spawn plaza + obelisk monument
      if (isNearCivicLandmark(wx, wz, 8)) continue; // Protect civic complexes (hospital, police, fire, gas, mall, etc.)

      const bw =
        district.zoneType === 'industrial' || district.zoneType === 'logistics'
          ? 30 + rng() * 18
          : district.zoneType === 'mall'
            ? 34 + rng() * 16
            : district.zoneType === 'villa'
              ? 14 + rng() * 8
              : 18 + rng() * 16;
      const bd =
        district.zoneType === 'industrial' || district.zoneType === 'logistics'
          ? 24 + rng() * 14
          : district.zoneType === 'villa'
            ? 12 + rng() * 7
            : 18 + rng() * 16;

      // Road clearance check so NO building ever sits on a road
      const halfDiag = Math.hypot(bw, bd) * 0.52 + 4.2;
      const { dist: roadDist } = roads.distanceToNearestRoad(wx, wz);
      if (roadDist < halfDiag) continue;

      const bh = district.minHeight + rng() * (district.maxHeight - district.minHeight);
      const rotY = Math.floor(rng() * 4) * (Math.PI / 2);

      lots.push({
        wx,
        wz,
        lx,
        lz,
        w: bw,
        d: bd,
        h: bh,
        rotY,
        zone: district.zoneType,
        seed: rng(),
      });
    }
  }
  return lots;
}

export function buildChunk(
  cx: number,
  cz: number,
  roads: RoadNetwork,
  mats: MaterialLibrary,
  treeFactor: number
): BuiltChunk {
  const key = `${cx}_${cz}`;
  const center = chunkCenter(cx, cz);
  const group = new THREE.Group();
  group.position.set(center.x, 0, center.z);
  const colliders: AABB2D[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const rng = mulberry32(cx * 73856093 ^ cz * 19349663 ^ 918273);

  const district = getDistrictAt(center.x, center.z);

  // 1. Continuous Terrain Patch (12 × 12 subdivisions for seamless chunk borders)
  const segs = 12;
  const terrainGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colArr = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const wx = center.x + lx;
    const wz = center.z + lz;
    const wy = groundHeightAt(wx, wz);
    posAttr.setY(i, wy);
    const rgb = terrainColorAt(wx, wz, wy);
    colArr[i * 3] = rgb[0];
    colArr[i * 3 + 1] = rgb[1];
    colArr[i * 3 + 2] = rgb[2];
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  const terrainMesh = new THREE.Mesh(terrainGeo, mats.terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 2. Road Segments in Chunk (with sidewalks, terrain-conforming height, & lane markings)
  const chunkRoads = roads.getSegmentsInChunk(cx, cz);
  const lampTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const treeTransforms: Array<{ x: number; y: number; z: number; scale: number; isPine: boolean; tint: number }> = [];
  const parkedTransforms: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
  const palmTransforms: Array<{ x: number; y: number; z: number; scale: number; rotY: number; tilt: number }> = [];
  const hydrantTransforms: Array<{ x: number; y: number; z: number }> = [];
  const bollardTransforms: Array<{ x: number; y: number; z: number }> = [];
  const planterTransforms: Array<{ x: number; y: number; z: number; rotY: number; tint: number }> = [];
  const benchTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const busStopTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const containerTransforms: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
  const umbrellaTransforms: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
  const trashBinTransforms: Array<{ x: number; y: number; z: number }> = [];
  const atmTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const speedSignTransforms: Array<{ x: number; y: number; z: number; rotY: number; fast: boolean }> = [];

  const palmZone =
    district.zoneType === 'beach' ||
    district.zoneType === 'marina' ||
    district.zoneType === 'villa' ||
    district.zoneType === 'nightlife' ||
    district.zoneType === 'core';

  for (const s of chunkRoads) {
    // Sample along segment so mountain/hill roads conform smoothly to groundHeightAt
    const subSteps = Math.max(1, Math.ceil(s.length / 75));
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const angle = Math.atan2(dx, dz);

    for (let k = 0; k < subSteps; k++) {
      const t0 = k / subSteps;
      const t1 = (k + 1) / subSteps;
      const mx = s.ax + dx * (t0 + t1) * 0.5;
      const mz = s.az + dz * (t0 + t1) * 0.5;

      // Only spawn sub-strip inside or overlapping this chunk to prevent duplicate overlap
      if (
        mx < center.x - CHUNK_SIZE * 0.58 ||
        mx > center.x + CHUNK_SIZE * 0.58 ||
        mz < center.z - CHUNK_SIZE * 0.58 ||
        mz > center.z + CHUNK_SIZE * 0.58
      ) {
        continue;
      }

      const x0 = s.ax + dx * t0;
      const z0 = s.az + dz * t0;
      const x1 = s.ax + dx * t1;
      const z1 = s.az + dz * t1;
      const y0 = roadDeckYAt(x0, z0);
      const y1 = roadDeckYAt(x1, z1);
      const my = (y0 + y1) * 0.5;
      const segLen = Math.hypot(x1 - x0, z1 - z0) + 1.8; // slight overlap eliminates intersection seams
      const pitch = -Math.atan2(y1 - y0, Math.hypot(x1 - x0, z1 - z0));
      const isBridge = groundHeightAt(mx, mz) < WATER_LEVEL + 0.35;

      const roadGeo = new THREE.BoxGeometry(s.width, 0.22, segLen);
      const uv = roadGeo.attributes.uv as THREE.BufferAttribute;
      const repeatZ = Math.max(1, segLen / 18);
      for (let u = 0; u < uv.count; u++) {
        uv.setY(u, uv.getY(u) * repeatZ);
      }
      geometries.push(roadGeo);

      const roadMat =
        s.kind === 'runway'
          ? mats.runwayMat
          : s.kind === 'highway'
            ? mats.asphaltHighway
            : s.kind === 'arterial' || s.kind === 'coastal'
              ? mats.asphaltArterial
              : s.kind === 'race'
                ? mats.asphaltRace
                : mats.asphaltStreet;

      const mesh = new THREE.Mesh(roadGeo, roadMat);
      mesh.position.set(mx - center.x, my, mz - center.z);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = angle;
      mesh.rotation.x = pitch;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Real 3D Bridge Structure (concrete deck, side parapets & seabed support piers)
      if (isBridge && s.kind !== 'runway') {
        const deckW = s.width + 2.4;
        const deck = new THREE.Mesh(sharedUnitBox, mats.bridgeDeckMat);
        deck.position.set(mx - center.x, my - 1.25, mz - center.z);
        deck.rotation.order = 'YXZ';
        deck.rotation.y = angle;
        deck.rotation.x = pitch;
        deck.scale.set(deckW, 1.18, segLen);
        group.add(deck);

        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const railOff = s.width * 0.5 + 0.72;
        for (const side of [-1, 1]) {
          const parapet = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
          parapet.position.set(
            mx + perpX * railOff * side - center.x,
            my - 0.1,
            mz + perpZ * railOff * side - center.z
          );
          parapet.rotation.order = 'YXZ';
          parapet.rotation.y = angle;
          parapet.rotation.x = pitch;
          parapet.scale.set(0.65, 1.35, segLen);
          group.add(parapet);
        }

        // Twin cylindrical/box piers descending cleanly down into the waterway bed
        const pierH = my - (WATER_LEVEL - 8.5);
        for (const side of [-1, 1]) {
          const pier = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
          pier.position.set(
            mx + perpX * (s.width * 0.34) * side - center.x,
            WATER_LEVEL - 8.5,
            mz + perpZ * (s.width * 0.34) * side - center.z
          );
          pier.rotation.y = angle;
          pier.scale.set(2.4, Math.max(2, pierH), 3.2);
          group.add(pier);
        }
      }

      // Sidewalk shoulders on dry urban arterials & streets
      if (!isBridge && (s.kind === 'arterial' || s.kind === 'street' || s.kind === 'coastal')) {
        const swWidth = s.width + 6.4;
        const swGeo = new THREE.BoxGeometry(swWidth, 0.18, segLen - 0.8);
        geometries.push(swGeo);
        const swMesh = new THREE.Mesh(swGeo, mats.sidewalkMat);
        swMesh.position.set(mx - center.x, my - 0.06, mz - center.z);
        swMesh.rotation.order = 'YXZ';
        swMesh.rotation.y = angle;
        swMesh.rotation.x = pitch;
        swMesh.receiveShadow = true;
        group.add(swMesh);

        // Collect streetlamp placements along sidewalks
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const lampOff = s.width * 0.5 + 1.65;
        if (k % 2 === 0 && rng() > 0.15) {
          lampTransforms.push({
            x: mx + perpX * lampOff - center.x,
            y: my + 0.05,
            z: mz + perpZ * lampOff - center.z,
            rotY: angle + Math.PI,
          });
          lampTransforms.push({
            x: mx - perpX * lampOff - center.x,
            y: my + 0.05,
            z: mz - perpZ * lampOff - center.z,
            rotY: angle,
          });
        }

        // GTA-style boulevard palms along coastal, core, nightlife, beach, marina & villa sidewalks
        if ((s.kind === 'coastal' || (s.kind === 'arterial' && palmZone)) && k % 2 === 1 && rng() > 0.22) {
          const palmOff = s.width * 0.5 + 2.35;
          for (const side of [-1, 1]) {
            palmTransforms.push({
              x: mx + perpX * palmOff * side - center.x,
              y: my - 0.02,
              z: mz + perpZ * palmOff * side - center.z,
              scale: 0.85 + rng() * 0.42,
              rotY: rng() * Math.PI * 2,
              tilt: (rng() - 0.5) * 0.14,
            });
          }
        }

        // Urban street furniture: planters, benches, hydrants, bollards, & bus shelters
        const isUrbanStreet = district.buildingDensity > 0.35;
        if (isUrbanStreet || s.kind === 'coastal') {
          const fx = Math.sin(angle);
          const fz = Math.cos(angle);
          const propOff = s.width * 0.5 + 2.45;
          const propSide = rng() > 0.5 ? 1 : -1;

          // Fire hydrants & trash bins near corners
          if (rng() > 0.42) {
            const hx = mx + perpX * (s.width * 0.5 + 0.85) * -propSide + fx * 12 - center.x;
            const hz = mz + perpZ * (s.width * 0.5 + 0.85) * -propSide + fz * 12 - center.z;
            hydrantTransforms.push({ x: hx, y: my + 0.03, z: hz });
          }
          if (rng() > 0.36) {
            trashBinTransforms.push({
              x: mx + perpX * (s.width * 0.5 + 1.05) * propSide - fx * 11 - center.x,
              y: my + 0.03,
              z: mz + perpZ * (s.width * 0.5 + 1.05) * propSide - fz * 11 - center.z,
            });
          }

          // Sidewalk ATM kiosks in commercial/core/mall/nightlife zones
          if (
            (district.zoneType === 'core' ||
              district.zoneType === 'commercial' ||
              district.zoneType === 'mall' ||
              district.zoneType === 'nightlife' ||
              district.zoneType === 'highrise') &&
            k === 1 &&
            rng() > 0.68
          ) {
            atmTransforms.push({
              x: mx + perpX * (s.width * 0.5 + 2.65) * -propSide + fx * 5 - center.x,
              y: my + 0.03,
              z: mz + perpZ * (s.width * 0.5 + 2.65) * -propSide + fz * 5 - center.z,
              rotY: angle + (propSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
            });
          }

          // Sidewalk planters & benches on main streets
          if (s.kind === 'arterial' || s.kind === 'coastal') {
            if (rng() > 0.4) {
              planterTransforms.push({
                x: mx + perpX * propOff * propSide + fx * 8 - center.x,
                y: my + 0.03,
                z: mz + perpZ * propOff * propSide + fz * 8 - center.z,
                rotY: angle,
                tint: rng(),
              });
            }
            if (rng() > 0.58) {
              benchTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.15) * -propSide - fx * 9 - center.x,
                y: my + 0.03,
                z: mz + perpZ * (s.width * 0.5 + 2.15) * -propSide - fz * 9 - center.z,
                rotY: angle + (propSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
              });
            }
            // Speed limit sign (50 km/s urban)
            if (k === 0 && rng() > 0.55) {
              speedSignTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 1.0) * propSide + fx * 15 - center.x,
                y: my + 0.03,
                z: mz + perpZ * (s.width * 0.5 + 1.0) * propSide + fz * 15 - center.z,
                rotY: angle,
                fast: false,
              });
            }
            // Bus stop shelters occasionally along arterial & coastal roads
            if (k === 1 && rng() > 0.58) {
              busStopTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.55) * propSide - center.x,
                y: my + 0.03,
                z: mz + perpZ * (s.width * 0.5 + 2.55) * propSide - center.z,
                rotY: angle + (propSide > 0 ? Math.PI : 0),
              });
            }
          }
        }

        // Parked cars on curbs in urban/residential areas
        if (
          (s.kind === 'street' || s.kind === 'arterial') &&
          district.buildingDensity > 0.45 &&
          rng() > 0.52
        ) {
          const side = rng() > 0.5 ? 1 : -1;
          const carOff = s.width * 0.5 - 1.5;
          const carColors = [0x2a2f38, 0x7a2121, 0x3b4858, 0x8f969e, 0x5c5347, 0x1d2633, 0xb8860b, 0x1f4e4a];
          parkedTransforms.push({
            x: mx + perpX * carOff * side - center.x,
            y: my + 0.08,
            z: mz + perpZ * carOff * side - center.z,
            rotY: angle,
            color: carColors[Math.floor(rng() * carColors.length)],
          });
        }

        // Zebra crosswalk, corner bollards & cycling overhead traffic light near arterial intersections
        if (s.kind === 'arterial' && k === 0 && segLen > 24) {
          const cwOff = Math.min(11, segLen * 0.36);
          const fx = Math.sin(angle);
          const fz = Math.cos(angle);
          const cwx = x0 + fx * cwOff - center.x;
          const cwz = z0 + fz * cwOff - center.z;
          const cwGeo = new THREE.PlaneGeometry(s.width - 1.2, 4.4);
          cwGeo.rotateX(-Math.PI / 2);
          geometries.push(cwGeo);
          const cw = new THREE.Mesh(cwGeo, mats.crosswalkMat);
          cw.position.set(cwx, my + 0.14, cwz);
          cw.rotation.y = angle;
          group.add(cw);

          // Corner pedestrian bollards flanking crosswalk
          for (const side of [-1, 1]) {
            for (const bOff of [-1.8, 0, 1.8]) {
              bollardTransforms.push({
                x: cwx + perpX * (s.width * 0.5 + 0.65) * side + fx * bOff,
                y: my + 0.03,
                z: cwz + perpZ * (s.width * 0.5 + 0.65) * side + fz * bOff,
              });
            }
          }

          if (rng() > 0.35) {
            addTrafficLightGantry(
              group,
              mats,
              cwx + perpX * (s.width * 0.5 + 1.2),
              my,
              cwz + perpZ * (s.width * 0.5 + 1.2),
              angle + Math.PI
            );
          }
        }
      }

      // Highway steel guardrails & occasional iconic UNDERCITY billboards
      if (s.kind === 'highway') {
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const railOff = s.width * 0.5 + 0.35;
        const railGeo = new THREE.BoxGeometry(0.28, 0.9, segLen - 1.0);
        geometries.push(railGeo);
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(railGeo, mats.guardrailMat);
          rail.position.set(mx + perpX * railOff * side - center.x, my + 0.48, mz + perpZ * railOff * side - center.z);
          rail.rotation.order = 'YXZ';
          rail.rotation.y = angle;
          rail.rotation.x = pitch;
          group.add(rail);
        }
        if (k === 0 && rng() > 0.45) {
          const side = rng() > 0.5 ? 1 : -1;
          addBillboard(
            group,
            mats,
            mx + perpX * (s.width * 0.5 + 10) * side - center.x,
            my,
            mz + perpZ * (s.width * 0.5 + 10) * side - center.z,
            angle + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
            Math.floor(rng() * mats.billboardAdMats.length)
          );
        }
        // Overhead green directional highway gantry sign & 80 km/s limit sign
        if (!isBridge && k === 0 && rng() > 0.72) {
          addHighwayGantrySign(
            group,
            mats,
            mx - center.x,
            my,
            mz - center.z,
            s.width,
            angle,
            Math.floor(rng() * mats.gantrySignMats.length)
          );
        }
        if (k === 1 && rng() > 0.62) {
          speedSignTransforms.push({
            x: mx + perpX * (s.width * 0.5 + 1.4) - center.x,
            y: my + 0.03,
            z: mz + perpZ * (s.width * 0.5 + 1.4) - center.z,
            rotY: angle,
            fast: true,
          });
        }
      } else if (s.kind === 'race') {
        // Red & white apex kerbs along the raceway circuit edges
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const kerbOff = s.width * 0.5 + 0.45;
        const kerbGeo = new THREE.BoxGeometry(1.1, 0.24, segLen);
        geometries.push(kerbGeo);
        for (const side of [-1, 1]) {
          const kerb = new THREE.Mesh(kerbGeo, k % 2 === 0 ? mats.kerbRedMat : mats.kerbWhiteMat);
          kerb.position.set(mx + perpX * kerbOff * side - center.x, my + 0.04, mz + perpZ * kerbOff * side - center.z);
          kerb.rotation.order = 'YXZ';
          kerb.rotation.y = angle;
          kerb.rotation.x = pitch;
          group.add(kerb);
        }
      } else if (
        s.kind === 'arterial' &&
        (district.zoneType === 'core' ||
          district.zoneType === 'commercial' ||
          district.zoneType === 'nightlife' ||
          district.zoneType === 'mall') &&
        k === 1 &&
        rng() > 0.52
      ) {
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        addBillboard(
          group,
          mats,
          mx + perpX * (s.width * 0.5 + 7.5) - center.x,
          my,
          mz + perpZ * (s.width * 0.5 + 7.5) - center.z,
          angle + Math.PI * 0.5,
          Math.floor(rng() * mats.billboardAdMats.length)
        );
      }
    }
  }

  // 3. Special Landmarks & Realistic Civic Infrastructure (Hospital, Police, Fire, Gas Stations, Mall, Supermarket, Parking Garage, Construction Site, Cafe, Dealership)
  addAirportLandmarks(group, mats, center.x, center.z);
  addSpecialDistrictLandmarks(group, mats, geometries, center.x, center.z);
  addCivicLandmarksToChunk(group, mats, colliders, center.x, center.z);

  // 4. Deterministic Buildings — exact same footprints rendered on the real city map!
  const buildingLots = computeChunkBuildingLots(cx, cz, roads);
  for (let i = 0; i < buildingLots.length; i++) {
    const lot = buildingLots[i];
    const wy = groundHeightAt(lot.wx, lot.wz);
    makeBuildingVariant(
      group,
      mats,
      district,
      lot.lx,
      wy,
      lot.lz,
      lot.w,
      lot.d,
      lot.h,
      lot.rotY,
      rng
    );

    const hw = lot.rotY === Math.PI / 2 || lot.rotY === (Math.PI * 3) / 2 ? lot.d * 0.5 : lot.w * 0.5;
    const hd = lot.rotY === Math.PI / 2 || lot.rotY === (Math.PI * 3) / 2 ? lot.w * 0.5 : lot.d * 0.5;
    colliders.push({
      minX: lot.wx - hw,
      maxX: lot.wx + hw,
      minZ: lot.wz - hd,
      maxZ: lot.wz + hd,
      maxY: wy + lot.h,
    });
  }

  // 5. Trees (InstancedMesh for high density & low draw calls)
  const treeTargetCount = Math.floor((14 + district.treeDensity * 52) * treeFactor);
  for (let i = 0; i < treeTargetCount; i++) {
    const lx = (rng() - 0.5) * (CHUNK_SIZE - 16);
    const lz = (rng() - 0.5) * (CHUNK_SIZE - 16);
    const wx = center.x + lx;
    const wz = center.z + lz;
    const wy = groundHeightAt(wx, wz);
    if (wy < WATER_LEVEL + 0.9 || wy > 74) continue;
    if (wx > -4680 && wx < -2520 && wz > -1060 && wz < 180) continue; // twin-runway airport
    if (Math.hypot((wx - 3750) * 0.9, wz + 380) < 700) continue; // raceway tarmac
    if (isNearCivicLandmark(wx, wz, 2)) continue; // civic complexes
    if (roads.isPointOnRoad(wx, wz, 5.5)) continue;

    // Skip inside any building collider
    let hitBld = false;
    for (let c = 0; c < colliders.length; c++) {
      const box = colliders[c];
      if (wx >= box.minX - 2 && wx <= box.maxX + 2 && wz >= box.minZ - 2 && wz <= box.maxZ + 2) {
        hitBld = true;
        break;
      }
    }
    if (hitBld) continue;

    treeTransforms.push({
      x: lx,
      y: wy - 0.2,
      z: lz,
      scale: 0.78 + rng() * 0.72,
      isPine: wy > 18 || district.zoneType === 'mountain' || district.zoneType === 'forest',
      tint: rng(),
    });
  }

  // 5b. Colorful Stacked Shipping Containers in Industrial / Logistics / Marina yards
  if (
    district.zoneType === 'industrial' ||
    district.zoneType === 'logistics' ||
    district.zoneType === 'marina'
  ) {
    const cPalette = [0xb91c1c, 0x1d4ed8, 0xb45309, 0x0f766e, 0x475569, 0x7c2d12];
    const yardCount = Math.floor(8 + rng() * 10);
    for (let i = 0; i < yardCount; i++) {
      const lx = (rng() - 0.5) * (CHUNK_SIZE - 42);
      const lz = (rng() - 0.5) * (CHUNK_SIZE - 42);
      const wx = center.x + lx;
      const wz = center.z + lz;
      const wy = groundHeightAt(wx, wz);
      if (wy < WATER_LEVEL + 0.35) continue;
      if (roads.isPointOnRoad(wx, wz, 10)) continue;
      let hitBld = false;
      for (let c = 0; c < colliders.length; c++) {
        const box = colliders[c];
        if (wx >= box.minX - 6 && wx <= box.maxX + 6 && wz >= box.minZ - 6 && wz <= box.maxZ + 6) {
          hitBld = true;
          break;
        }
      }
      if (hitBld) continue;

      const rotY = Math.floor(rng() * 2) * (Math.PI * 0.5);
      const stacks = rng() > 0.48 ? 2 : 1;
      for (let st = 0; st < stacks; st++) {
        containerTransforms.push({
          x: lx,
          y: wy + st * 2.62,
          z: lz,
          rotY,
          color: cPalette[Math.floor(rng() * cPalette.length)],
        });
      }
    }
  }

  // 5c. Beach Umbrellas & Coastal Palms along southern sandy shoreline
  const uPalette = [0xdc2626, 0xf8fafc, 0xf59e0b, 0x0ea5e9, 0x14b8a6, 0xe11d48];
  const beachCheck = center.z + CHUNK_SIZE * 0.5 > coastZAt(center.x) - 240;
  if (beachCheck) {
    const uCount = Math.floor(24 * Math.max(0.5, treeFactor));
    for (let i = 0; i < uCount; i++) {
      const lx = (rng() - 0.5) * (CHUNK_SIZE - 24);
      const lz = (rng() - 0.5) * (CHUNK_SIZE - 24);
      const wx = center.x + lx;
      const wz = center.z + lz;
      const coastZ = coastZAt(wx);
      if (wz < coastZ - 210 || wz > coastZ - 14) continue;
      const wy = groundHeightAt(wx, wz);
      if (wy < WATER_LEVEL + 0.5 || wy > 4.5) continue;
      if (roads.isPointOnRoad(wx, wz, 8)) continue;
      if (Math.hypot(wx + 2580, wz - 2240) < 520) continue; // keep SW harbor clear

      if (rng() > 0.25) {
        umbrellaTransforms.push({
          x: lx,
          y: wy - 0.08,
          z: lz,
          rotY: rng() * Math.PI * 2,
          color: uPalette[Math.floor(rng() * uPalette.length)],
        });
      } else {
        palmTransforms.push({
          x: lx,
          y: wy - 0.2,
          z: lz,
          scale: 0.8 + rng() * 0.48,
          rotY: rng() * Math.PI * 2,
          tilt: (rng() - 0.5) * 0.22,
        });
      }
    }
  }

  // Build InstancedMesh for streetlamps (3 parts: pole + arm + glowing luminaire)
  if (lampTransforms.length > 0) {
    const poles = new THREE.InstancedMesh(sharedLampPoleGeo, mats.lampPoleMat, lampTransforms.length);
    const arms = new THREE.InstancedMesh(sharedLampArmGeo, mats.lampPoleMat, lampTransforms.length);
    const bulbs = new THREE.InstancedMesh(sharedLampBulbGeo, mats.lampBulbMat, lampTransforms.length);
    for (let i = 0; i < lampTransforms.length; i++) {
      const t = lampTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      poles.setMatrixAt(i, _mat4);
      arms.setMatrixAt(i, _mat4);
      bulbs.setMatrixAt(i, _mat4);
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    arms.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    group.add(poles, arms, bulbs);
  }

  // Build InstancedMesh for trees (trunk + pine/broadleaf foliage)
  if (treeTransforms.length > 0) {
    const trunks = new THREE.InstancedMesh(sharedTrunkGeo, mats.trunkMat, treeTransforms.length);
    const pines = treeTransforms.filter((t) => t.isPine);
    const broads = treeTransforms.filter((t) => !t.isPine);

    for (let i = 0; i < treeTransforms.length; i++) {
      const t = treeTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _quat.identity();
      _scale.set(t.scale, t.scale, t.scale);
      _mat4.compose(_pos, _quat, _scale);
      trunks.setMatrixAt(i, _mat4);
    }
    trunks.instanceMatrix.needsUpdate = true;
    trunks.computeBoundingSphere();
    group.add(trunks);

    if (pines.length > 0) {
      const mesh = new THREE.InstancedMesh(sharedFoliageConeGeo, mats.foliageMat, pines.length);
      for (let i = 0; i < pines.length; i++) {
        const t = pines[i];
        _pos.set(t.x, t.y, t.z);
        _euler.set(0, t.tint * Math.PI * 2, 0);
        _quat.setFromEuler(_euler);
        _scale.set(t.scale, t.scale * 1.15, t.scale);
        _mat4.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(i, _mat4);
        _color.setRGB(0.14 + t.tint * 0.06, 0.27 + t.tint * 0.08, 0.17 + t.tint * 0.05);
        mesh.setColorAt(i, _color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }

    if (broads.length > 0) {
      const mesh = new THREE.InstancedMesh(sharedFoliageCrownGeo, mats.foliageMat, broads.length);
      for (let i = 0; i < broads.length; i++) {
        const t = broads[i];
        _pos.set(t.x, t.y, t.z);
        _euler.set(0, t.tint * Math.PI * 2, 0);
        _quat.setFromEuler(_euler);
        _scale.set(t.scale * 1.05, t.scale * 0.9, t.scale * 1.05);
        _mat4.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(i, _mat4);
        _color.setRGB(0.19 + t.tint * 0.08, 0.34 + t.tint * 0.1, 0.16 + t.tint * 0.06);
        mesh.setColorAt(i, _color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  // Build InstancedMesh for parked cars
  if (parkedTransforms.length > 0) {
    const bodies = new THREE.InstancedMesh(sharedParkedBodyGeo, mats.parkedCarMat, parkedTransforms.length);
    const cabins = new THREE.InstancedMesh(sharedParkedCabinGeo, mats.concreteDarkMat, parkedTransforms.length);
    for (let i = 0; i < parkedTransforms.length; i++) {
      const t = parkedTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      bodies.setMatrixAt(i, _mat4);
      cabins.setMatrixAt(i, _mat4);
      _color.setHex(t.color);
      bodies.setColorAt(i, _color);
    }
    bodies.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    bodies.computeBoundingSphere();
    cabins.computeBoundingSphere();
    group.add(bodies, cabins);
  }

  // Build InstancedMesh for Palm Trees (boulevards & coastal beaches)
  if (palmTransforms.length > 0) {
    const pTrunks = new THREE.InstancedMesh(sharedPalmTrunkGeo, mats.trunkMat, palmTransforms.length);
    const pCrowns = new THREE.InstancedMesh(sharedPalmCrownGeo, mats.palmLeafMat, palmTransforms.length);
    for (let i = 0; i < palmTransforms.length; i++) {
      const t = palmTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(t.tilt, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(t.scale, t.scale, t.scale);
      _mat4.compose(_pos, _quat, _scale);
      pTrunks.setMatrixAt(i, _mat4);
      pCrowns.setMatrixAt(i, _mat4);
    }
    pTrunks.instanceMatrix.needsUpdate = true;
    pCrowns.instanceMatrix.needsUpdate = true;
    pTrunks.computeBoundingSphere();
    pCrowns.computeBoundingSphere();
    group.add(pTrunks, pCrowns);
  }

  // Build InstancedMesh for Fire Hydrants
  if (hydrantTransforms.length > 0) {
    const mesh = new THREE.InstancedMesh(sharedHydrantGeo, mats.hydrantMat, hydrantTransforms.length);
    for (let i = 0; i < hydrantTransforms.length; i++) {
      const t = hydrantTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _quat.identity();
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // Build InstancedMesh for Crosswalk Bollards
  if (bollardTransforms.length > 0) {
    const mesh = new THREE.InstancedMesh(sharedBollardGeo, mats.metalTrimMat, bollardTransforms.length);
    for (let i = 0; i < bollardTransforms.length; i++) {
      const t = bollardTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _quat.identity();
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // Build InstancedMesh for Sidewalk Planters & Shrubs
  if (planterTransforms.length > 0) {
    const boxes = new THREE.InstancedMesh(sharedPlanterGeo, mats.concreteDarkMat, planterTransforms.length);
    const shrubs = new THREE.InstancedMesh(sharedPlanterShrubGeo, mats.foliageMat, planterTransforms.length);
    for (let i = 0; i < planterTransforms.length; i++) {
      const t = planterTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      boxes.setMatrixAt(i, _mat4);
      shrubs.setMatrixAt(i, _mat4);
      _color.setRGB(0.2 + t.tint * 0.08, 0.36 + t.tint * 0.1, 0.16 + t.tint * 0.05);
      shrubs.setColorAt(i, _color);
    }
    boxes.instanceMatrix.needsUpdate = true;
    shrubs.instanceMatrix.needsUpdate = true;
    if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
    boxes.computeBoundingSphere();
    shrubs.computeBoundingSphere();
    group.add(boxes, shrubs);
  }

  // Build InstancedMesh for Street Benches
  if (benchTransforms.length > 0) {
    const mesh = new THREE.InstancedMesh(sharedBenchGeo, mats.woodDeckMat, benchTransforms.length);
    for (let i = 0; i < benchTransforms.length; i++) {
      const t = benchTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // Build InstancedMesh for Glass Bus Stop Shelters (frame posts + glass + roof + glowing ad panel)
  if (busStopTransforms.length > 0) {
    const postsL = new THREE.InstancedMesh(sharedBusPostGeo, mats.lampPoleMat, busStopTransforms.length);
    const postsR = new THREE.InstancedMesh(sharedBusPostGeo, mats.lampPoleMat, busStopTransforms.length);
    const glasses = new THREE.InstancedMesh(sharedBusGlassGeo, mats.shelterGlassMat, busStopTransforms.length);
    const roofs = new THREE.InstancedMesh(sharedBusRoofGeo, mats.metalTrimMat, busStopTransforms.length);
    const ads = new THREE.InstancedMesh(sharedBusAdGeo, mats.billboardAccentMat, busStopTransforms.length);
    for (let i = 0; i < busStopTransforms.length; i++) {
      const t = busStopTransforms[i];
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(t.x, t.y, t.z);
      _mat4.compose(_pos, _quat, _scale);
      glasses.setMatrixAt(i, _mat4);
      roofs.setMatrixAt(i, _mat4);
      ads.setMatrixAt(i, _mat4);

      const sinR = Math.sin(t.rotY);
      const cosR = Math.cos(t.rotY);
      _pos.set(t.x + sinR * 2.25, t.y, t.z + cosR * 2.25);
      _mat4.compose(_pos, _quat, _scale);
      postsL.setMatrixAt(i, _mat4);
      _pos.set(t.x - sinR * 2.25, t.y, t.z - cosR * 2.25);
      _mat4.compose(_pos, _quat, _scale);
      postsR.setMatrixAt(i, _mat4);
    }
    for (const m of [postsL, postsR, glasses, roofs, ads]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
    group.add(postsL, postsR, glasses, roofs, ads);
  }

  // Build InstancedMesh for Shipping Containers
  if (containerTransforms.length > 0) {
    const mesh = new THREE.InstancedMesh(sharedContainerGeo, mats.containerMat, containerTransforms.length);
    for (let i = 0; i < containerTransforms.length; i++) {
      const t = containerTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
      _color.setHex(t.color);
      mesh.setColorAt(i, _color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // Build InstancedMesh for Beach Umbrellas
  if (umbrellaTransforms.length > 0) {
    const poles = new THREE.InstancedMesh(sharedUmbrellaPoleGeo, mats.metalTrimMat, umbrellaTransforms.length);
    const tops = new THREE.InstancedMesh(sharedUmbrellaTopGeo, mats.umbrellaMat, umbrellaTransforms.length);
    for (let i = 0; i < umbrellaTransforms.length; i++) {
      const t = umbrellaTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0.06, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      poles.setMatrixAt(i, _mat4);
      tops.setMatrixAt(i, _mat4);
      _color.setHex(t.color);
      tops.setColorAt(i, _color);
    }
    poles.instanceMatrix.needsUpdate = true;
    tops.instanceMatrix.needsUpdate = true;
    if (tops.instanceColor) tops.instanceColor.needsUpdate = true;
    poles.computeBoundingSphere();
    tops.computeBoundingSphere();
    group.add(poles, tops);
  }

  // Build InstancedMesh for Urban Trash Bins
  if (trashBinTransforms.length > 0) {
    const bins = new THREE.InstancedMesh(sharedTrashBinGeo, mats.trashBinMat, trashBinTransforms.length);
    for (let i = 0; i < trashBinTransforms.length; i++) {
      const t = trashBinTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _quat.identity();
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      bins.setMatrixAt(i, _mat4);
    }
    bins.instanceMatrix.needsUpdate = true;
    bins.computeBoundingSphere();
    group.add(bins);
  }

  // Build InstancedMesh for Sidewalk ATM Kiosks
  if (atmTransforms.length > 0) {
    const bodies = new THREE.InstancedMesh(sharedAtmBodyGeo, mats.concreteDarkMat, atmTransforms.length);
    const faces = new THREE.InstancedMesh(sharedAtmFaceGeo, mats.atmFrontMat, atmTransforms.length);
    for (let i = 0; i < atmTransforms.length; i++) {
      const t = atmTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      bodies.setMatrixAt(i, _mat4);
      faces.setMatrixAt(i, _mat4);
    }
    bodies.instanceMatrix.needsUpdate = true;
    faces.instanceMatrix.needsUpdate = true;
    bodies.computeBoundingSphere();
    faces.computeBoundingSphere();
    group.add(bodies, faces);
  }

  // Build InstancedMesh for Speed Limit Road Signs (50 / 80 km/h)
  if (speedSignTransforms.length > 0) {
    const posts = new THREE.InstancedMesh(sharedSignPostGeo, mats.metalTrimMat, speedSignTransforms.length);
    const s50 = speedSignTransforms.filter((s) => !s.fast);
    const s80 = speedSignTransforms.filter((s) => s.fast);
    for (let i = 0; i < speedSignTransforms.length; i++) {
      const t = speedSignTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      posts.setMatrixAt(i, _mat4);
    }
    posts.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    group.add(posts);

    const buildDiscs = (arr: typeof speedSignTransforms, mat: THREE.Material) => {
      if (arr.length === 0) return;
      const discs = new THREE.InstancedMesh(sharedSpeedDiscGeo, mat, arr.length);
      for (let i = 0; i < arr.length; i++) {
        const t = arr[i];
        _pos.set(t.x, t.y, t.z);
        _euler.set(0, t.rotY, 0);
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        discs.setMatrixAt(i, _mat4);
      }
      discs.instanceMatrix.needsUpdate = true;
      discs.computeBoundingSphere();
      group.add(discs);
    };
    buildDiscs(s50, mats.speed50Mat);
    buildDiscs(s80, mats.speed80Mat);
  }

  return {
    key,
    cx,
    cz,
    group,
    colliders,
    geometries,
    dispose: () => {
      for (const g of geometries) g.dispose();
    },
  };
}
