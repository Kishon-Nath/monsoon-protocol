import {
  ADS_FOV,
  BASE_FOV,
  BINOCULARS_FOV,
  PLAYER_EYE_CROUCH,
  PLAYER_EYE_STAND,
  PLAYER_GRAVITY,
  PLAYER_JUMP_VEL,
  PLAYER_MAX_HP,
  PLAYER_MAX_SYRINGES,
  PLAYER_RADIUS,
  PLAYER_REGEN_CAP,
  PLAYER_REGEN_DELAY,
  PLAYER_REGEN_RATE,
  PLAYER_SPEED_ADS,
  PLAYER_SPEED_CROUCH,
  PLAYER_SPEED_SPRINT,
  PLAYER_SPEED_WALK,
  PLAYER_START_SYRINGES,
  PLAYER_WATER_MULT,
  SPAWN_LOOK_AT,
  SPAWN_POINT,
  SYRINGE_HEAL_AMOUNT,
  SYRINGE_USE_TIME,
  WATER_LEVEL,
  WEAPON_SPECS,
} from '../core/constants.ts';
import { isPointInTallGrass } from '../core/logic.ts';
import { clamp, damp } from '../core/math.ts';
import type { InputState, SurfaceType, WalkablePlatform, WeaponId } from '../core/types.ts';
import type { AABB } from '../core/types.ts';
import { resolveCylinderCollisions, sampleGround } from '../world/collision.ts';

export class PlayerController {
  public x = SPAWN_POINT.x;
  public y = 13.5;
  public z = SPAWN_POINT.z;
  public vy = 0;
  public yaw = 0;
  public pitch = 0;
  public grounded = true;

  public hp = PLAYER_MAX_HP;
  public syringes = PLAYER_START_SYRINGES;
  public healingTimer = 0;
  public timeSinceDamage = 10;
  public damageFlash = 0;
  public healFlash = 0;

  public crouching = false;
  public sprinting = false;
  public inTallGrass = false;
  public binoculars = false;
  public surface: SurfaceType = 'rock';

  public eyeHeight = PLAYER_EYE_STAND;
  public currentFov = BASE_FOV;
  public bobPhase = 0;
  public bobOffset = 0;
  public moveSpeed = 0;
  public footstepAccum = 0;
  public shakeIntensity = 0;
  public recoilPitchOffset = 0;
  public recoilYawOffset = 0;
  public deathCollapse = 0;

