import {
  PIER_END,
  PIER_HALF_WIDTH,
  PIER_START,
  SPAWN_PAD_HEIGHT,
  SPAWN_PAD_RADIUS,
  SPAWN_POINT,
  TERRAIN_SEED,
  WORLD_HALF,
  ZONE_DEFS,
} from './constants.ts';
import type { Vec3 } from './types.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function hash2D(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2D(x: number, z: number, seed = TERRAIN_SEED): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz) * 2 - 1;
}

export function fbm2D(x: number, z: number, octaves = 4, seed = TERRAIN_SEED): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function flattenToPad(
  baseHeight: number,
  x: number,
  z: number,
  cx: number,
  cz: number,
  innerRadius: number,
  blendWidth: number,
  targetHeight: number,
): number {
  const d = Math.hypot(x - cx, z - cz);
  const w = 1 - smoothstep(innerRadius, innerRadius + blendWidth, d);
  return lerp(baseHeight, targetHeight, w);
}

function segmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { dist: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return { dist: Math.hypot(px - (ax + dx * t), pz - (az + dz * t)), t };
}

/**
 * Pure deterministic terrain heightfield for Kora Atoll (280x280m, X/Z in [-140, 140]).
 * Guarantees exact flattened heights for Spawn, Zone 1 Shipwreck, Zone 2 Ruins, Zone 3 Radar,
 * the wide Radar access ramp, the curved South/SE turquoise bay, and shoreline beach.
 */
