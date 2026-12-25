import * as THREE from 'three';
import {
  BARREL_CHAIN_DELAY,
  CORE_EXTRACT_RANGE,
  CORE_EXTRACT_TIME,
  DRONE_ALERT_RADIUS,
  EXTRACTION_COUNTDOWN,
  EXTRACTION_TRIGGER,
  EXTRACTION_TRIGGER_RADIUS,
  RESUPPLY_COOLDOWN,
  RESUPPLY_RANGE,
  TAKEDOWN_RANGE,
  WEAPON_ORDER,
  WEAPON_SPECS,
} from '../core/constants.ts';
import {
  computeBarrelSplashDamage,
  computeMissionRank,
  computeWeaponDamage,
  createInitialWeatherState,
  updateWeatherState,
} from '../core/logic.ts';
import { clamp, degToRad, mulberry32 } from '../core/math.ts';
import { loadBestTime, saveBestTime } from '../core/settings.ts';
import type {
  ArrowProjectile,
  ContextPrompt,
  GameMode,
  InputState,
  MissionResult,
  PlayerStats,
  TagMarkerScreen,
  WeatherState,
} from '../core/types.ts';
import type { SoundEngine } from '../audio/soundEngine.ts';
import type { ParticleSystem } from '../graphics/particles.ts';
import { raycastWorldHitDist } from '../world/collision.ts';
import type { WorldLayoutData } from '../world/levelBlueprint.ts';
import type { EnemyManager } from './enemyAI.ts';
import type { PlayerController } from './playerController.ts';
import type { ReconDroneManager } from './reconDroneAI.ts';
import type { WeaponViewmodels } from './weapons.ts';

export interface KillFeedItem {
  id: number;
  text: string;
  ttl: number;
  accent: 'cyan' | 'amber' | 'red' | 'emerald';
}

export class MissionManager {
  public mode: GameMode = 'menu';
  public weather: WeatherState = createInitialWeatherState();
  public extractedCores = 0;
  public extractTimer = EXTRACTION_COUNTDOWN;
  public extractActive = false;
  public cinematicTimer = 0;

  public stats: PlayerStats = this.freshStats();
  public lastResult: MissionResult | null = null;
  public contextPrompt: ContextPrompt = { kind: 'none', label: '', targetId: '', progress: 0 };
  public alertBannerText = '';
  public alertBannerTimer = 0;
  public hitMarkerTimer = 0;
  public hitMarkerHeadshot = false;
  public killFeed: KillFeedItem[] = [];
  public tagProgress = 0;
  public rangefinderDist: number | null = null;
  public missionSeed = 2026;

