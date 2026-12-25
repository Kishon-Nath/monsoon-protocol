import * as THREE from 'three';
import {
  GUARD_BULLET_DAMAGE,
  GUARD_REPLAN_INTERVAL,
  GUARD_SEPARATION_RADIUS,
  GUARD_SHOUT_RADIUS,
  GUARD_VISION_HALF_ANGLE_RAD,
  ZONE_DEFS,
} from '../core/constants.ts';
import { computeDetectionRate } from '../core/logic.ts';
import { clamp, getTerrainNormal, wrapAngle } from '../core/math.ts';
import type { AABB, GuardData, GuardRole, Vec2, Vec3, WalkablePlatform } from '../core/types.ts';
import { hasLineOfSight, sampleGround } from '../world/collision.ts';
import { computeSeparationForce, NavGrid } from '../world/navGrid.ts';

interface GuardRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  muzzle: THREE.Object3D;
  flashlightCone: THREE.Mesh;
  laserLine: THREE.Line;
  vestMat: THREE.MeshStandardMaterial;
}

const ROLE_HP: Record<GuardRole, number> = {
  patrol: 85,
  heavy: 155,
  sniper: 75,
  commander: 170,
  pursuer: 95,
};

function createInitialGuardSpecs(platforms: ReadonlyArray<WalkablePlatform>): GuardData[] {
  const z1 = ZONE_DEFS[0].center;
  const z2 = ZONE_DEFS[1].center;
  const z3 = ZONE_DEFS[2].center;

  const make = (
    id: string,
    zoneId: number,
    role: GuardRole,
    patrol: Vec2[],
  ): GuardData => {
    const start = patrol[0];
    const h = sampleGround(start.x, start.z, platforms, Infinity).height;
    return {
      id,
      zoneId,
      role,
      x: start.x,
      y: h,
      z: start.z,
      vx: 0,
      vz: 0,
      yaw: 0,
      hp: ROLE_HP[role],
      maxHp: ROLE_HP[role],
      state: 'unaware',
      awareness: 0,
      patrolPoints: patrol,
      patrolIndex: 0,
      patrolWait: 0,
      investigateTarget: null,
      path: [],
      pathIndex: 0,
      replanTimer: 0,
      fireCooldown: 0.8,
      burstRemaining: 0,
      burstTimer: 0,
      sniperCharge: 0,
      hitFlinchTimer: 0,
      deathTimer: 0,
      walkCycle: 0,
      tagged: false,
      flashlightOn: false,
      alertShouted: false,
      lastSeenPlayerPos: null,
    };
  };

  return [
    // Zone 1 — Shipwreck (3 Guards: 2 Patrol + 1 Heavy)
    make('g-z1-p1', 0, 'patrol', [
      { x: z1.x - 14, z: z1.z - 6 },
      { x: z1.x - 14, z: z1.z + 8 },
      { x: z1.x - 4, z: z1.z + 8 },
    ]),
    make('g-z1-p2', 0, 'patrol', [
      { x: z1.x + 8, z: z1.z - 6 },
      { x: z1.x + 12, z: z1.z + 6 },
      { x: z1.x + 2, z: z1.z - 8 },
    ]),
    make('g-z1-heavy', 0, 'heavy', [
      { x: z1.x - 2, z: z1.z - 1 },
      { x: z1.x - 6, z: z1.z - 1 },
    ]),

    // Zone 2 — Jungle Ruins (3 Guards: 2 Patrol + 1 Elevated Sniper)
    make('g-z2-p1', 1, 'patrol', [
      { x: z2.x - 6, z: z2.z + 6 },
      { x: z2.x + 6, z: z2.z + 6 },
      { x: z2.x + 6, z: z2.z - 4 },
    ]),
    make('g-z2-p2', 1, 'patrol', [
      { x: z2.x - 12, z: z2.z - 2 },
      { x: z2.x - 12, z: z2.z + 9 },
    ]),
    make('g-z2-sniper', 1, 'sniper', [{ x: z2.x - 2, z: z2.z - 11.2 }]),

    // Zone 3 — Cliff Radar Tower (4 Guards: 2 Patrol + 1 Tower Sniper + 1 Heavy Commander)
    make('g-z3-p1', 2, 'patrol', [
      { x: z3.x - 9, z: z3.z + 6 },
      { x: z3.x + 2, z: z3.z + 6 },
    ]),
    make('g-z3-p2', 2, 'patrol', [
      { x: z3.x - 9, z: z3.z - 8 },
      { x: z3.x + 1, z: z3.z - 8 },
    ]),
    make('g-z3-sniper', 2, 'sniper', [{ x: z3.x + 5.7, z: z3.z - 4.1 }]),
    make('g-z3-cmd', 2, 'commander', [
      { x: z3.x + 1, z: z3.z + 1 },
      { x: z3.x - 4, z: z3.z + 5 },
    ]),
  ];
}

