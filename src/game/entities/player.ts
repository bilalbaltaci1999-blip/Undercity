import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  ACCENT_SWATCHES,
  CharacterAppearance,
  DEFAULT_APPEARANCE,
  InputState,
  OUTFIT_PRESETS,
} from '../types';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { ROAD_SURFACE_OFFSET, WATER_LEVEL, clampToWorld } from '../world/worldConfig';
import { WorldManager } from '../world/worldManager';
import { MotoRiderTargets, solveLimb } from './riderIK';

const DEFAULT_CHARACTER_GLB_URL = '/models/Meshy_AI_Urban_Royalty_20261229_animate.glb';
const TARGET_CHARACTER_HEIGHT = 1.88;

// Reusable scratch math objects (zero per-frame GC allocation)
const _qDelta = new THREE.Quaternion();
const _qAxis = new THREE.Quaternion();
const _qModelInv = new THREE.Quaternion();
const _vAxis = new THREE.Vector3();
const _boxScratch = new THREE.Box3();
const _sizeScratch = new THREE.Vector3();
const _hipsWorld = new THREE.Vector3();
const _hipOffset = new THREE.Vector3();
const _poleScratch = new THREE.Vector3();
const _footTargetScratch = new THREE.Vector3();

// Meshy Urban Royalty GLB right-foot twist correction in parent shin (+Y) space (~55° inward)
const RIGHT_FOOT_SHIN_FIX = -0.96;
const _qRightFootShinFix = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(0, 1, 0),
  RIGHT_FOOT_SHIN_FIX
);
const LOCO_CENTER_X_OFFSET = -0.058;

interface BoneRestPose {
  bone: THREE.Object3D;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  charQ: THREE.Quaternion;
  charQInv: THREE.Quaternion;
}

/**
 * Player character controller supporting an animated GLB skeletal character
 * (Urban Royalty, Mixamo-compatible rig with embedded Walking & Running clips)
 * with the composite procedural character retained as an instant fallback
 * while the model streams in or if loading fails.
 */
export class PlayerController {
  public readonly group = new THREE.Group();
  public x = 0;
  public y = 0;
  public z = 0;
  public heading = 0; // radians, 0 faces +Z
  public speed = 0;
  public isGrounded = true;
  public isSprinting = false;
  public visible = true;

  private vx = 0;
  private vy = 0;
  private vz = 0;
  private animTime = 0;
  private idleTime = 0;
  private landSquash = 0;
  private disposed = false;

  // Fallback procedural rig
  private readonly proceduralRoot = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private phoneActive = false;
  private phoneMesh: THREE.Group | null = null;
  private glbPhoneMesh: THREE.Group | null = null;
  private phoneBlend = 0;

  // Dialogue talking & gaze state
  private dialogueActive = false;
  private dialogueTalking = false;
  private dialogueEmotion = 'neutral';
  private dialogueLipLevel = 0;
  private dialogueLookX = 0;
  private dialogueLookZ = 0;
  private dialogueClock = 0;
  private talkBlend = 0;

  // Animated GLB skeletal character state
  private glbWrapper: THREE.Group | null = null;
  private glbRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private walkWeight = 0;
  private runWeight = 0;
  private airBlend = 0;
  private jumpLeadRight = false;
  private jumpBufferTimer = 0;
  private coyoteTimer = 0;
  private prevJumpInput = false;
  private groundGap = 0;
  private glbReady = false;
  private glbModelScale = 1;
  private glbLoadPromise: Promise<boolean> | null = null;
  private shadowDisc: THREE.Mesh | null = null;
  private shadowMat: THREE.MeshBasicMaterial | null = null;
  private motoRiding = false;
  private motoFootBlend = 0;

  // Customization refs (procedural fallback + GLB tint)
  private jacketMat: THREE.MeshStandardMaterial | null = null;
  private jacketSleeveMat: THREE.MeshStandardMaterial | null = null;
  private teeMat: THREE.MeshStandardMaterial | null = null;
  private accentMat: THREE.MeshStandardMaterial | null = null;
  private pantsMat: THREE.MeshStandardMaterial | null = null;
  private shoeMat: THREE.MeshStandardMaterial | null = null;
  private sunglassesObjects: THREE.Object3D[] = [];
  private glbMaterials: THREE.MeshStandardMaterial[] = [];
  private currentAppearance: CharacterAppearance = { ...DEFAULT_APPEARANCE };

  // Tracked bones for drift-free breathing, jump & phone hold overlays
  private restPoses: BoneRestPose[] = [];
  private restPoseMap = new Map<THREE.Object3D, BoneRestPose>();
  private hipsBone: THREE.Object3D | null = null;
  private spineBone: THREE.Object3D | null = null;
  private spine1Bone: THREE.Object3D | null = null;
  private headBone: THREE.Object3D | null = null;
  private leftArmBone: THREE.Object3D | null = null;
  private leftForeArmBone: THREE.Object3D | null = null;
  private leftHandBone: THREE.Object3D | null = null;
  private rightArmBone: THREE.Object3D | null = null;
  private rightForeArmBone: THREE.Object3D | null = null;
  private rightHandBone: THREE.Object3D | null = null;
  private leftUpLegBone: THREE.Object3D | null = null;
  private leftLegBone: THREE.Object3D | null = null;
  private leftFootBone: THREE.Object3D | null = null;
  private rightUpLegBone: THREE.Object3D | null = null;
  private rightLegBone: THREE.Object3D | null = null;
  private rightFootBone: THREE.Object3D | null = null;

  constructor(contactShadowTex: THREE.Texture) {
    this.buildCharacterModel(contactShadowTex);
    this.resetAt(0, 0);
  }

