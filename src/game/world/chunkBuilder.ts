import * as THREE from 'three';
import { AABB2D, DistrictDef } from '../types';
import { MaterialLibrary } from '../rendering/materials';
import { getDistrictAt } from './districts';
import { RoadNetwork } from './roadNetwork';
import { coastZAt, groundHeightAt, isInPortDeck, roadDeckYAt, terrainColorAt } from './terrain';
import {
  CHUNK_SIZE,
  CURB_HEIGHT_ABOVE_ROAD,
  ROAD_CENTER_OFFSET,
  ROAD_SLAB_THICKNESS,
  SIDEWALK_HEIGHT_ABOVE_ROAD,
  WATER_LEVEL,
  chunkCenter,
  mulberry32,
} from './worldConfig';

function pushOBBCollider(
  colliders: AABB2D[],
  cx: number,
  cz: number,
  width: number,
  depth: number,
  rotY: number,
  maxY: number,
  layer: AABB2D['layer'] = 'solid',
  minY = -999
): void {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const absC = Math.abs(cosY);
  const absS = Math.abs(sinY);
  const bhw = absC * hw + absS * hd;
  const bhd = absS * hw + absC * hd;
  colliders.push({
    minX: cx - bhw,
    maxX: cx + bhw,
    minZ: cz - bhd,
    maxZ: cz + bhd,
    maxY,
    minY,
    layer,
    cx,
    cz,
    hw,
    hd,
    cosY,
    sinY,
  });
}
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
const sharedOctagonGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
sharedOctagonGeo.translate(0, 0.5, 0);
const sharedCylTowerGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
sharedCylTowerGeo.translate(0, 0.5, 0);
const sharedRoofPyramidGeo = new THREE.ConeGeometry(0.72, 1, 4);
sharedRoofPyramidGeo.rotateY(Math.PI / 4);
sharedRoofPyramidGeo.translate(0, 0.5, 0);
const sharedSawtoothGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 3);
sharedSawtoothGeo.rotateZ(Math.PI / 2);
sharedSawtoothGeo.translate(0, 0.25, 0);

const sharedLampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 6);
sharedLampPoleGeo.translate(0, 3.8, 0);
const sharedLampArmGeo = new THREE.BoxGeometry(2.1, 0.12, 0.14);
sharedLampArmGeo.translate(0.95, 7.5, 0);
const sharedLampBulbGeo = new THREE.BoxGeometry(0.75, 0.16, 0.3);
sharedLampBulbGeo.translate(1.65, 7.36, 0);
const sharedLampPoolGeo = new THREE.PlaneGeometry(14.0, 14.0);
sharedLampPoolGeo.rotateX(-Math.PI / 2);
sharedLampPoolGeo.translate(1.65, 0.11, 0);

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

const sharedHedgeGeo = new THREE.BoxGeometry(1.15, 0.82, 4.8);
sharedHedgeGeo.translate(0, 0.41, 0);
const sharedJerseyGeo = new THREE.BoxGeometry(0.68, 0.96, 3.2);
sharedJerseyGeo.translate(0, 0.48, 0);
const sharedCafeTableGeo = new THREE.CylinderGeometry(0.62, 0.55, 0.78, 8);
sharedCafeTableGeo.translate(0, 0.39, 0);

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

