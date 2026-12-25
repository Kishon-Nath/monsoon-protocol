import * as THREE from 'three';
import { clamp, degToRad, lerp } from '../core/math.ts';
import type { WeatherState } from '../core/types.ts';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uStormFactor;
  uniform float uLightning;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += vnoise(p) * a;
      p *= 2.04;
      a *= 0.5;
    }
    return s;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);
    // Rich cerulean zenith dipping down toward the horizon line (Far Cry 3 look)
    vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.34));
    vec3 midBlue = mix(vec3(0.18, 0.58, 0.88), vec3(0.22, 0.28, 0.38), uStormFactor);
    col = mix(col, midBlue, smoothstep(0.06, 0.28, h) * (1.0 - smoothstep(0.28, 0.82, h)) * (1.0 - uStormFactor * 0.45));

    // Procedural tropical cumulus / storm clouds
    if (dir.y > 0.02) {
      vec2 cloudUV = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * (0.012 + uStormFactor * 0.045), uTime * 0.008);
      float c = fbm(cloudUV);
      float coverage = mix(0.58, 0.30, uStormFactor);
      float cloudMask = smoothstep(coverage, coverage + 0.26, c) * smoothstep(0.02, 0.16, dir.y);
      vec3 cloudLit = mix(vec3(1.0, 0.99, 0.95), vec3(0.32, 0.39, 0.46), uStormFactor);
      vec3 cloudShade = mix(mix(uZenithColor, vec3(0.84, 0.89, 0.95), 0.55), vec3(0.10, 0.15, 0.22), uStormFactor);
      vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.42, 0.82, c));
      col = mix(col, cloudCol, cloudMask * mix(0.68, 0.92, uStormFactor));
    }

    // Warm golden horizon haze concentrated toward the sun side
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float horizonBand = 1.0 - smoothstep(0.0, 0.24, h);
    col += uSunColor * horizonBand * (0.14 + pow(sunDot, 3.0) * 0.35) * (1.0 - uStormFactor * 0.9);

    // Sun disc + Mie atmospheric halo
    float sunGlow = pow(sunDot, 16.0) * 0.62 * (1.0 - uStormFactor * 0.82);
    float sunDisc = smoothstep(0.9980, 0.9994, sunDot) * 2.4 * (1.0 - uStormFactor * 0.9);
    col += uSunColor * (sunGlow + sunDisc);

    // Monsoon lightning sky spike
    col += vec3(0.55, 0.72, 1.0) * uLightning * 0.95;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class WeatherVisuals {
  public readonly skyMesh: THREE.Mesh;
  public readonly skyMaterial: THREE.ShaderMaterial;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly viewSunLight: THREE.DirectionalLight;
  public readonly viewHemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;

  private readonly pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvPhase = -1;

  private readonly goldenZenith = new THREE.Color('#1468A8');
  private readonly goldenHorizon = new THREE.Color('#F7D49A');
  private readonly goldenSun = new THREE.Color('#FFE4B0');

  private readonly sunsetZenith = new THREE.Color('#2B2D5C');
  private readonly sunsetHorizon = new THREE.Color('#E86A33');
  private readonly sunsetSun = new THREE.Color('#FF964A');

  private readonly stormZenith = new THREE.Color('#1A2636');
  private readonly stormHorizon = new THREE.Color('#3B4F5C');
  private readonly stormSun = new THREE.Color('#A7C4DE');

  private readonly tmpZenith = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpSun = new THREE.Color();
  private readonly tmpSunDir = new THREE.Vector3();

  constructor(
    renderer: THREE.WebGLRenderer,
    mainScene: THREE.Scene,
    viewmodelScene: THREE.Scene,
    shadowMapSize: number,
  ) {
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uZenithColor: { value: this.goldenZenith.clone() },
        uHorizonColor: { value: this.goldenHorizon.clone() },
        uSunColor: { value: this.goldenSun.clone() },
        uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.6).normalize() },
        uStormFactor: { value: 0 },
        uLightning: { value: 0 },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), this.skyMaterial);
    this.skyMesh.renderOrder = -10;
    mainScene.add(this.skyMesh);

    // Single Sun DirectionalLight (intensity 2.95 Golden Hour, casts shadows!)
    this.sunLight = new THREE.DirectionalLight(this.goldenSun.getHex(), 2.95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 300;
    const d = 105;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    mainScene.add(this.sunLight);
    mainScene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#7FC4F2', '#5B5138', 1.15);
    mainScene.add(this.hemiLight);

    // Viewmodel scene synced lights (no shadows needed)
    this.viewSunLight = new THREE.DirectionalLight(this.goldenSun.getHex(), 2.4);
    this.viewSunLight.position.set(1.8, 2.6, 2.2);
    viewmodelScene.add(this.viewSunLight);
    this.viewHemiLight = new THREE.HemisphereLight('#9FD3F7', '#4B4432', 1.25);
    viewmodelScene.add(this.viewHemiLight);

    this.fog = new THREE.FogExp2('#EBD2AB', 0.0034);
    mainScene.fog = this.fog;
    mainScene.background = this.goldenHorizon.clone();

    this.bakeEnvironment(mainScene, 0);
  }

  public setShadowMapSize(size: number): void {
    if (this.sunLight.shadow.mapSize.x === size) return;
    this.sunLight.shadow.mapSize.set(size, size);
    this.sunLight.shadow.map?.dispose();
    this.sunLight.shadow.map = null;
  }

  public bakeEnvironment(mainScene: THREE.Scene, phaseKey: number): void {
    if (this.lastEnvPhase === phaseKey && this.envRT) return;
    this.lastEnvPhase = phaseKey;

    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 16, 10);
    const domeMat = this.skyMaterial.clone();
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    const prev = this.envRT;
    this.envRT = this.pmremGenerator.fromScene(envScene, 0.04);
    mainScene.environment = this.envRT.texture;
    mainScene.environmentIntensity = phaseKey >= 2 ? 0.52 : 0.72;

    domeGeo.dispose();
    domeMat.dispose();
    prev?.dispose();
  }

  public update(
    weather: WeatherState,
    elapsed: number,
    playerPos: THREE.Vector3,
    mainScene: THREE.Scene,
  ): void {
    const b = weather.blend;
    const sunsetT = clamp(b, 0, 1);
    const stormT = clamp(b - 1, 0, 1);

    this.tmpZenith
      .copy(this.goldenZenith)
      .lerp(this.sunsetZenith, sunsetT)
      .lerp(this.stormZenith, stormT);
    this.tmpHorizon
      .copy(this.goldenHorizon)
      .lerp(this.sunsetHorizon, sunsetT)
      .lerp(this.stormHorizon, stormT);
    this.tmpSun
      .copy(this.goldenSun)
      .lerp(this.sunsetSun, sunsetT)
      .lerp(this.stormSun, stormT);

    const elev = degToRad(weather.sunElevationDeg);
    const az = degToRad(weather.sunAzimuthDeg);
    this.tmpSunDir.set(
      Math.cos(elev) * Math.sin(az),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(az),
    ).normalize();

    this.skyMesh.position.set(playerPos.x, 0, playerPos.z);
    this.skyMaterial.uniforms.uZenithColor.value.copy(this.tmpZenith);
    this.skyMaterial.uniforms.uHorizonColor.value.copy(this.tmpHorizon);
    this.skyMaterial.uniforms.uSunColor.value.copy(this.tmpSun);
    this.skyMaterial.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.skyMaterial.uniforms.uStormFactor.value = weather.stormFactor;
    this.skyMaterial.uniforms.uLightning.value = weather.lightningFlash;
    this.skyMaterial.uniforms.uTime.value = elapsed;

    // Lightning flash spikes sun light in blue-white
    const flash = weather.lightningFlash;
    const lightColor = this.tmpSun.clone();
    if (flash > 0.01) {
      lightColor.lerp(new THREE.Color('#DCEBFF'), flash * 0.85);
    }

    this.sunLight.color.copy(lightColor);
    this.sunLight.intensity = weather.sunIntensity + flash * 3.8;
    this.sunLight.position.copy(this.tmpSunDir).multiplyScalar(145).add(new THREE.Vector3(0, 0, 0));
    this.sunLight.target.position.set(0, 0, 0);

    // Sync hemisphere lights
    this.hemiLight.color.copy(this.tmpZenith).lerp(new THREE.Color('#B5DDF5'), 0.45);
    this.hemiLight.groundColor.set('#5B5138').lerp(new THREE.Color('#222A32'), stormT);
    this.hemiLight.intensity = lerp(1.15, 0.72, stormT) + flash * 0.9;

    // Sync viewmodel scene lighting so gun/bow reacts naturally to Golden/Sunset/Lightning!
    this.viewSunLight.color.copy(lightColor);
    this.viewSunLight.intensity = Math.min(3.6, weather.sunIntensity * 0.82 + flash * 2.2);
    this.viewHemiLight.color.copy(this.hemiLight.color);
    this.viewHemiLight.groundColor.copy(this.hemiLight.groundColor);
    this.viewHemiLight.intensity = this.hemiLight.intensity * 1.1;

    // Fog & background
    this.fog.color.copy(this.tmpHorizon);
    if (flash > 0.01) {
      this.fog.color.lerp(new THREE.Color('#B9D2EE'), flash * 0.45);
    }
    this.fog.density = lerp(lerp(0.0034, 0.0052, sunsetT), 0.0098, stormT);
    if (mainScene.background instanceof THREE.Color) {
      mainScene.background.copy(this.fog.color);
    }

    // Re-bake sky PMREM once per completed weather phase transition
    const roundedPhase = Math.round(clamp(b, 0, 2));
    if (Math.abs(b - roundedPhase) < 0.04 && roundedPhase !== this.lastEnvPhase) {
      this.bakeEnvironment(mainScene, roundedPhase);
    }
  }

  public getSunDir(): THREE.Vector3 {
    return this.tmpSunDir;
  }

  public getSunColor(): THREE.Color {
    return this.tmpSun;
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMaterial.dispose();
    this.envRT?.dispose();
    this.pmremGenerator.dispose();
  }
}
