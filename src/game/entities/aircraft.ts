import * as THREE from 'three';

/**
 * Lightweight ambient aerial traffic (1 patrolling downtown helicopter + 1 airport airliner)
 * adding vertical skyline life across the 12 × 12 km world at near-zero draw cost.
 */
export class AerialTrafficSystem {
  public readonly group = new THREE.Group();
  private readonly heli = new THREE.Group();
  private readonly heliRotor = new THREE.Group();
  private readonly jet = new THREE.Group();
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.42, metalness: 0.62 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xdce2ea, roughness: 0.36, metalness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x131d28, roughness: 0.12, metalness: 0.9 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4, metalness: 0.5 });

    // Composite Helicopter
    const fus = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 5.2), darkMat);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.3, 1.6), glassMat);
    nose.position.set(0, -0.05, 2.8);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.7, 5.5), darkMat);
    tail.position.set(0, 0.25, -4.8);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.9, 1.2), redMat);
    fin.position.set(0, 0.85, -7.2);
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), this.beaconMat);
    beacon.position.set(0, 1.8, -7.2);

    this.heliRotor.position.set(0, 1.25, 0.2);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.1, 0.45), darkMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 12.5), darkMat);
    this.heliRotor.add(b1, b2);

    this.heli.add(fus, nose, tail, fin, beacon, this.heliRotor);
    this.group.add(this.heli);

    // Composite Passenger Jet cruising over Airport -> City -> Coastline corridor
    const jBody = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.8, 28, 12).rotateX(Math.PI / 2), whiteMat);
    const jWings = new THREE.Mesh(new THREE.BoxGeometry(26, 0.4, 5.2), whiteMat);
    jWings.position.set(0, -0.3, 1.0);
    const jTail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5.8, 4.2), redMat);
    jTail.position.set(0, 3.2, -12);
    const jStab = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.3, 2.8), whiteMat);
    jStab.position.set(0, 0.4, -12.4);
    const jBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), this.beaconMat);
    jBeacon.position.set(0, 6.2, -12);
    this.jet.add(jBody, jWings, jTail, jStab, jBeacon);
    this.group.add(this.jet);

    scene.add(this.group);
  }

  public update(dt: number): void {
    this.time += dt;

    // Blinking aviation strobe
    const strobe = Math.sin(this.time * 7.5) > 0.7;
    this.beaconMat.color.setHex(strobe ? 0xff4040 : 0x450a0a);

    // Helicopter smoothly patrols downtown skyline loop
    const ha = this.time * 0.11;
    const hx = Math.cos(ha) * 580 + 180;
    const hz = Math.sin(ha) * 520 - 180;
    const hy = 165 + Math.sin(this.time * 0.6) * 8;
    this.heli.position.set(hx, hy, hz);
    this.heli.rotation.y = -ha;
    this.heli.rotation.x = 0.08;
    this.heliRotor.rotation.y += dt * 22;

    // Jet sweeps across high-altitude approach path passing over the west twin-runway airport
    const progress = ((this.time * 0.032) % 1) * 2 - 1; // -1..1
    const jx = -3580 + progress * 4800;
    const jz = -520;
    const jy = 340 + Math.abs(progress) * 140;
    this.jet.position.set(jx, jy, jz);
    this.jet.rotation.y = Math.PI * 0.5;
  }

  public dispose(): void {
    this.beaconMat.dispose();
  }
}