function addFoundationSkirt(
  bGroup: THREE.Group,
  mats: MaterialLibrary,
  w: number,
  d: number
): void {
  // Recessed deep concrete plinth strictly below flat terrain (only prevents gaps on steep hillside lots)
  const skirt = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
  skirt.position.y = -2.6;
  skirt.scale.set(w * 0.96, 2.62, d * 0.96);
  skirt.receiveShadow = true;
  bGroup.add(skirt);
}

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
  bGroup.position.set(lx, wy - 0.12, lz);
  bGroup.rotation.y = rotY;
  addFoundationSkirt(bGroup, mats, w, d);

  const zone = district.zoneType;
  const neonMats = [mats.neonCyanMat, mats.neonAmberMat, mats.billboardAccentMat];

  if (zone === 'highrise' || (zone === 'core' && h > 48) || (zone === 'commercial' && h > 56)) {
    const facade = mats.glassTowers[Math.floor(rng() * mats.glassTowers.length)];
    const storefront = mats.storefronts[Math.floor(rng() * mats.storefronts.length)];
    const accent = neonMats[Math.floor(rng() * neonMats.length)];
    const archRoll = rng();

    // 1. Grounded lobby podium base + corner pilasters + entrance canopy + projecting cornice
    const podH = Math.min(10.5, Math.max(5.8, h * 0.14));
    const isRound = archRoll > 0.62;
    const isOct = archRoll > 0.36 && archRoll <= 0.62;

    const podium = new THREE.Mesh(sharedUnitBox, storefront);
    podium.position.y = -0.35;
    podium.scale.set(w * 1.03, podH + 0.35, d * 1.03);
    podium.castShadow = true;
    podium.receiveShadow = true;
    bGroup.add(podium);

    // Corner structural masonry pilasters anchor the podium crisply to the sidewalk
    const pilW = Math.max(1.1, Math.min(2.2, w * 0.08));
    const pilD = Math.max(1.1, Math.min(2.2, d * 0.08));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pil = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
        pil.position.set(sx * w * 0.505, -0.35, sz * d * 0.505);
        pil.scale.set(pilW, podH + 0.4, pilD);
        bGroup.add(pil);
      }
    }

    // Subtle illuminated lobby fascia strip & projecting steel canopy
    const lobbyBand = new THREE.Mesh(sharedUnitBox, accent);
    lobbyBand.position.set(0, podH - 0.55, 0);
    lobbyBand.scale.set(w * 1.045, 0.34, d * 1.045);
    bGroup.add(lobbyBand);

    const podCornice = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    podCornice.position.y = podH;
    podCornice.scale.set(w * 1.06, 0.68, d * 1.06);
    bGroup.add(podCornice);

    if (isRound || isOct) {
      // Archetype 1: Cylindrical or Octagonal Glass Supertall Tower
      const geo = isRound ? sharedCylTowerGeo : sharedOctagonGeo;
      const rad = Math.min(w, d) * 0.92;
      const shaftH = h * 0.66;
      const shaft = new THREE.Mesh(geo, facade);
      shaft.position.y = podH + 0.72;
      shaft.scale.set(rad, shaftH, rad);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      bGroup.add(shaft);

      // Sky-lobby mechanical collar band
      const collar = new THREE.Mesh(geo, mats.metalTrimMat);
      collar.position.y = podH + 0.72 + shaftH * 0.56;
      collar.scale.set(rad * 1.05, 2.2, rad * 1.05);
      bGroup.add(collar);

      // Stepped upper glass crown tier
      const tierY = podH + 0.72 + shaftH;
      const tierH = h * 0.2;
      const tier = new THREE.Mesh(geo, facade);
      tier.position.y = tierY;
      tier.scale.set(rad * 0.72, tierH, rad * 0.72);
      tier.castShadow = true;
      bGroup.add(tier);

      const crownY = tierY + tierH;
      const crown = new THREE.Mesh(geo, mats.metalTrimMat);
      crown.position.y = crownY;
      crown.scale.set(rad * 0.78, 1.5, rad * 0.78);
      bGroup.add(crown);

      const glowBand = new THREE.Mesh(geo, accent);
      glowBand.position.y = crownY - 0.55;
      glowBand.scale.set(rad * 0.8, 0.55, rad * 0.8);
      bGroup.add(glowBand);

      const spireH = 14 + rng() * 18;
      const spire = new THREE.Mesh(sharedCylTowerGeo, mats.metalTrimMat);
      spire.position.y = crownY + 1.5;
      spire.scale.set(0.65, spireH, 0.65);
      bGroup.add(spire);
      const beacon = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
      beacon.position.y = crownY + 1.5 + spireH;
      beacon.scale.set(1.0, 1.0, 1.0);
      bGroup.add(beacon);
    } else {
      // Archetype 2: Stepped Art-Deco / Corporate Twin-Setback Tower
      const shaftH = h * 0.62;
      const shaftW = w * 0.92;
      const shaftD = d * 0.92;
      const shaft = new THREE.Mesh(sharedUnitBox, facade);
      shaft.position.y = podH + 0.72;
      shaft.scale.set(shaftW, shaftH, shaftD);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      bGroup.add(shaft);

      // Corner vertical structural fins
      const finW = Math.max(0.75, shaftW * 0.05);
      const finD = Math.max(0.75, shaftD * 0.05);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const fin = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
          fin.position.set(sx * shaftW * 0.49, podH + 0.72, sz * shaftD * 0.49);
          fin.scale.set(finW, shaftH + 0.8, finD);
          bGroup.add(fin);
        }
      }

      // Recessed mid-upper setback wing (asymmetric for authentic skyline variety)
      const tierY = podH + 0.72 + shaftH;
      const tierH = h * 0.24;
      const tierW = w * 0.68;
      const tierD = d * 0.66;
      const shiftX = (rng() - 0.5) * (shaftW - tierW) * 0.45;
      const tier = new THREE.Mesh(sharedUnitBox, facade);
      tier.position.set(shiftX, tierY, 0);
      tier.scale.set(tierW, tierH, tierD);
      tier.castShadow = true;
      bGroup.add(tier);

      const crownY = tierY + tierH;
      const crown = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
      crown.position.set(shiftX, crownY, 0);
      crown.scale.set(tierW + 1.2, 1.45, tierD + 1.2);
      bGroup.add(crown);

      if (rng() > 0.2) {
        const glowBand = new THREE.Mesh(sharedUnitBox, accent);
        glowBand.position.set(shiftX, crownY - 0.55, 0);
        glowBand.scale.set(tierW + 1.4, 0.55, tierD + 1.4);
        bGroup.add(glowBand);
      }

      // Rooftop helipad or twin cooling towers / penthouse + spire
      const roofY = crownY + 1.45;
      if (w > 20 && d > 20 && h > 68 && rng() > 0.4) {
        const heli = new THREE.Mesh(sharedHelipadPlaneGeo, mats.helipadMat);
        heli.position.set(shiftX, roofY + 0.14, 0);
        const padScale = Math.min(tierW, tierD) * 0.072;
        heli.scale.set(padScale, 1, padScale);
        bGroup.add(heli);
      } else {
        const pent = new THREE.Mesh(sharedUnitBox, mats.roofMat);
        pent.position.set(shiftX + w * 0.08, roofY, -d * 0.06);
        pent.scale.set(w * 0.26, 3.8, d * 0.26);
        bGroup.add(pent);
        const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
        tank.position.set(shiftX - w * 0.14, roofY, d * 0.1);
        bGroup.add(tank);
      }

      if (rng() > 0.45) {
        const spireH = 12 + rng() * 16;
        const spire = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
        spire.position.set(shiftX + tierW * 0.22, roofY, -tierD * 0.22);
        spire.scale.set(0.55, spireH, 0.55);
        bGroup.add(spire);
        const beacon = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
        beacon.position.set(shiftX + tierW * 0.22, roofY + spireH, -tierD * 0.22);
        beacon.scale.set(0.95, 0.95, 0.95);
        bGroup.add(beacon);
      }
    }
  } else if (zone === 'industrial' || zone === 'logistics' || zone === 'marina') {
    // Archetype 3: Industrial Sawtooth Factory / Logistics Warehouse
    const hall = new THREE.Mesh(sharedUnitBox, mats.industrialMat);
    hall.scale.set(w, h, d);
    hall.castShadow = true;
    hall.receiveShadow = true;
    bGroup.add(hall);

    const roof = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    roof.position.y = h;
    roof.scale.set(w + 0.6, 0.8, d + 0.6);
    bGroup.add(roof);

    // Sawtooth skylight roof ridges
    if (zone === 'industrial' && w > 22) {
      const bayCount = 3;
      const bayD = (d * 0.86) / bayCount;
      for (let i = 0; i < bayCount; i++) {
        const tooth = new THREE.Mesh(sharedSawtoothGeo, mats.roofMat);
        tooth.position.set(0, h + 0.8, -d * 0.43 + (i + 0.5) * bayD);
        tooth.scale.set(bayD * 0.92, 3.2, w * 0.92);
        bGroup.add(tooth);
        const sky = new THREE.Mesh(sharedUnitBox, mats.tintedGlassMat);
        sky.position.set(0, h + 1.0, -d * 0.43 + (i + 0.15) * bayD);
        sky.scale.set(w * 0.88, 1.5, 0.25);
        bGroup.add(sky);
      }
    }

    // Loading dock canopy & safety accent band
    const awning = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    awning.position.set(0, Math.min(5.2, h * 0.45), d * 0.5 + 1.4);
    awning.scale.set(w * 0.72, 0.48, 2.8);
    bGroup.add(awning);

    const stripe = new THREE.Mesh(sharedUnitBox, zone === 'marina' ? mats.neonCyanMat : mats.craneYellowMat);
    stripe.position.set(0, h - 0.55, d * 0.5 + 0.16);
    stripe.scale.set(w * 0.94, 0.55, 0.22);
    bGroup.add(stripe);

    if (rng() > 0.38) {
      const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
      tank.position.set(-w * 0.24, h + 0.8, -d * 0.2);
      tank.scale.set(1.25, 1.45, 1.25);
      bGroup.add(tank);
    }
    if (zone === 'industrial' && rng() > 0.48) {
      const stack = new THREE.Mesh(sharedCylTowerGeo, mats.concreteDarkMat);
      stack.position.set(w * 0.32, h, -d * 0.28);
      stack.scale.set(2.4, 15 + rng() * 12, 2.4);
      bGroup.add(stack);
    }
  } else if (zone === 'villa') {
    // Archetype 4: Luxury Modern Villa Compound with Pool, Deck & Garden Wall
    const wall = mats.residentials[Math.floor(rng() * mats.residentials.length)];
    const deck = new THREE.Mesh(sharedUnitBox, mats.sidewalkMat);
    deck.position.y = 0.02;
    deck.scale.set(w * 1.45, 0.35, d * 1.55);
    deck.receiveShadow = true;
    bGroup.add(deck);

    // Turquoise swimming pool + coping border
    const pool = new THREE.Mesh(sharedUnitBox, mats.poolWaterMat);
    pool.position.set(-w * 0.22, 0.34, d * 0.56);
    pool.scale.set(w * 0.58, 0.14, d * 0.34);
    bGroup.add(pool);

    // Low perimeter privacy wall
    const wallL = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    wallL.position.set(-w * 0.72, 0.32, 0);
    wallL.scale.set(0.42, 1.65, d * 1.52);
    const wallR = wallL.clone();
    wallR.position.x = w * 0.72;
    bGroup.add(wallL, wallR);

    // Main ground living wing
    const base = new THREE.Mesh(sharedUnitBox, wall);
    base.position.set(0, 0.3, -d * 0.12);
    base.scale.set(w, h * 0.56, d * 0.85);
    base.castShadow = true;
    base.receiveShadow = true;
    bGroup.add(base);

    // Floor-to-ceiling tinted glass patio wall
    const patio = new THREE.Mesh(sharedUnitBox, mats.tintedGlassMat);
    patio.position.set(-w * 0.08, 0.32, d * 0.31);
    patio.scale.set(w * 0.64, Math.min(3.3, h * 0.48), 0.25);
    bGroup.add(patio);

    // Cantilevered upper floor volume + timber overhang
    const upper = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    upper.position.set(w * 0.14, 0.3 + h * 0.56, -d * 0.08);
    upper.scale.set(w * 0.68, h * 0.44, d * 0.72);
    upper.castShadow = true;
    bGroup.add(upper);

    const eave = new THREE.Mesh(sharedUnitBox, mats.woodDeckMat);
    eave.position.set(w * 0.12, h + 0.3, -d * 0.04);
    eave.scale.set(w * 0.92, 0.65, d * 0.95);
    bGroup.add(eave);
  } else if (zone === 'residential' && h > 13 && rng() > 0.42) {
    // Archetype 5: L-Shaped Courtyard Apartment Complex with dual-facade 3D balconies
    const mat = mats.residentials[Math.floor(rng() * mats.residentials.length)];
    const wingA = new THREE.Mesh(sharedUnitBox, mat);
    wingA.position.set(-w * 0.12, 0, -d * 0.16);
    wingA.scale.set(w * 0.82, h, d * 0.56);
    wingA.castShadow = true;
    wingA.receiveShadow = true;
    bGroup.add(wingA);

    const wingB = new THREE.Mesh(sharedUnitBox, mat);
    wingB.position.set(w * 0.22, 0, d * 0.16);
    wingB.scale.set(w * 0.48, h * 0.9, d * 0.68);
    wingB.castShadow = true;
    wingB.receiveShadow = true;
    bGroup.add(wingB);

    // Ground storefront/entry plinth
    const lobby = new THREE.Mesh(sharedUnitBox, mats.storefronts[Math.floor(rng() * mats.storefronts.length)]);
    lobby.position.set(-w * 0.12, 0, -d * 0.16);
    lobby.scale.set(w * 0.84, 3.8, d * 0.58);
    bGroup.add(lobby);

    // Protruding balconies on both front & side facades
    const floors = Math.min(5, Math.floor((h - 4) / 4.2));
    for (let f = 0; f < floors; f++) {
      const by = 4.6 + f * 4.0;
      if (by > h - 1.8) break;
      const b1 = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      b1.position.set(-w * 0.18, by, d * 0.12 + 0.6);
      b1.scale.set(w * 0.42, 0.26, 1.35);
      bGroup.add(b1);
      const r1 = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
      r1.position.set(-w * 0.18, by + 0.92, d * 0.12 + 1.22);
      r1.scale.set(w * 0.42, 0.14, 0.12);
      bGroup.add(r1);

      const b2 = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      b2.position.set(w * 0.46 + 0.55, by, d * 0.16);
      b2.scale.set(1.25, 0.26, d * 0.36);
      bGroup.add(b2);
    }

    const roofA = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    roofA.position.set(-w * 0.12, h, -d * 0.16);
    roofA.scale.set(w * 0.85, 0.85, d * 0.59);
    bGroup.add(roofA);
    const stair = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    stair.position.set(w * 0.22, h * 0.9, d * 0.16);
    stair.scale.set(w * 0.2, 3.2, d * 0.24);
    bGroup.add(stair);
    const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
    tank.position.set(-w * 0.24, h + 0.85, -d * 0.2);
    bGroup.add(tank);
  } else if (zone === 'village') {
    // Archetype 6a: Sloped Terracotta-Roofed Village / Hillside House
    const wall = mats.oldtowns[Math.floor(rng() * mats.oldtowns.length)];
    const body = new THREE.Mesh(sharedUnitBox, wall);
    body.scale.set(w * 0.92, h * 0.72, d * 0.92);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    const roof = new THREE.Mesh(sharedRoofPyramidGeo, mats.terracottaRoofMat);
    roof.position.y = h * 0.72;
    roof.scale.set(w * 1.06, Math.max(2.6, h * 0.36), d * 1.06);
    roof.castShadow = true;
    bGroup.add(roof);
  } else {
    // Archetypes 6b, 7, 8: Oldtown Brick Tenement / Ribbon Office / Multi-Sided Retail & Hotel Strip
    const list =
      zone === 'oldtown'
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
      rng() > 0.32;

    const baseH = Math.min(5.2, Math.max(3.8, h * 0.24));
    const sfMat = mats.storefronts[Math.floor(rng() * mats.storefronts.length)];
    const plinth = new THREE.Mesh(sharedUnitBox, hasStorefront ? sfMat : mats.concreteDarkMat);
    plinth.scale.set(w * 1.02, baseH, d * 1.02);
    plinth.receiveShadow = true;
    bGroup.add(plinth);

    const body = new THREE.Mesh(sharedUnitBox, mat);
    body.position.y = baseH;
    body.scale.set(w, Math.max(2.4, h - baseH), d);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // Multi-sided projecting awnings along BOTH front (+Z) and rear/side street faces
    if (hasStorefront) {
      const awningMat = mats.awningMats[Math.floor(rng() * mats.awningMats.length)];
      const frontAwning = new THREE.Mesh(sharedUnitBox, awningMat);
      frontAwning.position.set(0, baseH - 0.55, d * 0.52 + 0.95);
      frontAwning.rotation.x = 0.22;
      frontAwning.scale.set(w * 0.88, 0.28, 2.0);
      bGroup.add(frontAwning);

      if (zone === 'core' || zone === 'mall' || zone === 'nightlife' || zone === 'commercial') {
        const backAwning = new THREE.Mesh(sharedUnitBox, awningMat);
        backAwning.position.set(0, baseH - 0.55, -d * 0.52 - 0.95);
        backAwning.rotation.x = -0.22;
        backAwning.scale.set(w * 0.78, 0.28, 1.85);
        bGroup.add(backAwning);
      }
    }

    // Staggered 3D balconies / fire-escape rails on residential & oldtown facades
    if ((zone === 'residential' || zone === 'oldtown') && h > 9.5) {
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

    // Neon fascia & projecting vertical blade sign on commercial/nightlife strips
    if (
      zone === 'dealership' ||
      zone === 'tuning' ||
      zone === 'nightlife' ||
      zone === 'mall' ||
      zone === 'core' ||
      (zone === 'commercial' && rng() > 0.34)
    ) {
      const accent = neonMats[Math.floor(rng() * neonMats.length)];
      const band = new THREE.Mesh(sharedUnitBox, accent);
      band.position.set(0, baseH - 0.15, d * 0.53);
      band.scale.set(w * 0.86, 0.52, 0.32);
      bGroup.add(band);

      if (h > 9 && rng() > 0.3) {
        const sideSign = new THREE.Mesh(sharedUnitBox, accent);
        sideSign.position.set((rng() > 0.5 ? 1 : -1) * (w * 0.5 + 0.65), baseH + 1.6, d * 0.42);
        sideSign.scale.set(0.32, Math.min(8.2, h * 0.4), 1.55);
        bGroup.add(sideSign);
      }
    }

    // Deep cornice parapet
    const parapet = new THREE.Mesh(sharedUnitBox, mats.roofMat);
    parapet.position.y = h;
    parapet.scale.set(w + 0.75, 0.95, d + 0.75);
    bGroup.add(parapet);

    // Rooftop skylight, HVAC unit or water tank
    if (h > 13 && rng() > 0.28) {
      if (rng() > 0.58) {
        const tank = new THREE.Mesh(sharedRoofTankGeo, mats.metalTrimMat);
        tank.position.set((rng() - 0.5) * w * 0.36, h + 0.95, (rng() - 0.5) * d * 0.36);
        bGroup.add(tank);
      } else if (zone === 'commercial' || zone === 'mall') {
        const skylight = new THREE.Mesh(sharedUnitBox, mats.tintedGlassMat);
        skylight.position.set(0, h + 0.95, 0);
        skylight.scale.set(w * 0.42, 1.35, d * 0.36);
        bGroup.add(skylight);
      } else {
        const hvac = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
        hvac.position.set((rng() - 0.5) * w * 0.3, h + 0.95, (rng() - 0.5) * d * 0.3);
        hvac.scale.set(w * 0.28, 2.2, d * 0.28);
        bGroup.add(hvac);
      }
    }
  }

  parent.add(bGroup);
}