  private createPhoneProp(): THREE.Group {
    const phoneGrp = new THREE.Group();
    const phoneBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.068, 0.138, 0.009),
      new THREE.MeshStandardMaterial({ color: 0x101319, roughness: 0.28, metalness: 0.78 })
    );

    // Subtle dark OLED screen with crisp minimal app-grid UI (no harsh solid neon green block)
    let screenMat: THREE.MeshBasicMaterial;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 96;
      cv.height = 192;
      const ctx = cv.getContext('2d');
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, 0, 192);
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(1, '#111827');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 96, 192);
        // Top status bar
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(10, 10, 26, 5);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(70, 10, 16, 5);
        // Subtle app tiles
        const tileColors = ['#e53945', '#38bdf8', '#22c55e', '#f59e0b', '#6366f1', '#14b8a6'];
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 3; c++) {
            ctx.fillStyle = tileColors[r * 3 + c];
            ctx.fillRect(12 + c * 26, 36 + r * 28, 18, 18);
          }
        }
        // Bottom glowing dock strip
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(10, 158, 76, 22);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(18, 164, 10, 10);
        ctx.fillStyle = '#e53945';
        ctx.fillRect(43, 164, 10, 10);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(68, 164, 10, 10);
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      screenMat = new THREE.MeshBasicMaterial({ map: tex });
    } else {
      screenMat = new THREE.MeshBasicMaterial({ color: 0x162436 });
    }

    const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.126), screenMat);
    phoneScreen.position.z = 0.0052;
    phoneGrp.add(phoneBody, phoneScreen);
    phoneGrp.visible = false;
    return phoneGrp;
  }

  private buildCharacterModel(shadowTex: THREE.Texture): void {
    // UNDERCITY signature protagonist palette (#171A20 charcoal, #252B35 graphite, #E53945 red, #F2F2EE warm white, #AEB5BE silver)
    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x171a20,
      roughness: 0.58,
      metalness: 0.16,
    });
    const jacketSleeveMat = new THREE.MeshStandardMaterial({
      color: 0x252b35,
      roughness: 0.68,
      metalness: 0.12,
    });
    const teeMat = new THREE.MeshStandardMaterial({
      color: 0xf2f2ee,
      roughness: 0.88,
      metalness: 0.0,
    });
    const crimsonAccent = new THREE.MeshStandardMaterial({
      color: 0xe53945,
      roughness: 0.45,
      metalness: 0.22,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x202736,
      roughness: 0.86,
      metalness: 0.05,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd5a180,
      roughness: 0.7,
      metalness: 0.0,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x1c1714,
      roughness: 0.88,
      metalness: 0.04,
    });
    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xaeb5be,
      roughness: 0.26,
      metalness: 0.88,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0x171a20,
      roughness: 0.52,
      metalness: 0.14,
    });
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1018,
      roughness: 0.08,
      metalness: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });

    this.jacketMat = jacketMat;
    this.jacketSleeveMat = jacketSleeveMat;
    this.teeMat = teeMat;
    this.accentMat = crimsonAccent;
    this.pantsMat = pantsMat;
    this.shoeMat = shoeMat;

    this.group.add(this.proceduralRoot);

    this.bodyPivot.position.y = 0.94; // Hip height
    this.proceduralRoot.add(this.bodyPivot);

    // 1. Pelvis / Belt & silver buckle
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.17, 0.15, 10), pantsMat);
    pelvis.scale.set(1.18, 1, 0.78);
    pelvis.position.y = 0.03;
    pelvis.castShadow = true;
    this.bodyPivot.add(pelvis);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 10), shoeMat);
    belt.scale.set(1.18, 1, 0.79);
    belt.position.y = 0.095;
    this.bodyPivot.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.03), silverMat);
    buckle.position.set(0, 0.095, 0.155);
    this.bodyPivot.add(buckle);

    // 2. Sculpted Athletic Tapered Bomber Jacket Torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.175, 0.5, 12), jacketMat);
    torso.scale.set(1.14, 1, 0.74);
    torso.position.y = 0.35;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    // Inner warm-white crewneck tee & central zipper line
    const innerTee = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.43, 0.04), teeMat);
    innerTee.position.set(0, 0.35, 0.145);
    this.bodyPivot.add(innerTee);

    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.42, 0.02), silverMat);
    zipper.position.set(0.068, 0.34, 0.16);
    this.bodyPivot.add(zipper);

    // Signature UNDERCITY red shoulder trim & collar
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.032, 6, 14), crimsonAccent);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.set(0, 0.585, 0);
    this.bodyPivot.add(collar);

    const chestBadge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.032, 0.02), crimsonAccent);
    chestBadge.position.set(-0.11, 0.45, 0.162);
    this.bodyPivot.add(chestBadge);

    // Rounded deltoid shoulder caps
    for (const sx of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.092, 8, 6), jacketMat);
      sh.position.set(sx * 0.245, 0.53, 0);
      this.bodyPivot.add(sh);
    }

    // 3. Neck, Sculpted Rounded Head, Ears, Layered Hair & Aviator Sunglasses
    this.headGroup.position.y = 0.61;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.12, 8), skinMat);
    neck.position.y = 0.02;
    this.headGroup.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.132, 12, 10), skinMat);
    head.scale.set(0.92, 1.08, 0.98);
    head.position.y = 0.175;
    head.castShadow = true;
    this.headGroup.add(head);

    // Nose & ears for believable 3/4 & side profile
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.06, 5), skinMat);
    nose.rotation.x = Math.PI * 0.5;
    nose.position.set(0, 0.165, 0.138);
    this.headGroup.add(nose);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), skinMat);
      ear.scale.set(0.55, 1.15, 0.75);
      ear.position.set(sx * 0.122, 0.17, -0.01);
      this.headGroup.add(ear);
    }

    // Layered swept modern hairstyle
    const hairMain = new THREE.Mesh(new THREE.SphereGeometry(0.136, 10, 8), hairMat);
    hairMain.scale.set(0.96, 0.72, 1.04);
    hairMain.position.set(0, 0.245, -0.022);
    const hairFringe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.12), hairMat);
    hairFringe.position.set(0, 0.282, 0.07);
    hairFringe.rotation.x = -0.22;
    hairFringe.rotation.z = 0.08;
    this.headGroup.add(hairMain, hairFringe);

    // Reflective Aviator Sunglasses with slim metallic bridge
    const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.044, 0.025), visorMat);
    lensL.position.set(-0.045, 0.19, 0.122);
    const lensR = lensL.clone();
    lensR.position.x = 0.045;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.01, 0.02), silverMat);
    bridge.position.set(0, 0.2, 0.126);
    this.headGroup.add(lensL, lensR, bridge);
    this.sunglassesObjects = [lensL, lensR, bridge];
    this.bodyPivot.add(this.headGroup);

    // Helper for sculpted tapered arm with cuff, watch & hand
    const makeArm = (pivot: THREE.Group, hasWatch: boolean) => {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.27, 8), jacketSleeveMat);
      upper.position.y = -0.135;
      upper.castShadow = true;
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.26, 8), jacketSleeveMat);
      lower.position.set(0, -0.37, 0.02);
      lower.rotation.x = -0.12;
      lower.castShadow = true;
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.04, 8), crimsonAccent);
      cuff.position.set(0, -0.49, 0.035);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 7, 6), skinMat);
      hand.scale.set(0.88, 1.12, 0.72);
      hand.position.set(0, -0.545, 0.042);
      pivot.add(upper, lower, cuff, hand);
      if (hasWatch) {
        const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.022, 8), silverMat);
        watch.position.set(0, -0.455, 0.03);
        pivot.add(watch);
      }
    };

    // 4. Articulated Left & Right Arms
    this.leftArmPivot.position.set(-0.265, 0.52, 0);
    makeArm(this.leftArmPivot, true);
    this.bodyPivot.add(this.leftArmPivot);

    this.rightArmPivot.position.set(0.265, 0.52, 0);
    makeArm(this.rightArmPivot, false);
    // Compact handheld smartphone prop (hidden until phoneActive is true)
    const phoneGrp = this.createPhoneProp();
    phoneGrp.position.set(0, -0.585, 0.085);
    phoneGrp.rotation.set(-0.35, Math.PI, 0);
    this.phoneMesh = phoneGrp;
    this.rightArmPivot.add(phoneGrp);
    this.bodyPivot.add(this.rightArmPivot);

    // Helper for sculpted tapered leg + two-tone sneaker with crisp white sole
    const makeLeg = (pivot: THREE.Group) => {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.42, 8), pantsMat);
      thigh.position.y = -0.21;
      thigh.castShadow = true;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.056, 0.4, 8), pantsMat);
      shin.position.y = -0.6;
      shin.castShadow = true;
      const sneaker = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.09, 0.26), shoeMat);
      sneaker.position.set(0, -0.835, 0.055);
      sneaker.castShadow = true;
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.035, 0.275), teeMat);
      sole.position.set(0, -0.88, 0.055);
      const heelAccent = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.032, 0.06), crimsonAccent);
      heelAccent.position.set(0, -0.84, -0.055);
      pivot.add(thigh, shin, sneaker, sole, heelAccent);
    };

    // 5. Articulated Left & Right Legs
    this.leftLegPivot.position.set(-0.105, -0.02, 0);
    makeLeg(this.leftLegPivot);
    this.bodyPivot.add(this.leftLegPivot);

    this.rightLegPivot.position.set(0.105, -0.02, 0);
    makeLeg(this.rightLegPivot);
    this.bodyPivot.add(this.rightLegPivot);

    // 6. Soft contact shadow disc grounded beneath sneakers
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.22), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.shadowDisc = shadow;
    this.shadowMat = shadowMat;
    this.group.add(shadow);
  }

  /**
   * Applies outfit preset, accent color, and sunglasses toggle live
   * across both the procedural fallback rig and loaded GLB model materials.
   */
  public applyAppearance(appearance: CharacterAppearance): void {
    this.currentAppearance = { ...appearance };
    const preset = OUTFIT_PRESETS.find((p) => p.id === appearance.outfitId) ?? OUTFIT_PRESETS[0];
    const accent = ACCENT_SWATCHES.find((a) => a.id === appearance.accentId) ?? ACCENT_SWATCHES[0];

    this.jacketMat?.color.setHex(preset.jacketHex);
    this.jacketSleeveMat?.color.setHex(preset.sleeveHex);
    this.teeMat?.color.setHex(preset.teeHex);
    this.pantsMat?.color.setHex(preset.pantsHex);
    this.shoeMat?.color.setHex(preset.shoeHex);
    this.accentMat?.color.setHex(accent.hex);

    for (let i = 0; i < this.sunglassesObjects.length; i++) {
      this.sunglassesObjects[i].visible = appearance.sunglasses;
    }
    for (let i = 0; i < this.glbMaterials.length; i++) {
      this.glbMaterials[i].color.setHex(preset.glbTintHex);
    }
  }

  /**
   * Asynchronously loads the custom rigged GLB player character and binds its
   * embedded Walking & Running clips via AnimationMixer.
   */
  public loadCharacterModel(
    maxAnisotropy = 4,
    url = DEFAULT_CHARACTER_GLB_URL
  ): Promise<boolean> {
    if (this.glbLoadPromise) return this.glbLoadPromise;

    this.glbLoadPromise = new Promise<boolean>((resolve) => {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          if (this.disposed) {
            this.disposeObjectTree(gltf.scene);
            resolve(false);
            return;
          }

          const model = gltf.scene;
          const wrapper = new THREE.Group();
          wrapper.add(model);

          // Enable shadows, anisotropy & disable frustum culling; verify real mesh geometry exists
          let meshCount = 0;
          let vertexCount = 0;
          model.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              meshCount++;
              const posAttr = mesh.geometry?.getAttribute('position');
              if (posAttr) vertexCount += posAttr.count;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              mesh.frustumCulled = false;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const mat of mats) {
                if (!mat) continue;
                const std = mat as THREE.MeshStandardMaterial;
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAnisotropy;
                }
                if (std.normalMap) {
                  std.normalMap.anisotropy = maxAnisotropy;
                }
                if (std.roughnessMap) {
                  std.roughnessMap.anisotropy = maxAnisotropy;
                }
                if (std.metalnessMap) {
                  std.metalnessMap.anisotropy = maxAnisotropy;
                }
                if (typeof std.envMapIntensity === 'number') {
                  std.envMapIntensity = 0.85;
                }
                std.side = THREE.DoubleSide;
                if (std.color && !this.glbMaterials.includes(std)) {
                  this.glbMaterials.push(std);
                }
                std.needsUpdate = true;
              }
            }
          });
          if (meshCount === 0 || vertexCount === 0) {
            console.warn('[PlayerController] GLB contained no renderable geometry, keeping procedural fallback.');
            this.disposeObjectTree(model);
            this.glbLoadPromise = null;
            resolve(false);
            return;
          }
          this.applyAppearance(this.currentAppearance);

          // Normalize height & ground bottom-center flush at y = 0 with strict finite bounds check
          wrapper.updateMatrixWorld(true);
          _boxScratch.setFromObject(model);
          _boxScratch.getSize(_sizeScratch);
          if (
            Number.isFinite(_sizeScratch.y) &&
            _sizeScratch.y > 0.4 &&
            _sizeScratch.y < 12 &&
            Number.isFinite(_boxScratch.min.y)
          ) {
            const scale = TARGET_CHARACTER_HEIGHT / _sizeScratch.y;
            this.glbModelScale = scale;
            model.scale.setScalar(scale);
            model.updateMatrixWorld(true);
            _boxScratch.setFromObject(model);
            if (Number.isFinite(_boxScratch.min.y) && Math.abs(_boxScratch.min.y) < 5) {
              model.position.y -= _boxScratch.min.y;
            }
          } else {
            this.glbModelScale = 1;
            model.scale.setScalar(1);
            model.position.set(0, 0, 0);
          }

          // Locate Mixamo-compatible bones (GLTFLoader strips ':' so 'mixamorig:Hips' becomes 'mixamorigHips')
          const normalizeBoneName = (raw: string): string =>
            raw.replace(/^mixamorig:?/i, '').replace(/^armature:?/i, '').toLowerCase();

          const findBone = (name: string): THREE.Object3D | null => {
            const target = name.toLowerCase();
            let found: THREE.Object3D | null = null;
            model.traverse((obj) => {
              if (found) return;
              if (normalizeBoneName(obj.name) === target) {
                found = obj;
              }
            });
            return found;
          };

          this.hipsBone = findBone('Hips');
          this.spineBone = findBone('Spine');
          this.spine1Bone = findBone('Spine1');
          this.headBone = findBone('Head');
          this.leftArmBone = findBone('LeftArm');
          this.leftForeArmBone = findBone('LeftForeArm');
          this.leftHandBone = findBone('LeftHand');
          this.rightArmBone = findBone('RightArm');
          this.rightForeArmBone = findBone('RightForeArm');
          this.leftUpLegBone = findBone('LeftUpLeg');
          this.leftLegBone = findBone('LeftLeg');
          this.leftFootBone = findBone('LeftFoot');
          this.rightUpLegBone = findBone('RightUpLeg');
          this.rightLegBone = findBone('RightLeg');
          this.rightFootBone = findBone('RightFoot');
          this.rightHandBone = findBone('RightHand');

          const trackedBones = [
            this.hipsBone,
            this.spineBone,
            this.spine1Bone,
            this.headBone,
            this.leftArmBone,
            this.leftForeArmBone,
            this.leftHandBone,
            this.rightArmBone,
            this.rightForeArmBone,
            this.rightHandBone,
            this.leftUpLegBone,
            this.leftLegBone,
            this.leftFootBone,
            this.rightUpLegBone,
            this.rightLegBone,
            this.rightFootBone,
          ];
          model.updateMatrixWorld(true);
          model.getWorldQuaternion(_qModelInv).invert();
          this.restPoses = [];
          this.restPoseMap.clear();
          for (const bone of trackedBones) {
            if (!bone) continue;
            const rawPos = bone.position.clone();
            const rawQuat = bone.quaternion.clone();
            // Compute RightFoot's character-space frame after straightening so jump ankle bend goes straight forward/back
            if (bone === this.rightFootBone) {
              bone.quaternion.premultiply(_qRightFootShinFix);
              model.updateMatrixWorld(true);
            }
            const charQ = new THREE.Quaternion();
            bone.getWorldQuaternion(charQ).premultiply(_qModelInv);
            bone.quaternion.copy(rawQuat);
            const entry: BoneRestPose = {
              bone,
              pos: rawPos,
              quat: rawQuat,
              charQ,
              charQInv: charQ.clone().invert(),
            };
            this.restPoses.push(entry);
            this.restPoseMap.set(bone, entry);
          }

          // Attach handheld phone prop inside RightHand curled palm (solved against GLB bone hierarchy
          // so the bottom clears the wrist and the OLED screen faces straight toward the character's eyes).
          if (this.rightHandBone) {
            const glbPhone = this.createPhoneProp();
            glbPhone.position.set(0.024, 0.111, 0.03);
            glbPhone.rotation.set(0.027, 1.336, -0.783, 'XYZ');
            glbPhone.visible = false;
            this.rightHandBone.add(glbPhone);
            this.glbPhoneMesh = glbPhone;
          }

          // Bind embedded animations (Walking & Running)
          if (gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(model);
            const walkClip =
              THREE.AnimationClip.findByName(gltf.animations, 'Walking') ||
              gltf.animations.find((c) => /walk/i.test(c.name)) ||
              null;
            const runClip =
              THREE.AnimationClip.findByName(gltf.animations, 'Running') ||
              gltf.animations.find((c) => /run|sprint/i.test(c.name)) ||
              null;

            if (walkClip) {
              const action = mixer.clipAction(walkClip);
              action.loop = THREE.LoopRepeat;
              action.enabled = true;
              action.setEffectiveWeight(0);
              action.play();
              this.walkAction = action;
            }
            if (runClip) {
              const action = mixer.clipAction(runClip);
              action.loop = THREE.LoopRepeat;
              action.enabled = true;
              action.setEffectiveWeight(0);
              action.play();
              this.runAction = action;
            }
            this.mixer = mixer;
          }

          this.glbRoot = model;
          this.glbWrapper = wrapper;
          this.group.add(wrapper);
          // Only swap away from the fallback once the validated GLB is mounted
          this.proceduralRoot.visible = false;
          this.glbReady = true;
          resolve(true);
        },
        undefined,
        (err) => {
          console.warn('[PlayerController] Could not load GLB character, keeping procedural fallback:', err);
          this.glbLoadPromise = null; // allow retry on transient mobile network errors
          resolve(false);
        }
      );
    });

    return this.glbLoadPromise;
  }

  public resetAt(x: number, z: number): void {
    this.x = x;
    this.z = z;
    const g = Math.max(WATER_LEVEL + 0.3, groundHeightAt(x, z)) + 0.22;
    this.y = g;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.isGrounded = true;
    this.coyoteTimer = 0.14;
    this.jumpBufferTimer = 0;
    this.groundGap = 0;
    if (this.shadowDisc && this.shadowMat) {
      this.shadowDisc.position.y = 0.04;
      this.shadowDisc.scale.set(1, 1, 1);
      this.shadowMat.opacity = 0.58;
    }
    this.syncTransform();
  }

  /** Buffers a jump request so even rapid taps between frames always fire (standing, walking, or running). */
  public queueJump(): void {
    this.jumpBufferTimer = 0.18;
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    this.group.visible = v;
  }

  public setMotoRiding(active: boolean): void {
    if (this.motoRiding === active) return;
    this.motoRiding = active;
    this.motoFootBlend = 0;
    if (this.shadowDisc) {
      this.shadowDisc.visible = !active;
    }
    if (active) {
      if (this.glbPhoneMesh) this.glbPhoneMesh.visible = false;
      if (this.phoneMesh) this.phoneMesh.visible = false;
      this.walkWeight = 0;
      this.runWeight = 0;
      this.airBlend = 0;
      this.landSquash = 0;
    } else {
      // Restore upright character transform & clean rest pose immediately upon dismounting
      this.group.quaternion.identity();
      this.group.rotation.set(0, this.heading, 0);
      if (this.glbWrapper) {
        this.glbWrapper.scale.set(1, 1, 1);
        this.glbWrapper.rotation.set(0, 0, 0);
      }
      if (this.glbRoot) {
        this.glbRoot.position.x = 0;
      }
      for (let i = 0; i < this.restPoses.length; i++) {
        const rp = this.restPoses[i];
        rp.bone.position.copy(rp.pos);
        rp.bone.quaternion.copy(rp.quat);
      }
      this.bodyPivot.position.y = 0.94;
      this.bodyPivot.rotation.set(0, 0, 0);
      this.headGroup.rotation.set(0, 0, 0);
      this.leftArmPivot.rotation.set(0, 0, 0);
      this.rightArmPivot.rotation.set(0, 0, 0);
      this.leftLegPivot.rotation.set(0, 0, 0);
      this.rightLegPivot.rotation.set(0, 0, 0);
      this.syncTransform();
    }
  }

  /**
   * Poses the exact same player character (GLB Urban Royalty or matching procedural fallback)
   * directly on the motorcycle anchors with analytic two-bone limb IK and dynamic crouch/look.
   */
  public updateMotoRide(
    dt: number,
    targets: MotoRiderTargets,
    speedKmh: number,
    leanAngle: number,
    steerAngle: number
  ): void {
    if (!this.visible || !this.motoRiding) return;

    this.idleTime += dt * 1.8;
    const speedNorm = THREE.MathUtils.clamp(speedKmh / 140, 0, 1);
    const footUpTarget = speedKmh > 4 ? 1 : 0;
    this.motoFootBlend = THREE.MathUtils.damp(this.motoFootBlend, footUpTarget, 7, dt);

    // Track logical coordinates with seat anchor
    this.x = targets.hips.x;
    this.y = targets.hips.y;
    this.z = targets.hips.z;

    if (this.glbReady && this.glbWrapper && this.glbRoot && this.hipsBone) {
      // Align wrapper upright in bike space (+Z forward, +X rider's left)
      this.glbWrapper.scale.set(1, 1, 1);
      this.glbWrapper.rotation.set(0, 0, 0);
      this.glbRoot.position.x = 0;

      if (this.glbPhoneMesh) this.glbPhoneMesh.visible = false;

      // Clean rest pose before applying sportbike crouch & IK so zero drift accumulates
      for (let i = 0; i < this.restPoses.length; i++) {
        const rp = this.restPoses[i];
        rp.bone.position.copy(rp.pos);
        rp.bone.quaternion.copy(rp.quat);
      }

      this.group.position.copy(targets.hips);
      this.group.quaternion.copy(targets.quat);
      this.group.updateMatrixWorld(true);

      // Lock hips bone flush onto the motorcycle seat anchor regardless of GLB scale/offset
      this.hipsBone.getWorldPosition(_hipsWorld);
      _hipOffset.copy(targets.hips).sub(_hipsWorld);
      this.group.position.add(_hipOffset);

      // Forward sportbike crouch increasing smoothly at high speed + turn look-ahead
      const crouch = 0.34 + speedNorm * 0.24 + Math.sin(this.idleTime) * 0.012;
      this.rotateBoneChar(this.spineBone, 1, 0, 0, crouch * 0.56);
      this.rotateBoneChar(this.spine1Bone, 1, 0, 0, crouch * 0.44);
      this.rotateBoneChar(this.headBone, 1, 0, 0, -crouch * 0.72);
      this.rotateBoneChar(this.headBone, 0, 1, 0, THREE.MathUtils.clamp(steerAngle * 0.42 - leanAngle * 0.35, -0.45, 0.45));
      this.group.updateMatrixWorld(true);

      // Straighten baked right ankle angle before foot IK
      if (this.rightFootBone) {
        this.rightFootBone.quaternion.premultiply(_qRightFootShinFix);
      }

      // Arms reaching onto clip-on handlebars with elbows bowed slightly out & back
      if (this.leftArmBone && this.leftForeArmBone && this.leftHandBone) {
        _poleScratch.set(0.7, -0.4, -0.6).applyQuaternion(targets.quat);
        solveLimb(this.leftArmBone, this.leftForeArmBone, this.leftHandBone, targets.leftHand, _poleScratch, 1);
      }
      if (this.rightArmBone && this.rightForeArmBone && this.rightHandBone) {
        _poleScratch.set(-0.7, -0.4, -0.6).applyQuaternion(targets.quat);
        solveLimb(this.rightArmBone, this.rightForeArmBone, this.rightHandBone, targets.rightHand, _poleScratch, 1);
      }

      // Legs on pegs; left foot smoothly rests on road when stopped (< 4 km/h)
      if (this.leftUpLegBone && this.leftLegBone && this.leftFootBone) {
        _footTargetScratch.lerpVectors(targets.leftGround, targets.leftFoot, this.motoFootBlend);
        _poleScratch.set(0.55, 0.25, 0.85).applyQuaternion(targets.quat);
        solveLimb(this.leftUpLegBone, this.leftLegBone, this.leftFootBone, _footTargetScratch, _poleScratch, 1);
      }
      if (this.rightUpLegBone && this.rightLegBone && this.rightFootBone) {
        _poleScratch.set(-0.55, 0.25, 0.85).applyQuaternion(targets.quat);
        solveLimb(this.rightUpLegBone, this.rightLegBone, this.rightFootBone, targets.rightFoot, _poleScratch, 1);
      }
    } else {
      // Same procedural protagonist character (NOT a helmeted swap) seated cleanly on the bike
      this.group.position.copy(targets.hips);
      this.group.quaternion.copy(targets.quat);
      // Offset hips down slightly because bodyPivot.position.y = 0.94
      this.bodyPivot.position.y = 0.04;
      const crouch = 0.44 + speedNorm * 0.22;
      this.bodyPivot.rotation.set(crouch, 0, 0);
      this.headGroup.rotation.set(-crouch * 0.85, THREE.MathUtils.clamp(steerAngle * 0.35, -0.35, 0.35), 0);
      if (this.phoneMesh) this.phoneMesh.visible = false;

      // Reach arms forward onto grips
      this.leftArmPivot.rotation.set(-1.35 + crouch * 0.35, -0.18, -0.12);
      this.rightArmPivot.rotation.set(-1.35 + crouch * 0.35, 0.18, 0.12);

      // Bend legs onto footpegs (left leg opens slightly down when stopped)
      const stopDrop = (1 - this.motoFootBlend) * 0.45;
      this.leftLegPivot.rotation.set(-1.02 + stopDrop, 0, -0.18);
      this.rightLegPivot.rotation.set(-1.02, 0, 0.18);
    }
  }

  public setPhoneActive(active: boolean): void {
    this.phoneActive = active;
    if (!active && this.glbPhoneMesh) {
      this.glbPhoneMesh.visible = false;
    }
    if (!active && this.phoneMesh) {
      this.phoneMesh.visible = false;
    }
  }

  /** Updates idle breathing/animations gently when gameplay controls are paused (e.g. menu or modal). */
  public updateIdle(dt: number): void {
    if (!this.visible || this.motoRiding) return;
    if (this.glbReady) {
      this.speed = THREE.MathUtils.damp(this.speed, 0, 10, dt);
      this.updateGlbAnimation(dt);
    }
  }

  public update(
    dt: number,
    input: InputState,
    cameraYaw: number,
    world: WorldManager,
    dynamicCheck?: (x: number, z: number, radius: number) => { hit: boolean; pushX: number; pushZ: number }
  ): { moved: boolean; sprinting: boolean } {
    if (!this.visible) return { moved: false, sprinting: false };

    // Invalid state safety recovery (prevents physics NaN propagation)
    if (!Number.isFinite(this.x) || !Number.isFinite(this.z) || !Number.isFinite(this.y)) {
      this.resetAt(0, 12);
    }
    if (!Number.isFinite(this.vx) || !Number.isFinite(this.vz) || !Number.isFinite(this.vy)) {
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
    }

    // Combine keyboard & mobile joystick relative to camera yaw
    const moveFwd = this.dialogueActive ? 0 : input.forward - input.backward + input.joyY;
    const moveSide = this.dialogueActive ? 0 : input.right - input.left + input.joyX;
    const mag = Math.min(1, Math.hypot(moveFwd, moveSide));

    this.isSprinting = !this.dialogueActive && (input.sprint || mag > 0.92);
    const targetMaxSpeed = this.isSprinting ? 10.6 : 5.4;

    let targetVx = 0;
    let targetVz = 0;

    if (this.dialogueActive) {
      // Smoothly turn to face the conversation partner while staying planted
      const targetHeading = Math.atan2(this.dialogueLookX - this.x, this.dialogueLookZ - this.z);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 8);
      this.vx = THREE.MathUtils.damp(this.vx, 0, 18, dt);
      this.vz = THREE.MathUtils.damp(this.vz, 0, 18, dt);
    } else if (mag > 0.08) {
      // Forward vector from camera yaw (camera looks toward -sin(yaw), -cos(yaw))
      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      const dirX = -sinY * moveFwd + cosY * moveSide;
      const dirZ = -cosY * moveFwd - sinY * moveSide;
      const dLen = Math.hypot(dirX, dirZ) || 1;
      const nx = dirX / dLen;
      const nz = dirZ / dLen;
      targetVx = nx * targetMaxSpeed * mag;
      targetVz = nz * targetMaxSpeed * mag;

      const targetHeading = Math.atan2(nx, nz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 12);
    }

    const accelRate = this.isGrounded ? 14 : 4.5;
    this.vx = THREE.MathUtils.damp(this.vx, targetVx, accelRate, dt);
    this.vz = THREE.MathUtils.damp(this.vz, targetVz, accelRate, dt);

    // Jump buffering & coyote time (suspended during dialogue so character never hops mid-sentence)
    const jumpPressed = !this.dialogueActive && input.jump;
    if (jumpPressed && !this.prevJumpInput) {
      this.jumpBufferTimer = 0.18;
    } else if (jumpPressed && this.isGrounded) {
      this.jumpBufferTimer = Math.max(this.jumpBufferTimer, 0.06);
    }
    this.prevJumpInput = jumpPressed;
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.coyoteTimer = this.isGrounded ? 0.14 : Math.max(0, this.coyoteTimer - dt);

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.vy = 8.8;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.jumpLeadRight = !this.jumpLeadRight;
    }

    // Gravity (clamped terminal velocity to prevent tunneling on lag spikes)
    this.vy = Math.max(-38, this.vy - 21.5 * dt);

    // Substepped horizontal movement + building/vehicle/NPC collision + corner relaxation
    const playerRadius = 0.55;
    const dxTotal = this.vx * dt;
    const dzTotal = this.vz * dt;
    const stepDist = Math.hypot(dxTotal, dzTotal);
    const substeps = Math.max(1, Math.min(4, Math.ceil(stepDist / 0.36)));
    let nextX = this.x;
    let nextZ = this.z;

    for (let s = 0; s < substeps; s++) {
      nextX = clampToWorld(nextX + dxTotal / substeps);
      nextZ = clampToWorld(nextZ + dzTotal / substeps);

      const col = world.resolveCollisions(nextX, nextZ, playerRadius, this.y);
      nextX = col.x;
      nextZ = col.z;

      if (dynamicCheck) {
        const dyn = dynamicCheck(nextX, nextZ, playerRadius);
        if (dyn.hit) {
          nextX = clampToWorld(nextX + dyn.pushX);
          nextZ = clampToWorld(nextZ + dyn.pushZ);
          // Re-resolve buildings so dynamic push never shoves player into a wall
          const colAfter = world.resolveCollisions(nextX, nextZ, playerRadius, this.y);
          nextX = colAfter.x;
          nextZ = colAfter.z;
        }
      }
    }

    // Second relaxation pass eliminates snagging in sharp inside corners
    const finalCol = world.resolveCollisions(nextX, nextZ, playerRadius, this.y);
    this.x = clampToWorld(finalCol.x);
    this.z = clampToWorld(finalCol.z);

    // Ground height contact matched to exact rendered road asphalt top (+ROAD_SURFACE_OFFSET)
    const onRoad = world.roads.isPointOnRoad(this.x, this.z, 2.2);
    const rawGround = onRoad
      ? roadDeckYAt(this.x, this.z) + ROAD_SURFACE_OFFSET
      : Math.max(WATER_LEVEL + 0.15, groundHeightAt(this.x, this.z));
    const baseGround = Number.isFinite(rawGround) ? rawGround : WATER_LEVEL + 0.3;

    const wasGrounded = this.isGrounded;
    this.y += this.vy * dt;
    if (this.y <= baseGround) {
      if (!wasGrounded && this.vy < -3.0) {
        this.landSquash = Math.min(1, Math.abs(this.vy) / 11.5);
      }
      this.y = baseGround;
      this.vy = 0;
      this.isGrounded = true;
    } else if (this.y - baseGround > 0.28) {
      this.isGrounded = false;
    }
    this.groundGap = Math.max(0, this.y - baseGround);

    // Keep contact shadow anchored on the ground below the player and softened by height
    if (this.shadowDisc && this.shadowMat) {
      this.shadowDisc.position.y = 0.04 - this.groundGap;
      const gapT = THREE.MathUtils.clamp(this.groundGap / 3.2, 0, 1);
      const s = 1 - gapT * 0.42;
      this.shadowDisc.scale.set(s, s, 1);
      this.shadowMat.opacity = 0.58 * (1 - gapT * 0.65);
    }

    this.speed = Math.hypot(this.vx, this.vz);
    if (this.glbReady) {
      this.updateGlbAnimation(dt);
    } else {
      this.updateProceduralAnimation(dt);
    }
    this.syncTransform();

    return { moved: this.isGrounded && this.speed > 0.7, sprinting: this.isSprinting };
  }

  /**
   * Rotates a bone around a character-space axis (+X = left/pitch, +Y = up/yaw, +Z = forward/roll)
   * using the bone's precomputed rest orientation so Mixamo/Blender local bone twists never matter.
   */
  private rotateBoneChar(
    bone: THREE.Object3D | null,
    ax: number,
    ay: number,
    az: number,
    angle: number
  ): void {
    if (!bone || Math.abs(angle) < 0.0005) return;
    const rp = this.restPoseMap.get(bone);
    if (!rp) return;
    _vAxis.set(ax, ay, az);
    _qAxis.setFromAxisAngle(_vAxis, angle);
    // deltaLocal = charQInv * qAxis * charQ
    _qDelta.copy(rp.charQInv).multiply(_qAxis).multiply(rp.charQ);
    bone.quaternion.multiply(_qDelta);
  }

  private updateGlbAnimation(dt: number): void {
    this.idleTime += dt * 1.9;
    this.landSquash = THREE.MathUtils.damp(this.landSquash, 0, 8.5, dt);
    this.phoneBlend = THREE.MathUtils.damp(this.phoneBlend, this.phoneActive ? 1 : 0, 11, dt);
    this.airBlend = THREE.MathUtils.damp(this.airBlend, this.isGrounded ? 0 : 1, 18, dt);

    // Determine desired blend weights between relaxed idle, Walking, and Running
    let targetWalk = 0;
    let targetRun = 0;
    if (this.isGrounded && this.speed > 0.35) {
      const wantsRun = (this.isSprinting && this.speed >= 3.2) || this.speed >= 6.8;
      if (wantsRun) {
        targetRun = 1.0;
      } else {
        targetWalk = 1.0;
      }
    }

    const blendRate = this.isGrounded ? 10 : 18;
    this.walkWeight = THREE.MathUtils.damp(this.walkWeight, targetWalk, blendRate, dt);
    this.runWeight = THREE.MathUtils.damp(this.runWeight, targetRun, blendRate, dt);

    // Reset tracked bones to clean rest transforms before mixer evaluation so additive offsets never drift
    for (let i = 0; i < this.restPoses.length; i++) {
      const rp = this.restPoses[i];
      rp.bone.position.copy(rp.pos);
      rp.bone.quaternion.copy(rp.quat);
    }

    if (this.walkAction) {
      this.walkAction.setEffectiveWeight(this.walkWeight);
      this.walkAction.timeScale = THREE.MathUtils.clamp(this.speed / 4.2, 0.7, 1.35);
    }
    if (this.runAction) {
      this.runAction.setEffectiveWeight(this.runWeight);
      this.runAction.timeScale = THREE.MathUtils.clamp(this.speed / 8.8, 0.85, 1.3);
    }
    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Straighten the baked crooked right foot around the parent shin (+Y) axis
    // (works uniformly for Idle, Walking, Running—even mid-kick—and Jumping without twisting the ankle sideways)
    if (this.rightFootBone) {
      this.rightFootBone.quaternion.premultiply(_qRightFootShinFix);
    }

    // Smoothly center the character horizontally during Walking/Running clips where Hips sit slightly +X
    const locoWeight = Math.min(1, this.walkWeight + this.runWeight);
    if (this.glbRoot) {
      this.glbRoot.position.x = LOCO_CENTER_X_OFFSET * locoWeight * this.glbModelScale;
    }

    // Subtle procedural breathing layered on top when idle on ground
    const idleWeight = Math.max(0, (1 - Math.min(1, this.walkWeight + this.runWeight)) * (1 - this.airBlend));
    if (idleWeight > 0.02) {
      const breath = Math.sin(this.idleTime);
      if (this.hipsBone) {
        this.hipsBone.position.y += breath * 0.008 * idleWeight;
      }
      this.rotateBoneChar(this.spineBone, 1, 0, 0, breath * 0.024 * idleWeight);
      this.rotateBoneChar(this.headBone, 1, 0, 0, -breath * 0.014 * idleWeight);
      this.rotateBoneChar(this.headBone, 0, 1, 0, Math.sin(this.idleTime * 0.45) * 0.03 * idleWeight);
    }

    // Multi-phase parkour jump animation (takeoff stretch -> apex tuck -> descent reach)
    if (this.airBlend > 0.01) {
      const ab = this.airBlend;
      const runFactor = THREE.MathUtils.clamp(this.speed / 7.5, 0, 1);
      // Normalized vertical progress: +1 takeoff, 0 apex, -1 falling
      const vyNorm = THREE.MathUtils.clamp(this.vy / 7.8, -1, 1);
      const upPhase = Math.max(0, vyNorm);       // launch
      const downPhase = Math.max(0, -vyNorm);    // descending
      const apexPhase = Math.max(0, 1 - Math.abs(vyNorm) * 1.15); // tucked at peak

      // Lead/trail asymmetry for running jumps; symmetric athletic hop for standing jumps
      const leadSide = this.jumpLeadRight ? 1 : -1;

      // Leg pitches (around +X: thigh neg = forward/up, knee pos = bend back, foot pos = point toes)
      const baseLeadThigh = -0.78 * upPhase - 0.96 * apexPhase - 0.36 * downPhase;
      const baseTrailThigh = THREE.MathUtils.lerp(
        -0.62 * upPhase - 0.84 * apexPhase - 0.24 * downPhase,
        0.38 * upPhase - 0.56 * apexPhase - 0.14 * downPhase,
        runFactor
      );
      const baseLeadKnee = 1.02 * upPhase + 1.32 * apexPhase + 0.42 * downPhase;
      const baseTrailKnee = THREE.MathUtils.lerp(
        0.88 * upPhase + 1.2 * apexPhase + 0.36 * downPhase,
        0.54 * upPhase + 1.02 * apexPhase + 0.26 * downPhase,
        runFactor
      );
      const leadFoot = 0.42 * upPhase + 0.22 * apexPhase - 0.2 * downPhase;
      const trailFoot = 0.5 * upPhase + 0.26 * apexPhase - 0.16 * downPhase;

      const lThigh = leadSide < 0 ? baseLeadThigh : baseTrailThigh;
      const rThigh = leadSide > 0 ? baseLeadThigh : baseTrailThigh;
      const lKnee = leadSide < 0 ? baseLeadKnee : baseTrailKnee;
      const rKnee = leadSide > 0 ? baseLeadKnee : baseTrailKnee;
      const lFoot = leadSide < 0 ? leadFoot : trailFoot;
      const rFoot = leadSide > 0 ? leadFoot : trailFoot;

      // Arms lift up on takeoff, stay out for balance at apex, flare wide while descending
      const armOut = (0.34 * upPhase + 0.5 * apexPhase + 0.62 * downPhase) * ab;
      const armPitchBase = -1.25 * upPhase - 0.62 * apexPhase - 0.92 * downPhase;
      const lArmPitch = armPitchBase + (leadSide < 0 ? 0.32 : -0.28) * runFactor;
      const rArmPitch = armPitchBase + (leadSide > 0 ? 0.32 : -0.28) * runFactor;
      const elbowBend = (-0.78 * upPhase - 0.96 * apexPhase - 0.55 * downPhase) * ab;

      // Torso & head dynamic balance
      const spinePitch = (0.16 * upPhase + 0.24 * apexPhase + 0.12 * downPhase) * ab;
      const spine1Pitch = (0.08 * upPhase + 0.14 * apexPhase + 0.06 * downPhase) * ab;
      const headPitch = (-0.16 * upPhase - 0.08 * apexPhase + 0.14 * downPhase) * ab;

      if (this.hipsBone) {
        this.hipsBone.position.y += (0.03 * upPhase + 0.07 * apexPhase - 0.02 * downPhase) * ab;
      }
      this.rotateBoneChar(this.spineBone, 1, 0, 0, spinePitch);
      this.rotateBoneChar(this.spine1Bone, 1, 0, 0, spine1Pitch);
      this.rotateBoneChar(this.headBone, 1, 0, 0, headPitch);

      this.rotateBoneChar(this.leftUpLegBone, 1, 0, 0, lThigh * ab);
      this.rotateBoneChar(this.leftLegBone, 1, 0, 0, lKnee * ab);
      this.rotateBoneChar(this.leftFootBone, 1, 0, 0, lFoot * ab);

      this.rotateBoneChar(this.rightUpLegBone, 1, 0, 0, rThigh * ab);
      this.rotateBoneChar(this.rightLegBone, 1, 0, 0, rKnee * ab);
      this.rotateBoneChar(this.rightFootBone, 1, 0, 0, rFoot * ab);

      // Left arm lifts outward (+Z), right arm lifts outward (-Z)
      this.rotateBoneChar(this.leftArmBone, 1, 0, 0, lArmPitch * ab);
      this.rotateBoneChar(this.leftArmBone, 0, 0, 1, armOut);
      this.rotateBoneChar(this.leftForeArmBone, 1, 0, 0, elbowBend);

      // Keep right arm readable if phone is open, otherwise full jump arm swing
      const rightJumpMul = ab * (1 - this.phoneBlend * 0.65);
      this.rotateBoneChar(this.rightArmBone, 1, 0, 0, rArmPitch * rightJumpMul);
      this.rotateBoneChar(this.rightArmBone, 0, 0, 1, -armOut * (1 - this.phoneBlend * 0.65));
      this.rotateBoneChar(this.rightForeArmBone, 1, 0, 0, elbowBend * (1 - this.phoneBlend * 0.65));
    }

    // Athletic landing crouch recovery (knees absorb impact, hips drop, torso leans forward)
    if (this.landSquash > 0.01 && this.isGrounded) {
      const sq = this.landSquash;
      if (this.hipsBone) {
        this.hipsBone.position.y -= 0.22 * sq;
      }
      this.rotateBoneChar(this.spineBone, 1, 0, 0, 0.26 * sq);
      this.rotateBoneChar(this.headBone, 1, 0, 0, -0.14 * sq);
      this.rotateBoneChar(this.leftUpLegBone, 1, 0, 0, -0.5 * sq);
      this.rotateBoneChar(this.leftLegBone, 1, 0, 0, 0.9 * sq);
      this.rotateBoneChar(this.leftFootBone, 1, 0, 0, -0.4 * sq);
      this.rotateBoneChar(this.rightUpLegBone, 1, 0, 0, -0.5 * sq);
      this.rotateBoneChar(this.rightLegBone, 1, 0, 0, 0.9 * sq);
      this.rotateBoneChar(this.rightFootBone, 1, 0, 0, -0.4 * sq);
      this.rotateBoneChar(this.leftArmBone, 1, 0, 0, -0.42 * sq);
      this.rotateBoneChar(this.leftArmBone, 0, 0, 1, 0.28 * sq);
      this.rotateBoneChar(this.rightArmBone, 1, 0, 0, -0.42 * sq * (1 - this.phoneBlend * 0.7));
      this.rotateBoneChar(this.rightArmBone, 0, 0, 1, -0.28 * sq * (1 - this.phoneBlend * 0.7));
    }

    // Natural right-hand phone raise, palm supination & head gaze (solved against GLB bone frames)
    if (this.glbPhoneMesh) {
      this.glbPhoneMesh.visible = this.phoneBlend > 0.12;
      if (this.glbPhoneMesh.visible) {
        const s = Math.min(1, (this.phoneBlend - 0.12) / 0.35);
        this.glbPhoneMesh.scale.setScalar(0.65 + 0.35 * s);
      }
    }
    if (this.phoneBlend > 0.01) {
      const pb = this.phoneBlend;
      this.rotateBoneChar(this.rightArmBone, 1, 0, 0, -0.58 * pb);
      this.rotateBoneChar(this.rightArmBone, 0, 0, 1, 0.14 * pb);
      this.rotateBoneChar(this.rightForeArmBone, 1, 0, 0, -1.05 * pb);
      this.rotateBoneChar(this.rightForeArmBone, 0, 1, 0, -0.22 * pb);
      this.rotateBoneChar(this.rightHandBone, 0, 0, 1, 0.35 * pb);
      this.rotateBoneChar(this.rightHandBone, 1, 0, 0, -0.18 * pb);
      this.rotateBoneChar(this.headBone, 1, 0, 0, 0.28 * pb);
      this.rotateBoneChar(this.headBone, 0, 1, 0, -0.12 * pb);
    }

    // Natural head nod & expressive arm gestures while speaking in dialogue
    this.dialogueClock += dt;
    this.talkBlend = THREE.MathUtils.damp(this.talkBlend, this.dialogueTalking ? 1 : 0, 10, dt);
    if (this.talkBlend > 0.01 && this.phoneBlend < 0.2) {
      const tb = this.talkBlend;
      const lvl = Math.max(0.15, this.dialogueLipLevel);
      const emoAmp = this.dialogueEmotion === 'angry' || this.dialogueEmotion === 'excited' ? 1.45 : this.dialogueEmotion === 'sad' ? 0.55 : 1.0;
      const nod = Math.sin(this.dialogueClock * 6.5) * 0.075 * lvl * emoAmp * tb;
      const turn = Math.sin(this.dialogueClock * 3.1) * 0.06 * tb;
      const gestR = (-0.42 - Math.sin(this.dialogueClock * 4.8) * 0.22 * lvl * emoAmp) * tb;
      const gestL = (-0.25 - Math.cos(this.dialogueClock * 3.9) * 0.16 * lvl * emoAmp) * tb;
      this.rotateBoneChar(this.headBone, 1, 0, 0, nod);
      this.rotateBoneChar(this.headBone, 0, 1, 0, turn);
      this.rotateBoneChar(this.spine1Bone, 1, 0, 0, 0.04 * lvl * tb);
      this.rotateBoneChar(this.rightArmBone, 1, 0, 0, gestR);
      this.rotateBoneChar(this.rightForeArmBone, 1, 0, 0, -0.45 * tb);
      this.rotateBoneChar(this.leftArmBone, 1, 0, 0, gestL);
      this.rotateBoneChar(this.leftForeArmBone, 1, 0, 0, -0.32 * tb);
    }

    // Subtle squash-and-stretch & forward momentum tilt on the outer wrapper
    if (this.glbWrapper) {
      const takeoffStretch = !this.isGrounded ? Math.max(0, THREE.MathUtils.clamp(this.vy / 8.5, 0, 1)) * 0.045 : 0;
      const squashY = 1 - this.landSquash * 0.06 + takeoffStretch;
      const stretchXZ = 1 + this.landSquash * 0.04 - takeoffStretch * 0.5;
      this.glbWrapper.scale.set(stretchXZ, squashY, stretchXZ);
      const targetPitch = !this.isGrounded ? 0.06 : Math.min(1, this.speed / 10) * 0.05;
      this.glbWrapper.rotation.x = THREE.MathUtils.damp(this.glbWrapper.rotation.x, targetPitch, 9, dt);
    }
  }

  private updateProceduralAnimation(dt: number): void {
    this.landSquash = THREE.MathUtils.damp(this.landSquash, 0, 9, dt);
    const speedNorm = Math.min(1, this.speed / 10);

    if (!this.isGrounded) {
      const vyNorm = THREE.MathUtils.clamp(this.vy / 8, -1, 1);
      const tuck = 1 - Math.abs(vyNorm) * 0.45;
      this.leftLegPivot.rotation.x = THREE.MathUtils.damp(this.leftLegPivot.rotation.x, -0.65 * tuck - 0.15, 11, dt);
      this.rightLegPivot.rotation.x = THREE.MathUtils.damp(this.rightLegPivot.rotation.x, 0.42 * tuck + 0.12, 11, dt);
      this.leftArmPivot.rotation.x = THREE.MathUtils.damp(this.leftArmPivot.rotation.x, -1.15 - 0.2 * vyNorm, 11, dt);
      this.rightArmPivot.rotation.x = THREE.MathUtils.damp(this.rightArmPivot.rotation.x, -0.95 - 0.2 * vyNorm, 11, dt);
      this.bodyPivot.rotation.x = THREE.MathUtils.damp(this.bodyPivot.rotation.x, 0.18, 9, dt);
      return;
    }

    if (this.speed > 0.35) {
      const freq = this.isSprinting ? 13.5 : 8.5;
      this.animTime += dt * freq;
      const swing = Math.sin(this.animTime) * (this.isSprinting ? 0.92 : 0.56) * Math.min(1, this.speed / 3.5);
      const bob = Math.abs(Math.cos(this.animTime)) * (this.isSprinting ? 0.1 : 0.05);

      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.85;
      this.rightArmPivot.rotation.x = swing * 0.85;
      this.bodyPivot.position.y = 0.94 + bob - this.landSquash * 0.14;
      this.bodyPivot.rotation.x = THREE.MathUtils.damp(this.bodyPivot.rotation.x, speedNorm * 0.22, 10, dt);
    } else {
      // Idle breathing
      this.animTime += dt * 1.8;
      this.leftLegPivot.rotation.x = THREE.MathUtils.damp(this.leftLegPivot.rotation.x, 0, 12, dt);
      this.rightLegPivot.rotation.x = THREE.MathUtils.damp(this.rightLegPivot.rotation.x, 0, 12, dt);
      this.leftArmPivot.rotation.x = THREE.MathUtils.damp(this.leftArmPivot.rotation.x, 0.04 * Math.sin(this.animTime), 10, dt);
      this.rightArmPivot.rotation.x = THREE.MathUtils.damp(this.rightArmPivot.rotation.x, -0.04 * Math.sin(this.animTime), 10, dt);
      this.bodyPivot.position.y = 0.94 + Math.sin(this.animTime) * 0.015 - this.landSquash * 0.14;
      this.bodyPivot.rotation.x = THREE.MathUtils.damp(this.bodyPivot.rotation.x, 0, 10, dt);
    }

    // Smooth right-arm phone-raise animation when smartphone is open on foot
    this.phoneBlend = THREE.MathUtils.damp(this.phoneBlend, this.phoneActive ? 1 : 0, 12, dt);
    if (this.phoneMesh) {
      this.phoneMesh.visible = this.phoneBlend > 0.12;
    }
    if (this.phoneBlend > 0.005) {
      const targetArmX = -1.25;
      const targetArmZ = -0.22;
      const targetHeadX = 0.26;
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.rightArmPivot.rotation.x,
        targetArmX,
        this.phoneBlend
      );
      this.rightArmPivot.rotation.z = THREE.MathUtils.lerp(
        0,
        targetArmZ,
        this.phoneBlend
      );
      this.headGroup.rotation.x = THREE.MathUtils.lerp(0, targetHeadX, this.phoneBlend);
    } else {
      this.rightArmPivot.rotation.z = THREE.MathUtils.damp(this.rightArmPivot.rotation.z, 0, 12, dt);
      this.headGroup.rotation.x = THREE.MathUtils.damp(this.headGroup.rotation.x, 0, 10, dt);
    }

    // Procedural fallback talking gesture overlay
    this.dialogueClock += dt;
    this.talkBlend = THREE.MathUtils.damp(this.talkBlend, this.dialogueTalking ? 1 : 0, 10, dt);
    if (this.talkBlend > 0.01 && this.phoneBlend < 0.2) {
      const tb = this.talkBlend;
      const lvl = Math.max(0.15, this.dialogueLipLevel);
      this.headGroup.rotation.x += Math.sin(this.dialogueClock * 7.2) * 0.09 * lvl * tb;
      this.headGroup.rotation.y = THREE.MathUtils.damp(this.headGroup.rotation.y, Math.sin(this.dialogueClock * 3.0) * 0.08 * tb, 10, dt);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.rightArmPivot.rotation.x,
        -0.55 - Math.sin(this.dialogueClock * 5.2) * 0.26 * lvl,
        tb
      );
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.leftArmPivot.rotation.x,
        -0.32 - Math.cos(this.dialogueClock * 4.1) * 0.18 * lvl,
        tb
      );
    } else {
      this.headGroup.rotation.y = THREE.MathUtils.damp(this.headGroup.rotation.y, 0, 10, dt);
    }
  }

  public setDialogueState(
    active: boolean,
    talking: boolean,
    emotion: string,
    lipLevel: number,
    lookX: number,
    lookZ: number
  ): void {
    this.dialogueActive = active;
    this.dialogueTalking = active && talking;
    this.dialogueEmotion = emotion;
    this.dialogueLipLevel = lipLevel;
    this.dialogueLookX = lookX;
    this.dialogueLookZ = lookZ;
    if (active) {
      this.vx = 0;
      this.vz = 0;
      this.speed = 0;
    }
  }

  public syncTransform(): void {
    if (this.motoRiding) return;
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(0, this.heading, 0);
  }

  private disposeObjectTree(root: THREE.Object3D): void {
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.metalnessMap?.dispose();
          std.dispose();
        }
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.mixer && this.glbRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.glbRoot);
      this.mixer = null;
    }
    this.disposeObjectTree(this.group);
  }
}