function buildHumanoidRig(role: GuardRole): GuardRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.92;
  root.add(pelvis);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xb98562, roughness: 0.78 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x3f4337, roughness: 0.9 });
  const vestHex =
    role === 'commander'
      ? 0x7f1d1d
      : role === 'heavy'
        ? 0x374151
        : role === 'sniper'
          ? 0x2f4f38
          : role === 'pursuer'
            ? 0x1e293b
            : 0x5c2b29;
  const vestMat = new THREE.MeshStandardMaterial({ color: vestHex, roughness: 0.82, metalness: 0.12 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.55, metalness: 0.5 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.7 });

  const scale = role === 'heavy' || role === 'commander' ? 1.12 : 1.0;
  root.scale.setScalar(scale);

  // Torso + Tactical Vest + Chest Rig + Shoulder Pads
  const torso = new THREE.Group();
  pelvis.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.28), vestMat);
  chest.position.y = 0.28;
  chest.castShadow = true;
  const rigPouch = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.08), darkMat);
  rigPouch.position.set(0, 0.22, 0.16);
  torso.add(chest, rigPouch);

  // Neck + Head + Red Bandana/Helmet + Dark Goggles
  const head = new THREE.Group();
  head.position.y = 0.62;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 8), skinMat);
  neck.position.y = 0.02;
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.25), skinMat);
  skull.position.y = 0.18;
  skull.castShadow = true;
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    role === 'heavy' || role === 'commander' ? darkMat : redMat,
  );
  helmet.position.y = 0.22;
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, 0.06), darkMat);
  goggles.position.set(0, 0.2, 0.125);
  head.add(neck, skull, helmet, goggles);
  torso.add(head);

  // Arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.3, 0.48, 0);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.2), vestMat);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.12), skinMat);
    upper.position.y = -0.16;
    upper.castShadow = true;
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), skinMat);
    fore.position.set(0, -0.34, 0.08);
    fore.rotation.x = -0.5;
    shoulder.add(pad, upper, fore);
    return shoulder;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  // 3D Rifle mounted to right arm
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.68), darkMat);
  rifle.position.set(-0.04, -0.34, 0.34);
  rightArm.add(rifle);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(-0.04, -0.32, 0.72);
  rightArm.add(muzzle);

  // Volumetric Storm-phase rifle flashlight beam (no shadow map)
  const coneGeo = new THREE.ConeGeometry(1.15, 11.5, 12, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 5.75);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff5d6,
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flashlightCone = new THREE.Mesh(coneGeo, coneMat);
  flashlightCone.visible = false;
  muzzle.add(flashlightCone);

  // Sniper telegraph laser line
  const laserGeo = new THREE.BufferGeometry();
  laserGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 42], 3));
  const laserMat = new THREE.LineBasicMaterial({
    color: 0xff2222,
    transparent: true,
    opacity: 0.78,
  });
  const laserLine = new THREE.Line(laserGeo, laserMat);
  laserLine.visible = false;
  muzzle.add(laserLine);

  // Legs
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.125, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 0.17), pantsMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.4, 0.15), pantsMat);
    shin.position.y = -0.62;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.24), darkMat);
    boot.position.set(0, -0.84, 0.04);
    hip.add(thigh, shin, boot);
    return hip;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  pelvis.add(leftLeg, rightLeg);

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    muzzle,
    flashlightCone,
    laserLine,
    vestMat,
  };
}

