import * as THREE from 'three';
import { InputState } from '../types';
import { groundHeightAt, roadDeckYAt } from '../world/terrain';
import { WATER_LEVEL, clampToWorld } from '../world/worldConfig';
import { WorldManager } from '../world/worldManager';

/**
 * Composite procedural articulated 3D player character (12 distinct parts).
 * Pivoted at bottom-center (feet sit flush on groundHeightAt).
 * Implements smooth idle, walk, sprint, jump, airborne, and landing animations.
 * Note: This is a procedural articulated rig (not an external GLB skeletal mocap file).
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
  private landSquash = 0;

  private readonly bodyPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private phoneActive = false;
  private phoneMesh: THREE.Group | null = null;
  private phoneBlend = 0;

  constructor(contactShadowTex: THREE.Texture) {
    this.buildCharacterModel(contactShadowTex);
    this.resetAt(0, 0);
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

    this.bodyPivot.position.y = 0.94; // Hip height
    this.group.add(this.bodyPivot);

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
    const phoneGrp = new THREE.Group();
    const phoneBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.165, 0.016),
      new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.25, metalness: 0.75 })
    );
    const phoneScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.072, 0.142),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    phoneScreen.position.z = 0.009;
    phoneGrp.add(phoneBody, phoneScreen);
    phoneGrp.position.set(0, -0.585, 0.085);
    phoneGrp.rotation.set(-0.35, Math.PI, 0);
    phoneGrp.visible = false;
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
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.22, 1.22),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.58,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.group.add(shadow);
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
    this.syncTransform();
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    this.group.visible = v;
  }

  public setPhoneActive(active: boolean): void {
    this.phoneActive = active;
    if (this.phoneMesh) {
      this.phoneMesh.visible = active;
    }
  }

  public update(
    dt: number,
    input: InputState,
    cameraYaw: number,
    world: WorldManager
  ): { moved: boolean; sprinting: boolean } {
    if (!this.visible) return { moved: false, sprinting: false };

    // Combine keyboard & mobile joystick relative to camera yaw
    const moveFwd = input.forward - input.backward + input.joyY;
    const moveSide = input.right - input.left + input.joyX;
    const mag = Math.min(1, Math.hypot(moveFwd, moveSide));

    this.isSprinting = input.sprint || mag > 0.92;
    const targetMaxSpeed = this.isSprinting ? 10.6 : 5.4;

    let targetVx = 0;
    let targetVz = 0;

    if (mag > 0.08) {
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

    // Jump impulse
    if (input.jump && this.isGrounded) {
      this.vy = 8.4;
      this.isGrounded = false;
    }

    // Gravity
    this.vy -= 21.5 * dt;

    // Horizontal move + building AABB sliding collision
    let nextX = clampToWorld(this.x + this.vx * dt);
    let nextZ = clampToWorld(this.z + this.vz * dt);
    const col = world.resolveCollisions(nextX, nextZ, 0.55, this.y);
    nextX = col.x;
    nextZ = col.z;

    this.x = nextX;
    this.z = nextZ;

    // Ground height contact (support road deck offset slightly above bare terrain)
    const onRoad = world.roads.isPointOnRoad(this.x, this.z, 3.0);
    const baseGround = onRoad
      ? roadDeckYAt(this.x, this.z) + 0.1
      : Math.max(WATER_LEVEL + 0.15, groundHeightAt(this.x, this.z));

    const wasGrounded = this.isGrounded;
    this.y += this.vy * dt;
    if (this.y <= baseGround) {
      if (!wasGrounded && this.vy < -3.5) {
        this.landSquash = 1.0;
      }
      this.y = baseGround;
      this.vy = 0;
      this.isGrounded = true;
    } else if (this.y - baseGround > 0.28) {
      this.isGrounded = false;
    }

    this.speed = Math.hypot(this.vx, this.vz);
    this.updateAnimation(dt);
    this.syncTransform();

    return { moved: this.isGrounded && this.speed > 0.7, sprinting: this.isSprinting };
  }

  private updateAnimation(dt: number): void {
    this.landSquash = THREE.MathUtils.damp(this.landSquash, 0, 9, dt);
    const speedNorm = Math.min(1, this.speed / 10);

    if (!this.isGrounded) {
      // Airborne tuck pose
      this.leftLegPivot.rotation.x = THREE.MathUtils.damp(this.leftLegPivot.rotation.x, 0.45, 10, dt);
      this.rightLegPivot.rotation.x = THREE.MathUtils.damp(this.rightLegPivot.rotation.x, -0.35, 10, dt);
      this.leftArmPivot.rotation.x = THREE.MathUtils.damp(this.leftArmPivot.rotation.x, -0.75, 10, dt);
      this.rightArmPivot.rotation.x = THREE.MathUtils.damp(this.rightArmPivot.rotation.x, -0.75, 10, dt);
      this.bodyPivot.rotation.x = THREE.MathUtils.damp(this.bodyPivot.rotation.x, 0.12, 8, dt);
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
    if (this.phoneBlend > 0.005) {
      const targetArmX = -1.32;
      const targetArmZ = -0.34;
      const targetHeadX = 0.22;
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
  }

  public syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.heading;
  }
}