export function getTerrainHeight(x: number, z: number): number {
  const nLarge = fbm2D(x * 0.011, z * 0.011, 4, TERRAIN_SEED);
  const nMed = fbm2D(x * 0.032 + 12.3, z * 0.032 - 7.1, 3, TERRAIN_SEED + 31);
  const nSmall = fbm2D(x * 0.08, z * 0.08, 2, TERRAIN_SEED + 97);

  // Island silhouette pushed slightly NW so South & SE wrap into a deep turquoise bay.
  const shiftX = x + 16;
  const shiftZ = z + 14;
  const radial = Math.hypot(shiftX / 106, shiftZ / 98);
  const coastNoise = nLarge * 0.16 + nMed * 0.06;
  const islandMask = 1 - smoothstep(0.68, 1.08, radial - coastNoise);

  // Base rolling volcanic hills inland
  let h = lerp(-7.2, 6.2 + nLarge * 4.8 + nMed * 1.9 + nSmall * 0.45, islandMask);

  // Dramatic volcanic backdrop ridge on the North/NW edge framing the island
  const ridgeDist = Math.hypot((x + 18) / 68, (z + 82) / 36);
  const ridgeMask = 1 - smoothstep(0.45, 1.25, ridgeDist);
  h += ridgeMask * (11.5 + Math.max(0, nMed) * 5.2);

  // West volcanic headland leading toward spawn cliff
  const westDist = Math.hypot((x + 76) / 32, (z - 32) / 48);
  h = Math.max(h, lerp(-7.2, 11.2 + nMed * 2.1, 1 - smoothstep(0.4, 1.2, westDist)));

  // Northeast cliff buttress supporting Radar Tower
  const neDist = Math.hypot((x - 50) / 38, (z + 36) / 36);
  h = Math.max(h, lerp(-7.2, 13.8 + nMed * 1.1, 1 - smoothstep(0.55, 1.18, neDist)));

  // South & South-East deep turquoise bay carving
  const southBay = smoothstep(54, 90, z + Math.sin(x * 0.04) * 5);
  const eastBay = smoothstep(68, 108, x + Math.cos(z * 0.035) * 4);
  const bayBlend = Math.max(southBay * 0.96, eastBay * 0.92);
  h = lerp(h, -6.8 + nMed * 0.8, bayBlend * smoothstep(26, 58, Math.hypot(x - 32, z - 44)));

  // Guaranteed deep bay pocket at (70, 95)
  const bayCenterD = Math.hypot(x - 70, z - 95);
  h = lerp(h, -6.5, 1 - smoothstep(14, 34, bayCenterD));

  // Gentle sandy beach cove around pier beachhead (32, 46)
  h = flattenToPad(h, x, z, PIER_START.x, PIER_START.z - 2, 10, 14, 1.4);

  // Wide walkable earthen ramp connecting mid-island trail (24, -18) up to Radar plateau (36, -26)
  const ramp = segmentDistance(x, z, 18, -14, 38, -28);
  const rampTarget = lerp(4.8, 14.0, ramp.t);
  const rampWeight = 1 - smoothstep(6.5, 15.0, ramp.dist);
  h = lerp(h, rampTarget, rampWeight);

  // Natural trail between spawn overlooking slope and shipwreck beach
  const spawnTrail = segmentDistance(x, z, SPAWN_POINT.x + 6, SPAWN_POINT.z - 4, -36, 48);
  const trailTarget = lerp(SPAWN_PAD_HEIGHT - 1.2, 2.2, smoothstep(0, 1, spawnTrail.t));
  const trailWeight = 1 - smoothstep(5.5, 13.0, spawnTrail.dist);
  h = lerp(h, trailTarget, trailWeight * 0.85);

  // Trail between shipwreck beach and jungle ruins
  const ruinTrail = segmentDistance(x, z, -24, 34, -30, -18);
  const ruinTrailTarget = lerp(2.0, 5.8, ruinTrail.t);
  h = lerp(h, ruinTrailTarget, (1 - smoothstep(5.0, 12.0, ruinTrail.dist)) * 0.65);

  // Exact locked flattened Zone pads (applied last so nothing drifts!)
  for (const zone of ZONE_DEFS) {
    h = flattenToPad(
      h,
      x,
      z,
      zone.center.x,
      zone.center.z,
      zone.padRadius,
      10.0,
      zone.padHeight,
    );
  }

  // Exact Spawn Cliff Overlook plateau
  h = flattenToPad(
    h,
    x,
    z,
    SPAWN_POINT.x,
    SPAWN_POINT.z,
    SPAWN_PAD_RADIUS,
    9.0,
    SPAWN_PAD_HEIGHT,
  );

  // Ensure world border drops safely into ocean
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > WORLD_HALF - 26) {
    h = lerp(h, -7.2, smoothstep(WORLD_HALF - 26, WORLD_HALF - 4, edgeDist));
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, eps = 0.6): Vec3 {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export function getTerrainSlopeDeg(x: number, z: number): number {
  const n = getTerrainNormal(x, z, 1.0);
  return radToDeg(Math.acos(clamp(n.y, -1, 1)));
}

export function isInsidePierAABB(x: number, z: number, margin = 0): boolean {
  return (
    x >= PIER_START.x - PIER_HALF_WIDTH - margin &&
    x <= PIER_START.x + PIER_HALF_WIDTH + margin &&
    z >= PIER_START.z - margin &&
    z <= PIER_END.z + margin
  );
}

export function isFoliageExcluded(x: number, z: number, extraMargin = 0): boolean {
  if (getTerrainHeight(x, z) < 0.7) return true;
  if (Math.hypot(x - SPAWN_POINT.x, z - SPAWN_POINT.z) < SPAWN_PAD_RADIUS - 1 + extraMargin) {
    return true;
  }
  for (const zone of ZONE_DEFS) {
    if (Math.hypot(x - zone.center.x, z - zone.center.z) < zone.padRadius + extraMargin) {
      return true;
    }
  }
  if (isInsidePierAABB(x, z, 3.0 + extraMargin)) return true;
  if (getTerrainSlopeDeg(x, z) > 36) return true;
  // Keep sightline clear along spawn overlook front edge
  if (Math.hypot(x - (SPAWN_POINT.x + 12), z - (SPAWN_POINT.z - 6)) < 8.5) return true;
  return false;
}
