import * as THREE from 'three';
import { WATER_LEVEL, WORLD_HALF, WORLD_SIZE } from '../core/constants.ts';

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWaveIntensity;
  uniform int uOctaves;
  varying vec3 vWorldPos;
  varying float vWaveHeight;
  varying vec3 vWaveNormal;

  vec3 gerstner(vec2 pos, vec2 dir, float amp, float freq, float speed, inout vec3 tangent, inout vec3 binormal) {
    float k = 6.28318 * freq;
    float f = k * (dot(dir, pos) - speed * uTime);
    float steep = clamp(0.28 * uWaveIntensity, 0.0, 0.65);
    float a = amp * uWaveIntensity;
    tangent += vec3(-dir.x * dir.x * (steep * sin(f)), dir.x * (steep * cos(f)), -dir.x * dir.y * (steep * sin(f)));
    binormal += vec3(-dir.x * dir.y * (steep * sin(f)), dir.y * (steep * cos(f)), -dir.y * dir.y * (steep * sin(f)));
    return vec3(dir.x * a * cos(f), a * sin(f), dir.y * a * cos(f));
  }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    vec3 disp = vec3(0.0);

    disp += gerstner(wp.xz, normalize(vec2(0.85, 0.52)), 0.16, 0.045, 2.2, tangent, binormal);
    disp += gerstner(wp.xz, normalize(vec2(-0.62, 0.78)), 0.11, 0.075, 2.8, tangent, binormal);
    if (uOctaves >= 3) {
      disp += gerstner(wp.xz, normalize(vec2(0.32, -0.94)), 0.08, 0.12, 3.1, tangent, binormal);
    }
    if (uOctaves >= 4) {
      disp += gerstner(wp.xz, normalize(vec2(-0.92, -0.35)), 0.06, 0.19, 3.6, tangent, binormal);
    }
    if (uOctaves >= 5) {
      disp += gerstner(wp.xz, normalize(vec2(0.54, 0.84)), 0.04, 0.28, 4.2, tangent, binormal);
    }
    if (uOctaves >= 6) {
      disp += gerstner(wp.xz, normalize(vec2(-0.25, 0.96)), 0.03, 0.42, 4.8, tangent, binormal);
    }

    wp.xyz += disp;
    vWorldPos = wp.xyz;
    vWaveHeight = disp.y;
    vWaveNormal = normalize(cross(binormal, tangent));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform sampler2D uHeightMap;
  uniform float uWaterLevel;
  uniform float uWorldSize;
  uniform float uWorldHalf;
  uniform float uTime;
  uniform float uStormFactor;
  uniform float uLightning;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform int uOctaves;

  varying vec3 vWorldPos;
  varying float vWaveHeight;
  varying vec3 vWaveNormal;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // Map world (x, z) to baked 280x280 heightmap UV [0, 1]
    vec2 hmUV = (vWorldPos.xz + uWorldHalf) / uWorldSize;
    float inBounds = step(0.0, hmUV.x) * step(hmUV.x, 1.0) * step(0.0, hmUV.y) * step(hmUV.y, 1.0);
    float encodedH = texture2D(uHeightMap, clamp(hmUV, 0.0, 1.0)).r;
    // Decoded terrain height y in [-10, +30]
    float terrainY = mix(-10.0, 30.0, encodedH);
    terrainY = mix(-8.0, terrainY, inBounds);

    float depth = max(0.0, uWaterLevel - terrainY);

    // Crystal shallow turquoise (#20D3C2) blending to deep tropical cobalt (#073860)
    vec3 shallowCol = mix(vec3(0.125, 0.827, 0.761), vec3(0.10, 0.34, 0.38), uStormFactor * 0.78);
    vec3 deepCol = mix(vec3(0.027, 0.220, 0.376), vec3(0.025, 0.08, 0.14), uStormFactor * 0.82);
    float depthBlend = smoothstep(0.0, 7.2, depth);
    vec3 waterCol = mix(shallowCol, deepCol, depthBlend);

    // Subtle refraction tint near sandbars on higher quality tiers
    if (uOctaves >= 6 && depth < 2.2) {
      waterCol = mix(vec3(0.55, 0.78, 0.68), waterCol, smoothstep(0.15, 2.2, depth));
    }

    // Fine scrolling ripple normal perturbation
    float rip1 = noise(vWorldPos.xz * 0.42 + vec2(uTime * 0.65, -uTime * 0.35));
    float rip2 = noise(vWorldPos.xz * 0.88 - vec2(uTime * 0.48, uTime * 0.52));
    vec3 N = normalize(vWaveNormal + vec3((rip1 - 0.5) * 0.22, 0.0, (rip2 - 0.5) * 0.22));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);

    // Fresnel sky reflection + specular sun glints
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
    vec3 skyReflect = mix(vec3(0.45, 0.72, 0.90), vec3(0.18, 0.25, 0.33), uStormFactor);
    skyReflect += vec3(0.45, 0.62, 0.85) * uLightning * 0.7;
    waterCol = mix(waterCol, skyReflect, fresnel * 0.55);

    float specPower = mix(96.0, 42.0, uStormFactor);
    float spec = pow(max(dot(N, H), 0.0), specPower) * mix(1.5, 0.55, uStormFactor);
    waterCol += uSunColor * spec + vec3(0.65, 0.82, 1.0) * spec * uLightning * 2.0;

    // Heightmap-driven animated shoreline surf foam where depth < 0.85m
    float foamNoise = noise(vWorldPos.xz * 0.8 + vec2(uTime * 0.3, uTime * 0.25));
    float shoreBand = 1.0 - smoothstep(0.0, 0.85, depth);
    float waveLines = sin(depth * 15.0 - uTime * (3.0 + uStormFactor * 2.2) + foamNoise * 3.8) * 0.5 + 0.5;
    float shoreFoam = shoreBand * smoothstep(0.32, 0.72, waveLines + shoreBand * 0.52);

    // Storm whitecaps on wave crests
    float whitecap = 0.0;
    if (uOctaves >= 5) {
      whitecap = smoothstep(0.28, 0.62, vWaveHeight + (foamNoise - 0.5) * 0.14) * mix(0.08, 0.68, uStormFactor);
    }

    vec3 foamCol = mix(vec3(0.95, 0.98, 1.0), vec3(0.76, 0.84, 0.90), uStormFactor * 0.45);
    float totalFoam = clamp(shoreFoam * 0.92 + whitecap, 0.0, 1.0);
    waterCol = mix(waterCol, foamCol, totalFoam);

    // Crisp feathered shoreline alpha
    float alpha = mix(0.55, 0.94, smoothstep(0.0, 1.8, depth));
    alpha = max(alpha, totalFoam * 0.92);

    // Exponential fog blend matching main scene
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(waterCol, alpha);
  }
