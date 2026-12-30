import * as THREE from 'three';

/**
 * Environment map baked from the game's own sky shader, so glass, paint and wet
 * asphalt reflect the current time of day and weather.
 */
export class SkyReflection {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private readonly sky: THREE.Mesh;
  private readonly ground: THREE.Mesh;
  private readonly groundMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private target: THREE.WebGLRenderTarget | null = null;
  private bakedTime = -100;
  private bakedWeather = '';
  private bakedAt = -100;

  private readonly linearOutput: { value: number } | undefined;

  constructor(renderer: THREE.WebGLRenderer, skyMaterial: THREE.ShaderMaterial) {
    this.linearOutput = skyMaterial.uniforms.uLinearOutput;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // The sky material is shared with the visible dome (and owned by EnvironmentSystem).
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial);
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(49, 32), this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -2;
    this.scene.add(this.sky, this.ground);
  }

  /** Returns a new texture when a re-bake was needed, otherwise null. */
  public update(timeOfDay: number, weather: string, elapsedSec: number): THREE.Texture | null {
    const stale = Math.abs(timeOfDay - this.bakedTime) > 0.5 || weather !== this.bakedWeather;
    // Rate limit: baking is too expensive to run while a time slider is dragged.
    if (this.target && (!stale || elapsedSec - this.bakedAt < 3)) return null;

    const elev = Math.sin(((timeOfDay - 6) / 24) * Math.PI * 2);
    const day = THREE.MathUtils.clamp((elev + 0.12) / 0.52, 0, 1);
    // Warm city glow at night keeps metals from going black.
    this.groundMat.color.setRGB(
      THREE.MathUtils.lerp(0.16, 0.22, day),
      THREE.MathUtils.lerp(0.11, 0.2, day),
      THREE.MathUtils.lerp(0.08, 0.18, day)
    );

    const previous = this.linearOutput?.value ?? 0;
    if (this.linearOutput) this.linearOutput.value = 1;
    const next = this.pmrem.fromScene(this.scene, 0.02);
    if (this.linearOutput) this.linearOutput.value = previous;
    this.target?.dispose();
    this.target = next;
    this.bakedTime = timeOfDay;
    this.bakedWeather = weather;
    this.bakedAt = elapsedSec;
    return next.texture;
  }

  public dispose(): void {
    this.target?.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.ground.geometry.dispose();
    this.groundMat.dispose();
  }
}
