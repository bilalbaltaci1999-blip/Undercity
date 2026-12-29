import * as THREE from 'three';

interface CrashParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotVx: number;
  rotVz: number;
  life: number;
  maxLife: number;
  kind: 'spark' | 'debris' | 'smoke' | 'fire';
  floorY: number;
}

/**
 * Pooled, zero-allocation-per-frame 3D Crash & Damage Effects System.
 * Renders realistic metallic sparks, tumbling debris/glass shards,
 * rising engine smoke plumes, and flickering fire puffs for heavily damaged vehicles.
 */
export class CrashEffectsSystem {
  public readonly group = new THREE.Group();
  private readonly particles: CrashParticle[] = [];
  private cursor = 0;

  private readonly sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.34);
  private readonly debrisGeo = new THREE.BoxGeometry(0.24, 0.09, 0.28);
  private readonly puffGeo = new THREE.IcosahedronGeometry(0.32, 0);

  private readonly sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffc857,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly fireMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly debrisDarkMat = new THREE.MeshStandardMaterial({
    color: 0x20242c,
    roughness: 0.5,
    metalness: 0.45,
  });
  private readonly debrisGlassMat = new THREE.MeshBasicMaterial({
    color: 0xcbe8ff,
    transparent: true,
    opacity: 0.72,
  });
  private readonly smokeMat = new THREE.MeshBasicMaterial({
    color: 0x3b3f46,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  constructor(scene: THREE.Scene, poolSize = 68) {
    scene.add(this.group);
    for (let i = 0; i < poolSize; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        rotVx: 0,
        rotVz: 0,
        life: 0,
        maxLife: 1,
        kind: 'spark',
        floorY: 0,
      });
    }
  }

  private alloc(): CrashParticle {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.particles.length;
    return p;
  }

  /**
   * Triggers a full crash burst (sparks + tumbling debris + glass shards + impact smoke).
   */
  public spawnCrashBurst(x: number, y: number, z: number, intensity: number, floorY = y - 0.5): void {
    const power = Math.max(0.25, Math.min(1.4, intensity));
    const sparkCount = Math.round(6 + power * 12);
    const debrisCount = Math.round(3 + power * 6);
    const smokeCount = Math.round(2 + power * 4);

    for (let i = 0; i < sparkCount; i++) {
      const p = this.alloc();
      const angle = Math.random() * Math.PI * 2;
      const spd = (3.5 + Math.random() * 8.5) * power;
      p.kind = 'spark';
      p.mesh.geometry = this.sparkGeo;
      p.mesh.material = this.sparkMat;
      p.mesh.position.set(x, y + 0.35 + Math.random() * 0.4, z);
      p.mesh.scale.set(0.8 + Math.random() * 0.8, 0.8, 0.9 + power * 0.8);
      p.mesh.visible = true;
      p.vx = Math.cos(angle) * spd;
      p.vy = 2.4 + Math.random() * 5.2 * power;
      p.vz = Math.sin(angle) * spd;
      p.rotVx = 0;
      p.rotVz = 0;
      p.floorY = floorY;
      p.maxLife = 0.28 + Math.random() * 0.32;
      p.life = p.maxLife;
    }

    for (let i = 0; i < debrisCount; i++) {
      const p = this.alloc();
      const angle = Math.random() * Math.PI * 2;
      const spd = (2.0 + Math.random() * 5.5) * power;
      const isGlass = i % 3 === 0;
      p.kind = 'debris';
      p.mesh.geometry = this.debrisGeo;
      p.mesh.material = isGlass ? this.debrisGlassMat : this.debrisDarkMat;
      p.mesh.position.set(x + (Math.random() - 0.5) * 0.8, y + 0.55 + Math.random() * 0.35, z + (Math.random() - 0.5) * 0.8);
      const sc = isGlass ? 0.42 + Math.random() * 0.35 : 0.6 + Math.random() * 0.7;
      p.mesh.scale.set(sc, sc, sc);
      p.mesh.visible = true;
      p.vx = Math.cos(angle) * spd;
      p.vy = 3.2 + Math.random() * 4.5 * power;
      p.vz = Math.sin(angle) * spd;
      p.rotVx = (Math.random() - 0.5) * 14;
      p.rotVz = (Math.random() - 0.5) * 14;
      p.floorY = floorY + 0.08;
      p.maxLife = 1.4 + Math.random() * 1.1;
      p.life = p.maxLife;
    }

    for (let i = 0; i < smokeCount; i++) {
      this.spawnHoodSmoke(
        x + (Math.random() - 0.5) * 0.9,
        y + 0.55,
        z + (Math.random() - 0.5) * 0.9,
        false
      );
    }
  }

  /**
   * Emits rising hood smoke or flickering fire puff on damaged/wrecked vehicles.
   */
  public spawnHoodSmoke(x: number, y: number, z: number, withFire: boolean): void {
    const p = this.alloc();
    p.kind = withFire && Math.random() > 0.45 ? 'fire' : 'smoke';
    p.mesh.geometry = this.puffGeo;
    p.mesh.material = p.kind === 'fire' ? this.fireMat : this.smokeMat;
    p.mesh.position.set(x + (Math.random() - 0.5) * 0.45, y, z + (Math.random() - 0.5) * 0.45);
    const sc = p.kind === 'fire' ? 0.55 + Math.random() * 0.4 : 0.75 + Math.random() * 0.55;
    p.mesh.scale.setScalar(sc);
    p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    p.mesh.visible = true;
    p.vx = (Math.random() - 0.5) * 0.75;
    p.vy = p.kind === 'fire' ? 2.4 + Math.random() * 1.5 : 1.7 + Math.random() * 1.2;
    p.vz = (Math.random() - 0.5) * 0.75;
    p.rotVx = (Math.random() - 0.5) * 1.8;
    p.rotVz = (Math.random() - 0.5) * 1.8;
    p.floorY = y - 1;
    p.maxLife = p.kind === 'fire' ? 0.34 + Math.random() * 0.2 : 1.15 + Math.random() * 0.65;
    p.life = p.maxLife;
  }

  public update(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.mesh.visible) continue;
      p.life -= safeDt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }

      if (p.kind === 'spark') {
        p.vy -= 18 * safeDt;
        p.mesh.position.x += p.vx * safeDt;
        p.mesh.position.y += p.vy * safeDt;
        p.mesh.position.z += p.vz * safeDt;
        if (p.mesh.position.y < p.floorY) {
          p.mesh.position.y = p.floorY;
          p.vy = Math.abs(p.vy) * 0.35;
          p.vx *= 0.68;
          p.vz *= 0.68;
        }
        p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
        const t = p.life / p.maxLife;
        p.mesh.scale.setScalar(Math.max(0.25, t));
      } else if (p.kind === 'debris') {
        p.vy -= 17 * safeDt;
        p.mesh.position.x += p.vx * safeDt;
        p.mesh.position.y += p.vy * safeDt;
        p.mesh.position.z += p.vz * safeDt;
        p.mesh.rotation.x += p.rotVx * safeDt;
        p.mesh.rotation.z += p.rotVz * safeDt;
        if (p.mesh.position.y < p.floorY) {
          p.mesh.position.y = p.floorY;
          p.vy = Math.abs(p.vy) * 0.28;
          p.vx *= 0.62;
          p.vz *= 0.62;
          p.rotVx *= 0.55;
          p.rotVz *= 0.55;
        }
        if (p.life < 0.35) {
          p.mesh.scale.multiplyScalar(0.92);
        }
      } else {
        // Smoke & fire rise and expand gently
        p.mesh.position.x += p.vx * safeDt;
        p.mesh.position.y += p.vy * safeDt;
        p.mesh.position.z += p.vz * safeDt;
        p.mesh.rotation.x += p.rotVx * safeDt;
        p.mesh.rotation.z += p.rotVz * safeDt;
        const grow = p.kind === 'fire' ? 1.0 - safeDt * 1.4 : 1.0 + safeDt * 1.45;
        p.mesh.scale.multiplyScalar(Math.max(0.4, grow));
      }
    }
  }

  public dispose(): void {
    this.sparkGeo.dispose();
    this.debrisGeo.dispose();
    this.puffGeo.dispose();
    this.sparkMat.dispose();
    this.fireMat.dispose();
    this.debrisDarkMat.dispose();
    this.debrisGlassMat.dispose();
    this.smokeMat.dispose();
  }
}
