import * as THREE from 'three';
import { GraphicsConfig, WeatherMode } from '../types';

const _skyColor = new THREE.Color();
const _sunColor = new THREE.Color();
const _hemiSky = new THREE.Color();
const _hemiGround = new THREE.Color();

export class EnvironmentSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly rainPoints: THREE.Points;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainPositions: Float32Array;
  private readonly maxRain = 2000;
  private readonly fog: THREE.Fog;
  private baseFogNear: number;
  private baseFogFar: number;
  private wetness = 0;

  constructor(scene: THREE.Scene, config: GraphicsConfig) {
    this.baseFogNear = config.fogNear;
    this.baseFogFar = config.fogFar;
    this.hemiLight = new THREE.HemisphereLight(0x88b4e6, 0x2a2622, 0.75);
    this.hemiLight.position.set(0, 200, 0);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    this.sunLight.castShadow = config.shadows;
    this.sunLight.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = config.shadowRange;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool rim backlight for dramatic silhouette separation
    this.rimLight = new THREE.DirectionalLight(0x5b7fa6, 0.5);
    this.rimLight.position.set(-120, 80, -140);
    scene.add(this.rimLight);

    this.fog = new THREE.Fog(0x1f2836, config.fogNear, config.fogFar);
    scene.fog = this.fog;
    scene.background = new THREE.Color(0x1f2836);

    // Rain particle system following player
    this.rainGeo = new THREE.BufferGeometry();
    this.rainPositions = new Float32Array(this.maxRain * 3);
    for (let i = 0; i < this.maxRain; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 3 + 1] = Math.random() * 48;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xaec6df,
      size: 0.32,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  public applyGraphicsConfig(config: GraphicsConfig, isSoftwareGl: boolean): void {
    this.sunLight.castShadow = config.shadows && !isSoftwareGl;
    if (this.sunLight.shadow.mapSize.x !== config.shadowMapSize) {
      this.sunLight.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    const d = config.shadowRange;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    this.baseFogNear = config.fogNear;
    this.baseFogFar = config.fogFar;
    this.fog.near = config.fogNear;
    this.fog.far = config.fogFar;
    this.rainGeo.setDrawRange(0, Math.min(this.maxRain, config.rainCount));
  }

  public update(
    dt: number,
    scene: THREE.Scene,
    timeOfDay: number,
    weather: WeatherMode,
    focusX: number,
    focusY: number,
    focusZ: number
  ): { nightFactor: number; wetness: number } {
    // Solar elevation angle: noon (12) = peak, midnight (0/24) = below horizon
    const sunAngle = ((timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(sunAngle); // -1..1
    const horiz = Math.cos(sunAngle);

    // Day / twilight / night factors
    const dayFactor = THREE.MathUtils.clamp((elev + 0.12) / 0.52, 0, 1);
    const sunsetFactor =
      Math.max(0, 1 - Math.abs(elev - 0.06) / 0.24) * (weather === 'clear' ? 1 : 0.45);
    const nightFactor = 1 - dayFactor;

    const overcast = weather === 'cloudy' ? 0.55 : weather === 'rain' ? 0.85 : 0;

    // Sky & fog color blend
    _skyColor.setRGB(
      THREE.MathUtils.lerp(0.04, 0.42, dayFactor) + sunsetFactor * 0.34,
      THREE.MathUtils.lerp(0.05, 0.54, dayFactor) + sunsetFactor * 0.12,
      THREE.MathUtils.lerp(0.09, 0.72, dayFactor) - sunsetFactor * 0.06
    );
    if (overcast > 0) {
      const gray = THREE.MathUtils.lerp(0.07, 0.32, dayFactor);
      _skyColor.lerp(new THREE.Color(gray, gray * 1.04, gray * 1.12), overcast * 0.72);
    }

    (scene.background as THREE.Color).copy(_skyColor);
    this.fog.color.copy(_skyColor);

    // Dynamic fog tightness in rain/overcast relative to selected graphics profile
    const rainFogMul = weather === 'rain' ? 0.58 : weather === 'cloudy' ? 0.82 : 1.0;
    this.fog.near = Math.max(80, this.baseFogNear * rainFogMul);
    this.fog.far = Math.max(420, this.baseFogFar * rainFogMul);

    // Sun / moon directional light positioning snapped to shadow texel grid for shimmer-free shadows
    const lightElev = elev >= -0.05 ? Math.max(0.2, elev) : Math.max(0.25, -elev);
    const texelWorld = (this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left) / Math.max(1, this.sunLight.shadow.mapSize.x);
    const snapX = Math.round(focusX / texelWorld) * texelWorld;
    const snapZ = Math.round(focusZ / texelWorld) * texelWorld;
    const lx = snapX + horiz * 145;
    const ly = focusY + lightElev * 185;
    const lz = snapZ + 75 * (elev >= 0 ? 1 : -1);
    this.sunLight.position.set(lx, ly, lz);
    this.sunLight.target.position.set(snapX, focusY, snapZ);

    if (elev >= -0.05) {
      _sunColor.setRGB(
        1.0,
        THREE.MathUtils.lerp(0.62, 0.96, 1 - sunsetFactor),
        THREE.MathUtils.lerp(0.42, 0.88, 1 - sunsetFactor)
      );
      this.sunLight.intensity = THREE.MathUtils.lerp(0.75, 2.35, dayFactor) * (1 - overcast * 0.55);
    } else {
      // Cool moonlight at night
      _sunColor.setRGB(0.45, 0.58, 0.82);
      this.sunLight.intensity = 0.65 * (1 - overcast * 0.35);
    }
    this.sunLight.color.copy(_sunColor);

    _hemiSky.setRGB(
      THREE.MathUtils.lerp(0.11, 0.56, dayFactor) + sunsetFactor * 0.16,
      THREE.MathUtils.lerp(0.14, 0.68, dayFactor),
      THREE.MathUtils.lerp(0.24, 0.88, dayFactor)
    );
    _hemiGround.setRGB(
      THREE.MathUtils.lerp(0.06, 0.18, dayFactor),
      THREE.MathUtils.lerp(0.06, 0.17, dayFactor),
      THREE.MathUtils.lerp(0.08, 0.16, dayFactor)
    );
    this.hemiLight.color.copy(_hemiSky);
    this.hemiLight.groundColor.copy(_hemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.55, 0.9, dayFactor);

    // Smooth asphalt wetness accumulation / drying
    const targetWet = weather === 'rain' ? 1.0 : 0.0;
    this.wetness = THREE.MathUtils.damp(this.wetness, targetWet, weather === 'rain' ? 0.65 : 0.2, dt);

    // Animate rain particles around the player
    if (weather === 'rain') {
      this.rainPoints.visible = true;
      this.rainPoints.position.set(focusX, focusY, focusZ);
      const pos = this.rainPositions;
      const fall = 38 * dt;
      for (let i = 0; i < this.maxRain; i++) {
        const idx = i * 3 + 1;
        pos[idx] -= fall;
        if (pos[idx] < -2) {
          pos[idx] = 44;
        }
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
    }

    return { nightFactor, wetness: this.wetness };
  }

  public dispose(): void {
    this.rainGeo.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
  }
}
