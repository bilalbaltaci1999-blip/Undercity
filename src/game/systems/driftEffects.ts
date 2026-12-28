import * as THREE from 'three';

interface Puff {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
}

/**
 * Zero-GC pooled particle system for tire drift smoke and off-road dust puffs.
 */
export class DriftEffectsSystem {
  public readonly group = new THREE.Group();
  private readonly puffs: Puff[] = [];
  private cursor = 0;
  private spawnTimer = 0;
  private readonly geo: THREE.IcosahedronGeometry;

  constructor(scene: THREE.Scene, poolSize = 48) {
    this.geo = new THREE.IcosahedronGeometry(0.45, 0);
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xc8cdd4,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.puffs.push({
        mesh,
        life: 0,
        maxLife: 0.7,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
      });
    }
    scene.add(this.group);
  }

  public emit(x: number, y: number, z: number, colorHex: number, scale = 1): void {
    const p = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % this.puffs.length;
    p.life = p.maxLife;
    p.baseScale = scale;
    p.vx = (Math.random() - 0.5) * 1.4;
    p.vy = 1.0 + Math.random() * 1.1;
    p.vz = (Math.random() - 0.5) * 1.4;
    p.mesh.position.set(x, y + 0.18, z);
    p.mesh.scale.setScalar(scale * 0.7);
    p.mesh.visible = true;
    const mat = p.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.48;
  }

  public update(
    dt: number,
    emitActive: boolean,
    ex: number,
    ey: number,
    ez: number,
    heading: number,
    isOffroad: boolean,
    isMoto: boolean
  ): void {
    if (emitActive) {
      this.spawnTimer += dt;
      if (this.spawnTimer >= 0.045) {
        this.spawnTimer = 0;
        const tint = isOffroad ? 0x8a7962 : 0xd4d8de;
        const rearX = ex - Math.sin(heading) * (isMoto ? 0.75 : 1.5);
        const rearZ = ez - Math.cos(heading) * (isMoto ? 0.75 : 1.5);
        if (isMoto) {
          this.emit(rearX, ey, rearZ, tint, 0.8);
        } else {
          const px = Math.cos(heading) * 0.82;
          const pz = -Math.sin(heading) * 0.82;
          this.emit(rearX + px, ey, rearZ + pz, tint, 1.1);
          this.emit(rearX - px, ey, rearZ - pz, tint, 1.1);
        }
      }
    }

    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(p.baseScale * (0.7 + t * 2.1));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.42;
    }
  }

  public dispose(): void {
    this.geo.dispose();
    for (const p of this.puffs) {
      (p.mesh.material as THREE.Material).dispose();
    }
  }
}
