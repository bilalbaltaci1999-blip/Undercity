import * as THREE from 'three';

/** Adds world-space puddles to a road material; visible only as uWetness rises. */
export function addPuddles(material: THREE.MeshStandardMaterial, uWetness: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPuddlePos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 puddleWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          puddleWorld = instanceMatrix * puddleWorld;
        #endif
        vPuddlePos = (modelMatrix * puddleWorld).xz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWetness;
        varying vec2 vPuddlePos;
        float puddleHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float puddleNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(puddleHash(i), puddleHash(i + vec2(1.0, 0.0)), u.x),
                     mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 puddleUv = mod(vPuddlePos, 2048.0);
        float puddle = smoothstep(0.50, 0.68,
          puddleNoise(puddleUv * 0.16) * 0.7 + puddleNoise(puddleUv * 0.55) * 0.3) * uWetness;
        roughnessFactor = mix(roughnessFactor, 0.035, puddle);
        diffuseColor.rgb *= 1.0 - 0.35 * puddle;`
      );
  };
  material.customProgramCacheKey = () => 'undercity-puddles-v1';
}