export class EnemyManager {
  public guards: GuardData[] = [];
  private readonly rigs = new Map<string, GuardRig>();
  private readonly scene: THREE.Scene;
  private readonly navGrid: NavGrid;
  private readonly group = new THREE.Group();
  private pursuersSpawned = false;

  constructor(
    scene: THREE.Scene,
    navGrid: NavGrid,
    platforms: ReadonlyArray<WalkablePlatform>,
  ) {
    this.scene = scene;
    this.navGrid = navGrid;
    this.scene.add(this.group);
    this.reset(platforms);
  }

  public reset(platforms: ReadonlyArray<WalkablePlatform>): void {
    this.clearMeshes();
    this.pursuersSpawned = false;
    this.guards = createInitialGuardSpecs(platforms);
    for (const g of this.guards) {
      const rig = buildHumanoidRig(g.role);
      rig.root.position.set(g.x, g.y, g.z);
      this.group.add(rig.root);
      this.rigs.set(g.id, rig);
    }
  }

  public spawnExtractionPursuers(platforms: ReadonlyArray<WalkablePlatform>): void {
    if (this.pursuersSpawned) return;
    this.pursuersSpawned = true;
    const spawns: Vec2[] = [
      { x: 6, z: 18 },
      { x: 22, z: 10 },
      { x: 42, z: 14 },
    ];
    spawns.forEach((pt, i) => {
      const id = `g-pursuer-${i}`;
      const h = sampleGround(pt.x, pt.z, platforms, Infinity).height;
      const g: GuardData = {
        id,
        zoneId: 3,
        role: 'pursuer',
        x: pt.x,
        y: h,
        z: pt.z,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: ROLE_HP.pursuer,
        maxHp: ROLE_HP.pursuer,
        state: 'combat',
        awareness: 100,
        patrolPoints: [pt],
        patrolIndex: 0,
        patrolWait: 0,
        investigateTarget: null,
        path: [],
        pathIndex: 0,
        replanTimer: 0,
        fireCooldown: 1.0,
        burstRemaining: 0,
        burstTimer: 0,
        sniperCharge: 0,
        hitFlinchTimer: 0,
        deathTimer: 0,
        walkCycle: 0,
        tagged: false,
        flashlightOn: true,
        alertShouted: true,
        lastSeenPlayerPos: null,
      };
      this.guards.push(g);
      const rig = buildHumanoidRig('pursuer');
      rig.root.position.set(g.x, g.y, g.z);
      this.group.add(rig.root);
      this.rigs.set(g.id, rig);
    });
  }

  public getMuzzleWorldPos(guardId: string, out = new THREE.Vector3()): THREE.Vector3 {
    const rig = this.rigs.get(guardId);
    if (!rig) return out;
    rig.muzzle.getWorldPosition(out);
    return out;
  }

  public alertGuardsInRadius(origin: Vec3, radius: number, toCombat = false): boolean {
    let anyNewCombat = false;
    for (const g of this.guards) {
      if (g.state === 'dead') continue;
      const d = Math.hypot(g.x - origin.x, g.z - origin.z);
      if (d <= radius) {
        g.investigateTarget = { x: origin.x, z: origin.z };
        if (toCombat) {
          if (g.state !== 'combat') anyNewCombat = true;
          g.state = 'combat';
          g.awareness = 100;
          g.lastSeenPlayerPos = { ...origin };
        } else if (g.state === 'unaware') {
          g.state = 'suspicious';
          g.awareness = Math.max(g.awareness, 55);
        }
        g.replanTimer = 0;
      }
    }
    return anyNewCombat;
  }

