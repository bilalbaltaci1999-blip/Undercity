import * as THREE from 'three';
import { GraphicsConfig, WeatherMode } from '../types';

const _skyColor = new THREE.Color();
const _sunColor = new THREE.Color();
const _hemiSky = new THREE.Color();
const _hemiGround = new THREE.Color();
const _ovCol = new THREE.Color();
const _ovZenithCol = new THREE.Color();
const _flashSunCol = new THREE.Color(0xdbeafe);
const _flashSkyCol = new THREE.Color(0x93c5fd);

export class EnvironmentSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly rainPoints: THREE.Points;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainPositions: Float32Array;
  private readonly maxRain = 2000;
  private readonly fog: THREE.Fog;
  private readonly skyDome: THREE.Mesh;
  private readonly skyUniforms: {
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunGlow: { value: number };
    uTime: { value: number };
    uOvercast: { value: number };
    uDayFactor: { value: number };
    uLinearOutput: { value: number };
  };
  private readonly stars: THREE.Points;
  private readonly starMat: THREE.PointsMaterial;
  private readonly starGeo: THREE.BufferGeometry;
  private baseFogNear: number;
  private baseFogFar: number;
  private wetness = 0;
  private overcastCur = 0;
  private fogMulCur = 1.0;
  private lightningFlash = 0;
  private lightningCooldown = 9;

  constructor(scene: THREE.Scene, config: GraphicsConfig) {
    this.baseFogNear = config.fogNear;
    this.baseFogFar = config.fogFar;
    this.hemiLight = new THREE.HemisphereLight(0x88b4e6, 0x352e27, 0.85);
    this.hemiLight.position.set(0, 200, 0);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.castShadow = config.shadows;
    this.sunLight.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = config.shadowRange;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00038;
    this.sunLight.shadow.normalBias = 0.048;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool sky rim backlight for crisp silhouette separation on glass skyscrapers
    this.rimLight = new THREE.DirectionalLight(0x6e9fd4, 0.72);
    this.rimLight.position.set(-130, 88, -150);
    scene.add(this.rimLight);

    this.fog = new THREE.Fog(0x7ca2c9, config.fogNear, config.fogFar);
    scene.fog = this.fog;
    scene.background = new THREE.Color(0x7ca2c9);

    // Atmospheric Gradient Sky Dome (GTA V golden-coast & twilight sky with sun disk)
    this.skyUniforms = {
      uZenith: { value: new THREE.Color(0x1f5ca8) },
      uHorizon: { value: new THREE.Color(0xaecbe8) },
      uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.3).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4d6) },
      uSunGlow: { value: 1.0 },
      uTime: { value: 0 },
      uOvercast: { value: 0 },
      uDayFactor: { value: 1 },
      uLinearOutput: { value: 0 },
    };
    const skyGeo = new THREE.SphereGeometry(4200, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunGlow;
        uniform float uTime;
        uniform float uOvercast;
        uniform float uDayFactor;
        uniform float uLinearOutput;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += amp * vnoise(p);
            p = rot * p * 2.05;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          float band = pow(1.0 - h, 2.35);
          vec3 col = mix(uZenith, uHorizon, band);
          vec3 sDirN = normalize(uSunDir);
          float sDot = max(0.0, dot(dir, sDirN));
          float halo = pow(sDot, 12.0) * 0.42 * uSunGlow * uDayFactor;
          float disk = smoothstep(0.9965, 0.9992, sDot) * 1.45 * uSunGlow * uDayFactor;
          col += uSunColor * (halo + disk);

          // Crisp cool silver moon opposite the sun at dusk/night
          float nightVis = (1.0 - uDayFactor) * (1.0 - uOvercast * 0.85);
          if (nightVis > 0.02 && dir.y > -0.02) {
            vec3 moonDir = normalize(vec3(-sDirN.x, max(0.26, abs(sDirN.y) * 0.85 + 0.12), -sDirN.z));
            float mDot = max(0.0, dot(dir, moonDir));
            float mHalo = pow(mDot, 22.0) * 0.24 * nightVis;
            float mDisk = smoothstep(0.9978, 0.9991, mDot) * 0.95 * nightVis;
            col += vec3(0.76, 0.85, 1.0) * (mHalo + mDisk);
          }

          // Procedural drifting cumulus cloud deck (zero draw-call overhead)
          if (dir.y > 0.02) {
            vec2 cloudUv = dir.xz / (dir.y + 0.19) * 1.15;
            vec2 drift = vec2(uTime * 0.014, uTime * 0.006);
            float n = fbm(cloudUv + drift);
            float detail = fbm(cloudUv * 2.1 - drift * 0.7);
            float cloudRaw = n * 0.72 + detail * 0.28;
            float thresh = mix(0.56, 0.34, uOvercast);
            float mask = smoothstep(thresh, thresh + 0.24, cloudRaw);
            // Fade softly near horizon so clouds blend naturally into atmospheric haze
            mask *= smoothstep(0.02, 0.24, dir.y);
            // Light & underside shading
            vec3 brightCol = mix(vec3(0.22, 0.26, 0.36), mix(uSunColor * 1.02, vec3(0.96, 0.97, 0.99), 0.55), uDayFactor);
            vec3 shadeCol = mix(vec3(0.07, 0.09, 0.15), vec3(0.56, 0.62, 0.72), uDayFactor);
            shadeCol = mix(shadeCol, vec3(0.32, 0.35, 0.4), uOvercast * 0.7);
            float rimLight = pow(sDot, 5.0) * uSunGlow * 0.42;
            vec3 cloudCol = mix(shadeCol, brightCol, smoothstep(0.35, 0.85, detail + 0.22)) + uSunColor * rimLight;
            float opacity = mask * mix(0.76, 0.92, uOvercast) * mix(0.38, 1.0, uDayFactor);
            col = mix(col, cloudCol, opacity);
          }

          // The colours above are authored for direct display. Render targets (post-processing,
          // reflection bake) expect linear light, which is tone mapped later.
          col = mix(col, pow(max(col, 0.0), vec3(2.2)), uLinearOutput);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    scene.add(this.skyDome);

    // Subtle Starfield visible at dusk/night
    this.starGeo = new THREE.BufferGeometry();
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.18 + Math.random() * 0.82); // upper hemisphere only
      const r = 3800;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r;
      starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    this.starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xe2e8f0,
      size: 16,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(this.starGeo, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    scene.add(this.stars);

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
      size: 0.34,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);
  }

  public setLinearSkyOutput(linear: boolean): void {
    this.skyUniforms.uLinearOutput.value = linear ? 1 : 0;
  }

  public get skyMaterial(): THREE.ShaderMaterial {
    return this.skyDome.material as THREE.ShaderMaterial;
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
    focusZ: number,
    elapsedSec = 0
  ): { nightFactor: number; wetness: number; thunderTriggered: boolean } {
    // Solar elevation angle: noon (12) = peak, midnight (0/24) = below horizon
    const sunAngle = ((timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(sunAngle); // -1..1
    const horiz = Math.cos(sunAngle);

    // Day / twilight / night factors
    const dayFactor = THREE.MathUtils.clamp((elev + 0.12) / 0.52, 0, 1);
    const sunsetFactor =
      Math.max(0, 1 - Math.abs(elev - 0.08) / 0.28) * (weather === 'clear' ? 1 : 0.42);
    const nightFactor = 1 - dayFactor;

    const targetOvercast =
      weather === 'storm'
        ? 0.96
        : weather === 'rain'
          ? 0.85
          : weather === 'fog'
            ? 0.72
            : weather === 'cloudy'
              ? 0.52
              : 0;
    this.overcastCur = THREE.MathUtils.damp(this.overcastCur, targetOvercast, 0.9, dt);
    const overcast = this.overcastCur;

    let thunderTriggered = false;
    if (weather === 'storm') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningFlash = 1.0;
        this.lightningCooldown = 7 + Math.random() * 11;
        thunderTriggered = true;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);

    // Rich horizon & zenith sky gradient (sunny coast / vibrant amber-violet sunset / crisp metropolitan night)
    _skyColor.setRGB(
      Math.min(1, THREE.MathUtils.lerp(0.08, 0.46, dayFactor) + sunsetFactor * 0.46),
      Math.min(1, THREE.MathUtils.lerp(0.1, 0.66, dayFactor) + sunsetFactor * 0.13),
      Math.min(1, THREE.MathUtils.lerp(0.24, 0.88, dayFactor) + sunsetFactor * 0.04)
    );
    const zenith = this.skyUniforms.uZenith.value;
    zenith.setRGB(
      Math.min(1, THREE.MathUtils.lerp(0.03, 0.11, dayFactor) + sunsetFactor * 0.14),
      Math.min(1, THREE.MathUtils.lerp(0.05, 0.35, dayFactor) + sunsetFactor * 0.02),
      Math.min(1, THREE.MathUtils.lerp(0.17, 0.76, dayFactor) + sunsetFactor * 0.18)
    );

    if (overcast > 0) {
      const gray = THREE.MathUtils.lerp(0.06, 0.36, dayFactor);
      _ovCol.setRGB(gray, gray * 1.04, gray * 1.12);
      _ovZenithCol.copy(_ovCol).multiplyScalar(0.75);
      _skyColor.lerp(_ovCol, overcast * 0.72);
      zenith.lerp(_ovZenithCol, overcast * 0.78);
    }

    (scene.background as THREE.Color).copy(_skyColor);
    this.fog.color.copy(_skyColor);
    this.skyUniforms.uHorizon.value.copy(_skyColor);
    this.skyUniforms.uTime.value = elapsedSec;
    this.skyUniforms.uOvercast.value = overcast;
    this.skyUniforms.uDayFactor.value = dayFactor;

    // Keep sky dome & starfield centered on player camera region
    this.skyDome.position.set(focusX, 0, focusZ);
    this.stars.position.set(focusX, 0, focusZ);
    this.starMat.opacity = Math.max(0, (nightFactor - 0.35) * 1.15) * (1 - overcast * 0.9);
    this.stars.visible = this.starMat.opacity > 0.02;

    // Dynamic fog tightness smoothed across all 5 weather modes
    const targetFogMul =
      weather === 'fog'
        ? 0.34
        : weather === 'storm'
          ? 0.44
          : weather === 'rain'
            ? 0.56
            : weather === 'cloudy'
              ? 0.8
              : 1.05;
    this.fogMulCur = THREE.MathUtils.damp(this.fogMulCur, targetFogMul, 0.9, dt);
    this.fog.near = Math.max(55, this.baseFogNear * this.fogMulCur);
    this.fog.far = Math.max(290, this.baseFogFar * this.fogMulCur);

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

    this.skyUniforms.uSunDir.value.set(horiz, Math.max(-0.08, elev), 0.42).normalize();
    this.skyUniforms.uSunGlow.value = (elev >= -0.05 ? 1.0 : 0.45) * (1 - overcast * 0.85);

    if (elev >= -0.05) {
      _sunColor.setRGB(
        1.0,
        THREE.MathUtils.lerp(0.62, 0.96, 1 - sunsetFactor),
        THREE.MathUtils.lerp(0.38, 0.88, 1 - sunsetFactor)
      );
      this.sunLight.intensity = THREE.MathUtils.lerp(0.85, 2.55, dayFactor) * (1 - overcast * 0.52);
    } else {
      // Crisp cool-blue moonlight key at night for clear road, curb & car separation
      _sunColor.setRGB(0.62, 0.74, 0.96);
      this.sunLight.intensity = 0.6 * (1 - overcast * 0.32);
    }
    this.rimLight.intensity = THREE.MathUtils.lerp(0.35, 0.72, dayFactor);
    if (this.lightningFlash > 0.02) {
      this.sunLight.intensity += this.lightningFlash * 2.4;
      _sunColor.lerp(_flashSunCol, this.lightningFlash * 0.65);
      _skyColor.lerp(_flashSkyCol, this.lightningFlash * 0.35);
      (scene.background as THREE.Color).copy(_skyColor);
      this.fog.color.copy(_skyColor);
    }
    this.sunLight.color.copy(_sunColor);
    this.skyUniforms.uSunColor.value.copy(_sunColor);

    _hemiSky.setRGB(
      THREE.MathUtils.lerp(0.24, 0.58, dayFactor) + sunsetFactor * 0.2,
      THREE.MathUtils.lerp(0.31, 0.7, dayFactor),
      THREE.MathUtils.lerp(0.5, 0.9, dayFactor)
    );
    _hemiGround.setRGB(
      THREE.MathUtils.lerp(0.22, 0.22, dayFactor),
      THREE.MathUtils.lerp(0.18, 0.2, dayFactor),
      THREE.MathUtils.lerp(0.14, 0.17, dayFactor)
    );
    this.hemiLight.color.copy(_hemiSky);
    this.hemiLight.groundColor.copy(_hemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.5, 0.98, dayFactor);
    // The reflection map also lights surfaces, so it has to dim after dark.
    scene.environmentIntensity = THREE.MathUtils.lerp(0.4, 1, dayFactor);

    // Smooth asphalt wetness accumulation / drying
    const isWetWeather = weather === 'rain' || weather === 'storm';
    const targetWet = isWetWeather ? 1.0 : 0.0;
    this.wetness = THREE.MathUtils.damp(this.wetness, targetWet, isWetWeather ? 0.65 : 0.2, dt);

    // Animate rain particles around the player (rain & storm)
    if (isWetWeather) {
      this.rainPoints.visible = true;
      this.rainPoints.position.set(focusX, focusY, focusZ);
      const pos = this.rainPositions;
      const fall = (weather === 'storm' ? 48 : 38) * dt;
      const windX = (weather === 'storm' ? 11.5 : 2.8) * dt;
      for (let i = 0; i < this.maxRain; i++) {
        const i3 = i * 3;
        pos[i3] += windX;
        if (pos[i3] > 45) pos[i3] -= 90;
        pos[i3 + 1] -= fall;
        if (pos[i3 + 1] < -2) {
          pos[i3 + 1] = 44;
        }
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
    }

    return { nightFactor, wetness: this.wetness, thunderTriggered };
  }

  public dispose(): void {
    this.rainGeo.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.starGeo.dispose();
    this.starMat.dispose();
  }
}
