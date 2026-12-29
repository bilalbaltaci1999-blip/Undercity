import * as THREE from 'three';
import {
  createAsphaltTexture,
  createBillboardTexture,
  createCommercialTextures,
  createContactShadowTexture,
  createCrosswalkTexture,
  createGlassTowerTextures,
  createHelipadTexture,
  createIndustrialTexture,
  createResidentialTextures,
  createRunwayTexture,
  createSidewalkTexture,
  createStorefrontTexture,
} from './textures';

/**
 * Shared PBR material library for UNDERCITY.
 * Centralizes textures so chunks reuse materials, keeping draw calls & GPU memory low.
 * Supports real-time night window emissive scaling and wet-asphalt rain roughness.
 */
export class MaterialLibrary {
  public readonly glassTowers: THREE.MeshStandardMaterial[] = [];
  public readonly commercials: THREE.MeshStandardMaterial[] = [];
  public readonly residentials: THREE.MeshStandardMaterial[] = [];
  public readonly oldtowns: THREE.MeshStandardMaterial[] = [];
  public readonly industrialMat: THREE.MeshStandardMaterial;
  public readonly roofMat: THREE.MeshStandardMaterial;
  public readonly concreteDarkMat: THREE.MeshStandardMaterial;
  public readonly metalTrimMat: THREE.MeshStandardMaterial;
  public readonly asphaltStreet: THREE.MeshStandardMaterial;
  public readonly asphaltArterial: THREE.MeshStandardMaterial;
  public readonly asphaltHighway: THREE.MeshStandardMaterial;
  public readonly asphaltRace: THREE.MeshStandardMaterial;
  public readonly runwayMat: THREE.MeshStandardMaterial;
  public readonly sidewalkMat: THREE.MeshStandardMaterial;
  public readonly lampPoleMat: THREE.MeshStandardMaterial;
  public readonly lampBulbMat: THREE.MeshStandardMaterial;
  public readonly trafficHousingMat: THREE.MeshStandardMaterial;
  public readonly trafficRedMat: THREE.MeshStandardMaterial;
  public readonly trafficYellowMat: THREE.MeshStandardMaterial;
  public readonly trafficGreenMat: THREE.MeshStandardMaterial;
  public readonly trunkMat: THREE.MeshStandardMaterial;
  public readonly foliageMat: THREE.MeshStandardMaterial;
  public readonly waterMat: THREE.MeshStandardMaterial;
  public readonly billboardMat: THREE.MeshStandardMaterial;
  public readonly billboardAccentMat: THREE.MeshStandardMaterial;
  public readonly contactShadowTex: THREE.CanvasTexture;
  public readonly gpsLineMat: THREE.MeshBasicMaterial;
  public readonly terrainMat: THREE.MeshStandardMaterial;
  public readonly poiRingMat: THREE.MeshBasicMaterial;
  public readonly bridgeDeckMat: THREE.MeshStandardMaterial;
  public readonly parkedCarMat: THREE.MeshStandardMaterial;
  public readonly billboardAdMats: THREE.MeshStandardMaterial[] = [];
  public readonly crosswalkMat: THREE.MeshStandardMaterial;
  public readonly guardrailMat: THREE.MeshStandardMaterial;
  public readonly kerbRedMat: THREE.MeshStandardMaterial;
  public readonly kerbWhiteMat: THREE.MeshStandardMaterial;
  public readonly woodDeckMat: THREE.MeshStandardMaterial;
  public readonly craneYellowMat: THREE.MeshStandardMaterial;
  public readonly storefronts: THREE.MeshStandardMaterial[] = [];
  public readonly awningMats: THREE.MeshStandardMaterial[] = [];
  public readonly neonCyanMat: THREE.MeshStandardMaterial;
  public readonly neonAmberMat: THREE.MeshStandardMaterial;
  public readonly hydrantMat: THREE.MeshStandardMaterial;
  public readonly shelterGlassMat: THREE.MeshStandardMaterial;
  public readonly containerMat: THREE.MeshStandardMaterial;
  public readonly palmLeafMat: THREE.MeshStandardMaterial;
  public readonly helipadMat: THREE.MeshStandardMaterial;
  public readonly umbrellaMat: THREE.MeshStandardMaterial;