  public applyDamage(
    guard: GuardData,
    amount: number,
    attackerPos: Vec3,
    platforms: ReadonlyArray<WalkablePlatform>,
  ): { killed: boolean; enteredCombat: boolean } {
    if (guard.state === 'dead') return { killed: false, enteredCombat: false };
    guard.hp = Math.max(0, guard.hp - amount);
    guard.hitFlinchTimer = 0.2;
    let enteredCombat = false;

    if (guard.hp <= 0) {
      guard.state = 'dead';
      guard.deathTimer = 0.001;
      const rig = this.rigs.get(guard.id);
      if (rig) {
        rig.laserLine.visible = false;
        rig.flashlightCone.visible = false;
      }
      // Keep corpse grounded on spawn platform
      guard.y = sampleGround(guard.x, guard.z, platforms, guard.y).height;
      return { killed: true, enteredCombat: false };
    }

    if (guard.state !== 'combat') {
      guard.state = 'combat';
      guard.awareness = 100;
      enteredCombat = true;
      guard.lastSeenPlayerPos = { ...attackerPos };
      guard.investigateTarget = { x: attackerPos.x, z: attackerPos.z };
      guard.replanTimer = 0;
    }
    return { killed: false, enteredCombat };
  }

  public getMaxAwareness(): number {
    let max = 0;
    for (const g of this.guards) {
      if (g.state === 'dead') continue;
      if (g.awareness > max) max = g.awareness;
    }
    return max;
  }

