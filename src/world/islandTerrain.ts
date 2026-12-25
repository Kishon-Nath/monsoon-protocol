import * as THREE from 'three';
import { WORLD_HALF, WORLD_SIZE } from '../core/constants.ts';
import { clamp, getTerrainHeight, getTerrainNormal, smoothstep } from '../core/math.ts';
import type { PBRTextureLibrary } from '../graphics/pbrTextures.ts';

export interface IslandTerrainResult {
  mesh: THREE.Mesh;
  heightMapTex: THREE.DataTexture;
  material: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Builds the 280x280m Kora Atoll terrain mesh with vertex-color slope splatting
 * AND bakes a 256x256 linear DataTexture heightmap for the ocean shoreline foam shader.
 */
export function buildIslandTerrain(textures: PBRTextureLibrary): IslandTerrainResult {
  const segments = 160;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const colDeepSand = new THREE.Color('#8A7A58');
  const colSand = new THREE.Color('#EAD09B');
  const colSoil = new THREE.Color('#4B7432');
  const colLush = new THREE.Color('#488B2E');
  const colRock = new THREE.Color('#64635E');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const n = getTerrainNormal(x, z, 0.9);
    const slope = 1 - clamp(n.y, 0, 1);

    // Rich tropical slope & elevation splatting
    if (y < -0.4) {
      tmp.copy(colDeepSand).lerp(colSand, smoothstep(-3.8, -0.4, y));
    } else if (y < 2.4) {
      tmp.copy(colSand).lerp(colLush, smoothstep(1.65, 2.55, y));
    } else if (y < 10.5) {
      tmp.copy(colLush).lerp(colSoil, smoothstep(5.5, 10.5, y) * 0.45);
    } else {
      tmp.copy(colSoil).lerp(colRock, smoothstep(10.5, 16.5, y) * 0.55);
    }

    // Volcanic basalt cliff exposure on steep slopes
    const rockMask = smoothstep(0.16, 0.4, slope);
    tmp.lerp(colRock, rockMask);

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // Tile PBR soil/sand texture subtly for tactile ground micro-detail
  textures.soil.map.repeat.set(34, 34);
  textures.soil.normalMap.repeat.set(34, 34);
  textures.soil.roughnessMap.repeat.set(34, 34);

  // Neutral white-tinted albedo via vertexColors multiplied by subtle brightness
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: textures.soil.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: textures.soil.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  // Bake exact 256x256 linear heightmap DataTexture for Ocean shoreline depth & surf foam
  // Encodes terrain y in [-10, +30] -> [0, 255]
  const hmSize = 256;
  const hmData = new Uint8Array(hmSize * hmSize * 4);
  for (let py = 0; py < hmSize; py++) {
    const v = py / (hmSize - 1);
    const wz = -WORLD_HALF + v * WORLD_SIZE;
    for (let px = 0; px < hmSize; px++) {
      const u = px / (hmSize - 1);
      const wx = -WORLD_HALF + u * WORLD_SIZE;
      const h = getTerrainHeight(wx, wz);
      const encoded = Math.round(clamp((h + 10) / 40, 0, 1) * 255);
      const idx = (py * hmSize + px) * 4;
      hmData[idx] = encoded;
      hmData[idx + 1] = encoded;
      hmData[idx + 2] = encoded;
      hmData[idx + 3] = 255;
    }
  }
  const heightMapTex = new THREE.DataTexture(hmData, hmSize, hmSize, THREE.RGBAFormat);
  heightMapTex.colorSpace = THREE.NoColorSpace;
  heightMapTex.wrapS = THREE.ClampToEdgeWrapping;
  heightMapTex.wrapT = THREE.ClampToEdgeWrapping;
  heightMapTex.minFilter = THREE.LinearFilter;
  heightMapTex.magFilter = THREE.LinearFilter;
  heightMapTex.needsUpdate = true;

  return {
    mesh,
    heightMapTex,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
      heightMapTex.dispose();
    },
  };
}
