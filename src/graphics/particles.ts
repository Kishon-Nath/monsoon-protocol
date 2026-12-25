import * as THREE from 'three';
import { EXTRACTION_TRIGGER, PIER_HEIGHT } from '../core/constants.ts';
import { mulberry32 } from '../core/math.ts';

interface BurstParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface TracerBeam {
  active: boolean;
  line: THREE.Line;
  life: number;
  maxLife: number;
}

const MAX_RAIN = 3600;
const MAX_BURST = 320;
const MAX_POLLEN = 180;
const MAX_FLARE = 90;
const MAX_TRACERS = 24;

export class ParticleSystem {
  private readonly group = new THREE.Group();
  private readonly rand = mulberry32(9001);
  private readonly spriteTex: THREE.CanvasTexture;

  // Slanted Monsoon rain streaks (LineSegments for crisp fast streaks)
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainPos: Float32Array;
  private readonly rainSeeds: Float32Array;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly rainLines: THREE.LineSegments;
  private activeRainCount = 1400;

  // Sunlit Golden Hour pollen motes
  private readonly pollenGeo: THREE.BufferGeometry;
  private readonly pollenPos: Float32Array;
  private readonly pollenMat: THREE.PointsMaterial;
  private readonly pollenPoints: THREE.Points;

  // Pooled explosion / fire / smoke / spark burst particles
  private readonly burstParticles: BurstParticle[] = [];
  private readonly burstGeo: THREE.BufferGeometry;
  private readonly burstPositions: Float32Array;
  private readonly burstColors: Float32Array;
  private readonly burstMat: THREE.PointsMaterial;
  private readonly burstPoints: THREE.Points;

  // Emerald green extraction flare smoke column
  private readonly flareParticles: BurstParticle[] = [];
  private readonly flareGeo: THREE.BufferGeometry;
  private readonly flarePositions: Float32Array;
  private readonly flareColors: Float32Array;
  private readonly flareMat: THREE.PointsMaterial;
  private readonly flarePoints: THREE.Points;
  private flareActive = false;
  private flareSpawnAccum = 0;

  // Pooled bullet tracer beams
  private readonly tracers: TracerBeam[] = [];

