import * as THREE from 'three';
import { GRASS_PATCHES, QUALITY_PRESETS, WORLD_HALF } from '../core/constants.ts';
import { getTerrainHeight, isFoliageExcluded, mulberry32 } from '../core/math.ts';
import type { QualityPreset } from '../core/types.ts';
import type { PBRTextureLibrary } from '../graphics/pbrTextures.ts';

interface WindUniforms {
  uWindTime: { value: number };
  uWindStrength: { value: number };
}

function createPalmTrunkGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.45, 2.8, 0.15),
    new THREE.Vector3(1.15, 5.8, -0.1),
    new THREE.Vector3(1.65, 8.6, 0.05),
  ]);
  const geo = new THREE.TubeGeometry(curve, 14, 0.28, 8, false);
  // Taper radius smoothly from 0.34m at base to 0.14m at crown
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = Math.max(0, Math.min(1, v.y / 8.6));
    curve.getPoint(t, center);
    const scale = 1.22 - t * 0.72; // 1.22 -> 0.50 (0.34 -> 0.14)
    v.sub(center).multiplyScalar(scale).add(center);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createCurvedFrondGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.45, 4.4, 2, 7);
  // Shift base to origin extending along +Z and arch parabolically downward
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 2.2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = z / 4.4;
    const archY = Math.sin(t * Math.PI * 0.85) * 0.72 - t * t * 1.65;
    const foldY = -Math.abs(x) * 0.18;
    pos.setY(i, archY + foldY);
  }
  geo.computeVertexNormals();
  return geo;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const bladeCount = 3;
  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const baseIdx = b * 6;
    const w = 0.24;
    const h = 1.15;
    // 3-tier curved grass blade quad
    const verts: Array<[number, number, number, number]> = [
      [-w, 0, 0, 0],
      [w, 0, 1, 0],
      [-w * 0.75, h * 0.52, 0, 0.5],
      [w * 0.75, h * 0.52, 1, 0.5],
      [-w * 0.18, h, 0.2, 1],
      [w * 0.18, h, 0.8, 1],
    ];
    for (const [lx, ly, u, v] of verts) {
      const lean = ly * ly * 0.18;
      positions.push(lx * cos - lean * sin, ly, lx * sin + lean * cos);
      uvs.push(u, v);
    }
    indices.push(
      baseIdx,
      baseIdx + 1,
      baseIdx + 2,
      baseIdx + 1,
      baseIdx + 3,
      baseIdx + 2,
      baseIdx + 2,
      baseIdx + 3,
      baseIdx + 4,
      baseIdx + 3,
      baseIdx + 5,
      baseIdx + 4,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function attachWindShader(
  material: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  swayScale: number,
  heightStart: number,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uWindTime;
    shader.uniforms.uWindStrength = wind.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindStrength;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
         #else
           vec3 instPos = vec3(0.0);
         #endif
         float hFactor = max(0.0, (position.y - ${heightStart.toFixed(2)}) * ${swayScale.toFixed(3)});
         float phase = uWindTime * (1.2 + uWindStrength * 0.55) + instPos.x * 0.21 + instPos.z * 0.17;
         transformed.x += sin(phase) * hFactor * uWindStrength;
         transformed.z += cos(phase * 0.85) * hFactor * 0.6 * uWindStrength;`,
      );
  };
  material.customProgramCacheKey = () => `wind-${swayScale}-${heightStart}`;
}

export class VegetationSystem {
  public readonly group = new THREE.Group();
  private readonly wind: WindUniforms = {
    uWindTime: { value: 0 },
    uWindStrength: { value: 1.0 },
  };
  private readonly textures: PBRTextureLibrary;
  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];

  constructor(scene: THREE.Scene, textures: PBRTextureLibrary, quality: QualityPreset) {
    this.textures = textures;
    scene.add(this.group);
    this.rebuild(quality);
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      const child = this.group.children[0];
      this.group.remove(child);
    }
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    this.disposableGeos = [];
    this.disposableMats = [];
  }

  public rebuild(quality: QualityPreset): void {
    this.clear();
    const spec = QUALITY_PRESETS[quality];
    const rand = mulberry32(202677);

    // ----- 1. CURVED COCONUT PALMS (Instanced trunks + coconuts + 9 arched fronds each) -----
    const palmPlacements: Array<{ x: number; y: number; z: number; rot: number; scale: number }> = [];
    let attempts = 0;
    while (palmPlacements.length < spec.palmCount && attempts < spec.palmCount * 35) {
      attempts++;
      const x = (rand() - 0.5) * (WORLD_HALF * 1.78);
      const z = (rand() - 0.5) * (WORLD_HALF * 1.78);
      if (isFoliageExcluded(x, z, 2.2)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.1 || y > 19.5) continue;
      // Avoid clustering right on top of each other
      if (palmPlacements.some((p) => Math.hypot(p.x - x, p.z - z) < 5.2)) continue;
      palmPlacements.push({
        x,
        y: y - 0.25,
        z,
        rot: rand() * Math.PI * 2,
        scale: 0.78 + rand() * 0.58,
      });
    }

    const trunkGeo = createPalmTrunkGeometry();
    const frondGeo = createCurvedFrondGeometry();
    const coconutGeo = new THREE.SphereGeometry(0.18, 7, 6);
    this.disposableGeos.push(trunkGeo, frondGeo, coconutGeo);

    const trunkMat = new THREE.MeshStandardMaterial({
      map: this.textures.palmBark.map,
      normalMap: this.textures.palmBark.normalMap,
      roughnessMap: this.textures.palmBark.roughnessMap,
      roughness: 0.9,
      metalness: 0.0,
    });
    const frondMat = new THREE.MeshStandardMaterial({
      map: this.textures.palmFrond.map,
      normalMap: this.textures.palmFrond.normalMap,
      roughnessMap: this.textures.palmFrond.roughnessMap,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.55,
      metalness: 0.0,
    });
    attachWindShader(frondMat, this.wind, 0.22, -0.5);
    const coconutMat = new THREE.MeshStandardMaterial({
      color: 0x5c3a1e,
      roughness: 0.85,
      metalness: 0.0,
    });
    this.disposableMats.push(trunkMat, frondMat, coconutMat);

    const count = palmPlacements.length;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, count * 9);
    fronds.castShadow = true;
    fronds.receiveShadow = true;

    const coconuts = new THREE.InstancedMesh(coconutGeo, coconutMat, count * 3);
    coconuts.castShadow = false;

    const dummy = new THREE.Object3D();
    const frondDummy = new THREE.Object3D();
    const crownLocal = new THREE.Vector3(1.65, 8.52, 0.05);
    const crownWorld = new THREE.Vector3();
    let fi = 0;
    let ci = 0;

    for (let i = 0; i < count; i++) {
      const p = palmPlacements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      crownWorld.copy(crownLocal).applyMatrix4(dummy.matrix);

      // 9 arched curved palm fronds per crown
      for (let f = 0; f < 9; f++) {
        const yaw = p.rot + (f / 9) * Math.PI * 2 + (rand() - 0.5) * 0.25;
        const pitch = -0.18 + (f % 3) * 0.24;
        frondDummy.position.copy(crownWorld);
        frondDummy.rotation.set(pitch, yaw, 0, 'YXZ');
        frondDummy.scale.setScalar(p.scale * (0.88 + (f % 2) * 0.18));
        frondDummy.updateMatrix();
        fronds.setMatrixAt(fi++, frondDummy.matrix);
      }

      // 3 clustered coconuts
      for (let c = 0; c < 3; c++) {
        const ca = p.rot + (c / 3) * Math.PI * 2;
        frondDummy.position.set(
          crownWorld.x + Math.cos(ca) * 0.28 * p.scale,
          crownWorld.y - 0.28 * p.scale,
          crownWorld.z + Math.sin(ca) * 0.28 * p.scale,
        );
        frondDummy.rotation.set(0, 0, 0);
        frondDummy.scale.setScalar(p.scale);
        frondDummy.updateMatrix();
        coconuts.setMatrixAt(ci++, frondDummy.matrix);
      }
    }
    trunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    coconuts.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, fronds, coconuts);

    // ----- 2. TROPICAL FERNS -----
    const fernPlacements: Array<{ x: number; y: number; z: number; rot: number; scale: number }> = [];
    attempts = 0;
    while (fernPlacements.length < spec.fernCount && attempts < spec.fernCount * 20) {
      attempts++;
      const x = (rand() - 0.5) * (WORLD_HALF * 1.65);
      const z = (rand() - 0.5) * (WORLD_HALF * 1.65);
      if (isFoliageExcluded(x, z, 0.5)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.3 || y > 17) continue;
      fernPlacements.push({ x, y: y - 0.05, z, rot: rand() * Math.PI * 2, scale: 0.42 + rand() * 0.4 });
    }
    const ferns = new THREE.InstancedMesh(frondGeo, frondMat, fernPlacements.length * 5);
    ferns.receiveShadow = true;
    let fernIdx = 0;
    for (const fp of fernPlacements) {
      for (let k = 0; k < 5; k++) {
        frondDummy.position.set(fp.x, fp.y + 0.14, fp.z);
        frondDummy.rotation.set(-0.42, fp.rot + (k / 5) * Math.PI * 2, 0, 'YXZ');
        frondDummy.scale.setScalar(fp.scale * 0.6);
        frondDummy.updateMatrix();
        ferns.setMatrixAt(fernIdx++, frondDummy.matrix);
      }
    }
    ferns.instanceMatrix.needsUpdate = true;
    this.group.add(ferns);

    // ----- 3. MOSSY VOLCANIC BOULDERS -----
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
    const rockPos = rockGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rockPos.count; i++) {
      const vx = rockPos.getX(i);
      const vy = rockPos.getY(i);
      const vz = rockPos.getZ(i);
      const jag = 0.8 + Math.abs(Math.sin(vx * 3.1 + vy * 2.4 + vz * 1.9)) * 0.36;
      rockPos.setXYZ(i, vx * jag, vy * jag * 0.72, vz * jag);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({
      map: this.textures.basalt.map,
      normalMap: this.textures.basalt.normalMap,
      roughnessMap: this.textures.basalt.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.disposableGeos.push(rockGeo);
    this.disposableMats.push(rockMat);

    const boulderCount = 46;
    const boulders = new THREE.InstancedMesh(rockGeo, rockMat, boulderCount);
    boulders.castShadow = true;
    boulders.receiveShadow = true;
    let bi = 0;
    attempts = 0;
    while (bi < boulderCount && attempts < 1200) {
      attempts++;
      const x = (rand() - 0.5) * (WORLD_HALF * 1.75);
      const z = (rand() - 0.5) * (WORLD_HALF * 1.75);
      if (isFoliageExcluded(x, z, 2.5)) continue;
      const y = getTerrainHeight(x, z);
      if (y < -0.2) continue;
      const sx = 0.9 + rand() * 2.1;
      const sy = 0.7 + rand() * 1.6;
      const sz = 0.9 + rand() * 2.0;
      dummy.position.set(x, y - sy * 0.25, z);
      dummy.rotation.set(rand() * 0.3, rand() * Math.PI * 2, rand() * 0.3);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      boulders.setMatrixAt(bi++, dummy.matrix);
    }
    boulders.count = bi;
    boulders.instanceMatrix.needsUpdate = true;
    this.group.add(boulders);

    // ----- 4. SWAYING STEALTH TALL GRASS (Concealment Patches + ambient clumps) -----
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x3b7d2c,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    attachWindShader(grassMat, this.wind, 0.26, 0.0);
    this.disposableGeos.push(grassGeo);
    this.disposableMats.push(grassMat);

    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, spec.grassCount);
    grassMesh.receiveShadow = true;
    let gi = 0;

    // Dense concealment patches first (radius 6.0m each)
    const perPatch = Math.max(24, Math.floor((spec.grassCount * 0.62) / GRASS_PATCHES.length));
    for (const patch of GRASS_PATCHES) {
      for (let k = 0; k < perPatch && gi < spec.grassCount; k++) {
        const ang = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (patch.radius - 0.35);
        const gx = patch.x + Math.cos(ang) * r;
        const gz = patch.z + Math.sin(ang) * r;
        const gy = getTerrainHeight(gx, gz);
        dummy.position.set(gx, gy - 0.06, gz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const s = 0.85 + rand() * 0.55;
        dummy.scale.set(s, 0.95 + rand() * 0.55, s);
        dummy.updateMatrix();
        grassMesh.setMatrixAt(gi++, dummy.matrix);
      }
    }

    // Remaining ambient island grass tufts
    attempts = 0;
    while (gi < spec.grassCount && attempts < spec.grassCount * 8) {
      attempts++;
      const gx = (rand() - 0.5) * (WORLD_HALF * 1.65);
      const gz = (rand() - 0.5) * (WORLD_HALF * 1.65);
      if (isFoliageExcluded(gx, gz, -2.0)) continue;
      const gy = getTerrainHeight(gx, gz);
      if (gy < 1.9 || gy > 16.5) continue;
      dummy.position.set(gx, gy - 0.06, gz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.55 + rand() * 0.45;
      dummy.scale.set(s, 0.55 + rand() * 0.45, s);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(gi++, dummy.matrix);
    }
    grassMesh.count = gi;
    grassMesh.instanceMatrix.needsUpdate = true;
    this.group.add(grassMesh);
  }

  public update(elapsed: number, windStrength: number): void {
    this.wind.uWindTime.value = elapsed;
    this.wind.uWindStrength.value = windStrength;
  }

  public dispose(): void {
    this.clear();
    this.group.parent?.remove(this.group);
  }
}
