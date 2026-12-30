import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Runs after OutputPass, i.e. on tone-mapped sRGB colours.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uContrast: { value: 1.05 },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.22 },
    uGrain: { value: 0.018 },
    uTime: { value: 0 },
    uAberration: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 uTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uTime;
    uniform float uAberration;
    varying vec2 vUv;
    void main() {
      // Lens fringe: red and blue drift apart towards the edges only.
      vec2 fromCenter = vUv - 0.5;
      vec2 shift = fromCenter * dot(fromCenter, fromCenter) * uAberration;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv - shift).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv + shift).b
      ) * uTint;
      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      float d = distance(vUv, vec2(0.5));
      col *= 1.0 - uVignette * smoothstep(0.35, 0.78, d);
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass | null = null;
  private readonly grade: ShaderPass;
  private readonly output: OutputPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options: { bloom: boolean; msaa: number; lensEffect: boolean }
  ) {
    const size = renderer.getSize(new THREE.Vector2());
    const ratio = renderer.getPixelRatio();
    const target = new THREE.WebGLRenderTarget(size.x * ratio, size.y * ratio, {
      type: THREE.HalfFloatType,
      samples: Math.min(options.msaa, renderer.capabilities.maxSamples),
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    if (options.bloom) {
      this.bloom = new UnrealBloomPass(size.clone(), 0.22, 0.35, 2.4);
      this.composer.addPass(this.bloom);
    }
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uAberration.value = options.lensEffect ? 0.012 : 0;
    this.composer.addPass(this.grade);
    this.setSize(size.x, size.y, ratio);
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  /** Warm tint around sunrise/sunset, cool tint at night, neutral at noon. */
  public render(timeOfDay: number, elapsedSec: number): void {
    const elev = Math.sin(((timeOfDay - 6) / 24) * Math.PI * 2);
    const golden = Math.max(0, 1 - Math.abs(elev - 0.08) / 0.3);
    const night = THREE.MathUtils.clamp(-elev * 2.5, 0, 1);
    this.grade.uniforms.uTint.value.set(
      1 + golden * 0.05 - night * 0.035,
      1 + golden * 0.005 - night * 0.005,
      1 - golden * 0.05 + night * 0.045
    );
    this.grade.uniforms.uTime.value = elapsedSec;
    if (this.bloom) {
      // Sunlit pavement must not glow by day; at night windows and lamps should.
      this.bloom.threshold = THREE.MathUtils.lerp(2.4, 1.5, THREE.MathUtils.clamp(0.5 - elev * 2, 0, 1));
    }
    this.composer.render();
  }

  public dispose(): void {
    this.bloom?.dispose();
    this.output.dispose();
    this.grade.dispose();
    this.composer.dispose();
  }
}
