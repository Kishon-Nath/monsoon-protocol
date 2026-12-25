import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BASE_FOV, QUALITY_PRESETS } from '../core/constants.ts';
import type { QualityPreset } from '../core/types.ts';

/**
 * Dual-pass WebGL renderer with ACESFilmic tone mapping, PCFShadowMap,
 * EffectComposer (Main + Viewmodel clearDepth + UnrealBloomPass + OutputPass),
 * and direct dual-pass fallback when Bloom is disabled on LOW preset.
 */
export class DualPassRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly mainScene: THREE.Scene;
  public readonly viewmodelScene: THREE.Scene;
  public readonly mainCamera: THREE.PerspectiveCamera;
  public readonly viewmodelCamera: THREE.PerspectiveCamera;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private quality: QualityPreset;
  private width = 1280;
  private height = 720;
  private contextLost = false;
  private onContextRestoredCb: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, initialQuality: QualityPreset) {
    this.quality = initialQuality;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // Modern Three.js r182+ (never PCFSoftShadowMap)
    this.renderer.autoClear = false;

    this.mainScene = new THREE.Scene();
    this.viewmodelScene = new THREE.Scene();

    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    this.width = w;
    this.height = h;

    this.mainCamera = new THREE.PerspectiveCamera(BASE_FOV, w / h, 0.12, 620);
    this.viewmodelCamera = new THREE.PerspectiveCamera(62, w / h, 0.04, 10);

    this.applyQuality(initialQuality);
    this.resize(w, h);

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  public setOnContextRestored(cb: () => void): void {
    this.onContextRestoredCb = cb;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.rebuildComposer();
    this.onContextRestoredCb?.();
  };

  public applyQuality(preset: QualityPreset): void {
    this.quality = preset;
    const spec = QUALITY_PRESETS[preset];
    const dpr = Math.min(window.devicePixelRatio || 1, spec.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.rebuildComposer();
  }

  private rebuildComposer(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomPass = null;
    }

    const spec = QUALITY_PRESETS[this.quality];
    if (!spec.bloomEnabled) return;

    const composer = new EffectComposer(this.renderer);
    const mainPass = new RenderPass(this.mainScene, this.mainCamera);
    mainPass.clear = true;
    mainPass.clearDepth = true;
    composer.addPass(mainPass);

    const viewPass = new RenderPass(this.viewmodelScene, this.viewmodelCamera);
    viewPass.clear = false;
    viewPass.clearDepth = true;
    composer.addPass(viewPass);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      spec.bloomStrength,
      spec.bloomRadius,
      spec.bloomThreshold,
    );
    composer.addPass(bloomPass);

    // Mandatory final OutputPass for ACES Filmic tone mapping + sRGB conversion
    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    composer.setSize(this.width, this.height);
    composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer = composer;
    this.bloomPass = bloomPass;
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const aspect = this.width / this.height;
    this.mainCamera.aspect = aspect;
    this.mainCamera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();

    const spec = QUALITY_PRESETS[this.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, spec.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);

    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(this.width, this.height);
      if (this.bloomPass) {
        this.bloomPass.setSize(this.width, this.height);
      }
    }
  }

  public render(): void {
    if (this.contextLost) return;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.render(this.mainScene, this.mainCamera);
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
    }
  }

  public getStats(): { calls: number; triangles: number; geometries: number; textures: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  public dispose(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
