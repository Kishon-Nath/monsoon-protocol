import * as THREE from 'three';
import {
  DRONE_HP,
  DRONE_SPOT_RADIUS,
  DRONE_SPOT_TIME,
  ZONE_DEFS,
} from '../core/constants.ts';
import type { ReconDroneData, Vec3 } from '../core/types.ts';
import { getTerrainHeight } from '../core/math.ts';

interface DroneRig {
  group: THREE.Group;
  eyeMat: THREE.MeshBasicMaterial;
  coneMat: THREE.MeshBasicMaterial;
  rotors: THREE.Mesh[];
}

/**
 * 2 Hovering Recon Drones spawned at 1/3 Cores (Sunset phase):
 * - Armored central pod + glowing cyan/crimson camera eye
 * - 4 angled rotor arms with spinning rotor discs
 * - Translucent volumetric downward spotlight cone (additive, depthWrite: false, NO shadow map)
 */
export class ReconDroneManager {
  public drones: ReconDroneData[] = [];
  private readonly rigs = new Map<string, DroneRig>();
  private readonly group = new THREE.Group();
  private deployed = false;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  public reset(): void {
    this.clear();
    this.drones = [];
    this.deployed = false;
  }

  public deploy(): void {
    if (this.deployed) return;
    this.deployed = true;

    const specs = [
      { id: 'drone-1', center: ZONE_DEFS[1].center, radius: 22, alt: 11.5, speed: 0.42 },
      { id: 'drone-2', center: ZONE_DEFS[2].center, radius: 24, alt: 12.0, speed: -0.36 },
    ];

    for (const s of specs) {
      const data: ReconDroneData = {
        id: s.id,
        x: s.center.x + s.radius,
        y: getTerrainHeight(s.center.x, s.center.z) + s.alt,
        z: s.center.z,
        yaw: 0,
        hp: DRONE_HP,
        maxHp: DRONE_HP,
        alive: true,
        orbitCenter: { ...s.center },
        orbitRadius: s.radius,
        orbitAngle: s.speed > 0 ? 0 : Math.PI,
        orbitSpeed: s.speed,
        altitudeOffset: s.alt,
        spotTimer: 0,
        alerted: false,
        tagged: false,
        hitFlinchTimer: 0,
        rotorAngle: 0,
        sweepPhase: 0,
      };
      this.drones.push(data);
      const rig = this.buildRig();
      this.group.add(rig.group);
      this.rigs.set(data.id, rig);
    }
  }

  private buildRig(): DroneRig {
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x2b3440,
      roughness: 0.38,
      metalness: 0.72,
    });
    const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 1), hullMat);
    pod.scale.set(1.25, 0.62, 1.4);
    pod.castShadow = true;
    g.add(pod);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x22e5ff });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), eyeMat);
    eye.position.set(0, -0.22, 0.56);
    g.add(eye);

    const rotors: THREE.Mesh[] = [];
    const rotorMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const armAngles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75];
    for (const ang of armAngles) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 1.45), hullMat);
      arm.rotation.y = ang;
      arm.position.set(Math.sin(ang) * 0.72, 0.14, Math.cos(ang) * 0.72);
      g.add(arm);

      const disc = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.52, 16), rotorMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(Math.sin(ang) * 1.32, 0.24, Math.cos(ang) * 1.32);
      g.add(disc);
      rotors.push(disc);
    }

    // Translucent volumetric downward spotlight cone (additive, depthWrite: false)
    const coneHeight = 14.5;
    const coneGeo = new THREE.ConeGeometry(DRONE_SPOT_RADIUS * 0.78, coneHeight, 18, 1, true);
    coneGeo.translate(0, -coneHeight / 2, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffe885,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = -0.25;
    g.add(cone);

    return { group: g, eyeMat, coneMat, rotors };
  }

  public applyDamage(drone: ReconDroneData, dmg: number): boolean {
    if (!drone.alive) return false;
    drone.hp = Math.max(0, drone.hp - dmg);
    drone.hitFlinchTimer = 0.18;
    if (drone.hp <= 0) {
      drone.alive = false;
      const rig = this.rigs.get(drone.id);
      if (rig) rig.group.visible = false;
      return true;
    }
    return false;
  }

  public update(
    dt: number,
    playerPos: Vec3,
    playerCrouching: boolean,
    playerInGrass: boolean,
    onDroneAlert: (drone: ReconDroneData) => void,
  ): void {
    for (const d of this.drones) {
      if (!d.alive) continue;
      const rig = this.rigs.get(d.id);
      if (!rig) continue;

      d.orbitAngle += d.orbitSpeed * dt;
      d.sweepPhase += dt * 1.4;
      d.rotorAngle += dt * 36;
      if (d.hitFlinchTimer > 0) d.hitFlinchTimer -= dt;

      d.x = d.orbitCenter.x + Math.cos(d.orbitAngle) * d.orbitRadius;
      d.z = d.orbitCenter.z + Math.sin(d.orbitAngle) * d.orbitRadius;
      const groundY = Math.max(0, getTerrainHeight(d.x, d.z));
      d.y = groundY + d.altitudeOffset + Math.sin(d.sweepPhase) * 1.25;
      d.yaw = -d.orbitAngle + (d.orbitSpeed > 0 ? Math.PI : 0);

      rig.group.position.set(d.x, d.y, d.z);
      rig.group.rotation.y = d.yaw;
      rig.group.rotation.z = d.hitFlinchTimer > 0 ? 0.32 : Math.sin(d.sweepPhase * 0.6) * 0.08;
      for (const r of rig.rotors) r.rotation.z = d.rotorAngle;

      // Detection cone check below drone
      const horizDist = Math.hypot(playerPos.x - d.x, playerPos.z - d.z);
      const concealed = playerCrouching && playerInGrass;
      const effectiveRadius = concealed ? DRONE_SPOT_RADIUS * 0.45 : DRONE_SPOT_RADIUS;

      if (horizDist < effectiveRadius && playerPos.y < d.y) {
        d.spotTimer = Math.min(DRONE_SPOT_TIME, d.spotTimer + dt);
        rig.coneMat.color.setHex(0xff9f1c);
        if (d.spotTimer >= DRONE_SPOT_TIME) {
          if (!d.alerted) {
            d.alerted = true;
            onDroneAlert(d);
          }
          rig.coneMat.color.setHex(0xff2b2b);
          rig.coneMat.opacity = 0.28;
          rig.eyeMat.color.setHex(0xff2b2b);
        }
      } else {
        d.spotTimer = Math.max(0, d.spotTimer - dt * 0.7);
        if (d.spotTimer < 0.1) {
          d.alerted = false;
          rig.coneMat.color.setHex(0xffe885);
          rig.coneMat.opacity = 0.18;
          rig.eyeMat.color.setHex(0x22e5ff);
        }
      }
    }
  }

  private clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.rigs.clear();
  }

  public dispose(): void {
    this.clear();
    this.group.parent?.remove(this.group);
  }
}