function addAirportLandmarks(
  group: THREE.Group,
  mats: MaterialLibrary,
  colliders: AABB2D[],
  centerX: number,
  centerZ: number
): void {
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
    // Airport radar mast & dish flanking control tower
    const radarMast = new THREE.Mesh(sharedUnitBox, mats.metalTrimMat);
    radarMast.position.set(16, 0, -48);
    radarMast.scale.set(2.2, 26, 2.2);
    const radarDish = new THREE.Mesh(sharedUnitBox, mats.kerbWhiteMat);
    radarDish.position.set(16, 26.2, -48);
    radarDish.rotation.y = 0.6;
    radarDish.scale.set(10, 2.8, 1.2);
    tower.add(concourse, glassFront, terminalRoof, hangar, hangarRoof, radarMast, radarDish);

    group.add(tower);

    // Solid colliders for airport control tower, terminal concourse, hangar & radar mast
    const twx = -3320;
    const twz = -520;
    pushOBBCollider(colliders, twx, twz, 16, 16, 0, wy + 52, 'building');
    pushOBBCollider(colliders, twx, twz - 48, 92, 28, 0, wy + 15.5, 'building');
    pushOBBCollider(colliders, twx - 76, twz - 52, 44, 36, 0, wy + 17, 'building');
    pushOBBCollider(colliders, twx + 16, twz - 48, 2.6, 2.6, 0, wy + 29, 'solid');
  }
}

