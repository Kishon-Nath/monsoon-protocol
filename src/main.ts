import './styles/hud.css';
import './styles/touch.css';

import * as THREE from 'three';
import { Timer } from 'three';
import { SoundEngine } from './audio/soundEngine.ts';
import { QUALITY_PRESETS } from './core/constants.ts';
import { loadSettings, saveSettings } from './core/settings.ts';
import type { ControlMode, QualityPreset, SettingsData } from './core/types.ts';
import { EnemyManager } from './gameplay/enemyAI.ts';
import { MissionManager } from './gameplay/missionManager.ts';
import { PlayerController } from './gameplay/playerController.ts';
import { ReconDroneManager } from './gameplay/reconDroneAI.ts';
import { WeaponViewmodels } from './gameplay/weapons.ts';
import { OceanSurface } from './graphics/oceanShader.ts';
import { ParticleSystem } from './graphics/particles.ts';
import { createPBRTextureLibrary } from './graphics/pbrTextures.ts';
import { DualPassRenderer } from './graphics/renderer.ts';
import { WeatherVisuals } from './graphics/weatherVisuals.ts';
import { InputManager } from './input/inputManager.ts';
import { HUDController } from './ui/hudController.ts';
import { buildIslandTerrain } from './world/islandTerrain.ts';
import { buildLandmarks } from './world/landmarksBuilder.ts';
import { createWorldLayout } from './world/levelBlueprint.ts';
import { NavGrid } from './world/navGrid.ts';
import { VegetationSystem } from './world/vegetation.ts';

