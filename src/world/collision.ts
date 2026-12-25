import { MAX_WADE_DEPTH, WATER_LEVEL, WORLD_HALF } from '../core/constants.ts';
import { clamp, getTerrainHeight } from '../core/math.ts';
import type { AABB, SurfaceType, Vec3, WalkablePlatform } from '../core/types.ts';
import { getWalkableHeight } from './levelBlueprint.ts';

/**
 * Pure cylinder-vs-AABB sliding collision, walkable deck height resolver,
 * deep-water wading boundary, and ray-vs-AABB/terrain LOS check.
 */
export function resolveCylinderCollisions(
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  colliders: ReadonlyArray<AABB>,
  platforms: ReadonlyArray<WalkablePlatform>,
): { x: number; z: number; blockedByWater: boolean } {
  let outX = clamp(x, -WORLD_HALF + 8, WORLD_HALF - 8);
  let outZ = clamp(z, -WORLD_HALF + 8, WORLD_HALF - 8);

  for (let pass = 0; pass < 2; pass++) {
    for (const box of colliders) {
      if (y + height <= box.minY + 0.08 || y >= box.maxY - 0.15) continue;

      const closestX = clamp(outX, box.minX, box.maxX);
      const closestZ = clamp(outZ, box.minZ, box.maxZ);
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          // Center inside AABB: push along shallowest horizontal axis
          const penLeft = Math.abs(outX - box.minX);
          const penRight = Math.abs(box.maxX - outX);
          const penFront = Math.abs(outZ - box.minZ);
          const penBack = Math.abs(box.maxZ - outZ);
          const minPen = Math.min(penLeft, penRight, penFront, penBack);
          if (minPen === penLeft) outX = box.minX - radius;
          else if (minPen === penRight) outX = box.maxX + radius;
          else if (minPen === penFront) outZ = box.minZ - radius;
          else outZ = box.maxZ + radius;
        }
      }
    }
  }

  let blockedByWater = false;
  const surface = getWalkableHeight(outX, outZ, platforms, y);
  if (surface.height < WATER_LEVEL - MAX_WADE_DEPTH) {
    blockedByWater = true;
  }

  return { x: outX, z: outZ, blockedByWater };
}

export function sampleGround(
  x: number,
  z: number,
  platforms: ReadonlyArray<WalkablePlatform>,
  currentFeetY = Infinity,
): { height: number; surface: SurfaceType } {
  return getWalkableHeight(x, z, platforms, currentFeetY);
}

/** Ray-AABB intersection returning nearest hit t in [0, maxDist] or null. */
export function intersectRayAABB(
  origin: Vec3,
  dir: Vec3,
  box: AABB,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/** Checks unobstructed line of sight between two 3D points against colliders & terrain. */
export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  colliders: ReadonlyArray<AABB>,
  checkTerrain = true,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };

  for (const box of colliders) {
    if (!box.blocksSight) continue;
    const hit = intersectRayAABB(from, dir, box, dist - 0.15);
    if (hit !== null && hit > 0.15) return false;
  }

  if (checkTerrain) {
    const steps = Math.max(3, Math.ceil(dist / 2.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = from.x + dx * t;
      const sy = from.y + dy * t;
      const sz = from.z + dz * t;
      if (getTerrainHeight(sx, sz) > sy + 0.15) return false;
    }
  }

  return true;
}

export function raycastWorldHitDist(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  colliders: ReadonlyArray<AABB>,
): number {
  let closest = maxDist;
  for (const box of colliders) {
    const hit = intersectRayAABB(origin, dir, box, closest);
    if (hit !== null && hit < closest) closest = hit;
  }
  // Terrain march
  const step = 1.6;
  for (let d = 1.2; d < closest; d += step) {
    const tx = origin.x + dir.x * d;
    const ty = origin.y + dir.y * d;
    const tz = origin.z + dir.z * d;
    if (ty <= getTerrainHeight(tx, tz)) {
      closest = d;
      break;
    }
  }
  return closest;
}