function addSpecialDistrictLandmarks(
  group: THREE.Group,
  mats: MaterialLibrary,
  colliders: AABB2D[],
  geometries: THREE.BufferGeometry[],
  centerX: number,
  centerZ: number,
  bollardTransforms: Array<{ x: number; y: number; z: number }>
): void {
  // 1. SW Harbor Concrete Quay Seawall, Flush Piers, Deepwater Yachts, Gantry Cranes & Moored Cargo Ship
  // Harbor deck spans x: [-3280..-2020], z: [1880..2680] at y = 0.48m. South road runs along z = 2600 (width 14m).
  const harborCenterX = -2650;
  const harborCenterZ = 2280;
  if (Math.abs(harborCenterX - centerX) < CHUNK_SIZE * 1.8 && Math.abs(harborCenterZ - centerZ) < CHUNK_SIZE * 1.4) {
    const quayY = 0.48;
    const wallTop = quayY + 0.14;
    const wallBot = WATER_LEVEL - 8.5;
    const wallH = wallTop - wallBot;

    // South seawall coping along z = 2680 (x: -3280..-2020), built in chunk-friendly segments
    const wallSegsX = 6;
    const segW = 1260 / wallSegsX;
    for (let i = 0; i < wallSegsX; i++) {
      const wx = -3280 + (i + 0.5) * segW;
      const lx = wx - centerX;
      const lz = 2680 - centerZ;
      if (Math.abs(lx) > CHUNK_SIZE * 0.72 || Math.abs(lz) > CHUNK_SIZE * 0.72) continue;
      const wall = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      wall.position.set(lx, wallBot, lz);
      wall.scale.set(segW + 1.5, wallH, 5.2);
      group.add(wall);
      const coping = new THREE.Mesh(sharedUnitBox, mats.sidewalkMat);
      coping.position.set(lx, wallTop - 0.12, lz);
      coping.scale.set(segW + 1.5, 0.24, 6.2);
      group.add(coping);
      const stripe = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      stripe.position.set(lx, wallTop + 0.13, lz + 2.55);
      stripe.scale.set(segW + 1.2, 0.08, 0.7);
      group.add(stripe);
      // Safety bollards spaced along quay edge (skip right in front of pier gangways)
      for (let b = -3; b <= 3; b++) {
        const bwx = wx + b * 28;
        if (Math.abs(bwx + 2650) < 8 || Math.abs(bwx + 2726) < 8 || Math.abs(bwx + 2574) < 8) continue;
        bollardTransforms.push({
          x: lx + b * 28,
          y: wallTop + 0.06,
          z: lz + 1.2,
        });
      }
    }

    // South seawall barriers leaving walkable openings at the 3 wooden pier entrances (-2726, -2650, -2574)
    const southBarriers: Array<[number, number]> = [
      [-3280, -2733],
      [-2719, -2657],
      [-2643, -2581],
      [-2567, -2020],
    ];
    for (const [xStart, xEnd] of southBarriers) {
      const midX = (xStart + xEnd) * 0.5;
      if (Math.abs(midX - centerX) > CHUNK_SIZE * 0.85 || Math.abs(2680 - centerZ) > CHUNK_SIZE * 0.72) continue;
      pushOBBCollider(colliders, midX, 2680 + 2.6, xEnd - xStart, 1.4, 0, wallTop + 1.6, 'barrier');
    }

    // East seawall coping along x = -2020 (z: 1880..2680), leaving openings around east highway bridges (z≈1920 & z≈2600)
    const eastSpans: Array<[number, number]> = [
      [1960, 2555],
      [2635, 2682],
    ];
    for (const [zStart, zEnd] of eastSpans) {
      const midZ = (zStart + zEnd) * 0.5;
      const lenZ = zEnd - zStart;
      const lx = -2020 - centerX;
      const lz = midZ - centerZ;
      if (Math.abs(lx) > CHUNK_SIZE * 0.72 || Math.abs(lz) > CHUNK_SIZE * 0.72) continue;
      const wall = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
      wall.position.set(lx, wallBot, lz);
      wall.scale.set(5.2, wallH, lenZ + 1.0);
      group.add(wall);
      const coping = new THREE.Mesh(sharedUnitBox, mats.sidewalkMat);
      coping.position.set(lx, wallTop - 0.12, lz);
      coping.scale.set(6.2, 0.24, lenZ + 1.0);
      group.add(coping);
      const stripe = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      stripe.position.set(lx + 2.55, wallTop + 0.13, lz);
      stripe.scale.set(0.7, 0.08, lenZ);
      group.add(stripe);
      pushOBBCollider(colliders, -2020 + 2.6, midZ, 1.4, lenZ, 0, wallTop + 1.6, 'barrier');
    }
  }

  // Harbor wooden piers, yachts, gantry cranes & deepwater cargo ship (all cleanly south of quay wall z = 2680!)
  const marinaLx = -2650 - centerX;
  const marinaLz = 2680 - centerZ;
  if (Math.abs(marinaLx) < CHUNK_SIZE * 0.75 && Math.abs(marinaLz) < CHUNK_SIZE * 0.75) {
    const deckY = 0.62;
    // Three timber piers starting flush at z = 2680 and extending south into deep harbor water (z = 2680..2810)
    for (let i = -1; i <= 1; i++) {
      const px = marinaLx + i * 76;
      const pier = new THREE.Mesh(sharedUnitBox, mats.woodDeckMat);
      pier.position.set(px, deckY - 0.55, marinaLz + 65);
      pier.scale.set(10.5, 0.9, 130);
      group.add(pier);

      // Concrete pier pilings descending cleanly into seabed
      for (let p = 0; p < 4; p++) {
        const pileZ = marinaLz + 22 + p * 34;
        const pilingL = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
        pilingL.position.set(px - 4.2, WATER_LEVEL - 7.5, pileZ);
        pilingL.scale.set(1.2, deckY - (WATER_LEVEL - 7.5), 1.2);
        const pilingR = pilingL.clone();
        pilingR.position.x = px + 4.2;
        group.add(pilingL, pilingR);
      }

      // Moored yachts floating cleanly in open water beside each pier (z >= 2718, well clear of quay wall!)
      const boatHull = new THREE.Mesh(sharedUnitBox, mats.kerbWhiteMat);
      boatHull.position.set(px + 14, WATER_LEVEL + 0.15, marinaLz + 68 + i * 16);
      boatHull.scale.set(5.2, 2.2, 16);
      const boatCab = new THREE.Mesh(sharedUnitBox, mats.glassTowers[0]);
      boatCab.position.set(px + 14, WATER_LEVEL + 2.25, marinaLz + 66 + i * 16);
      boatCab.scale.set(3.8, 1.7, 7);
      group.add(boatHull, boatCab);
    }

    // Two Yellow Port Gantry Cranes positioned strictly on the quay loading track (z = 2662, well clear of z = 2600 road!)
    for (const cxOff of [-215, 165]) {
      const craneX = marinaLx + cxOff;
      const craneZ = marinaLz - 18;
      const legL = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      legL.position.set(craneX - 8, deckY - 0.14, craneZ);
      legL.scale.set(2.2, 34, 2.2);
      const legR = legL.clone();
      legR.position.x = craneX + 8;
      const crossbar = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      crossbar.position.set(craneX, deckY + 12, craneZ);
      crossbar.scale.set(18.4, 1.8, 2.2);
      const boom = new THREE.Mesh(sharedUnitBox, mats.craneYellowMat);
      boom.position.set(craneX, deckY + 26, craneZ + 22);
      boom.scale.set(20, 2.4, 56);
      group.add(legL, legR, crossbar, boom);
      const cwx = centerX + craneX;
      const cwz = centerZ + craneZ;
      pushOBBCollider(colliders, cwx - 8, cwz, 2.6, 2.6, 0, deckY + 34, 'solid');
      pushOBBCollider(colliders, cwx + 8, cwz, 2.6, 2.6, 0, deckY + 34, 'solid');
    }

    // Moored cargo container ship floating in deep harbor berth cleanly south of quay wall (x = -2865, z = 2750)
    const shipX = marinaLx - 215;
    const shipZ = marinaLz + 70;
    const shipHull = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    shipHull.position.set(shipX, WATER_LEVEL - 0.6, shipZ);
    shipHull.scale.set(20, 7.2, 108);
    const shipKeel = new THREE.Mesh(sharedUnitBox, mats.kerbRedMat);
    shipKeel.position.set(shipX, WATER_LEVEL - 0.4, shipZ);
    shipKeel.scale.set(20.6, 2.4, 109);
    const shipBridge = new THREE.Mesh(sharedUnitBox, mats.kerbWhiteMat);
    shipBridge.position.set(shipX, WATER_LEVEL + 6.6, shipZ - 36);
    shipBridge.scale.set(17, 14, 16);
    const shipGlass = new THREE.Mesh(sharedUnitBox, mats.tintedGlassMat);
    shipGlass.position.set(shipX, WATER_LEVEL + 16.4, shipZ - 27.9);
    shipGlass.scale.set(14.5, 2.6, 0.5);
    group.add(shipHull, shipKeel, shipBridge, shipGlass);
    const shipMats = [mats.kerbRedMat, mats.neonCyanMat, mats.craneYellowMat, mats.neonGreenMat];
    for (let r = 0; r < 5; r++) {
      for (let c = -1; c <= 1; c++) {
        const stack = new THREE.Mesh(sharedUnitBox, shipMats[(r + c + 4) % shipMats.length]);
        stack.position.set(shipX + c * 4.8, WATER_LEVEL + 6.6, shipZ - 14 + r * 12.5);
        stack.scale.set(4.1, 3.2 + ((r + c) & 1) * 2.8, 10.6);
        group.add(stack);
      }
    }
    pushOBBCollider(colliders, centerX + shipX, centerZ + shipZ, 20.6, 109, 0, WATER_LEVEL + 20, 'building');

    // Channel navigation buoys (red port / green starboard)
    for (let b = 0; b < 2; b++) {
      const bz = marinaLz + 178 + b * 75;
      const bRed = new THREE.Mesh(sharedUnitBox, mats.kerbRedMat);
      bRed.position.set(marinaLx - 56, WATER_LEVEL - 0.1, bz);
      bRed.scale.set(1.8, 2.6, 1.8);
      const bGreen = new THREE.Mesh(sharedUnitBox, mats.neonGreenMat);
      bGreen.position.set(marinaLx + 56, WATER_LEVEL - 0.1, bz);
      bGreen.scale.set(1.8, 2.6, 1.8);
      group.add(bRed, bGreen);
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
    pushOBBCollider(colliders, archWorldX - 14, archWorldZ, 2.6, 2.6, 0, wy + 12, 'solid');
    pushOBBCollider(colliders, archWorldX + 14, archWorldZ, 2.6, 2.6, 0, wy + 12, 'solid');
    pushOBBCollider(colliders, archWorldX, archWorldZ - 28, 78, 16, 0, wy + 14.5, 'building');
  }

  // 3. Natural Crater Lake exists in terrain.ts at (0, -3320); skip legacy downtown pond

  // 4. Downtown Central Obelisk Monument Plaza at (0, -28)
  const monLx = 0 - centerX;
  const monLz = -28 - centerZ;
  if (Math.abs(monLx) < CHUNK_SIZE * 0.6 && Math.abs(monLz) < CHUNK_SIZE * 0.6) {
    const wy = groundHeightAt(0, -28);
    const mon = new THREE.Group();
    mon.position.set(monLx, wy, monLz);
    const plazaGeo = new THREE.CylinderGeometry(24, 24.8, 0.22, 24);
    geometries.push(plazaGeo);
    const plazaPad = new THREE.Mesh(plazaGeo, mats.plazaStoneMat);
    plazaPad.position.y = 0.08;
    plazaPad.receiveShadow = true;
    const step1 = new THREE.Mesh(sharedUnitBox, mats.concreteDarkMat);
    step1.scale.set(16, 1.0, 16);
    const step2 = new THREE.Mesh(sharedUnitBox, mats.sidewalkMat);
    step2.position.y = 1.0;
    step2.scale.set(11, 1.2, 11);
    const ringGeo = new THREE.RingGeometry(10.5, 11.4, 32);
    ringGeo.rotateX(-Math.PI / 2);
    geometries.push(ringGeo);
    const glowRing = new THREE.Mesh(ringGeo, mats.neonAmberMat);
    glowRing.position.y = 0.22;
    const obelisk = new THREE.Mesh(sharedUnitBox, mats.glassTowers[0]);
    obelisk.position.y = 2.2;
    obelisk.scale.set(3.4, 28, 3.4);
    const cap = new THREE.Mesh(sharedUnitBox, mats.billboardAccentMat);
    cap.position.y = 30.2;
    cap.scale.set(1.9, 3.6, 1.9);
    mon.add(plazaPad, glowRing, step1, step2, obelisk, cap);
    group.add(mon);
    // Solid monument steps & central obelisk (plaza stone apron stays walkable)
    pushOBBCollider(colliders, 0, -28, 16, 16, 0, wy + 1.15, 'solid');
    pushOBBCollider(colliders, 0, -28, 3.8, 3.8, 0, wy + 34, 'building');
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
      pushOBBCollider(colliders, -950 + sx, 1250 + sz, 42, 22, a, wy + 22, 'building');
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
        pushOBBCollider(colliders, -950 + sx, 1250 + sz, 2.4, 2.4, 0, wy + 44, 'solid');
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
    const keeper = new THREE.Mesh(sharedUnitBox, mats.hospitalWallMat);
    keeper.position.set(9.5, 2.2, 0);
    keeper.scale.set(8.5, 4.6, 6.2);
    const keeperRoof = new THREE.Mesh(sharedUnitBox, mats.kerbRedMat);
    keeperRoof.position.set(9.5, 6.8, 0);
    keeperRoof.scale.set(9.2, 1.1, 7.0);
    const beaconGlow = new THREE.Mesh(sharedUnitBox, mats.neonAmberMat);
    beaconGlow.position.y = 33.8;
    beaconGlow.scale.set(6.4, 1.4, 6.4);
    lh.add(deck, tower, stripe, lantern, beaconGlow, dome, keeper, keeperRoof);
    group.add(lh);
    pushOBBCollider(colliders, 3650, 3180, 10.2, 10.2, 0, wy + 38, 'building');
    pushOBBCollider(colliders, 3650 + 9.5, 3180, 8.8, 6.6, 0, wy + 8, 'building');
  }

  // 7. Scenic Wooden Viewing Pier on the South Shore of Crater Lake (0, -2860)
  const lakePierLx = 0 - centerX;
  const lakePierLz = -2905 - centerZ;
  if (Math.abs(lakePierLx) < CHUNK_SIZE * 0.65 && Math.abs(lakePierLz) < CHUNK_SIZE * 0.65) {
    const pierDeck = new THREE.Mesh(sharedUnitBox, mats.woodDeckMat);
    pierDeck.position.set(lakePierLx, WATER_LEVEL + 0.6, lakePierLz - 24);
    pierDeck.scale.set(8.5, 0.55, 68);
    const railL = new THREE.Mesh(sharedUnitBox, mats.woodDeckMat);
    railL.position.set(lakePierLx - 4.0, WATER_LEVEL + 1.15, lakePierLz - 24);
    railL.scale.set(0.32, 0.95, 68);
    const railR = railL.clone();
    railR.position.x = lakePierLx + 4.0;
    const dockLampL = new THREE.Mesh(sharedUnitBox, mats.lampBulbMat);
    dockLampL.position.set(lakePierLx - 3.6, WATER_LEVEL + 3.2, lakePierLz - 56);
    dockLampL.scale.set(0.7, 0.7, 0.7);
    const dockLampR = dockLampL.clone();
    dockLampR.position.x = lakePierLx + 3.6;
    const dockPostL = new THREE.Mesh(sharedUnitBox, mats.lampPoleMat);
    dockPostL.position.set(lakePierLx - 3.6, WATER_LEVEL + 1.0, lakePierLz - 56);
    dockPostL.scale.set(0.24, 2.2, 0.24);
    const dockPostR = dockPostL.clone();
    dockPostR.position.x = lakePierLx + 3.6;
    group.add(pierDeck, railL, railR, dockLampL, dockLampR, dockPostL, dockPostR);
    // Viewing pier side railings prevent walking/falling straight through timber rails
    pushOBBCollider(colliders, -4.0, -2905 - 24, 0.55, 68, 0, WATER_LEVEL + 2.2, 'barrier');
    pushOBBCollider(colliders, 4.0, -2905 - 24, 0.55, 68, 0, WATER_LEVEL + 2.2, 'barrier');
  }
}

function addTrafficLightGantry(
  group: THREE.Group,
  mats: MaterialLibrary,
  colliders: AABB2D[],
  centerX: number,
  centerZ: number,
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
  pushOBBCollider(colliders, centerX + lx, centerZ + lz, 0.48, 0.48, rotY, wy + 6.2, 'solid');
}

function addBillboard(
  group: THREE.Group,
  mats: MaterialLibrary,
  colliders: AABB2D[],
  centerX: number,
  centerZ: number,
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
  pushOBBCollider(colliders, centerX + lx, centerZ + lz, 0.95, 0.95, rotY, wy + 10.5, 'solid');
}

export function computeChunkBuildingLots(
  cx: number,
  cz: number,
  roads: RoadNetwork
): BuildingLot[] {
  const center = chunkCenter(cx, cz);
  const centerDistrict = getDistrictAt(center.x, center.z);
  const rng = mulberry32(cx * 73856093 ^ cz * 19349663 ^ 918273);
  const lots: BuildingLot[] = [];

  const isUrban = centerDistrict.buildingDensity > 0.15;
  const lotStep =
    centerDistrict.zoneType === 'highrise' || centerDistrict.zoneType === 'core'
      ? 48
      : centerDistrict.zoneType === 'industrial' ||
          centerDistrict.zoneType === 'logistics' ||
          centerDistrict.zoneType === 'mall'
        ? 64
        : centerDistrict.zoneType === 'villa'
          ? 58
          : 44;

  const half = CHUNK_SIZE * 0.5 - 22;
  for (let gx = -half; gx <= half; gx += lotStep) {
    for (let gz = -half; gz <= half; gz += lotStep) {
      const lx = gx + (rng() - 0.5) * 9;
      const lz = gz + (rng() - 0.5) * 9;
      const wx = center.x + lx;
      const wz = center.z + lz;

      // Per-lot district lookup prevents abrupt square chunk border seams
      const lotDist = getDistrictAt(wx, wz);
      if (!isUrban && lotDist.buildingDensity <= 0.15 && rng() > 0.08) continue;
      if (rng() > lotDist.buildingDensity) continue;

      // Skip ocean, steep peaks, and special landmark clearzones
      const wy = groundHeightAt(wx, wz);
      if (wy < WATER_LEVEL + 1.0 || wy > 52) continue;
      if (Math.hypot(wx, wz + 3320) < 480) continue; // Crater Lake clearzone
      if (Math.hypot((wx - 3750) * 0.9, wz + 380) < 760) continue; // Raceway track area
      if (Math.hypot(wx + 950, wz - 1250) < 165) continue; // Stadium arena
      if (Math.hypot(wx - 3650, wz - 3180) < 52) continue; // Lighthouse islet
      if (wx > -4680 && wx < -2520 && wz > -1060 && wz < 180) continue; // Twin-runway Airport clearzone
      if (wx > -3295 && wx < -2005 && wz > 2565 && wz < 2845) continue; // SW Harbor quay, cranes, piers & berth clearzone
      if (Math.hypot(wx + 2650, wz - 2660) < 180) continue; // SW Harbor piers clearzone
      if (Math.hypot(wx, wz + 12) < 52) continue; // Spawn plaza + obelisk monument
      if (isNearCivicLandmark(wx, wz, 8)) continue; // Protect civic complexes

      const bw =
        lotDist.zoneType === 'industrial' || lotDist.zoneType === 'logistics'
          ? 30 + rng() * 18
          : lotDist.zoneType === 'mall'
            ? 34 + rng() * 16
            : lotDist.zoneType === 'villa'
              ? 14 + rng() * 8
              : 18 + rng() * 16;
      const bd =
        lotDist.zoneType === 'industrial' || lotDist.zoneType === 'logistics'
          ? 24 + rng() * 14
          : lotDist.zoneType === 'villa'
            ? 12 + rng() * 7
            : 18 + rng() * 16;

      // Road clearance check + road-tangent alignment so avenues form planned street walls
      const halfDiag = Math.hypot(bw, bd) * 0.52 + 4.4;
      const { dist: roadDist, segment: nearestRoad } = roads.distanceToNearestRoad(wx, wz);
      if (roadDist < halfDiag) continue;

      let rotY = Math.floor(rng() * 4) * (Math.PI / 2);
      if (nearestRoad && roadDist < 85) {
        const roadAngle = Math.atan2(nearestRoad.bx - nearestRoad.ax, nearestRoad.bz - nearestRoad.az);
        // Align frontage facing toward the street
        rotY = roadAngle + (rng() > 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5);
      }

      const bh = lotDist.minHeight + rng() * (lotDist.maxHeight - lotDist.minHeight);

      lots.push({
        wx,
        wz,
        lx,
        lz,
        w: bw,
        d: bd,
        h: bh,
        rotY,
        zone: lotDist.zoneType,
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

  // 1. Continuous Terrain Patch (20 × 20 subdivisions for crisp coastlines, harbor edges & mountain roads)
  const segs = 20;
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
  const hedgeTransforms: Array<{ x: number; y: number; z: number; rotY: number; scaleZ: number }> = [];
  const barrierTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const cafeTableTransforms: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];

  const palmZone =
    district.zoneType === 'beach' ||
    district.zoneType === 'marina' ||
    district.zoneType === 'villa' ||
    district.zoneType === 'nightlife' ||
    district.zoneType === 'core';

  // Precompute max perpendicular road clearance & highest-priority road kind around every intersection node in this chunk
  const roadKindPriority = (kind: string): number =>
    kind === 'runway' ? 5 : kind === 'highway' ? 4 : kind === 'arterial' ? 3 : kind === 'coastal' ? 2 : kind === 'race' ? 1 : 0;
  const nodeClearRadius = new Map<number, number>();
  const nodeTopKind = new Map<number, string>();
  for (const s of chunkRoads) {
    const na = roads.nodes[s.a];
    const nb = roads.nodes[s.b];
    if (na.isIntersection) {
      nodeClearRadius.set(s.a, Math.max(nodeClearRadius.get(s.a) ?? 0, s.width * 0.5 + 2.2));
      const prevKind = nodeTopKind.get(s.a);
      if (!prevKind || roadKindPriority(s.kind) > roadKindPriority(prevKind)) {
        nodeTopKind.set(s.a, s.kind);
      }
    }
    if (nb.isIntersection) {
      nodeClearRadius.set(s.b, Math.max(nodeClearRadius.get(s.b) ?? 0, s.width * 0.5 + 2.2));
      const prevKind = nodeTopKind.get(s.b);
      if (!prevKind || roadKindPriority(s.kind) > roadKindPriority(prevKind)) {
        nodeTopKind.set(s.b, s.kind);
      }
    }
  }

  // Flat intersection plaza pads so 4-way, diagonal, and highway junctions stitch seamlessly without z-fighting
  const builtIntersectionIds = new Set<number>();
  for (const s of chunkRoads) {
    for (const nodeId of [s.a, s.b]) {
      if (builtIntersectionIds.has(nodeId)) continue;
      const node = roads.nodes[nodeId];
      if (!node.isIntersection) continue;
      if (
        node.x < center.x - CHUNK_SIZE * 0.5 ||
        node.x >= center.x + CHUNK_SIZE * 0.5 ||
        node.z < center.z - CHUNK_SIZE * 0.5 ||
        node.z >= center.z + CHUNK_SIZE * 0.5
      ) {
        continue;
      }
      builtIntersectionIds.add(nodeId);
      const padR = nodeClearRadius.get(nodeId) ?? 10;
      const padY = roadDeckYAt(node.x, node.z) + ROAD_CENTER_OFFSET + 0.032 + (nodeId % 3) * 0.002;
      const padGeo = new THREE.CylinderGeometry(padR, padR, ROAD_SLAB_THICKNESS, 20);
      geometries.push(padGeo);
      const bestKind = nodeTopKind.get(nodeId) ?? s.kind;
      const padMat =
        bestKind === 'highway'
          ? mats.asphaltHighway
          : bestKind === 'arterial' || bestKind === 'coastal'
            ? mats.asphaltArterial
            : mats.asphaltStreet;
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(node.x - center.x, padY, node.z - center.z);
      pad.receiveShadow = true;
      group.add(pad);
    }
  }

  for (const s of chunkRoads) {
    // Sample every 24m along segment so rolling hills & bridges stay ultra smooth
    const subSteps = Math.max(1, Math.ceil(s.length / 24));
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const angle = Math.atan2(dx, dz);
    const clearA = nodeClearRadius.get(s.a) ?? 0;
    const clearB = nodeClearRadius.get(s.b) ?? 0;

    for (let k = 0; k < subSteps; k++) {
      const t0 = k / subSteps;
      const t1 = (k + 1) / subSteps;
      const mx = s.ax + dx * (t0 + t1) * 0.5;
      const mz = s.az + dz * (t0 + t1) * 0.5;

      // Strict half-open chunk ownership prevents duplicate overlapping road meshes & z-fighting seams!
      if (
        mx < center.x - CHUNK_SIZE * 0.5 ||
        mx >= center.x + CHUNK_SIZE * 0.5 ||
        mz < center.z - CHUNK_SIZE * 0.5 ||
        mz >= center.z + CHUNK_SIZE * 0.5
      ) {
        continue;
      }

      const x0 = s.ax + dx * t0;
      const z0 = s.az + dz * t0;
      const x1 = s.ax + dx * t1;
      const z1 = s.az + dz * t1;
      const distFromA = s.length * ((t0 + t1) * 0.5);
      const distFromB = s.length - distFromA;
      const nearIntersection = distFromA < clearA + 4.5 || distFromB < clearB + 4.5;
      const y0 = roadDeckYAt(x0, z0) + ROAD_CENTER_OFFSET;
      const y1 = roadDeckYAt(x1, z1) + ROAD_CENTER_OFFSET;
      const isSloped = Math.abs(y1 - y0) > 0.05;
      // Alternating sub-segment micro-step + deterministic segment offset prevents ALL coplanar z-fighting shimmer
      const subStepEps = (k % 2) * 0.004;
      const zFightEps = (s.id % 5) * 0.003 + subStepEps;
      const my = (y0 + y1) * 0.5 + zFightEps;
      const roadTopY = my + ROAD_SLAB_THICKNESS * 0.5;
      const swTopY = roadTopY + SIDEWALK_HEIGHT_ABOVE_ROAD;
      const segLen = Math.hypot(x1 - x0, z1 - z0) + (isSloped ? 0.85 : 0.35);
      const pitch = -Math.atan2(y1 - y0, Math.hypot(x1 - x0, z1 - z0));
      const minGroundY = Math.min(groundHeightAt(x0, z0), groundHeightAt(mx, mz), groundHeightAt(x1, z1));
      const isBridge = minGroundY < WATER_LEVEL + 0.85;

      const roadGeo = new THREE.BoxGeometry(s.width, ROAD_SLAB_THICKNESS, segLen);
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
            my - 0.1 + subStepEps * 0.5,
            mz + perpZ * railOff * side - center.z
          );
          parapet.rotation.order = 'YXZ';
          parapet.rotation.y = angle;
          parapet.rotation.x = pitch;
          parapet.scale.set(0.65, 1.35, Math.max(2, segLen - 0.12));
          group.add(parapet);
          // Exact oriented bridge parapet collider along full rail length (no diagonal gaps)
          pushOBBCollider(
            colliders,
            mx + perpX * railOff * side,
            mz + perpZ * railOff * side,
            0.78,
            segLen,
            angle,
            my + 1.65,
            'barrier'
          );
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

        // Illuminated bridge parapet streetlamps on crossings for crisp nighttime readability
        if (k % 2 === 0) {
          for (const side of [-1, 1]) {
            lampTransforms.push({
              x: mx + perpX * (s.width * 0.5 + 0.72) * side - center.x,
              y: my + 0.55,
              z: mz + perpZ * (s.width * 0.5 + 0.72) * side - center.z,
              rotY: angle + (side > 0 ? Math.PI : 0),
            });
          }
        }
      }

      // Runway edge beacon lights flanking the twin airport runways
      if (s.kind === 'runway') {
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const edgeOff = s.width * 0.5 + 1.1;
        for (const side of [-1, 1]) {
          const beacon = new THREE.Mesh(sharedUnitBox, k % 3 === 0 ? mats.neonAmberMat : mats.lampBulbMat);
          beacon.position.set(
            mx + perpX * edgeOff * side - center.x,
            my + 0.14,
            mz + perpZ * edgeOff * side - center.z
          );
          beacon.scale.set(0.6, 0.7, 0.6);
          group.add(beacon);
        }
      }

      // Sidewalk shoulders & raised concrete curbstones pulled cleanly BACK from intersections
      if (!isBridge && !nearIntersection && (s.kind === 'arterial' || s.kind === 'street' || s.kind === 'coastal')) {
        // Sidewalk sits crisply above road surface (+SIDEWALK_HEIGHT_ABOVE_ROAD), cleanly outside concrete curbstone
        const swWidth = 3.4;
        const swSegLen = Math.max(2, segLen - (isSloped ? 0.5 : 0.2));
        const swGeo = new THREE.BoxGeometry(swWidth, 0.34, swSegLen);
        const swUv = swGeo.attributes.uv as THREE.BufferAttribute;
        const swRepeatZ = Math.max(1, swSegLen / 14);
        for (let u = 0; u < swUv.count; u++) {
          swUv.setY(u, swUv.getY(u) * swRepeatZ);
        }
        geometries.push(swGeo);
        const curbPerpX = Math.cos(angle);
        const curbPerpZ = -Math.sin(angle);
        const swOff = s.width * 0.5 + 0.42 + swWidth * 0.5;
        for (const side of [-1, 1]) {
          const swMesh = new THREE.Mesh(swGeo, mats.sidewalkMat);
          swMesh.position.set(
            mx + curbPerpX * swOff * side - center.x,
            swTopY - 0.17 + subStepEps,
            mz + curbPerpZ * swOff * side - center.z
          );
          swMesh.rotation.order = 'YXZ';
          swMesh.rotation.y = angle;
          swMesh.rotation.x = pitch;
          swMesh.receiveShadow = true;
          group.add(swMesh);
        }

        // Raised concrete curbstones flanking asphalt edge with zero inner-edge overlap against sidewalk
        const curbOff = s.width * 0.5 + 0.21;
        for (const side of [-1, 1]) {
          const curb = new THREE.Mesh(sharedUnitBox, mats.medianMat);
          curb.position.set(
            mx + curbPerpX * curbOff * side - center.x,
            roadTopY + CURB_HEIGHT_ABOVE_ROAD - 0.26 + subStepEps,
            mz + curbPerpZ * curbOff * side - center.z
          );
          curb.rotation.order = 'YXZ';
          curb.rotation.y = angle;
          curb.rotation.x = pitch;
          curb.scale.set(0.38, 0.26, swSegLen);
          group.add(curb);
        }

        // Raised central concrete boulevard median on wide 4-lane urban/coastal arterials (never crossing intersections!)
        if ((s.kind === 'arterial' || s.kind === 'coastal') && s.width >= 16 && segLen > 20 && k > 0 && k < subSteps - 1) {
          const medLen = segLen * 0.72;
          const med = new THREE.Mesh(sharedUnitBox, mats.medianMat);
          med.position.set(mx - center.x, roadTopY - 0.02, mz - center.z);
          med.rotation.order = 'YXZ';
          med.rotation.y = angle;
          med.rotation.x = pitch;
          med.scale.set(0.95, 0.34, medLen);
          group.add(med);
          pushOBBCollider(colliders, mx, mz, 1.0, medLen, angle, roadTopY + 0.42, 'barrier');
          if (palmZone) {
            hedgeTransforms.push({
              x: mx - center.x,
              y: roadTopY + 0.32,
              z: mz - center.z,
              rotY: angle,
              scaleZ: Math.max(1, (segLen * 0.62) / 4.8),
            });
          }
        }

        // Collect streetlamp placements cleanly grounded on swTopY
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const lampOff = s.width * 0.5 + 1.65;
        if (k % 2 === 0 && rng() > 0.15) {
          lampTransforms.push({
            x: mx + perpX * lampOff - center.x,
            y: swTopY,
            z: mz + perpZ * lampOff - center.z,
            rotY: angle + Math.PI,
          });
          lampTransforms.push({
            x: mx - perpX * lampOff - center.x,
            y: swTopY,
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
              y: swTopY - 0.04,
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
            const hx = mx + perpX * (s.width * 0.5 + 0.85) * -propSide + fx * 10 - center.x;
            const hz = mz + perpZ * (s.width * 0.5 + 0.85) * -propSide + fz * 10 - center.z;
            hydrantTransforms.push({ x: hx, y: swTopY, z: hz });
          }
          if (rng() > 0.36) {
            trashBinTransforms.push({
              x: mx + perpX * (s.width * 0.5 + 1.05) * propSide - fx * 9 - center.x,
              y: swTopY,
              z: mz + perpZ * (s.width * 0.5 + 1.05) * propSide - fz * 9 - center.z,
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
              y: swTopY,
              z: mz + perpZ * (s.width * 0.5 + 2.65) * -propSide + fz * 5 - center.z,
              rotY: angle + (propSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
            });
          }

          // Sidewalk planters & benches on main streets
          if (s.kind === 'arterial' || s.kind === 'coastal') {
            if (rng() > 0.4) {
              planterTransforms.push({
                x: mx + perpX * propOff * propSide + fx * 8 - center.x,
                y: swTopY,
                z: mz + perpZ * propOff * propSide + fz * 8 - center.z,
                rotY: angle,
                tint: rng(),
              });
            }
            if (rng() > 0.58) {
              benchTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.15) * -propSide - fx * 8 - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 2.15) * -propSide - fz * 8 - center.z,
                rotY: angle + (propSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
              });
            }
            // Speed limit sign (50 km/s urban)
            if (k === 1 && rng() > 0.55) {
              speedSignTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 1.0) * propSide + fx * 8 - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 1.0) * propSide + fz * 8 - center.z,
                rotY: angle,
                fast: false,
              });
            }
            // Bus stop shelters occasionally along arterial & coastal roads
            if (k === 2 && rng() > 0.58) {
              busStopTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.55) * propSide - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 2.55) * propSide - center.z,
                rotY: angle + (propSide > 0 ? Math.PI : 0),
              });
            }
            // Outdoor cafe parasols & tables along core/nightlife/coastal boulevards
            if (
              (district.zoneType === 'core' ||
                district.zoneType === 'nightlife' ||
                district.zoneType === 'beach' ||
                s.kind === 'coastal') &&
              k % 2 === 0 &&
              rng() > 0.58
            ) {
              const cafeColors = [0xb91c1c, 0xf8fafc, 0x0f766e, 0xd97706];
              cafeTableTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.65) * -propSide + fx * 8 - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 2.65) * -propSide + fz * 8 - center.z,
                rotY: rng() * Math.PI * 2,
                color: cafeColors[Math.floor(rng() * cafeColors.length)],
              });
            }
            // Trimmed boulevard hedge strips along villas & commercial arterials
            if (
              (district.zoneType === 'villa' || district.zoneType === 'residential') &&
              rng() > 0.55
            ) {
              hedgeTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 2.85) * propSide - fx * 6 - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 2.85) * propSide - fz * 6 - center.z,
                rotY: angle,
                scaleZ: 1.0,
              });
            }
            // Orange jersey safety barriers in industrial/logistics zones
            if (
              (district.zoneType === 'industrial' || district.zoneType === 'logistics') &&
              rng() > 0.65
            ) {
              barrierTransforms.push({
                x: mx + perpX * (s.width * 0.5 + 1.05) * propSide + fx * 8 - center.x,
                y: swTopY,
                z: mz + perpZ * (s.width * 0.5 + 1.05) * propSide + fz * 8 - center.z,
                rotY: angle,
              });
            }
          }
        }

        // Parked cars on curbs cleanly flush with roadTopY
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
            y: roadTopY + 0.02,
            z: mz + perpZ * carOff * side - center.z,
            rotY: angle,
            color: carColors[Math.floor(rng() * carColors.length)],
          });
        }

        // Zebra crosswalk, corner bollards & cycling overhead traffic light cleanly above roadTopY (zero z-fight!)
        if (s.kind === 'arterial' && k === 1 && segLen > 18) {
          const fx = Math.sin(angle);
          const fz = Math.cos(angle);
          const cwx = mx - center.x;
          const cwz = mz - center.z;
          const cwGeo = new THREE.PlaneGeometry(s.width - 1.4, 4.4);
          cwGeo.rotateX(-Math.PI / 2);
          geometries.push(cwGeo);
          const cw = new THREE.Mesh(cwGeo, mats.crosswalkMat);
          cw.position.set(cwx, roadTopY + 0.058, cwz);
          cw.rotation.order = 'YXZ';
          cw.rotation.y = angle;
          cw.rotation.x = pitch;
          cw.renderOrder = 1;
          group.add(cw);

          // Crisp painted white stop bar right behind crosswalk
          const stopBar = new THREE.Mesh(sharedUnitBox, mats.stopLineMat);
          stopBar.position.set(cwx + fx * 3.1, roadTopY + 0.036, cwz + fz * 3.1);
          stopBar.rotation.order = 'YXZ';
          stopBar.rotation.y = angle;
          stopBar.rotation.x = pitch;
          stopBar.scale.set(s.width - 1.4, 0.025, 0.65);
          group.add(stopBar);

          // Corner pedestrian bollards flanking crosswalk
          for (const side of [-1, 1]) {
            for (const bOff of [-1.8, 0, 1.8]) {
              bollardTransforms.push({
                x: cwx + perpX * (s.width * 0.5 + 0.65) * side + fx * bOff,
                y: swTopY,
                z: cwz + perpZ * (s.width * 0.5 + 0.65) * side + fz * bOff,
              });
            }
          }

          if (rng() > 0.35) {
            addTrafficLightGantry(
              group,
              mats,
              colliders,
              center.x,
              center.z,
              cwx + perpX * (s.width * 0.5 + 1.2),
              swTopY,
              cwz + perpZ * (s.width * 0.5 + 1.2),
              angle + Math.PI
            );
          }
        }
      }

      // Highway steel guardrails & occasional iconic UNDERCITY billboards (pulled back from intersections!)
      if (s.kind === 'highway') {
        const perpX = Math.cos(angle);
        const perpZ = -Math.sin(angle);
        const railOff = s.width * 0.5 + 0.35;
        if (!nearIntersection) {
          const railGeo = new THREE.BoxGeometry(0.28, 0.9, Math.max(2, segLen - 1.0));
          geometries.push(railGeo);
          for (const side of [-1, 1]) {
            const rail = new THREE.Mesh(railGeo, mats.guardrailMat);
            rail.position.set(mx + perpX * railOff * side - center.x, roadTopY + 0.42, mz + perpZ * railOff * side - center.z);
            rail.rotation.order = 'YXZ';
            rail.rotation.y = angle;
            rail.rotation.x = pitch;
            group.add(rail);
            // Exact oriented guardrail collider matching steel rail
            pushOBBCollider(
              colliders,
              mx + perpX * railOff * side,
              mz + perpZ * railOff * side,
              0.42,
              Math.max(2, segLen - 1.0),
              angle,
              roadTopY + 1.2,
              'barrier'
            );
          }
        }
        // Central concrete highway median barrier divider (pulled back from intersections & ends!)
        if (s.width >= 20 && !nearIntersection && k > 0 && k < subSteps - 1) {
          const hMed = new THREE.Mesh(sharedUnitBox, mats.medianMat);
          hMed.position.set(mx - center.x, roadTopY - 0.02, mz - center.z);
          hMed.rotation.order = 'YXZ';
          hMed.rotation.y = angle;
          hMed.rotation.x = pitch;
          hMed.scale.set(0.68, 0.92, Math.max(2, segLen - 0.8));
          group.add(hMed);
          pushOBBCollider(colliders, mx, mz, 0.78, Math.max(2, segLen - 0.8), angle, roadTopY + 1.05, 'barrier');
        }
        if (k === 0 && rng() > 0.45) {
          const side = rng() > 0.5 ? 1 : -1;
          addBillboard(
            group,
            mats,
            colliders,
            center.x,
            center.z,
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
            Math.floor(rng() * mats.gantrySignMats.length),
            colliders,
            center.x,
            center.z
          );
        }
        if (k === 1 && !nearIntersection && rng() > 0.62) {
          speedSignTransforms.push({
            x: mx + perpX * (s.width * 0.5 + 1.4) - center.x,
            y: roadTopY + 0.04,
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
          colliders,
          center.x,
          center.z,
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
  addAirportLandmarks(group, mats, colliders, center.x, center.z);
  addSpecialDistrictLandmarks(group, mats, colliders, geometries, center.x, center.z, bollardTransforms);
  addCivicLandmarksToChunk(group, mats, colliders, center.x, center.z);

  // 4. Deterministic Buildings — exact rotated OBB colliders matching real footprints!
  const buildingLots = computeChunkBuildingLots(cx, cz, roads);
  for (let i = 0; i < buildingLots.length; i++) {
    const lot = buildingLots[i];
    const wy = groundHeightAt(lot.wx, lot.wz);
    const lotDist = getDistrictAt(lot.wx, lot.wz);
    makeBuildingVariant(
      group,
      mats,
      lotDist,
      lot.lx,
      wy,
      lot.lz,
      lot.w,
      lot.d,
      lot.h,
      lot.rotY,
      rng
    );

    pushOBBCollider(colliders, lot.wx, lot.wz, lot.w, lot.d, lot.rotY, wy + lot.h, 'building');

    // Villa compounds include low perimeter privacy walls at ±w * 0.72
    if (lotDist.zoneType === 'villa') {
      const cosR = Math.cos(lot.rotY);
      const sinR = Math.sin(lot.rotY);
      for (const side of [-1, 1]) {
        const ox = side * lot.w * 0.72;
        pushOBBCollider(
          colliders,
          lot.wx + ox * cosR,
          lot.wz - ox * sinR,
          0.55,
          lot.d * 1.52,
          lot.rotY,
          wy + 2.0,
          'barrier'
        );
      }
    }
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
    if (isInPortDeck(wx, wz)) continue; // keep harbor concrete deck clear of random trees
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
    // Solid tree trunk collider
    colliders.push({
      minX: wx - 0.42,
      maxX: wx + 0.42,
      minZ: wz - 0.42,
      maxZ: wz + 0.42,
      maxY: wy + 7.5,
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
      if (wx > -3310 && wx < -1990 && wz > 2550 && wz < 2860) continue; // keep harbor quay track, cranes & piers clear
      if (roads.isPointOnRoad(wx, wz, 13)) continue;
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
      // Solid oriented shipping container collider matching exact 2.5 x 11.8m footprint
      pushOBBCollider(colliders, wx, wz, 2.5, 11.8, rotY, wy + stacks * 2.62 + 0.2, 'solid');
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
        colliders.push({
          minX: wx - 0.38,
          maxX: wx + 0.38,
          minZ: wz - 0.38,
          maxZ: wz + 0.38,
          maxY: wy + 8.5,
        });
      }
    }
  }

  // Build InstancedMesh for streetlamps (4 parts: pole + arm + glowing luminaire + warm night ground pool)
  if (lampTransforms.length > 0) {
    const poles = new THREE.InstancedMesh(sharedLampPoleGeo, mats.lampPoleMat, lampTransforms.length);
    const arms = new THREE.InstancedMesh(sharedLampArmGeo, mats.lampPoleMat, lampTransforms.length);
    const bulbs = new THREE.InstancedMesh(sharedLampBulbGeo, mats.lampBulbMat, lampTransforms.length);
    const pools = new THREE.InstancedMesh(sharedLampPoolGeo, mats.lampPoolMat, lampTransforms.length);
    pools.renderOrder = 2;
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
      pools.setMatrixAt(i, _mat4);
      // Solid streetlight pole base collider
      const lwx = center.x + t.x;
      const lwz = center.z + t.z;
      colliders.push({
        minX: lwx - 0.22,
        maxX: lwx + 0.22,
        minZ: lwz - 0.22,
        maxZ: lwz + 0.22,
        maxY: t.y + 6.5,
      });
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    arms.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    pools.computeBoundingSphere();
    group.add(poles, arms, bulbs, pools);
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

  // Build InstancedMesh for parked cars (metallic bodies + dark tinted glass cabins)
  if (parkedTransforms.length > 0) {
    const bodies = new THREE.InstancedMesh(sharedParkedBodyGeo, mats.parkedCarMat, parkedTransforms.length);
    const cabins = new THREE.InstancedMesh(sharedParkedCabinGeo, mats.tintedGlassMat, parkedTransforms.length);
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
      // Solid exact OBB parked car collider (matches 1.9 x 4.2m rotated footprint)
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 1.9, 4.2, t.rotY, t.y + 1.5, 'solid');
    }
    bodies.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    bodies.computeBoundingSphere();
    cabins.computeBoundingSphere();
    group.add(bodies, cabins);
  }

  // Build InstancedMesh for Palm Trees (boulevards & coastal beaches) with solid trunk colliders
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.72, 0.72, 0, t.y + 8.5 * t.scale, 'solid');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.42, 0.42, 0, t.y + 1.0, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.32, 0.32, 0, t.y + 1.0, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 1.35, 2.35, t.rotY, t.y + 1.4, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 2.0, 0.72, t.rotY, t.y + 0.9, 'prop');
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
      // Solid shelter back/frame footprint
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 1.35, 4.9, t.rotY, t.y + 2.8, 'solid');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.36, 0.36, 0, t.y + 2.6, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.62, 0.62, 0, t.y + 1.05, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.95, 0.78, t.rotY, t.y + 1.9, 'prop');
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
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.28, 0.28, 0, t.y + 3.2, 'prop');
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

  // Build InstancedMesh for Boulevard Median & Roadside Trimmed Hedges
  if (hedgeTransforms.length > 0) {
    const hedges = new THREE.InstancedMesh(sharedHedgeGeo, mats.hedgeMat, hedgeTransforms.length);
    for (let i = 0; i < hedgeTransforms.length; i++) {
      const t = hedgeTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, t.scaleZ);
      _mat4.compose(_pos, _quat, _scale);
      hedges.setMatrixAt(i, _mat4);
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.85, 4.6 * t.scaleZ, t.rotY, t.y + 1.1, 'barrier');
    }
    hedges.instanceMatrix.needsUpdate = true;
    hedges.computeBoundingSphere();
    group.add(hedges);
  }

  // Build InstancedMesh for Orange Safety Jersey Barriers
  if (barrierTransforms.length > 0) {
    const barriers = new THREE.InstancedMesh(sharedJerseyGeo, mats.barrierOrangeMat, barrierTransforms.length);
    for (let i = 0; i < barrierTransforms.length; i++) {
      const t = barrierTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      barriers.setMatrixAt(i, _mat4);
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 0.72, 2.3, t.rotY, t.y + 1.15, 'barrier');
    }
    barriers.instanceMatrix.needsUpdate = true;
    barriers.computeBoundingSphere();
    group.add(barriers);
  }

  // Build InstancedMesh for Outdoor Cafe Tables + Parasol Umbrellas
  if (cafeTableTransforms.length > 0) {
    const tables = new THREE.InstancedMesh(sharedCafeTableGeo, mats.woodDeckMat, cafeTableTransforms.length);
    const poles = new THREE.InstancedMesh(sharedUmbrellaPoleGeo, mats.metalTrimMat, cafeTableTransforms.length);
    const tops = new THREE.InstancedMesh(sharedUmbrellaTopGeo, mats.umbrellaMat, cafeTableTransforms.length);
    for (let i = 0; i < cafeTableTransforms.length; i++) {
      const t = cafeTableTransforms[i];
      _pos.set(t.x, t.y, t.z);
      _euler.set(0, t.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      tables.setMatrixAt(i, _mat4);
      poles.setMatrixAt(i, _mat4);
      tops.setMatrixAt(i, _mat4);
      _color.setHex(t.color);
      tops.setColorAt(i, _color);
      pushOBBCollider(colliders, center.x + t.x, center.z + t.z, 1.35, 1.35, 0, t.y + 1.2, 'prop');
    }
    for (const m of [tables, poles, tops]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
    if (tops.instanceColor) tops.instanceColor.needsUpdate = true;
    group.add(tables, poles, tops);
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