declare global {
  interface Window {
    __MONSOON_DEBUG__?: {
      getState: () => {
        mode: string;
        quality: QualityPreset;
        phase: number;
        extractedCores: number;
        fps: number;
        calls: number;
        triangles: number;
        player: { x: number; y: number; z: number; yaw: number; hp: number };
        activeWeapon: string;
        usingTouch: boolean;
      };
      setQuality: (q: QualityPreset) => void;
      extractNextCore: () => void;
      startMission: () => void;
      pauseMission: () => void;
      resumeMission: () => void;
    };
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  const touchRoot = document.getElementById('touch-root');
  const modalRoot = document.getElementById('modal-root');

  if (!canvas || !hudRoot || !touchRoot || !modalRoot) {
    throw new Error('Missing required game DOM containers');
  }

  const settings: SettingsData = loadSettings();

  // Audio
  const audio = new SoundEngine();
  audio.setVolume(settings.volume);

  // Dual-pass renderer (PCFShadowMap, ACESFilmic, EffectComposer + OutputPass)
  const dualRenderer = new DualPassRenderer(canvas, settings.quality);
  const { mainScene, viewmodelScene, mainCamera } = dualRenderer;

  // Procedural PBR texture library
  const initialTexSize = QUALITY_PRESETS[settings.quality].textureSize;
  const textures = createPBRTextureLibrary(initialTexSize);

  // Weather, Sky Dome & Sun/Hemisphere/PMREM Lighting
  const weatherVisuals = new WeatherVisuals(
    dualRenderer.renderer,
    mainScene,
    viewmodelScene,
    QUALITY_PRESETS[settings.quality].shadowMapSize,
  );

  // Static level layout + baked A* navigation grid
  const layout = createWorldLayout();
  const navGrid = new NavGrid();
  navGrid.bakeFromWorld(layout.colliders, layout.platforms);

  // Terrain mesh + 256x256 baked linear heightmap DataTexture
  const terrain = buildIslandTerrain(textures);
  mainScene.add(terrain.mesh);

  // Heightmap-driven GLSL Ocean Shader
  const ocean = new OceanSurface(
    terrain.heightMapTex,
    QUALITY_PRESETS[settings.quality].oceanOctaves,
  );
  mainScene.add(ocean.mesh);

  // Curved palms, ferns, mossy boulders, stealth tall grass
  const vegetation = new VegetationSystem(mainScene, textures, settings.quality);

  // Detailed multi-part landmarks (Shipwreck, Ruins, Radar Tower, Pier, Boat, Cores, Barrels)
  const landmarks = buildLandmarks(mainScene, textures, layout);

  // Pooled GPU Particles (rain, pollen, explosions, tracers, emerald flare)
  const particles = new ParticleSystem(mainScene, QUALITY_PRESETS[settings.quality].rainCount);

  // Gameplay actors
  const player = new PlayerController();
  player.reset(layout.platforms);
  const weapons = new WeaponViewmodels(viewmodelScene, textures);
  const enemies = new EnemyManager(mainScene, navGrid, layout.platforms);
  const drones = new ReconDroneManager(mainScene);
  const mission = new MissionManager(
    mainScene,
    mainCamera,
    layout,
    player,
    weapons,
    enemies,
    drones,
    particles,
    audio,
  );

  // Cross-device Input Manager
  const input = new InputManager(canvas, touchRoot, settings.controlMode, () => audio.unlock());

  // Apply live Graphics Quality Tier (unrestricted on ALL devices!)
  const applyQuality = (q: QualityPreset): void => {
    settings.quality = q;
    saveSettings(settings);
    const spec = QUALITY_PRESETS[q];
    dualRenderer.applyQuality(q);
    weatherVisuals.setShadowMapSize(spec.shadowMapSize);
    ocean.setOctaves(spec.oceanOctaves);
    vegetation.rebuild(q);
    particles.setRainCount(spec.rainCount);
    hud.updateSettings(settings);
  };

  const applyControlMode = (mode: ControlMode): void => {
    settings.controlMode = mode;
    saveSettings(settings);
    input.setControlMode(mode);
    hud.updateSettings(settings);
    hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());
  };

  const startMission = (): void => {
    audio.unlock();
    mission.startNewMission();
    landmarks.reset();
    input.setGameplayActive(true);
    input.requestPointerLock();
    hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());
  };

  const resumeMission = (): void => {
    audio.unlock();
    if (mission.mode === 'paused') {
      mission.mode = 'playing';
      input.setGameplayActive(true);
      input.requestPointerLock();
      hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());
    }
  };

  const pauseMission = (): void => {
    if (mission.mode === 'playing') {
      mission.mode = 'paused';
      input.setGameplayActive(false);
      hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());
    }
  };

  // Tactical HUD & Modals
  const hud = new HUDController(hudRoot, modalRoot, settings, {
    onStart: startMission,
    onResume: resumeMission,
    onRestart: startMission,
    onQualityChange: applyQuality,
    onControlModeChange: applyControlMode,
    onSensitivityChange: (v) => {
      settings.sensitivity = v;
      saveSettings(settings);
    },
    onVolumeChange: (v) => {
      settings.volume = v;
      audio.setVolume(v);
      saveSettings(settings);
    },
  });
  hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());

  // WebGL context-restored recovery
  dualRenderer.setOnContextRestored(() => {
    weatherVisuals.bakeEnvironment(mainScene, Math.round(mission.weather.blend));
  });

  // Resize observer respecting CSS pixel dimensions
  const handleResize = (): void => {
    const rect = canvas.getBoundingClientRect();
    dualRenderer.resize(rect.width || window.innerWidth, rect.height || window.innerHeight);
    hud.updatePortraitBanner(input.isUsingTouch());
  };
  window.addEventListener('resize', handleResize);
  handleResize();

  // Modern Three.js r188+ Timer (never deprecated THREE.Clock!)
  const timer = new Timer();
  timer.connect(document);

  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;
  const playerVec = new THREE.Vector3();

  // Lightweight inspection bridge for automated DevTools audit
  window.__MONSOON_DEBUG__ = {
    getState: () => {
      const stats = dualRenderer.getStats();
      return {
        mode: mission.mode,
        quality: settings.quality,
        phase: mission.weather.phase,
        extractedCores: mission.extractedCores,
        fps: currentFps,
        calls: stats.calls,
        triangles: stats.triangles,
        player: {
          x: Number(player.x.toFixed(2)),
          y: Number(player.y.toFixed(2)),
          z: Number(player.z.toFixed(2)),
          yaw: Number(player.yaw.toFixed(2)),
          hp: Math.round(player.hp),
        },
        activeWeapon: weapons.activeWeapon,
        usingTouch: input.isUsingTouch(),
      };
    },
    setQuality: applyQuality,
    extractNextCore: () => {
      const next = layout.cores.find((c) => !c.extracted);
      if (next) mission.onCoreExtracted(next.id);
    },
    startMission,
    pauseMission,
    resumeMission,
  };

  // Main render/simulation loop
  dualRenderer.renderer.setAnimationLoop(() => {
    timer.update(); // NO arguments per Three.js modern Timer rule
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05);
    const elapsed = timer.getElapsed();

    // Smooth FPS counter
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const inputState = input.poll();
    if (inputState.pausePressed) {
      if (mission.mode === 'playing') pauseMission();
      else if (mission.mode === 'paused') resumeMission();
    }

    const prevMode = mission.mode;
    mission.update(dt, elapsed, inputState, settings.sensitivity, settings.invertY);
    if (mission.mode !== prevMode) {
      input.setGameplayActive(mission.mode === 'playing');
      hud.renderMode(mission.mode, mission.lastResult, input.isUsingTouch());
    }

    // Visual systems update
    playerVec.set(player.x, player.y, player.z);
    weatherVisuals.update(mission.weather, elapsed, mainCamera.position, mainScene);
    ocean.update(
      elapsed,
      mission.weather.waveIntensity,
      mission.weather.stormFactor,
      mission.weather.lightningFlash,
      weatherVisuals.getSunDir(),
      weatherVisuals.getSunColor(),
      weatherVisuals.fog,
    );
    vegetation.update(elapsed, mission.weather.windStrength);
    landmarks.update(
      dt,
      elapsed,
      layout.cores,
      layout.barrels,
      layout.crates,
      mission.extractActive,
      mission.extractTimer,
      mission.mode === 'extracting_cinematic',
      Math.min(1, mission.cinematicTimer / 2.4),
    );
    particles.update(
      dt,
      elapsed,
      mainCamera.position,
      mission.weather.rainIntensity,
      mission.weather.windStrength,
    );

    // Sync viewmodel visibility in menu/pause/cinematic
    if (mission.mode === 'menu' || mission.mode === 'extracting_cinematic') {
      weapons.root.visible = false;
    }

    // Dual-pass render
    dualRenderer.render();

    // Update HUD & Mobile touch sync
    if (mission.mode === 'playing') {
      const rect = canvas.getBoundingClientRect();
      const markers = mission.projectTagMarkers(rect.width || window.innerWidth, rect.height || window.innerHeight);
      const rStats = dualRenderer.getStats();
      hud.updateGameplayHUD({
        yaw: player.yaw,
        weather: mission.weather,
        extractedCores: mission.extractedCores,
        extractActive: mission.extractActive,
        extractTimer: mission.extractTimer,
        bannerText: mission.alertBannerText,
        bannerTimer: mission.alertBannerTimer,
        hp: player.hp,
        syringes: player.syringes,
        crouching: player.crouching,
        inTallGrass: player.inTallGrass,
        binoculars: player.binoculars,
        rangefinderDist: mission.rangefinderDist,
        maxAwareness: enemies.getMaxAwareness(),
        hitMarkerTimer: mission.hitMarkerTimer,
        hitMarkerHeadshot: mission.hitMarkerHeadshot,
        damageFlash: player.damageFlash,
        healFlash: player.healFlash,
        activeWeapon: weapons.activeWeapon,
        ammo: weapons.ammo,
        reloading: weapons.reloadTimer > 0,
        contextPrompt: mission.contextPrompt,
        killFeed: mission.killFeed,
        markers,
        fps: currentFps,
        drawCalls: rStats.calls,
      });
      input.syncTouchHUD(
        weapons.activeWeapon,
        player.syringes,
        player.crouching,
        player.binoculars,
        mission.contextPrompt,
      );
    }
  });
}

bootstrap();