  public reset(platforms: ReadonlyArray<WalkablePlatform>): void {
    this.x = SPAWN_POINT.x;
    this.z = SPAWN_POINT.z;
    this.y = sampleGround(this.x, this.z, platforms, Infinity).height;
    this.vy = 0;
    // Face dramatic vista overlooking Shipwreck, Ruins, Radar Tower & Turquoise Bay
    const dx = SPAWN_LOOK_AT.x - this.x;
    const dz = SPAWN_LOOK_AT.z - this.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = -0.11;
    this.grounded = true;

    this.hp = PLAYER_MAX_HP;
    this.syringes = PLAYER_START_SYRINGES;
    this.healingTimer = 0;
    this.timeSinceDamage = 10;
    this.damageFlash = 0;
    this.healFlash = 0;
    this.crouching = false;
    this.sprinting = false;
    this.inTallGrass = isPointInTallGrass(this.x, this.z);
    this.binoculars = false;
    this.eyeHeight = PLAYER_EYE_STAND;
    this.currentFov = BASE_FOV;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.moveSpeed = 0;
    this.footstepAccum = 0;
    this.shakeIntensity = 0;
    this.recoilPitchOffset = 0;
    this.recoilYawOffset = 0;
    this.deathCollapse = 0;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.0, this.shakeIntensity + amount);
  }

  public applyRecoil(pitch: number, yawJitter: number): void {
    this.recoilPitchOffset += pitch;
    this.recoilYawOffset += yawJitter;
  }

  public takeDamage(amount: number): boolean {
    if (this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.timeSinceDamage = 0;
    this.damageFlash = Math.min(1, this.damageFlash + 0.65);
    this.addShake(0.28);
    return this.hp <= 0;
  }

  public addSyringe(): void {
    this.syringes = Math.min(PLAYER_MAX_SYRINGES, this.syringes + 1);
  }

  public getEyePosition(): { x: number; y: number; z: number } {
    const collapseDrop = this.deathCollapse * 1.15;
    return {
      x: this.x,
      y: this.y + Math.max(0.28, this.eyeHeight + this.bobOffset - collapseDrop),
      z: this.z,
    };
  }

  public update(
    dt: number,
    input: InputState,
    activeWeapon: WeaponId,
    sensitivity: number,
    invertY: boolean,
    aimAssistSlowMult: number,
    colliders: ReadonlyArray<AABB>,
    platforms: ReadonlyArray<WalkablePlatform>,
    onFootstep: (surface: SurfaceType, sprint: boolean) => void,
    onHealComplete: () => void,
  ): void {
    // Camera look (separate sensitivity scaling for mouse vs touch + binoculars zoom)
    const zoomSens = this.binoculars ? 0.32 : input.adsHeld ? 0.62 : 1.0;
    const baseSens = input.usingTouch ? 0.0046 : 0.0022;
    const s = baseSens * sensitivity * zoomSens * aimAssistSlowMult;
    const ySign = invertY ? 1 : -1;

    this.yaw -= input.lookDeltaX * s;
    this.pitch = clamp(
      this.pitch + input.lookDeltaY * s * ySign,
      -Math.PI * 0.46,
      Math.PI * 0.46,
    );

    // Smooth recoil recovery
    this.recoilPitchOffset = damp(this.recoilPitchOffset, 0, 14, dt);
    this.recoilYawOffset = damp(this.recoilYawOffset, 0, 14, dt);
    this.shakeIntensity = damp(this.shakeIntensity, 0, 7.5, dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.9);
    this.healFlash = Math.max(0, this.healFlash - dt * 1.5);

    // Toggle binoculars / crouch
    if (input.binocularsTogglePressed) {
      this.binoculars = !this.binoculars;
    }
    if (input.crouchTogglePressed) {
      this.crouching = !this.crouching;
    }
    if (input.adsHeld && this.binoculars) {
      this.binoculars = false;
    }

    // Syringe Heal
    if (
      input.healPressed &&
      this.syringes > 0 &&
      this.hp < PLAYER_MAX_HP &&
      this.healingTimer <= 0
    ) {
      this.healingTimer = SYRINGE_USE_TIME;
    }
    if (this.healingTimer > 0) {
      this.healingTimer -= dt;
      if (this.healingTimer <= 0) {
        this.syringes = Math.max(0, this.syringes - 1);
        this.hp = Math.min(PLAYER_MAX_HP, this.hp + SYRINGE_HEAL_AMOUNT);
        this.healFlash = 0.85;
        onHealComplete();
      }
    }

    // Health regeneration up to 35 HP after 5s out of combat
    this.timeSinceDamage += dt;
    if (this.timeSinceDamage >= PLAYER_REGEN_DELAY && this.hp > 0 && this.hp < PLAYER_REGEN_CAP) {
      this.hp = Math.min(PLAYER_REGEN_CAP, this.hp + PLAYER_REGEN_RATE * dt);
    }

    // Movement speed selection
    const movingForward = input.moveZ > 0.25;
    this.sprinting =
      input.sprint && movingForward && !this.crouching && !input.adsHeld && !this.binoculars;
    let speed = this.crouching
      ? PLAYER_SPEED_CROUCH
      : input.adsHeld
        ? PLAYER_SPEED_ADS
        : this.sprinting
          ? PLAYER_SPEED_SPRINT
          : PLAYER_SPEED_WALK;

    const currentGround = sampleGround(this.x, this.z, platforms, this.y);
    if (currentGround.height < WATER_LEVEL - 0.15) {
      speed *= PLAYER_WATER_MULT;
    }

    // Forward/Right unit vectors from yaw
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const moveWorldX = -sinY * input.moveZ + cosY * input.moveX;
    const moveWorldZ = -cosY * input.moveZ - sinY * input.moveX;

    const nextX = this.x + moveWorldX * speed * dt;
    const nextZ = this.z + moveWorldZ * speed * dt;

    const col = resolveCylinderCollisions(
      nextX,
      this.y,
      nextZ,
      PLAYER_RADIUS,
      this.crouching ? 1.15 : 1.85,
      colliders,
      platforms,
    );

    // Block wading deeper than y = -1.15m
    if (!col.blockedByWater) {
      this.x = col.x;
      this.z = col.z;
    } else {
      // Slide along shoreline tangent if possible
      const tryX = resolveCylinderCollisions(col.x, this.y, this.z, PLAYER_RADIUS, 1.85, colliders, platforms);
      if (!tryX.blockedByWater) this.x = tryX.x;
      const tryZ = resolveCylinderCollisions(this.x, this.y, col.z, PLAYER_RADIUS, 1.85, colliders, platforms);
      if (!tryZ.blockedByWater) this.z = tryZ.z;
    }

    // Vertical physics + jumping + walkable decks/ramps
    const ground = sampleGround(this.x, this.z, platforms, this.y);
    this.surface = ground.surface;

    if (input.jumpPressed && this.grounded) {
      this.vy = PLAYER_JUMP_VEL;
      this.grounded = false;
      this.crouching = false;
    }

    this.vy += PLAYER_GRAVITY * dt;
    this.y += this.vy * dt;

    if (this.y <= ground.height) {
      this.y = ground.height;
      this.vy = 0;
      this.grounded = true;
    } else if (this.grounded && this.y - ground.height < 0.75 && this.vy <= 0) {
      // Stick smoothly going down ramps/stairs
      this.y = ground.height;
      this.vy = 0;
    } else {
      this.grounded = false;
    }

    // Stealth tall-grass check
    this.inTallGrass = isPointInTallGrass(this.x, this.z);

    // Eye height + headbob + footsteps
    const targetEye = this.crouching ? PLAYER_EYE_CROUCH : PLAYER_EYE_STAND;
    this.eyeHeight = damp(this.eyeHeight, targetEye, 10, dt);

    const horizMag = Math.hypot(moveWorldX, moveWorldZ);
    this.moveSpeed = horizMag * speed;
    if (this.grounded && horizMag > 0.15) {
      const bobFreq = this.sprinting ? 12.2 : this.crouching ? 6.4 : 8.8;
      this.bobPhase += dt * bobFreq;
      this.bobOffset = Math.sin(this.bobPhase) * (this.sprinting ? 0.068 : 0.036);
      this.footstepAccum += dt * (this.sprinting ? 2.85 : this.crouching ? 1.15 : 1.9);
      if (this.footstepAccum >= 1.0) {
        this.footstepAccum -= 1.0;
        onFootstep(this.surface, this.sprinting);
      }
    } else {
      this.bobOffset = damp(this.bobOffset, 0, 10, dt);
    }

    // Dynamic FOV (Base 75 -> ADS 54/weapon -> Binoculars 23 + slight sprint boost)
    const spec = WEAPON_SPECS[activeWeapon];
    const targetFov = this.binoculars
      ? BINOCULARS_FOV
      : input.adsHeld
        ? spec.adsFov || ADS_FOV
        : this.sprinting
          ? BASE_FOV + 6
          : BASE_FOV;
    this.currentFov = damp(this.currentFov, targetFov, 11, dt);
  }
}