  private arrows: ArrowProjectile[] = [];
  private arrowMeshes = new Map<number, THREE.Mesh>();
  private nextArrowId = 1;
  private nextFeedId = 1;
  private rand = mulberry32(202655);
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpProj = new THREE.Vector3();
  private readonly arrowGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.72, 6);

  private readonly scene: THREE.Scene;
  private readonly mainCamera: THREE.PerspectiveCamera;
  private readonly layout: WorldLayoutData;
  private readonly player: PlayerController;
  private readonly weapons: WeaponViewmodels;
  private readonly enemies: EnemyManager;
  private readonly drones: ReconDroneManager;
  private readonly particles: ParticleSystem;
  private readonly audio: SoundEngine;

  constructor(
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    layout: WorldLayoutData,
    player: PlayerController,
    weapons: WeaponViewmodels,
    enemies: EnemyManager,
    drones: ReconDroneManager,
    particles: ParticleSystem,
    audio: SoundEngine,
  ) {
    this.scene = scene;
    this.mainCamera = mainCamera;
    this.layout = layout;
    this.player = player;
    this.weapons = weapons;
    this.enemies = enemies;
    this.drones = drones;
    this.particles = particles;
    this.audio = audio;
    this.arrowGeo.rotateX(Math.PI / 2);
  }

  private freshStats(): PlayerStats {
    return {
      shotsFired: 0,
      shotsHit: 0,
      headshots: 0,
      kills: 0,
      stealthTakedowns: 0,
      dronesDestroyed: 0,
      combatAlertsBeforeExtract: 0,
      elapsedTime: 0,
      deaths: 0,
    };
  }

  public startNewMission(): void {
    this.mode = 'playing';
    this.extractedCores = 0;
    this.extractTimer = EXTRACTION_COUNTDOWN;
    this.extractActive = false;
    this.cinematicTimer = 0;
    this.weather = createInitialWeatherState();
    this.stats = this.freshStats();
    this.lastResult = null;
    this.alertBannerText = 'EXTRACT 3 DATA CORES TO SIGNAL BOAT';
    this.alertBannerTimer = 4.2;
    this.hitMarkerTimer = 0;
    this.killFeed = [];
    this.tagProgress = 0;
    this.rand = mulberry32(this.missionSeed);

    for (const c of this.layout.cores) {
      c.extracted = false;
      c.progress = 0;
      c.tagged = false;
    }
    for (const b of this.layout.barrels) {
      b.hp = 45;
      b.exploded = false;
      b.detonateTimer = -1;
      b.tagged = false;
    }
    for (const cr of this.layout.crates) {
      cr.cooldown = 0;
    }
    this.clearArrows();
    this.player.reset(this.layout.platforms);
    this.weapons.reset();
    this.enemies.reset(this.layout.platforms);
    this.drones.reset();
    this.particles.reset();
  }

  private pushFeed(text: string, accent: KillFeedItem['accent']): void {
    this.killFeed.unshift({ id: this.nextFeedId++, text, ttl: 4.0, accent });
    if (this.killFeed.length > 4) this.killFeed.pop();
  }

  private showBanner(text: string, duration = 4.8): void {
    this.alertBannerText = text;
    this.alertBannerTimer = duration;
  }

  /** Mobile-only gentle sticky aim slowdown (OFF on mouse). */
  private computeMobileAimAssistSlow(usingTouch: boolean): number {
    if (!usingTouch) return 1.0;
    this.mainCamera.getWorldPosition(this.tmpOrigin);
    this.mainCamera.getWorldDirection(this.tmpDir);
    const cosLimit = Math.cos(degToRad(4.8));
    for (const g of this.enemies.guards) {
      if (g.state === 'dead') continue;
      this.tmpTarget.set(g.x, g.y + 1.35, g.z).sub(this.tmpOrigin).normalize();
      if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) return 0.55;
    }
    for (const d of this.drones.drones) {
      if (!d.alive) continue;
      this.tmpTarget.set(d.x, d.y, d.z).sub(this.tmpOrigin).normalize();
      if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) return 0.55;
    }
    return 1.0;
  }

  public update(dt: number, elapsed: number, input: InputState, sensitivity: number, invertY: boolean): void {
    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    if (this.alertBannerTimer > 0) this.alertBannerTimer = Math.max(0, this.alertBannerTimer - dt);
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].ttl -= dt;
      if (this.killFeed[i].ttl <= 0) this.killFeed.splice(i, 1);
    }

    // Menu preview camera orbit
    if (this.mode === 'menu') {
      updateWeatherState(this.weather, 0, dt, this.rand);
      const orbitA = elapsed * 0.08;
      this.mainCamera.position.set(
        -52 + Math.cos(orbitA) * 26,
        19.5 + Math.sin(elapsed * 0.25) * 1.4,
        46 + Math.sin(orbitA) * 22,
      );
      this.mainCamera.lookAt(-6, 4.5, 16);
      return;
    }

    // Extraction departure cinematic (2.4s)
    if (this.mode === 'extracting_cinematic') {
      this.cinematicTimer += dt;
      updateWeatherState(this.weather, 3, dt, this.rand);
      const t = Math.min(1, this.cinematicTimer / 2.4);
      this.mainCamera.position.set(32 - t * 24, 6.5 + t * 14, 72 - t * 18);
      this.mainCamera.lookAt(32 + t * 6, 1.5, 76 + t * t * 52);
      if (this.cinematicTimer >= 2.4) {
        this.finishMission(true, 'EXTRACTION CONFIRMED');
      }
      return;
    }

    if (this.mode !== 'playing') return;

    this.stats.elapsedTime += dt;

    // Weather evolution + lightning/thunder
    const wx = updateWeatherState(this.weather, this.extractedCores, dt, this.rand);
    if (wx.thunderTriggered) this.audio.playThunder();

    // Update crate cooldowns
    for (const c of this.layout.crates) {
      if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);
    }

    // Weapon switching
    if (input.weaponSwitch) {
      this.weapons.switchWeapon(input.weaponSwitch);
    } else if (input.weaponScrollDelta !== 0) {
      const idx = WEAPON_ORDER.indexOf(this.weapons.activeWeapon);
      const nextIdx = (idx + Math.sign(input.weaponScrollDelta) + WEAPON_ORDER.length) % WEAPON_ORDER.length;
      this.weapons.switchWeapon(WEAPON_ORDER[nextIdx]);
    }
    if (input.reloadPressed) this.weapons.startReload();

    // Player movement & camera look
    const aimAssistSlow = this.computeMobileAimAssistSlow(input.usingTouch);
    this.player.update(
      dt,
      input,
      this.weapons.activeWeapon,
      sensitivity,
      invertY,
      aimAssistSlow,
      this.layout.colliders,
      this.layout.platforms,
      (surf, sprint) => this.audio.playFootstep(surf, sprint),
      () => this.audio.playHeal(),
    );

    // Apply player transform + recoil + camera shake to mainCamera
    const eye = this.player.getEyePosition();
    const shakeX = (this.rand() - 0.5) * this.player.shakeIntensity * 0.14;
    const shakeY = (this.rand() - 0.5) * this.player.shakeIntensity * 0.14;
    this.mainCamera.position.set(eye.x + shakeX, eye.y + shakeY, eye.z);
    this.mainCamera.rotation.order = 'YXZ';
    this.mainCamera.rotation.y = this.player.yaw + this.player.recoilYawOffset;
    this.mainCamera.rotation.x = clamp(
      this.player.pitch + this.player.recoilPitchOffset,
      -Math.PI * 0.48,
      Math.PI * 0.48,
    );
    this.mainCamera.rotation.z = 0;
    if (Math.abs(this.mainCamera.fov - this.player.currentFov) > 0.05) {
      this.mainCamera.fov = this.player.currentFov;
      this.mainCamera.updateProjectionMatrix();
    }

    // Viewmodel update
    this.weapons.update(
      dt,
      elapsed,
      input.adsHeld,
      this.player.moveSpeed,
      input.lookDeltaX,
      input.lookDeltaY,
      this.player.binoculars,
    );

    // Binoculars rangefinder & target tagging
    if (this.player.binoculars) {
      this.updateBinoculars(dt);
    } else {
      this.rangefinderDist = null;
      this.tagProgress = 0;
    }

    // Weapon Firing (Hitscan for pistol/rifle; draw-release ballistic arrow for bow)
    if (!this.player.binoculars) {
      this.handleWeaponFire(dt, input);
    }

    // Update flying bow arrows
    this.updateArrows(dt);

    // Update chain-reacting fuel barrels
    this.updateBarrels(dt);

    // Contextual Interact: Core hold-extract, Stealth Takedown, Resupply Crate
    const maxExtractProgress = this.handleContextInteract(dt, input);

    // Enemies AI update
    this.enemies.update(
      dt,
      eye,
      this.player.crouching,
      this.player.inTallGrass,
      this.weather.guardSightRange,
      this.weather.stormFactor,
      this.layout.colliders,
      this.layout.platforms,
      (guard, muzzlePos, targetPos, hit) => {
        this.audio.playEnemyShot();
        const end = new THREE.Vector3(targetPos.x, targetPos.y - 0.15, targetPos.z);
        if (!hit) {
          end.x += (this.rand() - 0.5) * 1.8;
          end.y += (this.rand() - 0.5) * 1.1;
          end.z += (this.rand() - 0.5) * 1.8;
        }
        this.particles.spawnTracer(muzzlePos, end, 0xffaa55, 0.08);
        if (hit && this.mode === 'playing') {
          const died = this.player.takeDamage(this.enemies.getGuardBulletDamage(guard.role));
          if (died) {
            this.stats.deaths++;
            this.finishMission(false, 'KILLED IN ACTION');
          }
        }
      },
      () => {
        if (!this.extractActive) this.stats.combatAlertsBeforeExtract++;
        this.pushFeed('HOSTILES ALERTED', 'red');
      },
    );

    // Recon Drones update
    this.drones.update(
      dt,
      eye,
      this.player.crouching,
      this.player.inTallGrass,
      (drone) => {
        this.audio.playDroneAlert();
        const entered = this.enemies.alertGuardsInRadius(
          { x: drone.x, y: drone.y, z: drone.z },
          DRONE_ALERT_RADIUS,
          true,
        );
        if (entered && !this.extractActive) this.stats.combatAlertsBeforeExtract++;
        this.showBanner('DRONE DETECTED YOU — HOSTILES CONVERGING', 3.4);
      },
    );

    // Extraction countdown & boat escape trigger
    if (this.extractActive) {
      this.extractTimer = Math.max(0, this.extractTimer - dt);
      const distToPier = Math.hypot(
        this.player.x - EXTRACTION_TRIGGER.x,
        this.player.z - EXTRACTION_TRIGGER.z,
      );
      if (distToPier < EXTRACTION_TRIGGER_RADIUS) {
        this.mode = 'extracting_cinematic';
        this.cinematicTimer = 0;
        this.audio.playVictorySwell();
        return;
      }
      if (this.extractTimer <= 0) {
        this.finishMission(false, 'EXTRACTION WINDOW EXPIRED');
        return;
      }
    }

    // Dynamic ambient audio beds
    this.audio.updateAmbience(
      dt,
      this.weather.stormFactor,
      this.weather.rainIntensity,
      maxExtractProgress,
    );
  }

  private handleWeaponFire(dt: number, input: InputState): void {
    const id = this.weapons.activeWeapon;
    const spec = WEAPON_SPECS[id];
    const ammo = this.weapons.ammo[id];

    if (id === 'bow') {
      if (input.fireHeld && this.weapons.reloadTimer <= 0 && ammo.mag > 0) {
        if (!this.weapons.isDrawingBow) {
          this.weapons.isDrawingBow = true;
          this.audio.playBowDraw();
        }
        this.weapons.bowDraw = Math.min(1, this.weapons.bowDraw + dt / (spec.drawTime ?? 0.52));
      }
      if (input.fireJustReleased && this.weapons.isDrawingBow) {
        this.weapons.isDrawingBow = false;
        const charge = this.weapons.bowDraw;
        this.weapons.bowDraw = 0;
        if (ammo.mag > 0 && this.weapons.fireCooldown <= 0) {
          ammo.mag--;
          this.stats.shotsFired++;
          this.weapons.fireCooldown = spec.fireInterval;
          this.weapons.triggerFireVisual();
          this.audio.playBowRelease();
          this.spawnBowArrow(charge);
          this.weapons.startReload();
        }
      }
      return;
    }

    const wantsFire = spec.automatic ? input.fireHeld : input.fireJustPressed;
    if (!wantsFire || this.weapons.fireCooldown > 0 || this.weapons.reloadTimer > 0) return;

    if (ammo.mag <= 0) {
      this.weapons.startReload();
      return;
    }

    ammo.mag--;
    this.stats.shotsFired++;
    this.weapons.fireCooldown = spec.fireInterval;
    this.weapons.triggerFireVisual();
    this.player.applyRecoil(spec.recoilPitch, (this.rand() - 0.5) * spec.recoilYaw * 2);

    if (id === 'pistol') this.audio.playPistolShot();
    else this.audio.playRifleShot();

    // Gunshot noise alert radius
    if (spec.alertRadius > 0) {
      const entered = this.enemies.alertGuardsInRadius(
        { x: this.player.x, y: this.player.y, z: this.player.z },
        spec.alertRadius,
        false,
      );
      if (entered && !this.extractActive) this.stats.combatAlertsBeforeExtract++;
    }

    // Spread & mobile aim-assist bullet magnetism (2.5° on touch only)
    this.mainCamera.getWorldPosition(this.tmpOrigin);
    this.mainCamera.getWorldDirection(this.tmpDir);

    if (input.usingTouch) {
      const magCos = Math.cos(degToRad(2.5));
      for (const g of this.enemies.guards) {
        if (g.state === 'dead') continue;
        this.tmpTarget.set(g.x, g.y + 1.38, g.z).sub(this.tmpOrigin).normalize();
        if (this.tmpDir.dot(this.tmpTarget) >= magCos) {
          this.tmpDir.copy(this.tmpTarget);
          break;
        }
      }
    }

    const spreadRad = degToRad(input.adsHeld ? spec.spreadAdsDeg : spec.spreadHipDeg);
    this.tmpDir.x += (this.rand() - 0.5) * spreadRad * 2;
    this.tmpDir.y += (this.rand() - 0.5) * spreadRad * 2;
    this.tmpDir.z += (this.rand() - 0.5) * spreadRad * 2;
    this.tmpDir.normalize();

    this.resolveHitscan(this.tmpOrigin, this.tmpDir, spec.bodyDamage, spec.headshotMult);

    if (ammo.mag === 0 && ammo.reserve > 0) {
      this.weapons.startReload();
    }
  }

  private resolveHitscan(origin: THREE.Vector3, dir: THREE.Vector3, baseDmg: number, hsMult: number): void {
    const maxDist = 140;
    const worldDist = raycastWorldHitDist(origin, dir, maxDist, this.layout.colliders);
    let bestDist = worldDist;
    let hitType: 'none' | 'guard' | 'drone' | 'barrel' = 'none';
    let hitGuardIdx = -1;
    let hitHeadshot = false;
    let hitDroneIdx = -1;
    let hitBarrelId = '';

    // Check Guards (body capsule + head sphere)
    for (let i = 0; i < this.enemies.guards.length; i++) {
      const g = this.enemies.guards[i];
      if (g.state === 'dead') continue;
      // Head sphere check
      const hRes = this.intersectRaySphere(origin, dir, g.x, g.y + 1.66, g.z, 0.28, bestDist);
      if (hRes !== null) {
        bestDist = hRes;
        hitType = 'guard';
        hitGuardIdx = i;
        hitHeadshot = true;
        continue;
      }
      // Body cylinder/spheres check
      const bRes = this.intersectRaySphere(origin, dir, g.x, g.y + 1.05, g.z, 0.48, bestDist);
      if (bRes !== null) {
        bestDist = bRes;
        hitType = 'guard';
        hitGuardIdx = i;
        hitHeadshot = false;
      }
    }

    // Check Recon Drones
    for (let i = 0; i < this.drones.drones.length; i++) {
      const d = this.drones.drones[i];
      if (!d.alive) continue;
      const res = this.intersectRaySphere(origin, dir, d.x, d.y, d.z, 0.95, bestDist);
      if (res !== null) {
        bestDist = res;
        hitType = 'drone';
        hitDroneIdx = i;
        hitHeadshot = false;
      }
    }

    // Check Fuel Barrels
    for (const b of this.layout.barrels) {
      if (b.exploded) continue;
      const res = this.intersectRaySphere(origin, dir, b.x, b.y + 0.62, b.z, 0.62, bestDist);
      if (res !== null) {
        bestDist = res;
        hitType = 'barrel';
        hitBarrelId = b.id;
      }
    }

    const hitPos = origin.clone().addScaledVector(dir, bestDist);
    const tracerStart = origin.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.1, 0));
    this.particles.spawnTracer(tracerStart, hitPos, 0xffe49e, 0.065);

    if (hitType === 'guard' && hitGuardIdx >= 0) {
      const g = this.enemies.guards[hitGuardIdx];
      const dmg = computeWeaponDamage(baseDmg, hsMult, hitHeadshot);
      const res = this.enemies.applyDamage(
        g,
        dmg,
        { x: origin.x, y: origin.y, z: origin.z },
        this.layout.platforms,
      );
      this.stats.shotsHit++;
      this.hitMarkerTimer = 0.16;
      this.hitMarkerHeadshot = hitHeadshot;
      this.particles.spawnImpactSparks(hitPos, hitHeadshot ? 0xff4444 : 0xffcc66, 9);
      if (hitHeadshot) {
        this.stats.headshots++;
        this.audio.playHeadshotDink();
      } else {
        this.audio.playHitConfirm();
      }
      if (res.enteredCombat && !this.extractActive) this.stats.combatAlertsBeforeExtract++;
      if (res.killed) {
        this.stats.kills++;
        this.pushFeed(hitHeadshot ? 'HEADSHOT ELIMINATION' : 'HOSTILE DOWN', hitHeadshot ? 'amber' : 'cyan');
      }
    } else if (hitType === 'drone' && hitDroneIdx >= 0) {
      const d = this.drones.drones[hitDroneIdx];
      const destroyed = this.drones.applyDamage(d, baseDmg);
      this.stats.shotsHit++;
      this.hitMarkerTimer = 0.16;
      this.hitMarkerHeadshot = false;
      this.audio.playHitConfirm();
      this.particles.spawnImpactSparks(hitPos, 0x67e8f9, 10);
      if (destroyed) {
        this.stats.dronesDestroyed++;
        this.audio.playExplosion();
        this.particles.spawnExplosion(new THREE.Vector3(d.x, d.y, d.z));
        this.player.addShake(0.35);
        this.pushFeed('RECON DRONE DESTROYED', 'cyan');
      }
    } else if (hitType === 'barrel') {
      const b = this.layout.barrels.find((item) => item.id === hitBarrelId);
      if (b) {
        b.hp -= baseDmg;
        this.stats.shotsHit++;
        this.hitMarkerTimer = 0.15;
        this.audio.playHitConfirm();
        this.particles.spawnImpactSparks(hitPos, 0xff922b, 8);
        if (b.hp <= 0 && b.detonateTimer < 0) b.detonateTimer = 0.01;
      }
    } else if (bestDist < maxDist) {
      this.particles.spawnImpactSparks(hitPos, 0xcbd5e1, 5);
    }
  }

  private spawnBowArrow(charge: number): void {
    const spec = WEAPON_SPECS.bow;
    const speed = (spec.projectileSpeed ?? 70) * (0.58 + charge * 0.42);
    const dmg = Math.round((spec.tapDamage ?? 45) + ((spec.bodyDamage - (spec.tapDamage ?? 45)) * charge));
    this.mainCamera.getWorldPosition(this.tmpOrigin);
    this.mainCamera.getWorldDirection(this.tmpDir);

    const arrow: ArrowProjectile = {
      id: this.nextArrowId++,
      x: this.tmpOrigin.x + this.tmpDir.x * 0.8,
      y: this.tmpOrigin.y + this.tmpDir.y * 0.8 - 0.05,
      z: this.tmpOrigin.z + this.tmpDir.z * 0.8,
      vx: this.tmpDir.x * speed,
      vy: this.tmpDir.y * speed + 1.2,
      vz: this.tmpDir.z * speed,
      damage: dmg,
      headshotMult: spec.headshotMult,
      life: 3.5,
    };
    this.arrows.push(arrow);
    const mesh = new THREE.Mesh(
      this.arrowGeo,
      new THREE.MeshBasicMaterial({ color: 0xf97316 }),
    );
    mesh.position.set(arrow.x, arrow.y, arrow.z);
    this.scene.add(mesh);
    this.arrowMeshes.set(arrow.id, mesh);
  }

  private updateArrows(dt: number): void {
    const g = WEAPON_SPECS.bow.projectileGravity ?? -7.5;
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.life -= dt;
      a.vy += g * dt;
      const nx = a.x + a.vx * dt;
      const ny = a.y + a.vy * dt;
      const nz = a.z + a.vz * dt;
      const stepDist = Math.hypot(nx - a.x, ny - a.y, nz - a.z);
      const dir = new THREE.Vector3(nx - a.x, ny - a.y, nz - a.z).normalize();
      const orig = new THREE.Vector3(a.x, a.y, a.z);

      let hit = false;
      for (const guard of this.enemies.guards) {
        if (guard.state === 'dead') continue;
        if (this.intersectRaySphere(orig, dir, guard.x, guard.y + 1.66, guard.z, 0.34, stepDist + 0.3) !== null) {
          const dmg = computeWeaponDamage(a.damage, a.headshotMult, true);
          const r = this.enemies.applyDamage(guard, dmg, orig, this.layout.platforms);
          this.stats.shotsHit++;
          this.stats.headshots++;
          this.hitMarkerTimer = 0.18;
          this.hitMarkerHeadshot = true;
          this.audio.playHeadshotDink();
          if (r.killed) {
            this.stats.kills++;
            this.pushFeed('SILENT ARROW HEADSHOT', 'emerald');
          }
          hit = true;
          break;
        }
        if (this.intersectRaySphere(orig, dir, guard.x, guard.y + 1.05, guard.z, 0.55, stepDist + 0.3) !== null) {
          const r = this.enemies.applyDamage(guard, a.damage, orig, this.layout.platforms);
          this.stats.shotsHit++;
          this.hitMarkerTimer = 0.16;
          this.hitMarkerHeadshot = false;
          this.audio.playHitConfirm();
          if (r.killed) {
            this.stats.kills++;
            this.pushFeed('SILENT ARROW KILL', 'emerald');
          }
          hit = true;
          break;
        }
      }

      if (!hit) {
        for (const d of this.drones.drones) {
          if (!d.alive) continue;
          if (this.intersectRaySphere(orig, dir, d.x, d.y, d.z, 1.05, stepDist + 0.3) !== null) {
            if (this.drones.applyDamage(d, a.damage)) {
              this.stats.dronesDestroyed++;
              this.audio.playExplosion();
              this.particles.spawnExplosion(new THREE.Vector3(d.x, d.y, d.z));
              this.pushFeed('RECON DRONE DESTROYED', 'cyan');
            }
            this.stats.shotsHit++;
            hit = true;
            break;
          }
        }
      }

      if (!hit) {
        for (const b of this.layout.barrels) {
          if (b.exploded) continue;
          if (this.intersectRaySphere(orig, dir, b.x, b.y + 0.62, b.z, 0.7, stepDist + 0.2) !== null) {
            b.hp -= a.damage;
            if (b.hp <= 0 && b.detonateTimer < 0) b.detonateTimer = 0.01;
            hit = true;
            break;
          }
        }
      }

      a.x = nx;
      a.y = ny;
      a.z = nz;
      const mesh = this.arrowMeshes.get(a.id);
      if (mesh) {
        mesh.position.set(a.x, a.y, a.z);
        mesh.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
      }

      if (hit || a.life <= 0) {
        if (mesh) {
          this.scene.remove(mesh);
          (mesh.material as THREE.Material).dispose();
          this.arrowMeshes.delete(a.id);
        }
        this.arrows.splice(i, 1);
      }
    }
  }

  private updateBarrels(dt: number): void {
    for (const b of this.layout.barrels) {
      if (b.exploded || b.detonateTimer < 0) continue;
      b.detonateTimer -= dt;
      if (b.detonateTimer <= 0) {
        b.exploded = true;
        this.audio.playExplosion();
        this.particles.spawnExplosion(new THREE.Vector3(b.x, b.y + 0.6, b.z));
        const pDist = Math.hypot(this.player.x - b.x, this.player.z - b.z);
        if (pDist < 28) this.player.addShake((1 - pDist / 28) * 0.75);
        const pDmg = computeBarrelSplashDamage(pDist) * 0.4;
        if (pDmg > 0) {
          const died = this.player.takeDamage(Math.round(pDmg));
          if (died) {
            this.stats.deaths++;
            this.finishMission(false, 'BLAST CASUALTY');
          }
        }
        for (const g of this.enemies.guards) {
          if (g.state === 'dead') continue;
          const d = Math.hypot(g.x - b.x, g.z - b.z);
          const dmg = computeBarrelSplashDamage(d);
          if (dmg > 0) {
            const res = this.enemies.applyDamage(g, dmg, { x: b.x, y: b.y, z: b.z }, this.layout.platforms);
            if (res.killed) {
              this.stats.kills++;
              this.pushFeed('BARREL BLAST KILL', 'amber');
            }
          }
        }
        // Chain reaction trigger on neighboring barrels (0.18s delay)
        for (const other of this.layout.barrels) {
          if (other.exploded || other.id === b.id || other.detonateTimer >= 0) continue;
          if (Math.hypot(other.x - b.x, other.z - b.z) < 9.5) {
            other.detonateTimer = BARREL_CHAIN_DELAY;
          }
        }
        this.enemies.alertGuardsInRadius({ x: b.x, y: b.y, z: b.z }, 52, false);
      }
    }
  }

  private handleContextInteract(dt: number, input: InputState): number {
    this.contextPrompt = { kind: 'none', label: '', targetId: '', progress: 0 };
    let maxCoreProgress = 0;

    // 1. Stealth Takedown (2.8m)
    for (const g of this.enemies.guards) {
      if (g.state === 'dead' || g.state === 'combat') continue;
      if (Math.hypot(g.x - this.player.x, g.z - this.player.z) <= TAKEDOWN_RANGE) {
        this.contextPrompt = { kind: 'takedown', label: '[F] STEALTH TAKEDOWN', targetId: g.id, progress: 0 };
        if (input.interactJustPressed) {
          this.enemies.applyDamage(g, 999, { x: this.player.x, y: this.player.y, z: this.player.z }, this.layout.platforms);
          this.stats.kills++;
          this.stats.stealthTakedowns++;
          this.audio.playHeadshotDink();
          this.pushFeed('SILENT TAKEDOWN', 'emerald');
        }
        return 0;
      }
    }

    // 2. Data Core Hold-Extract (2.6m, hold 2.2s)
    for (const core of this.layout.cores) {
      if (core.extracted) continue;
      const d = Math.hypot(core.pedestalPos.x - this.player.x, core.pedestalPos.z - this.player.z);
      if (d <= CORE_EXTRACT_RANGE) {
        if (input.interactHeld) {
          core.progress = Math.min(1, core.progress + dt / CORE_EXTRACT_TIME);
          maxCoreProgress = core.progress;
          if (core.progress >= 1) {
            this.onCoreExtracted(core.id);
          }
        } else {
          core.progress = Math.max(0, core.progress - dt * 0.65);
        }
        this.contextPrompt = {
          kind: 'extract',
          label: `HOLD [F] EXTRACT ${core.label}`,
          targetId: String(core.id),
          progress: core.progress,
        };
        return maxCoreProgress;
      } else {
        core.progress = Math.max(0, core.progress - dt * 0.9);
      }
    }

    // 3. Resupply Crate (2.6m)
    for (const c of this.layout.crates) {
      if (c.cooldown > 0) continue;
      if (Math.hypot(c.x - this.player.x, c.z - this.player.z) <= RESUPPLY_RANGE) {
        this.contextPrompt = { kind: 'resupply', label: '[F] AMMO + SYRINGE', targetId: c.id, progress: 0 };
        if (input.interactJustPressed) {
          this.weapons.refillAll();
          this.player.addSyringe();
          c.cooldown = RESUPPLY_COOLDOWN;
          this.audio.playCoreUnlockChime();
          this.pushFeed('RESUPPLIED: FULL AMMO +1 SYRINGE', 'emerald');
        }
        return 0;
      }
    }

    return 0;
  }

  public onCoreExtracted(coreId: number): void {
    const core = this.layout.cores.find((c) => c.id === coreId);
    if (!core || core.extracted) return;
    core.extracted = true;
    core.progress = 1;
    this.extractedCores++;
    this.audio.playCoreUnlockChime();
    this.pushFeed(`DATA CORE ${this.extractedCores}/3 EXTRACTED`, 'cyan');

    if (this.extractedCores === 1) {
      this.drones.deploy();
      this.showBanner('WEATHER SHIFT: SUNSET — RECON DRONES DEPLOYED', 5.2);
    } else if (this.extractedCores === 2) {
      this.showBanner('CYCLONE WARNING — FINAL CORE ACTIVE', 5.2);
    } else if (this.extractedCores >= 3) {
      this.extractActive = true;
      this.extractTimer = EXTRACTION_COUNTDOWN;
      this.particles.setFlareActive(true);
      this.enemies.spawnExtractionPursuers(this.layout.platforms);
      this.audio.playFoghorn();
      this.showBanner('EVAC INBOUND — REACH PIER GREEN FLARE (60s)', 6.0);
    }
  }

  private updateBinoculars(dt: number): void {
    this.mainCamera.getWorldPosition(this.tmpOrigin);
    this.mainCamera.getWorldDirection(this.tmpDir);
    const rd = raycastWorldHitDist(this.tmpOrigin, this.tmpDir, 220, this.layout.colliders);
    this.rangefinderDist = Math.round(rd);

    const cosLimit = Math.cos(degToRad(4.0));
    let aimingUntagged = false;
    let tryTag: (() => void) | null = null;

    for (const g of this.enemies.guards) {
      if (g.state === 'dead' || g.tagged) continue;
      this.tmpTarget.set(g.x, g.y + 1.25, g.z).sub(this.tmpOrigin).normalize();
      if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) {
        aimingUntagged = true;
        tryTag = () => { g.tagged = true; this.pushFeed('MERCENARY TAGGED', 'red'); };
        break;
      }
    }
    if (!aimingUntagged) {
      for (const d of this.drones.drones) {
        if (!d.alive || d.tagged) continue;
        this.tmpTarget.set(d.x, d.y, d.z).sub(this.tmpOrigin).normalize();
        if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) {
          aimingUntagged = true;
          tryTag = () => { d.tagged = true; this.pushFeed('RECON DRONE TAGGED', 'amber'); };
          break;
        }
      }
    }
    if (!aimingUntagged) {
      for (const b of this.layout.barrels) {
        if (b.exploded || b.tagged) continue;
        this.tmpTarget.set(b.x, b.y + 0.6, b.z).sub(this.tmpOrigin).normalize();
        if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) {
          aimingUntagged = true;
          tryTag = () => { b.tagged = true; this.pushFeed('FUEL BARREL TAGGED', 'amber'); };
          break;
        }
      }
    }
    if (!aimingUntagged) {
      for (const c of this.layout.cores) {
        if (c.extracted || c.tagged) continue;
        this.tmpTarget.set(c.pedestalPos.x, c.pedestalPos.y + 1.5, c.pedestalPos.z).sub(this.tmpOrigin).normalize();
        if (this.tmpDir.dot(this.tmpTarget) >= cosLimit) {
          aimingUntagged = true;
          tryTag = () => { c.tagged = true; this.pushFeed(`${c.label} TAGGED`, 'cyan'); };
          break;
        }
      }
    }

    if (aimingUntagged && tryTag) {
      this.tagProgress += dt / 0.35;
      if (this.tagProgress >= 1) {
        this.tagProgress = 0;
        tryTag();
        this.audio.playTagChirp();
      }
    } else {
      this.tagProgress = 0;
    }
  }

  public projectTagMarkers(viewW: number, viewH: number): TagMarkerScreen[] {
    const out: TagMarkerScreen[] = [];
    const push = (
      id: string,
      kind: TagMarkerScreen['kind'],
      wx: number,
      wy: number,
      wz: number,
      alerted = false,
    ): void => {
      this.tmpProj.set(wx, wy, wz);
      const dist = this.tmpProj.distanceTo(this.mainCamera.position);
      this.tmpProj.project(this.mainCamera);
      if (this.tmpProj.z > 1) return;
      const sx = (this.tmpProj.x * 0.5 + 0.5) * viewW;
      const sy = (-this.tmpProj.y * 0.5 + 0.5) * viewH;
      const inView = sx >= 16 && sx <= viewW - 16 && sy >= 16 && sy <= viewH - 16;
      out.push({ id, kind, x: sx, y: sy, distance: Math.round(dist), alerted, inView });
    };

    for (const c of this.layout.cores) {
      if (!c.extracted) push(`core-${c.id}`, 'core', c.pedestalPos.x, c.pedestalPos.y + 2.3, c.pedestalPos.z);
    }
    if (this.extractActive) {
      push('extract-pier', 'extract', EXTRACTION_TRIGGER.x, 4.2, EXTRACTION_TRIGGER.z);
    }
    for (const g of this.enemies.guards) {
      if (g.state !== 'dead' && g.tagged) {
        push(g.id, 'guard', g.x, g.y + 2.2, g.z, g.state === 'combat');
      }
    }
    for (const d of this.drones.drones) {
      if (d.alive && d.tagged) push(d.id, 'drone', d.x, d.y + 0.9, d.z, d.alerted);
    }
    for (const b of this.layout.barrels) {
      if (!b.exploded && b.tagged) push(b.id, 'barrel', b.x, b.y + 1.4, b.z);
    }
    return out;
  }

  private intersectRaySphere(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    maxDist: number,
  ): number | null {
    const ocX = origin.x - cx;
    const ocY = origin.y - cy;
    const ocZ = origin.z - cz;
    const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t <= maxDist) return t;
    return null;
  }

  private finishMission(victory: boolean, reason: string): void {
    this.mode = victory ? 'victory' : 'defeat';
    const { playstyle, rank, accuracyPct } = computeMissionRank(this.stats);
    const prevBest = loadBestTime();
    let isNewBest = false;
    let bestTime = prevBest;
    if (victory && (prevBest === null || this.stats.elapsedTime < prevBest)) {
      bestTime = this.stats.elapsedTime;
      saveBestTime(bestTime);
      isNewBest = true;
    }
    this.lastResult = {
      victory,
      reason,
      playstyle,
      rank,
      clearTime: this.stats.elapsedTime,
      accuracyPct,
      headshots: this.stats.headshots,
      kills: this.stats.kills,
      stealthTakedowns: this.stats.stealthTakedowns,
      dronesDestroyed: this.stats.dronesDestroyed,
      bestTime,
      isNewBest,
    };
  }

  private clearArrows(): void {
    for (const m of this.arrowMeshes.values()) {
      this.scene.remove(m);
      (m.material as THREE.Material).dispose();
    }
    this.arrowMeshes.clear();
    this.arrows = [];
  }

  public dispose(): void {
    this.clearArrows();
    this.arrowGeo.dispose();
  }
}
