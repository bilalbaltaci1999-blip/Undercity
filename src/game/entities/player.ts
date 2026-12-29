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

  constructor(contactShadowTex: THREE.Texture) {
    this.buildCharacterModel(contactShadowTex);
    this.resetAt(0, 0);
  }

  private buildCharacterModel(shadowTex: THREE.Texture): void {
    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x1e222a,
      roughness: 0.72,
      metalness: 0.12,
    });
    const crimsonAccent = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.55,
      metalness: 0.18,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x181b21,
      roughness: 0.88,
      metalness: 0.04,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd4a483,
      roughness: 0.78,
      metalness: 0.0,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x151414,
      roughness: 0.9,
      metalness: 0.0,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: 0x2b2d34,
      roughness: 0.62,
      metalness: 0.16,
    });

    this.bodyPivot.position.y = 0.94; // Hip height
    this.group.add(this.bodyPivot);

    // 1. Torso jacket
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.25), jacketMat);
    torso.position.y = 0.28;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    // 2. Crimson jacket stripe & collar accent
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.27), crimsonAccent);
    collar.position.y = 0.53;
    this.bodyPivot.add(collar);

    const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.44, 0.265), crimsonAccent);
    chestStripe.position.set(0.08, 0.26, 0);
    this.bodyPivot.add(chestStripe);

    // 3. Head + hair
    this.headGroup.position.y = 0.62;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
    head.position.y = 0.13;
    head.castShadow = true;
    this.headGroup.add(head);

    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.26), hairMat);
    hair.position.set(0, 0.25, -0.015);
    this.headGroup.add(hair);

    // Subtle dark sunglasses visor for character silhouette read
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.04), bootMat);
    visor.position.set(0, 0.155, 0.12);
    this.headGroup.add(visor);
    this.bodyPivot.add(this.headGroup);

    // 4. Articulated Left Arm
    this.leftArmPivot.position.set(-0.29, 0.5, 0);
    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.5, 0.13), jacketMat);
    lArm.position.y = -0.22;
    lArm.castShadow = true;
    const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), skinMat);
    lHand.position.y = -0.5;
    this.leftArmPivot.add(lArm, lHand);
    this.bodyPivot.add(this.leftArmPivot);

    // 5. Articulated Right Arm
    this.rightArmPivot.position.set(0.29, 0.5, 0);
    const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.5, 0.13), jacketMat);
    rArm.position.y = -0.22;
    rArm.castShadow = true;
    const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), skinMat);
    rHand.position.y = -0.5;
    this.rightArmPivot.add(rArm, rHand);
    this.bodyPivot.add(this.rightArmPivot);

    // 6. Articulated Left Leg + boot
    this.leftLegPivot.position.set(-0.12, 0.02, 0);
    const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.17), pantsMat);
    lLeg.position.y = -0.4;
    lLeg.castShadow = true;
    const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.25), bootMat);
    lBoot.position.set(0, -0.85, 0.04);
    this.leftLegPivot.add(lLeg, lBoot);
    this.bodyPivot.add(this.leftLegPivot);

    // 7. Articulated Right Leg + boot
    this.rightLegPivot.position.set(0.12, 0.02, 0);
    const rLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.17), pantsMat);
    rLeg.position.y = -0.4;
    rLeg.castShadow = true;
    const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.25), bootMat);
    rBoot.position.set(0, -0.85, 0.04);
    this.rightLegPivot.add(rLeg, rBoot);
    this.bodyPivot.add(this.rightLegPivot);

    // 8. Soft contact shadow disc grounded beneath feet
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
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
  }

  public syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.heading;
  }
}