  private readonly nightEmissiveMats: THREE.MeshStandardMaterial[] = [];
  private readonly wetRoadMats: THREE.MeshStandardMaterial[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  constructor(maxAnisotropy: number) {
    // 4 Glass Skyscraper variants
    for (let i = 0; i < 4; i++) {
      const set = createGlassTowerTextures(maxAnisotropy, i + 1);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0.12,
        roughness: 0.18 + i * 0.04,
        metalness: 0.72,
      });
      this.glassTowers.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 4 Commercial / Financial variants
    for (let i = 0; i < 4; i++) {
      const set = createCommercialTextures(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdca0),
        emissiveIntensity: 0.1,
        roughness: 0.58,
        metalness: 0.25,
      });
      this.commercials.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 4 Residential stucco variants
    for (let i = 0; i < 4; i++) {
      const set = createResidentialTextures(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffcb80),
        emissiveIntensity: 0.12,
        roughness: 0.82,
        metalness: 0.06,
      });
      this.residentials.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 2 Old Town warm stone / brick tinted variants reusing residential map
    const oldColors = [0x9c7b63, 0x8a6554];
    for (let i = 0; i < 2; i++) {
      const set = createResidentialTextures(maxAnisotropy, i + 4);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        color: oldColors[i],
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffc070),
        emissiveIntensity: 0.15,
        roughness: 0.9,
        metalness: 0.04,
      });
      this.oldtowns.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    const indTex = createIndustrialTexture(maxAnisotropy);
    this.texturesToDispose.push(indTex);
    this.industrialMat = new THREE.MeshStandardMaterial({
      map: indTex,
      roughness: 0.72,
      metalness: 0.45,
    });

    this.roofMat = new THREE.MeshStandardMaterial({
      color: 0x353942,
      roughness: 0.86,
      metalness: 0.14,
    });

    this.concreteDarkMat = new THREE.MeshStandardMaterial({
      color: 0x454a54,
      roughness: 0.88,
      metalness: 0.05,
    });

    this.metalTrimMat = new THREE.MeshStandardMaterial({
      color: 0x767f8c,
      roughness: 0.34,
      metalness: 0.85,
    });

    const streetTex = createAsphaltTexture(maxAnisotropy, 2, false);
    const arterialTex = createAsphaltTexture(maxAnisotropy, 4, false);
    const hwyTex = createAsphaltTexture(maxAnisotropy, 6, true);
    const runwayTex = createRunwayTexture(maxAnisotropy);
    const sideTex = createSidewalkTexture(maxAnisotropy);
    this.texturesToDispose.push(streetTex, arterialTex, hwyTex, runwayTex, sideTex);

    this.asphaltStreet = new THREE.MeshStandardMaterial({
      map: streetTex,
      roughness: 0.84,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.asphaltArterial = new THREE.MeshStandardMaterial({
      map: arterialTex,
      roughness: 0.82,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.asphaltHighway = new THREE.MeshStandardMaterial({
      map: hwyTex,
      roughness: 0.8,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.asphaltRace = new THREE.MeshStandardMaterial({
      map: arterialTex,
      color: 0x8e929b,
      roughness: 0.78,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.runwayMat = new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.86,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.wetRoadMats.push(
      this.asphaltStreet,
      this.asphaltArterial,
      this.asphaltHighway,
      this.asphaltRace,
      this.runwayMat
    );

    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: sideTex,
      roughness: 0.9,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.lampPoleMat = new THREE.MeshStandardMaterial({
      color: 0x262a31,
      roughness: 0.42,
      metalness: 0.78,
    });
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: new THREE.Color(0xffd288),
      emissiveIntensity: 0.25,
      roughness: 0.2,
      metalness: 0.0,
    });

    this.trafficHousingMat = new THREE.MeshStandardMaterial({
      color: 0x1c1f25,
      roughness: 0.55,
      metalness: 0.5,
    });
    this.trafficRedMat = new THREE.MeshStandardMaterial({
      color: 0x4a1010,
      emissive: new THREE.Color(0xff2020),
      emissiveIntensity: 0.1,
      roughness: 0.3,
    });
    this.trafficYellowMat = new THREE.MeshStandardMaterial({
      color: 0x4d3808,
      emissive: new THREE.Color(0xffb800),
      emissiveIntensity: 0.1,
      roughness: 0.3,
    });
    this.trafficGreenMat = new THREE.MeshStandardMaterial({
      color: 0x0b3b24,
      emissive: new THREE.Color(0x10e580),
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });

    this.trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4a392c,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance via setColorAt
      roughness: 0.85,
      metalness: 0.0,
    });

    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x133247,
      roughness: 0.14,
      metalness: 0.65,
      transparent: true,
      opacity: 0.9,
    });

    this.billboardMat = new THREE.MeshStandardMaterial({
      color: 0x161920,
      emissive: new THREE.Color(0x1f2533),
      emissiveIntensity: 0.25,
      roughness: 0.4,
      metalness: 0.4,
    });
    this.billboardAccentMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: new THREE.Color(0xdc2626),
      emissiveIntensity: 0.4,
      roughness: 0.35,
      metalness: 0.2,
    });

    this.contactShadowTex = createContactShadowTexture();
    this.texturesToDispose.push(this.contactShadowTex);

    this.gpsLineMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.03,
    });

    this.poiRingMat = new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.bridgeDeckMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f47,
      roughness: 0.82,
      metalness: 0.12,
    });

    this.parkedCarMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.65,
    });

    // Original fictional UNDERCITY billboards (emissive glow at night)
    const adDefs: Array<[string, string, string, string]> = [
      ['KORSAN GT', 'Yüksek Hız. Yeni Seri.', '#b91c1c', '#12151c'],
      ['VEKTOR S8', 'Şehre Hükmet.', '#334155', '#0f1318'],
      ['APEX R1', 'İki Teker Özgürlük.', '#dc2626', '#171418'],
      ['LİMAN LOJ.', '144 km² Kesintisiz Ağ', '#1d4ed8', '#0e141f'],
      ['NEON KULÜP', 'Gece Hayatı · 23:00', '#be123c', '#1a0e18'],
      ['UNDER FM', '98.4 · Şehir Ritmi', '#b45309', '#16130e'],
      ['METROPOL', 'Merkez AVM · Açık', '#0f766e', '#0c1618'],
      ['VİLLA PARK', 'Tepede Lüks Yaşam', '#4f46e5', '#111220'],
    ];
    for (const [title, sub, acc, bg] of adDefs) {
      const tex = createBillboardTexture(maxAnisotropy, title, sub, acc, bg);
      this.texturesToDispose.push(tex);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.16,
        roughness: 0.35,
        metalness: 0.12,
      });
      this.billboardAdMats.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    const cwTex = createCrosswalkTexture(maxAnisotropy);
    this.texturesToDispose.push(cwTex);
    this.crosswalkMat = new THREE.MeshStandardMaterial({
      map: cwTex,
      transparent: true,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });

    this.guardrailMat = new THREE.MeshStandardMaterial({
      color: 0x8b929d,
      roughness: 0.48,
      metalness: 0.72,
    });
    this.kerbRedMat = new THREE.MeshStandardMaterial({
      color: 0xc81e1e,
      roughness: 0.75,
    });
    this.kerbWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.75,
    });
    this.woodDeckMat = new THREE.MeshStandardMaterial({
      color: 0x5c4734,
      roughness: 0.9,
    });
    this.craneYellowMat = new THREE.MeshStandardMaterial({
      color: 0xc2881a,
      roughness: 0.52,
      metalness: 0.55,
    });

    // 4 Illuminated Ground-Floor Storefronts (huge eye-level GTA street upgrade!)
    for (let i = 0; i < 4; i++) {
      const set = createStorefrontTexture(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0.25,
        roughness: 0.34,
        metalness: 0.45,
      });
      this.storefronts.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // Vibrant shop awning palette
    for (const hex of [0x991b1b, 0x1e3a5f, 0x92400e, 0x1e4d41, 0x334155]) {
      this.awningMats.push(
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, metalness: 0.05 })
      );
    }

    this.neonCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    });
    this.neonAmberMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    this.hydrantMat = new THREE.MeshStandardMaterial({
      color: 0xc92a2a,
      roughness: 0.42,
      metalness: 0.35,
    });
    this.shelterGlassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.12,
      metalness: 0.45,
      transparent: true,
      opacity: 0.42,
    });
    this.containerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance
      roughness: 0.62,
      metalness: 0.35,
    });
    this.palmLeafMat = new THREE.MeshStandardMaterial({
      color: 0x2f6b3a,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const heliTex = createHelipadTexture(maxAnisotropy);
    this.texturesToDispose.push(heliTex);
    this.helipadMat = new THREE.MeshStandardMaterial({
      map: heliTex,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.umbrellaMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
  }

  public updateAtmosphere(nightFactor: number, wetness: number): void {
    // Emissive facade windows glow warmly as dusk/night approaches
    const winIntensity = 0.08 + nightFactor * 1.15;
    for (let i = 0; i < this.nightEmissiveMats.length; i++) {
      this.nightEmissiveMats[i].emissiveIntensity = winIntensity;
    }

    // Streetlamp luminaires brighten strongly at night
    this.lampBulbMat.emissiveIntensity = 0.15 + nightFactor * 2.4;
    this.billboardAccentMat.emissiveIntensity = 0.2 + nightFactor * 0.9;

    // Wet asphalt glistening during rain
    const rough = THREE.MathUtils.lerp(0.84, 0.16, wetness);
    const metal = THREE.MathUtils.lerp(0.06, 0.32, wetness);
    for (let i = 0; i < this.wetRoadMats.length; i++) {
      this.wetRoadMats[i].roughness = rough;
      this.wetRoadMats[i].metalness = metal;
    }
    this.sidewalkMat.roughness = THREE.MathUtils.lerp(0.9, 0.32, wetness);
  }

  public updateTrafficLights(phase: number): void {
    // 0 = NS Green, 1 = NS Yellow, 2 = EW Green, 3 = EW Yellow
    this.trafficRedMat.emissiveIntensity = phase === 2 || phase === 3 ? 2.2 : 0.1;
    this.trafficYellowMat.emissiveIntensity = phase === 1 || phase === 3 ? 2.2 : 0.1;
    this.trafficGreenMat.emissiveIntensity = phase === 0 ? 2.2 : 0.1;
  }

  public dispose(): void {
    for (const tex of this.texturesToDispose) tex.dispose();
    const allMats = [
      ...this.glassTowers,
      ...this.commercials,
      ...this.residentials,
      ...this.oldtowns,
      this.industrialMat,
      this.roofMat,
      this.concreteDarkMat,
      this.metalTrimMat,
      this.asphaltStreet,
      this.asphaltArterial,
      this.asphaltHighway,
      this.asphaltRace,
      this.runwayMat,
      this.sidewalkMat,
      this.lampPoleMat,
      this.lampBulbMat,
      this.trafficHousingMat,
      this.trafficRedMat,
      this.trafficYellowMat,
      this.trafficGreenMat,
      this.trunkMat,
      this.foliageMat,
      this.waterMat,
      this.billboardMat,
      this.billboardAccentMat,
      this.gpsLineMat,
      this.terrainMat,
      this.poiRingMat,
      this.bridgeDeckMat,
      this.parkedCarMat,
      ...this.billboardAdMats,
      this.crosswalkMat,
      this.guardrailMat,
      this.kerbRedMat,
      this.kerbWhiteMat,
      this.woodDeckMat,
      this.craneYellowMat,
      ...this.storefronts,
      ...this.awningMats,
      this.neonCyanMat,
      this.neonAmberMat,
      this.hydrantMat,
      this.shelterGlassMat,
      this.containerMat,
      this.palmLeafMat,
      this.helipadMat,
      this.umbrellaMat,
    ];
    for (const m of allMats) m.dispose();
  }
}