  constructor(scene: THREE.Scene, rainCount: number) {
    this.activeRainCount = Math.min(MAX_RAIN, rainCount);
    scene.add(this.group);

    // Rain streaks
    this.rainPos = new Float32Array(MAX_RAIN * 2 * 3);
    this.rainSeeds = new Float32Array(MAX_RAIN * 3);
    for (let i = 0; i < MAX_RAIN; i++) {
      this.rainSeeds[i * 3] = (this.rand() - 0.5) * 46;
      this.rainSeeds[i * 3 + 1] = this.rand() * 24;
      this.rainSeeds[i * 3 + 2] = (this.rand() - 0.5) * 46;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainGeo.setDrawRange(0, this.activeRainCount * 2);
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xbdd8f2,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);

    // Soft radial circular sprite texture (eliminates square pixel particles)
    const dotCanvas = document.createElement('canvas');
    dotCanvas.width = 64;
    dotCanvas.height = 64;
    const dctx = dotCanvas.getContext('2d');
    if (dctx) {
      const grad = dctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      dctx.fillStyle = grad;
      dctx.fillRect(0, 0, 64, 64);
    }
    this.spriteTex = new THREE.CanvasTexture(dotCanvas);
    this.spriteTex.colorSpace = THREE.SRGBColorSpace;

    // Golden pollen motes
    this.pollenPos = new Float32Array(MAX_POLLEN * 3);
    for (let i = 0; i < MAX_POLLEN; i++) {
      this.pollenPos[i * 3] = (this.rand() - 0.5) * 38;
      this.pollenPos[i * 3 + 1] = 0.5 + this.rand() * 7.5;
      this.pollenPos[i * 3 + 2] = (this.rand() - 0.5) * 38;
    }
    this.pollenGeo = new THREE.BufferGeometry();
    this.pollenGeo.setAttribute('position', new THREE.BufferAttribute(this.pollenPos, 3));
    this.pollenMat = new THREE.PointsMaterial({
      color: 0xffe9a8,
      map: this.spriteTex,
      size: 0.24,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.pollenPoints = new THREE.Points(this.pollenGeo, this.pollenMat);
    this.pollenPoints.frustumCulled = false;
    this.group.add(this.pollenPoints);

    // Pooled burst particles
    this.burstPositions = new Float32Array(MAX_BURST * 3);
    this.burstColors = new Float32Array(MAX_BURST * 3);
    for (let i = 0; i < MAX_BURST; i++) {
      this.burstParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color(1, 0.5, 0.1),
        size: 0.5,
        life: 0,
        maxLife: 1,
        gravity: -9,
      });
      this.burstPositions[i * 3 + 1] = -999;
    }
    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.burstPositions, 3));
    this.burstGeo.setAttribute('color', new THREE.BufferAttribute(this.burstColors, 3));
    this.burstMat = new THREE.PointsMaterial({
      size: 0.85,
      map: this.spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.burstPoints = new THREE.Points(this.burstGeo, this.burstMat);
    this.burstPoints.frustumCulled = false;
    this.group.add(this.burstPoints);

    // Extraction green flare plume
    this.flarePositions = new Float32Array(MAX_FLARE * 3);
    this.flareColors = new Float32Array(MAX_FLARE * 3);
    for (let i = 0; i < MAX_FLARE; i++) {
      this.flareParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color('#10F58A'),
        size: 1.4,
        life: 0,
        maxLife: 3.4,
        gravity: 2.2,
      });
      this.flarePositions[i * 3 + 1] = -999;
    }
    this.flareGeo = new THREE.BufferGeometry();
    this.flareGeo.setAttribute('position', new THREE.BufferAttribute(this.flarePositions, 3));
    this.flareGeo.setAttribute('color', new THREE.BufferAttribute(this.flareColors, 3));
    this.flareMat = new THREE.PointsMaterial({
      size: 2.6,
      map: this.spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.flarePoints = new THREE.Points(this.flareGeo, this.flareMat);
    this.flarePoints.frustumCulled = false;
    this.group.add(this.flarePoints);

    // Pooled tracers
    for (let i = 0; i < MAX_TRACERS; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffdf88,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      this.group.add(line);
      this.tracers.push({ active: false, line, life: 0, maxLife: 0.1 });
    }
  }

  public setRainCount(count: number): void {
    this.activeRainCount = Math.min(MAX_RAIN, count);
    this.rainGeo.setDrawRange(0, this.activeRainCount * 2);
  }

  public setFlareActive(active: boolean): void {
    this.flareActive = active;
  }

  public spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0xffdd78, duration = 0.09): void {
    const slot = this.tracers.find((t) => !t.active) ?? this.tracers[0];
    slot.active = true;
    slot.life = duration;
    slot.maxLife = duration;
    const attr = slot.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, from.x, from.y, from.z);
    attr.setXYZ(1, to.x, to.y, to.z);
    attr.needsUpdate = true;
    const mat = slot.line.material as THREE.LineBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.92;
    slot.line.visible = true;
  }

  public spawnImpactSparks(pos: THREE.Vector3, colorHex = 0xffd27a, count = 8): void {
    let spawned = 0;
    for (const p of this.burstParticles) {
      if (p.active) continue;
      p.active = true;
      p.pos.copy(pos);
      p.vel.set(
        (this.rand() - 0.5) * 6.5,
        1.5 + this.rand() * 4.5,
        (this.rand() - 0.5) * 6.5,
      );
      p.color.setHex(colorHex);
      p.life = 0.25 + this.rand() * 0.25;
      p.maxLife = p.life;
      p.gravity = -14;
      spawned++;
      if (spawned >= count) break;
    }
  }

  public spawnExplosion(pos: THREE.Vector3): void {
    let spawned = 0;
    for (const p of this.burstParticles) {
      if (p.active) continue;
      const isSmoke = spawned % 3 === 0;
      p.active = true;
      p.pos.copy(pos).add(
        new THREE.Vector3((this.rand() - 0.5) * 1.4, this.rand() * 0.8, (this.rand() - 0.5) * 1.4),
      );
      const speed = isSmoke ? 3 + this.rand() * 4 : 6 + this.rand() * 14;
      const ang = this.rand() * Math.PI * 2;
      p.vel.set(
        Math.cos(ang) * speed,
        isSmoke ? 4 + this.rand() * 6 : 2 + this.rand() * 11,
        Math.sin(ang) * speed,
      );
      if (isSmoke) {
        p.color.setHex(0x282624);
        p.gravity = 1.4;
        p.life = 1.4 + this.rand() * 1.1;
      } else if (spawned % 2 === 0) {
        p.color.setHex(0xff9b21);
        p.gravity = -4;
        p.life = 0.45 + this.rand() * 0.45;
      } else {
        p.color.setHex(0xff3e10);
        p.gravity = -6;
        p.life = 0.35 + this.rand() * 0.35;
      }
      p.maxLife = p.life;
      spawned++;
      if (spawned >= 58) break;
    }
  }

  public reset(): void {
    this.flareActive = false;
    this.flareSpawnAccum = 0;
    for (let i = 0; i < MAX_BURST; i++) {
      this.burstParticles[i].active = false;
      this.burstPositions[i * 3 + 1] = -999;
    }
    for (let i = 0; i < MAX_FLARE; i++) {
      this.flareParticles[i].active = false;
      this.flarePositions[i * 3 + 1] = -999;
    }
    for (const t of this.tracers) {
      t.active = false;
      t.line.visible = false;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    rainIntensity: number,
    windStrength: number,
  ): void {
    // Rain streaks centered around player
    this.rainMat.opacity = rainIntensity * 0.48;
    if (rainIntensity > 0.02) {
      const slantX = windStrength * 0.42;
      const slantZ = windStrength * 0.14;
      const fallSpeed = 24 + windStrength * 5;
      for (let i = 0; i < this.activeRainCount; i++) {
        let rx = this.rainSeeds[i * 3] + slantX * dt * 2.5;
        let ry = this.rainSeeds[i * 3 + 1] - fallSpeed * dt;
        let rz = this.rainSeeds[i * 3 + 2] + slantZ * dt * 2.5;
        if (ry < -4) ry += 26;
        if (rx > 23) rx -= 46;
        if (rz > 23) rz -= 46;
        this.rainSeeds[i * 3] = rx;
        this.rainSeeds[i * 3 + 1] = ry;
        this.rainSeeds[i * 3 + 2] = rz;

        const wx = playerPos.x + rx;
        const wy = playerPos.y + ry;
        const wz = playerPos.z + rz;
        const base = i * 6;
        this.rainPos[base] = wx;
        this.rainPos[base + 1] = wy;
        this.rainPos[base + 2] = wz;
        this.rainPos[base + 3] = wx - slantX * 0.34;
        this.rainPos[base + 4] = wy + 1.05;
        this.rainPos[base + 5] = wz - slantZ * 0.34;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    }

    // Golden pollen motes (fade out in storm)
    this.pollenMat.opacity = Math.max(0, 0.58 * (1 - rainIntensity * 1.4));
    if (this.pollenMat.opacity > 0.02) {
      for (let i = 0; i < MAX_POLLEN; i++) {
        let px = this.pollenPos[i * 3] + Math.sin(elapsed * 0.5 + i) * dt * 0.6;
        let py = this.pollenPos[i * 3 + 1] + Math.cos(elapsed * 0.4 + i * 1.7) * dt * 0.25;
        let pz = this.pollenPos[i * 3 + 2] + Math.cos(elapsed * 0.35 + i * 0.8) * dt * 0.5;
        if (px > 19) px -= 38;
        if (px < -19) px += 38;
        if (pz > 19) pz -= 38;
        if (pz < -19) pz += 38;
        if (py > 8.5) py = 0.8;
        if (py < 0.4) py = 7.8;
        this.pollenPos[i * 3] = px;
        this.pollenPos[i * 3 + 1] = py;
        this.pollenPos[i * 3 + 2] = pz;
      }
      this.pollenPoints.position.set(playerPos.x, Math.max(0, playerPos.y - 2), playerPos.z);
      this.pollenGeo.attributes.position.needsUpdate = true;
    }

    // Burst particles
    let burstDirty = false;
    for (let i = 0; i < MAX_BURST; i++) {
      const p = this.burstParticles[i];
      if (!p.active) continue;
      burstDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.burstPositions[i * 3 + 1] = -999;
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      this.burstPositions[i * 3] = p.pos.x;
      this.burstPositions[i * 3 + 1] = p.pos.y;
      this.burstPositions[i * 3 + 2] = p.pos.z;
      this.burstColors[i * 3] = p.color.r * t;
      this.burstColors[i * 3 + 1] = p.color.g * t;
      this.burstColors[i * 3 + 2] = p.color.b * t;
    }
    if (burstDirty) {
      this.burstGeo.attributes.position.needsUpdate = true;
      this.burstGeo.attributes.color.needsUpdate = true;
    }

    // Emerald extraction smoke flare plume
    if (this.flareActive) {
      this.flareSpawnAccum += dt;
      while (this.flareSpawnAccum >= 0.045) {
        this.flareSpawnAccum -= 0.045;
        const slot = this.flareParticles.find((p) => !p.active);
        if (slot) {
          slot.active = true;
          slot.pos.set(
            EXTRACTION_TRIGGER.x + (this.rand() - 0.5) * 0.6,
            PIER_HEIGHT + 0.3,
            EXTRACTION_TRIGGER.z + (this.rand() - 0.5) * 0.6,
          );
          slot.vel.set(
            (this.rand() - 0.5) * 1.4 + windStrength * 0.75,
            5.5 + this.rand() * 2.5,
            (this.rand() - 0.5) * 1.4 + windStrength * 0.3,
          );
          slot.color.setHex(0x10f58a);
          slot.life = 2.8 + this.rand() * 1.2;
          slot.maxLife = slot.life;
        }
      }
    }

    let flareDirty = false;
    for (let i = 0; i < MAX_FLARE; i++) {
      const p = this.flareParticles[i];
      if (!p.active) continue;
      flareDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.flarePositions[i * 3 + 1] = -999;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.x += windStrength * dt * 0.35;
      const t = p.life / p.maxLife;
      this.flarePositions[i * 3] = p.pos.x;
      this.flarePositions[i * 3 + 1] = p.pos.y;
      this.flarePositions[i * 3 + 2] = p.pos.z;
      this.flareColors[i * 3] = p.color.r * t;
      this.flareColors[i * 3 + 1] = p.color.g * t;
      this.flareColors[i * 3 + 2] = p.color.b * t;
    }
    if (flareDirty) {
      this.flareGeo.attributes.position.needsUpdate = true;
      this.flareGeo.attributes.color.needsUpdate = true;
    }

    // Tracers
    for (const tr of this.tracers) {
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.line.visible = false;
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = tr.life / tr.maxLife;
      }
    }
  }

  public dispose(): void {
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.pollenGeo.dispose();
    this.pollenMat.dispose();
    this.burstGeo.dispose();
    this.burstMat.dispose();
    this.flareGeo.dispose();
    this.flareMat.dispose();
    this.spriteTex.dispose();
    for (const tr of this.tracers) {
      tr.line.geometry.dispose();
      (tr.line.material as THREE.Material).dispose();
    }
    this.group.parent?.remove(this.group);
  }
}