  public update(
    dt: number,
    playerPos: Vec3,
    playerCrouching: boolean,
    playerInGrass: boolean,
    sightRange: number,
    stormFactor: number,
    colliders: ReadonlyArray<AABB>,
    platforms: ReadonlyArray<WalkablePlatform>,
    onGuardFire: (guard: GuardData, muzzlePos: THREE.Vector3, targetPos: Vec3, hit: boolean) => void,
    onCombatAlert: (guard: GuardData) => void,
  ): void {
    const neighborList = this.guards.map((g) => ({
      id: g.id,
      x: g.x,
      z: g.z,
      alive: g.state !== 'dead',
    }));

    for (const g of this.guards) {
      const rig = this.rigs.get(g.id);
      if (!rig) continue;

      // Death terrain-aligned collapse animation (0.55s)
      if (g.state === 'dead') {
        g.deathTimer = Math.min(0.55, g.deathTimer + dt);
        const t = g.deathTimer / 0.55;
        const ease = 1 - Math.pow(1 - t, 3);
        const n = getTerrainNormal(g.x, g.z, 0.6);
        const tiltZ = clamp(-n.x * 0.45, -0.35, 0.35);
        const tiltX = -Math.PI * 0.48 * ease + clamp(n.z * 0.45, -0.35, 0.35) * ease;
        rig.root.position.set(g.x, g.y, g.z);
        rig.pelvis.position.y = 0.92 * (1 - ease) + 0.24 * ease;
        rig.torso.rotation.set(tiltX, 0, tiltZ * ease);
        rig.leftLeg.rotation.x = 0.35 * ease;
        rig.rightLeg.rotation.x = -0.2 * ease;
        rig.leftArm.rotation.x = -0.45 * ease;
        rig.rightArm.rotation.x = -0.35 * ease;
        continue;
      }

      if (g.hitFlinchTimer > 0) g.hitFlinchTimer -= dt;
      g.flashlightOn = stormFactor > 0.35 || g.role === 'pursuer';
      rig.flashlightCone.visible = g.flashlightOn;

      // Vision cone + LOS detection math
      const dx = playerPos.x - g.x;
      const dy = playerPos.y - (g.y + 1.55);
      const dz = playerPos.z - g.z;
      const dist = Math.hypot(dx, dz);
      const angleToPlayer = Math.atan2(dx, dz);
      const angleDiff = Math.abs(wrapAngle(angleToPlayer - g.yaw));

      let seesPlayer = false;
      if (dist < sightRange && (angleDiff < GUARD_VISION_HALF_ANGLE_RAD || dist < 4.5 || g.state === 'combat')) {
        seesPlayer = hasLineOfSight(
          { x: g.x, y: g.y + 1.55, z: g.z },
          playerPos,
          colliders,
          true,
        );
      }

      if (seesPlayer) {
        g.lastSeenPlayerPos = { ...playerPos };
        const rate = computeDetectionRate(dist, sightRange, playerCrouching, playerInGrass);
        g.awareness = Math.min(100, g.awareness + rate * dt);
        if (g.awareness >= 100 && g.state !== 'combat') {
          g.state = 'combat';
          if (!g.alertShouted) {
            g.alertShouted = true;
            onCombatAlert(g);
            this.alertGuardsInRadius({ x: g.x, y: g.y, z: g.z }, GUARD_SHOUT_RADIUS, true);
          }
        } else if (g.awareness >= 30 && g.state === 'unaware') {
          g.state = 'suspicious';
          g.investigateTarget = { x: playerPos.x, z: playerPos.z };
          g.replanTimer = 0;
        }
      } else {
        g.awareness = Math.max(0, g.awareness - 14 * dt);
        if (g.state === 'suspicious' && g.awareness < 10 && !g.investigateTarget) {
          g.state = 'unaware';
        }
      }

      // Movement via A* pathfinding + separation steering (snipers stay on perch)
      let moveTarget: Vec2 | null = null;
      let moveSpeed = 0;
      const isStaticSniper = g.role === 'sniper';

      if (g.role === 'pursuer') {
        moveTarget = { x: playerPos.x, z: playerPos.z };
        moveSpeed = 4.6;
      } else if (g.state === 'combat' && !isStaticSniper) {
        if (dist > 14 || !seesPlayer) {
          moveTarget = g.lastSeenPlayerPos
            ? { x: g.lastSeenPlayerPos.x, z: g.lastSeenPlayerPos.z }
            : { x: playerPos.x, z: playerPos.z };
          moveSpeed = g.role === 'heavy' ? 2.8 : 3.9;
        }
      } else if (g.state === 'suspicious' && !isStaticSniper && g.investigateTarget) {
        if (Math.hypot(g.x - g.investigateTarget.x, g.z - g.investigateTarget.z) < 2.2) {
          g.investigateTarget = null;
        } else {
          moveTarget = g.investigateTarget;
          moveSpeed = 2.6;
        }
      } else if (g.state === 'unaware' && !isStaticSniper && g.patrolPoints.length > 1) {
        const pt = g.patrolPoints[g.patrolIndex];
        if (Math.hypot(g.x - pt.x, g.z - pt.z) < 1.8) {
          g.patrolWait += dt;
          if (g.patrolWait > 2.2) {
            g.patrolWait = 0;
            g.patrolIndex = (g.patrolIndex + 1) % g.patrolPoints.length;
          }
        } else {
          moveTarget = pt;
          moveSpeed = 1.9;
        }
      }

      g.replanTimer -= dt;
      if (moveTarget && moveSpeed > 0) {
        if (g.replanTimer <= 0 || g.path.length === 0) {
          g.replanTimer = GUARD_REPLAN_INTERVAL;
          g.path = this.navGrid.findPath({ x: g.x, z: g.z }, moveTarget, 900);
          g.pathIndex = 0;
        }
        const wp = g.path[g.pathIndex] ?? moveTarget;
        const wdx = wp.x - g.x;
        const wdz = wp.z - g.z;
        const wdist = Math.hypot(wdx, wdz);
        if (wdist < 1.2 && g.pathIndex < g.path.length - 1) {
          g.pathIndex++;
        }
        if (wdist > 0.25) {
          const sep = computeSeparationForce(g.id, g.x, g.z, neighborList, GUARD_SEPARATION_RADIUS);
          const dirX = wdx / wdist + sep.x * 1.1;
          const dirZ = wdz / wdist + sep.z * 1.1;
          const nLen = Math.hypot(dirX, dirZ) || 1;
          g.vx = (dirX / nLen) * moveSpeed;
          g.vz = (dirZ / nLen) * moveSpeed;
          g.x += g.vx * dt;
          g.z += g.vz * dt;
          g.y = sampleGround(g.x, g.z, platforms, g.y).height;
        } else {
          g.vx = 0;
          g.vz = 0;
        }
      } else {
        g.vx = 0;
        g.vz = 0;
      }

      // Smooth facing yaw
      const desiredYaw =
        g.state === 'combat' && seesPlayer
          ? angleToPlayer
          : Math.hypot(g.vx, g.vz) > 0.2
            ? Math.atan2(g.vx, g.vz)
            : g.yaw;
      g.yaw += wrapAngle(desiredYaw - g.yaw) * Math.min(1, dt * 6.5);

      // Combat firing (3-round bursts, sniper laser telegraph)
      rig.laserLine.visible = false;
      if (g.state === 'combat' && seesPlayer && dist < 54) {
        if (g.role === 'sniper') {
          rig.laserLine.visible = true;
          g.sniperCharge += dt;
          if (g.sniperCharge >= 1.35) {
            g.sniperCharge = 0;
            const muzzlePos = this.getMuzzleWorldPos(g.id);
            const hitChance = clamp(0.75 - dist * 0.008, 0.25, 0.72);
            onGuardFire(g, muzzlePos, playerPos, Math.random() < hitChance);
          }
        } else if (g.burstRemaining > 0) {
          g.burstTimer -= dt;
          if (g.burstTimer <= 0) {
            g.burstRemaining--;
            g.burstTimer = 0.14;
            const muzzlePos = this.getMuzzleWorldPos(g.id);
            const hitChance = clamp(0.55 - dist * 0.008, 0.16, 0.52);
            onGuardFire(g, muzzlePos, playerPos, Math.random() < hitChance);
          }
        } else {
          g.fireCooldown -= dt;
          if (g.fireCooldown <= 0) {
            g.burstRemaining = 3;
            g.burstTimer = 0;
            g.fireCooldown = g.role === 'heavy' ? 1.45 : 1.75;
          }
        }
      } else {
        g.sniperCharge = 0;
      }

      // Articulated joint animation
      const speed = Math.hypot(g.vx, g.vz);
      g.walkCycle += dt * speed * 2.4;
      const swing = Math.min(1, speed / 3.5) * Math.sin(g.walkCycle) * 0.58;
      rig.root.position.set(g.x, g.y, g.z);
      rig.root.rotation.y = g.yaw;
      rig.pelvis.position.y = 0.92 + Math.abs(Math.sin(g.walkCycle)) * Math.min(0.06, speed * 0.015);
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;

      const flinchX = g.hitFlinchTimer > 0 ? -0.25 : 0;
      rig.torso.rotation.set(flinchX, 0, 0);

      if (g.state === 'combat') {
        // Raise arms to aim rifle
        rig.rightArm.rotation.x = -1.18 + clamp(-dy / Math.max(dist, 2), -0.5, 0.5);
        rig.leftArm.rotation.x = -0.95;
      } else {
        rig.rightArm.rotation.x = -0.35 - swing * 0.3;
        rig.leftArm.rotation.x = swing * 0.45;
      }
    }
  }

  public getGuardBulletDamage(role: GuardRole): number {
    return role === 'sniper' ? 22 : role === 'commander' ? 14 : GUARD_BULLET_DAMAGE;
  }

  private clearMeshes(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.rigs.clear();
  }

  public dispose(): void {
    this.clearMeshes();
    this.group.parent?.remove(this.group);
  }
}