`;

export class OceanSurface {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  constructor(heightMapTex: THREE.DataTexture, octaves: number) {
    const geo = new THREE.PlaneGeometry(540, 540, 160, 160);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: {
        uHeightMap: { value: heightMapTex },
        uWaterLevel: { value: WATER_LEVEL },
        uWorldSize: { value: WORLD_SIZE },
        uWorldHalf: { value: WORLD_HALF },
        uTime: { value: 0 },
        uWaveIntensity: { value: 1.0 },
        uOctaves: { value: octaves },
        uStormFactor: { value: 0.0 },
        uLightning: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.6).normalize() },
        uSunColor: { value: new THREE.Color('#FFE4B0') },
        uFogColor: { value: new THREE.Color('#EBD2AB') },
        uFogDensity: { value: 0.0034 },
      },
      transparent: true,
      depthWrite: true,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = WATER_LEVEL;
    this.mesh.receiveShadow = false;
  }

  public setOctaves(octaves: number): void {
    this.material.uniforms.uOctaves.value = octaves;
  }

  public update(
    elapsed: number,
    waveIntensity: number,
    stormFactor: number,
    lightning: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fog: THREE.FogExp2,
  ): void {
    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uWaveIntensity.value = waveIntensity;
    this.material.uniforms.uStormFactor.value = stormFactor;
    this.material.uniforms.uLightning.value = lightning;
    this.material.uniforms.uSunDir.value.copy(sunDir);
    this.material.uniforms.uSunColor.value.copy(sunColor);
    this.material.uniforms.uFogColor.value.copy(fog.color);
    this.material.uniforms.uFogDensity.value = fog.density;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
