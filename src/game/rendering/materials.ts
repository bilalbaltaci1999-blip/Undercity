import * as THREE from 'three';
import {
  createAsphaltBumpTexture,
  createAsphaltTexture,
  createAtmFrontTexture,
  createBillboardTexture,
  createBrickTexture,
  createCommercialTextures,
  createConcreteTexture,
  createContactShadowTexture,
  createCorrugatedBumpTexture,
  createCrosswalkTexture,
  createDistantSkylineTextures,
  createGasPricePylonTexture,
  createGlassMullionBumpTexture,
  createGlassTowerTextures,
  createHelipadTexture,
  createHighwayGantryTexture,
  createHospitalCrossTexture,
  createIndustrialTexture,
  createLampPoolTexture,
  createParkingSignTexture,
  createResidentialTextures,
  createRoofTexture,
  createRunwayTexture,
  createSidewalkBumpTexture,
  createSidewalkTexture,
  createSignTexture,
  createSpeedSignTexture,
  createStorefrontTexture,
  createWoodPlankTexture,
} from './textures';
import { addPuddles } from './wetRoads';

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
  public readonly hospitalWallMat: THREE.MeshStandardMaterial;
  public readonly hospitalSignMat: THREE.MeshStandardMaterial;
  public readonly hospitalCrossMat: THREE.MeshStandardMaterial;
  public readonly policeSignMat: THREE.MeshStandardMaterial;
  public readonly fireBrickMat: THREE.MeshStandardMaterial;
  public readonly fireSignMat: THREE.MeshStandardMaterial;
  public readonly gasSignMat: THREE.MeshStandardMaterial;
  public readonly gasPylonMat: THREE.MeshStandardMaterial;
  public readonly supermarketSignMat: THREE.MeshStandardMaterial;
  public readonly mallSignMat: THREE.MeshStandardMaterial;
  public readonly cafeSignMat: THREE.MeshStandardMaterial;
  public readonly dealerSignMat: THREE.MeshStandardMaterial;
  public readonly parkingSignMat: THREE.MeshStandardMaterial;
  public readonly atmFrontMat: THREE.MeshStandardMaterial;
  public readonly speed50Mat: THREE.MeshStandardMaterial;
  public readonly speed80Mat: THREE.MeshStandardMaterial;
  public readonly gantrySignMats: THREE.MeshStandardMaterial[] = [];
  public readonly barrierOrangeMat: THREE.MeshStandardMaterial;
  public readonly trashBinMat: THREE.MeshStandardMaterial;
  public readonly neonBlueMat: THREE.MeshStandardMaterial;
  public readonly neonGreenMat: THREE.MeshStandardMaterial;
  public readonly distantSkylineMat: THREE.MeshStandardMaterial;
  public readonly terracottaRoofMat: THREE.MeshStandardMaterial;
  public readonly poolWaterMat: THREE.MeshStandardMaterial;
  public readonly hedgeMat: THREE.MeshStandardMaterial;
  public readonly medianMat: THREE.MeshStandardMaterial;
  public readonly tintedGlassMat: THREE.MeshStandardMaterial;
  public readonly stopLineMat: THREE.MeshStandardMaterial;
  public readonly lampPoolMat: THREE.MeshBasicMaterial;
  public readonly plazaStoneMat: THREE.MeshStandardMaterial;
  public readonly waterUniforms = { uTime: { value: 0 } };

  private readonly nightEmissiveMats: THREE.MeshStandardMaterial[] = [];
  private readonly wetRoadMats: THREE.MeshStandardMaterial[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  constructor(maxAnisotropy: number) {
    const glassBump = createGlassMullionBumpTexture(maxAnisotropy);
    const asphaltBump = createAsphaltBumpTexture(maxAnisotropy);
    const sidewalkBump = createSidewalkBumpTexture(maxAnisotropy);
    const indBump = createCorrugatedBumpTexture(maxAnisotropy);
    this.texturesToDispose.push(glassBump, asphaltBump, sidewalkBump, indBump);

    // 6 Glass Skyscraper variants with crisp mullion bump relief + roughnessMap (shiny glass vs matte spandrel)
    for (let i = 0; i < 6; i++) {
      const set = createGlassTowerTextures(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      if (set.roughnessMap) this.texturesToDispose.push(set.roughnessMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        roughnessMap: set.roughnessMap,
        bumpMap: glassBump,
        bumpScale: 0.16,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0.12,
        roughness: 1.0, // modulated cleanly by roughnessMap (0.10 glass vs 0.72 frames)
        metalness: 0.82,
        envMapIntensity: 1.65,
      });
      this.glassTowers.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 6 Commercial / Financial variants (ribbon glass + travertine + precast + dark retail)
    for (let i = 0; i < 6; i++) {
      const set = createCommercialTextures(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdca0),
        emissiveIntensity: 0.12,
        roughness: i % 3 === 1 ? 0.36 : 0.56,
        metalness: i % 3 === 1 ? 0.44 : 0.24,
        envMapIntensity: 1.25,
      });
      this.commercials.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 6 Residential stucco & brick apartment variants
    for (let i = 0; i < 6; i++) {
      const set = createResidentialTextures(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffcb80),
        emissiveIntensity: 0.12,
        roughness: 0.84,
        metalness: 0.05,
      });
      this.residentials.push(mat);
      this.nightEmissiveMats.push(mat);
    }

    // 3 Old Town warm stone / brick tinted variants
    const oldColors = [0xa88268, 0x8e6754, 0x9c8b78];
    for (let i = 0; i < 3; i++) {
      const set = createResidentialTextures(maxAnisotropy, i + 3);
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
    const roofTex = createRoofTexture(maxAnisotropy);
    const concreteTex = createConcreteTexture(maxAnisotropy);
    const woodTex = createWoodPlankTexture(maxAnisotropy);
    const brickTex = createBrickTexture(maxAnisotropy);
    const skylineSet = createDistantSkylineTextures(maxAnisotropy);
    this.texturesToDispose.push(
      indTex,
      roofTex,
      concreteTex,
      woodTex,
      brickTex,
      skylineSet.map,
      skylineSet.emissiveMap
    );

    this.industrialMat = new THREE.MeshStandardMaterial({
      map: indTex,
      bumpMap: indBump,
      bumpScale: 0.24,
      roughness: 0.66,
      metalness: 0.48,
    });

    this.roofMat = new THREE.MeshStandardMaterial({
      map: roofTex,
      roughness: 0.9,
      metalness: 0.1,
    });

    this.concreteDarkMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.88,
      metalness: 0.06,
    });

    this.metalTrimMat = new THREE.MeshStandardMaterial({
      color: 0x7f8896,
      roughness: 0.3,
      metalness: 0.86,
      envMapIntensity: 1.2,
    });

    this.distantSkylineMat = new THREE.MeshStandardMaterial({
      map: skylineSet.map,
      color: 0xffffff, // subtle per-instance tint via setColorAt
      emissiveMap: skylineSet.emissiveMap,
      emissive: new THREE.Color(0xffdca8),
      emissiveIntensity: 0.14,
      roughness: 0.42,
      metalness: 0.55,
      envMapIntensity: 1.15,
    });
    this.nightEmissiveMats.push(this.distantSkylineMat);

    this.terracottaRoofMat = new THREE.MeshStandardMaterial({
      map: brickTex,
      color: 0xb85a3b,
      roughness: 0.86,
      metalness: 0.04,
    });
    this.poolWaterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: new THREE.Color(0x0369a1),
      emissiveIntensity: 0.28,
      roughness: 0.1,
      metalness: 0.25,
      envMapIntensity: 1.4,
    });
    this.hedgeMat = new THREE.MeshStandardMaterial({
      color: 0x2c5228,
      roughness: 0.92,
      metalness: 0.0,
    });
    this.medianMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      color: 0x9aa0aa,
      roughness: 0.86,
      metalness: 0.04,
    });
    this.tintedGlassMat = new THREE.MeshStandardMaterial({
      color: 0x16212e,
      roughness: 0.14,
      metalness: 0.82,
      envMapIntensity: 1.35,
    });
    this.stopLineMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.74,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });

    const streetTex = createAsphaltTexture(maxAnisotropy, 2, false);
    const arterialTex = createAsphaltTexture(maxAnisotropy, 4, false);
    const hwyTex = createAsphaltTexture(maxAnisotropy, 6, true);
    const runwayTex = createRunwayTexture(maxAnisotropy);
    const sideTex = createSidewalkTexture(maxAnisotropy);
    this.texturesToDispose.push(streetTex, arterialTex, hwyTex, runwayTex, sideTex);

    this.asphaltStreet = new THREE.MeshStandardMaterial({
      map: streetTex,
      bumpMap: asphaltBump,
      bumpScale: 0.1,
      roughness: 0.78,
      metalness: 0.1,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.asphaltArterial = new THREE.MeshStandardMaterial({
      map: arterialTex,
      bumpMap: asphaltBump,
      bumpScale: 0.1,
      roughness: 0.76,
      metalness: 0.12,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.asphaltHighway = new THREE.MeshStandardMaterial({
      map: hwyTex,
      bumpMap: asphaltBump,
      bumpScale: 0.085,
      roughness: 0.72,
      metalness: 0.14,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.asphaltRace = new THREE.MeshStandardMaterial({
      map: arterialTex,
      bumpMap: asphaltBump,
      bumpScale: 0.075,
      color: 0x9aa0aa,
      roughness: 0.72,
      metalness: 0.12,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.runwayMat = new THREE.MeshStandardMaterial({
      map: runwayTex,
      bumpMap: asphaltBump,
      bumpScale: 0.08,
      roughness: 0.8,
      metalness: 0.08,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.wetRoadMats.push(
      this.asphaltStreet,
      this.asphaltArterial,
      this.asphaltHighway,
      this.asphaltRace,
      this.runwayMat
    );
    for (const road of this.wetRoadMats) addPuddles(road, this.puddleWetness);

    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: sideTex,
      bumpMap: sidewalkBump,
      bumpScale: 0.12,
      roughness: 0.84,
      metalness: 0.05,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const lampPoolTex = createLampPoolTexture();
    this.texturesToDispose.push(lampPoolTex);
    this.lampPoolMat = new THREE.MeshBasicMaterial({
      map: lampPoolTex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });

    this.plazaStoneMat = new THREE.MeshStandardMaterial({
      map: sideTex,
      color: 0xc2c8d2,
      roughness: 0.78,
      metalness: 0.08,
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
      color: 0x0e4766,
      roughness: 0.12,
      metalness: 0.72,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.88,
    });
    // Animated subtle PBR water ripples (zero extra render pass, mobile-friendly)
    this.waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vWorldPosW;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvec4 wpW = modelMatrix * vec4(transformed, 1.0);\nvWorldPosW = wpW.xyz;\ntransformed.y += sin(wpW.x * 0.025 + uTime * 1.1) * 0.14 + cos(wpW.z * 0.031 - uTime * 0.9) * 0.11;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vWorldPosW;`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>\nfloat wShimmer = sin(vWorldPosW.x * 0.09 + uTime * 1.6) * cos(vWorldPosW.z * 0.11 - uTime * 1.3);\ndiffuseColor.rgb += vec3(0.03, 0.08, 0.11) * max(0.0, wShimmer);`
        );
    };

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
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -7,
      polygonOffsetUnits: -7,
    });

    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: 0xb4b8be, // keeps sunlit ground from clipping to white
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.FrontSide,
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
      roughness: 0.76,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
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
      map: woodTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    this.craneYellowMat = new THREE.MeshStandardMaterial({
      color: 0xc2881a,
      roughness: 0.52,
      metalness: 0.55,
    });

    // 8 Illuminated Ground-Floor Storefronts (Market, Moda, Kafe, Banka, Kulüp, Fırın, Eczane, Restoran)
    for (let i = 0; i < 8; i++) {
      const set = createStorefrontTexture(maxAnisotropy, i);
      this.texturesToDispose.push(set.map, set.emissiveMap);
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0.42,
        roughness: 0.48,
        metalness: 0.25,
        side: THREE.FrontSide,
        transparent: false,
        depthWrite: true,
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

    // Civic Infrastructure & Realistic Turkish Signage Materials
    this.hospitalWallMat = new THREE.MeshStandardMaterial({
      color: 0xe6ebf0,
      roughness: 0.62,
      metalness: 0.08,
    });
    this.fireBrickMat = new THREE.MeshStandardMaterial({
      map: brickTex,
      color: 0xb24a44,
      roughness: 0.88,
      metalness: 0.04,
    });

    const makeLitSign = (tex: THREE.CanvasTexture, baseIntensity = 0.28) => {
      this.texturesToDispose.push(tex);
      const m = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: baseIntensity,
        roughness: 0.35,
        metalness: 0.15,
      });
      this.nightEmissiveMats.push(m);
      return m;
    };

    this.hospitalSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'HASTANE', 'ACİL SERVİS · 24 SAAT', '#f8fafc', '#dc2626', '#111827'),
      0.34
    );
    this.hospitalCrossMat = makeLitSign(createHospitalCrossTexture(maxAnisotropy), 0.38);
    this.policeSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'POLİS', 'EMNİYET MÜDÜRLÜĞÜ', '#0f2942', '#2563eb'),
      0.34
    );
    this.fireSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'İTFAİYE', 'MERKEZ İSTASYONU', '#7f1d1d', '#f59e0b'),
      0.3
    );
    this.gasSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'PETROL 24/7', 'AKARYAKIT & MARKET', '#0f172a', '#dc2626'),
      0.42
    );
    this.gasPylonMat = makeLitSign(createGasPricePylonTexture(maxAnisotropy), 0.45);
    this.supermarketSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'SÜPERMARKET', 'TAZE & UCUZ · AÇIK', '#14532d', '#22c55e'),
      0.32
    );
    this.mallSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'METROPOL AVM', 'ALIŞVERİŞ & YAŞAM', '#1e1b4b', '#6366f1'),
      0.36
    );
    this.cafeSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'KAFE & RESTORAN', 'ESPRESSO · MUTFAK', '#3b1f0e', '#d97706'),
      0.38
    );
    this.dealerSignMat = makeLitSign(
      createSignTexture(maxAnisotropy, 'KORSAN AUTO', 'LÜKS OTO GALERİ', '#111827', '#dc2626'),
      0.38
    );
    this.parkingSignMat = makeLitSign(createParkingSignTexture(maxAnisotropy), 0.35);
    this.atmFrontMat = makeLitSign(createAtmFrontTexture(maxAnisotropy), 0.48);

    const sp50 = createSpeedSignTexture(maxAnisotropy, '50');
    const sp80 = createSpeedSignTexture(maxAnisotropy, '80');
    this.texturesToDispose.push(sp50, sp80);
    this.speed50Mat = new THREE.MeshStandardMaterial({
      map: sp50,
      transparent: true,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    this.speed80Mat = new THREE.MeshStandardMaterial({
      map: sp80,
      transparent: true,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });

    const gantryDefs: Array<[string, string, string]> = [
      ['HAVALİMANI', 'MERKEZ', 'YARIŞ PİSTİ'],
      ['LİMAN', 'GÜNEY PLAJI', 'DEPO'],
      ['KIZIL KANYON', 'KRATER GÖLÜ', 'ORMAN'],
    ];
    for (const [l, c, r] of gantryDefs) {
      const gTex = createHighwayGantryTexture(maxAnisotropy, l, c, r);
      this.texturesToDispose.push(gTex);
      this.gantrySignMats.push(
        new THREE.MeshStandardMaterial({
          map: gTex,
          roughness: 0.42,
          metalness: 0.15,
          emissiveMap: gTex,
          emissive: new THREE.Color(0xdcfce7),
          emissiveIntensity: 0.14,
        })
      );
    }

    this.barrierOrangeMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.trashBinMat = new THREE.MeshStandardMaterial({
      color: 0x263238,
      roughness: 0.56,
      metalness: 0.52,
    });
    this.neonBlueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: new THREE.Color(0x2563eb),
      emissiveIntensity: 1.0,
      roughness: 0.25,
    });
    this.neonGreenMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x16a34a),
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
  }

  private lastNightFactor = -1;
  private lastWetness = -1;
  private lastTrafficPhase = -1;
  private readonly puddleWetness = { value: 0 };

  public setReflectionsEnabled(enabled: boolean): void {
    const glassEnv = enabled ? 1.65 : 0.28;
    const commEnv = enabled ? 1.25 : 0.25;
    const waterEnv = enabled ? 1.4 : 0.35;
    for (let i = 0; i < this.glassTowers.length; i++) {
      this.glassTowers[i].envMapIntensity = glassEnv;
    }
    for (let i = 0; i < this.commercials.length; i++) {
      this.commercials[i].envMapIntensity = commEnv;
    }
    this.tintedGlassMat.envMapIntensity = enabled ? 1.35 : 0.25;
    this.waterMat.envMapIntensity = waterEnv;
    this.shelterGlassMat.envMapIntensity = enabled ? 1.4 : 0.25;
    this.poolWaterMat.envMapIntensity = enabled ? 1.4 : 0.3;
    this.guardrailMat.envMapIntensity = enabled ? 1.15 : 0.3;
  }

  public updateAtmosphere(nightFactor: number, wetness: number, elapsedSec = 0): void {
    // Advance animated water ripple shader
    this.waterUniforms.uTime.value = elapsedSec;
    this.puddleWetness.value = wetness;

    const nightDirty = Math.abs(nightFactor - this.lastNightFactor) > 0.004;
    if (nightDirty) {
      this.lastNightFactor = nightFactor;
      // Emissive facade windows & civic signage glow warmly as dusk/night approaches
      const winIntensity = 0.14 + nightFactor * 1.28;
      for (let i = 0; i < this.nightEmissiveMats.length; i++) {
        this.nightEmissiveMats[i].emissiveIntensity = winIntensity;
      }

      // Streetlamp luminaires & warm ground light pools brighten strongly at night
      this.lampBulbMat.emissiveIntensity = 0.28 + nightFactor * 3.1;
      this.lampPoolMat.opacity = Math.max(0, nightFactor * 0.46);
      this.lampPoolMat.visible = nightFactor > 0.05;
      this.billboardAccentMat.emissiveIntensity = 0.28 + nightFactor * 1.05;
      this.neonBlueMat.emissiveIntensity = 0.5 + nightFactor * 1.45;
      this.neonGreenMat.emissiveIntensity = 0.45 + nightFactor * 1.25;
    }

    const wetDirty = Math.abs(wetness - this.lastWetness) > 0.004;
    if (wetDirty) {
      this.lastWetness = wetness;
      // Wet asphalt glistening during rain
      const rough = THREE.MathUtils.lerp(0.82, 0.14, wetness);
      const metal = THREE.MathUtils.lerp(0.08, 0.42, wetness);
      for (let i = 0; i < this.wetRoadMats.length; i++) {
        this.wetRoadMats[i].roughness = rough;
        this.wetRoadMats[i].metalness = metal;
      }
      this.sidewalkMat.roughness = THREE.MathUtils.lerp(0.88, 0.28, wetness);
      this.waterMat.roughness = THREE.MathUtils.lerp(0.11, 0.05, wetness);
    }
  }

  public updateTrafficLights(phase: number): void {
    if (phase === this.lastTrafficPhase) return;
    this.lastTrafficPhase = phase;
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
      this.hospitalWallMat,
      this.hospitalSignMat,
      this.hospitalCrossMat,
      this.policeSignMat,
      this.fireBrickMat,
      this.fireSignMat,
      this.gasSignMat,
      this.gasPylonMat,
      this.supermarketSignMat,
      this.mallSignMat,
      this.cafeSignMat,
      this.dealerSignMat,
      this.parkingSignMat,
      this.atmFrontMat,
      this.speed50Mat,
      this.speed80Mat,
      ...this.gantrySignMats,
      this.barrierOrangeMat,
      this.trashBinMat,
      this.neonBlueMat,
      this.neonGreenMat,
      this.distantSkylineMat,
      this.terracottaRoofMat,
      this.poolWaterMat,
      this.hedgeMat,
      this.medianMat,
      this.tintedGlassMat,
      this.stopLineMat,
      this.lampPoolMat,
      this.plazaStoneMat,
    ];
    for (const m of allMats) m.dispose();
  }
}
