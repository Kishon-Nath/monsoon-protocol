import {
  BARREL_COORDS,
  PIER_END,
  PIER_HALF_WIDTH,
  PIER_HEIGHT,
  PIER_START,
  SUPPLY_CRATE_COORDS,
  ZONE_DEFS,
} from '../core/constants.ts';
import { getTerrainHeight } from '../core/math.ts';
import type { AABB, CoreZoneData, FuelBarrelData, SupplyCrateData, WalkablePlatform } from '../core/types.ts';

/**
 * Single source of truth for static colliders, walkable deck/ramp overrides,
 * core pedestals, barrels, and supply crates. Shared between Three.js builders
 * and headless Vitest simulation so geometry never desyncs from physics.
 */
export interface WorldLayoutData {
  colliders: AABB[];
  platforms: WalkablePlatform[];
  cores: CoreZoneData[];
  barrels: FuelBarrelData[];
  crates: SupplyCrateData[];
}

function makeBox(
  id: string,
  cx: number,
  minY: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  blocksSight: boolean,
  blocksNav: boolean,
  surface: AABB['surface'],
): AABB {
  return {
    id,
    minX: cx - sx / 2,
    maxX: cx + sx / 2,
    minY,
    maxY: minY + sy,
    minZ: cz - sz / 2,
    maxZ: cz + sz / 2,
    blocksSight,
    blocksNav,
    surface,
  };
}

export function createWorldLayout(): WorldLayoutData {
  const colliders: AABB[] = [];
  const platforms: WalkablePlatform[] = [];

  // ----- ZONE 1: BEACH CARGO SHIPWRECK (-14, 48, pad y=1.6) -----
  const z1y = ZONE_DEFS[0].padHeight; // 1.6
  // Split hull interior deck (walkable raised steel floor inside cargo hold)
  platforms.push({
    id: 'ship-hold-deck',
    minX: -22,
    maxX: -5,
    minZ: 42.8,
    maxZ: 50.8,
    heightAt: () => z1y + 0.65,
    surface: 'metal',
  });
  // Hull bow/stern angled side wall colliders (open amidships for traversal)
  colliders.push(
    makeBox('ship-port-west', -21.5, z1y, 43.2, 10.5, 3.6, 0.9, true, true, 'metal'),
    makeBox('ship-starboard-west', -21.5, z1y, 50.4, 10.5, 3.6, 0.9, true, true, 'metal'),
    makeBox('ship-port-east', -6.8, z1y, 43.2, 9.0, 3.4, 0.9, true, true, 'metal'),
    makeBox('ship-starboard-east', -6.8, z1y, 50.4, 9.0, 3.4, 0.9, true, true, 'metal'),
    makeBox('ship-bow-block', -1.8, z1y, 46.8, 3.2, 4.2, 5.2, true, true, 'metal'),
    // Stacked tactical shipping containers around shipwreck beach
    makeBox('container-red-1', -24.5, z1y, 54.0, 5.8, 2.5, 2.4, true, true, 'metal'),
    makeBox('container-teal-1', -10.5, z1y, 37.6, 5.8, 2.5, 2.4, true, true, 'metal'),
    makeBox('container-yellow-1', -2.5, z1y, 56.2, 5.2, 2.4, 2.4, true, true, 'metal'),
    makeBox('container-cover-1', -17.5, z1y, 38.4, 2.6, 1.4, 2.4, false, true, 'wood'),
  );

  // ----- ZONE 2: OVERGROWN JUNGLE RUINS (-34, -36, pad y=6.2) -----
  const z2x = ZONE_DEFS[1].center.x; // -34
  const z2z = ZONE_DEFS[1].center.z; // -36
  const z2y = ZONE_DEFS[1].padHeight; // 6.2
  // Elevated lookout terrace on north side of courtyard (y + 3.2m)
  platforms.push({
    id: 'ruins-terrace',
    minX: z2x - 7,
    maxX: z2x + 7,
    minZ: z2z - 13.5,
    maxZ: z2z - 8.5,
    heightAt: () => z2y + 3.2,
    surface: 'stone',
  });
  // Stone staircase climbing east side of courtyard to lookout terrace
  platforms.push({
    id: 'ruins-stairs',
    minX: z2x + 7,
    maxX: z2x + 11.2,
    minZ: z2z - 13.0,
    maxZ: z2z - 8.8,
    heightAt: (_x, z) => {
      const t = Math.max(0, Math.min(1, (z2z - 8.8 - z) / 4.2));
      return z2y + t * 3.2;
    },
    surface: 'stone',
  });
  // Wait - connect stairs bottom to ground cleanly along +X or +Z
  platforms[platforms.length - 1] = {
    id: 'ruins-stairs',
    minX: z2x + 7.0,
    maxX: z2x + 13.0,
    minZ: z2z - 12.6,
    maxZ: z2z - 9.2,
    heightAt: (x) => {
      const t = Math.max(0, Math.min(1, (z2x + 13.0 - x) / 6.0));
      return z2y + t * 3.2;
    },
    surface: 'stone',
  };

  // Archway pillars (4 grand archways framing courtyard)
  const archOffset = 9.2;
  const pillarHalfSpan = 3.2;
  // North/South arches leave clear doorway in center
  colliders.push(
    makeBox('ruin-n-p1', z2x - pillarHalfSpan, z2y, z2z + archOffset, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-n-p2', z2x + pillarHalfSpan, z2y, z2z + archOffset, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-s-p1', z2x - pillarHalfSpan, z2y, z2z - archOffset + 2.0, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-s-p2', z2x + pillarHalfSpan, z2y, z2z - archOffset + 2.0, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-w-p1', z2x - archOffset, z2y, z2z - pillarHalfSpan, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-w-p2', z2x - archOffset, z2y, z2z + pillarHalfSpan, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-e-p1', z2x + archOffset, z2y, z2z - pillarHalfSpan, 1.5, 5.2, 1.5, true, true, 'stone'),
    makeBox('ruin-e-p2', z2x + archOffset, z2y, z2z + pillarHalfSpan, 1.5, 5.2, 1.5, true, true, 'stone'),
    // Low mossy ruin walls for cover
    makeBox('ruin-wall-sw', z2x - 7.8, z2y, z2z + 8.5, 5.4, 1.9, 1.2, false, true, 'stone'),
    makeBox('ruin-wall-se', z2x + 7.8, z2y, z2z + 8.5, 5.4, 1.9, 1.2, false, true, 'stone'),
    makeBox('ruin-wall-nw', z2x - 9.0, z2y, z2z - 7.5, 1.2, 2.2, 5.0, true, true, 'stone'),
    makeBox('ruin-wall-ne', z2x + 9.0, z2y, z2z + 5.5, 1.2, 1.8, 3.8, false, true, 'stone'),
  );

  // ----- ZONE 3: CLIFFSIDE RADAR TOWER (48, -34, pad y=14.0) -----
  const z3x = ZONE_DEFS[2].center.x; // 48
  const z3z = ZONE_DEFS[2].center.z; // -34
  const z3y = ZONE_DEFS[2].padHeight; // 14.0
  // Concrete bunker deck
  platforms.push({
    id: 'radar-foundation',
    minX: z3x - 8.5,
    maxX: z3x + 8.5,
    minZ: z3z - 7.5,
    maxZ: z3z + 7.5,
    heightAt: () => z3y + 0.35,
    surface: 'stone',
  });
  // Radar tower elevated sniper mid-deck (reachable via sloped ramp)
  platforms.push({
    id: 'radar-mid-deck',
    minX: z3x + 3.0,
    maxX: z3x + 8.4,
    minZ: z3z - 6.8,
    maxZ: z3z - 1.2,
    heightAt: () => z3y + 4.35,
    surface: 'metal',
  });
  platforms.push({
    id: 'radar-ramp',
    minX: z3x + 4.2,
    maxX: z3x + 7.2,
    minZ: z3z - 1.2,
    maxZ: z3z + 5.6,
    heightAt: (_x, z) => {
      const t = Math.max(0, Math.min(1, (z3z + 5.6 - z) / 6.8));
      return z3y + 0.35 + t * 4.0;
    },
    surface: 'metal',
  });

  // Corrugated steel radio room (west side of pad, doorway facing east toward Core)
  colliders.push(
    makeBox('radio-wall-n', z3x - 4.2, z3y + 0.35, z3z - 4.2, 6.2, 3.2, 0.45, true, true, 'metal'),
    makeBox('radio-wall-s', z3x - 4.2, z3y + 0.35, z3z + 1.8, 6.2, 3.2, 0.45, true, true, 'metal'),
    makeBox('radio-wall-w', z3x - 7.1, z3y + 0.35, z3z - 1.2, 0.45, 3.2, 6.4, true, true, 'metal'),
    // East wall split for open doorway
    makeBox('radio-wall-e1', z3x - 1.2, z3y + 0.35, z3z - 3.3, 0.45, 3.2, 2.0, true, true, 'metal'),
    makeBox('radio-wall-e2', z3x - 1.2, z3y + 0.35, z3z + 0.9, 0.45, 3.2, 2.0, true, true, 'metal'),
    // Sandbag barricades guarding ridge
    makeBox('radar-sandbag-1', z3x - 6.0, z3y, z3z + 8.8, 4.4, 1.15, 1.0, false, true, 'sand'),
    makeBox('radar-sandbag-2', z3x + 2.5, z3y, z3z + 8.8, 4.2, 1.15, 1.0, false, true, 'sand'),
    makeBox('radar-sandbag-3', z3x - 10.2, z3y, z3z + 2.0, 1.0, 1.15, 4.4, false, true, 'sand'),
    // Tower corner legs
    makeBox('tower-leg-1', z3x + 3.4, z3y + 0.35, z3z - 6.4, 0.7, 12.0, 0.7, false, true, 'metal'),
    makeBox('tower-leg-2', z3x + 8.0, z3y + 0.35, z3z - 6.4, 0.7, 12.0, 0.7, false, true, 'metal'),
    makeBox('tower-leg-3', z3x + 3.4, z3y + 0.35, z3z - 1.8, 0.7, 12.0, 0.7, false, true, 'metal'),
    makeBox('tower-leg-4', z3x + 8.0, z3y + 0.35, z3z - 1.8, 0.7, 12.0, 0.7, false, true, 'metal'),
  );

  // ----- EXTRACTION WOODEN PIER (32, 46..76, y=1.45) -----
  platforms.push({
    id: 'extraction-pier',
    minX: PIER_START.x - PIER_HALF_WIDTH,
    maxX: PIER_START.x + PIER_HALF_WIDTH,
    minZ: PIER_START.z,
    maxZ: PIER_END.z,
    heightAt: () => PIER_HEIGHT,
    surface: 'wood',
  });
  // Beachhead ramp joining sand smoothly onto wooden pier
  platforms.push({
    id: 'extraction-pier-ramp',
    minX: PIER_START.x - PIER_HALF_WIDTH,
    maxX: PIER_START.x + PIER_HALF_WIDTH,
    minZ: PIER_START.z - 2.6,
    maxZ: PIER_START.z,
    heightAt: (_x, z) => {
      const groundY = getTerrainHeight(PIER_START.x, PIER_START.z - 2.6);
      const t = Math.max(0, Math.min(1, (z - (PIER_START.z - 2.6)) / 2.6));
      return groundY + (PIER_HEIGHT - groundY) * t;
    },
    surface: 'wood',
  });

  // Core Zones
  const cores: CoreZoneData[] = ZONE_DEFS.map((z) => ({
    id: z.id,
    name: z.name,
    label: z.label,
    center: { x: z.center.x, z: z.center.z },
    padRadius: z.padRadius,
    padHeight: z.padHeight,
    pedestalPos: {
      x: z.center.x + z.pedestalOffset.x,
      y: z.padHeight + z.pedestalOffset.y,
      z: z.center.z + z.pedestalOffset.z,
    },
    extracted: false,
    progress: 0,
    tagged: false,
  }));

  // Explosive Fuel Barrels
  const barrels: FuelBarrelData[] = BARREL_COORDS.map((b) => ({
    id: b.id,
    x: b.x,
    y: getWalkableHeight(b.x, b.z, platforms).height,
    z: b.z,
    hp: 45,
    exploded: false,
    detonateTimer: -1,
    tagged: false,
  }));

  // Resupply Crates
  const crates: SupplyCrateData[] = SUPPLY_CRATE_COORDS.map((c) => ({
    id: c.id,
    x: c.x,
    y: getWalkableHeight(c.x, c.z, platforms).height,
    z: c.z,
    cooldown: 0,
  }));

  return { colliders, platforms, cores, barrels, crates };
}

export function getWalkableHeight(
  x: number,
  z: number,
  platforms: ReadonlyArray<WalkablePlatform>,
  currentFeetY = Infinity,
): { height: number; surface: AABB['surface'] } {
  const terrainY = getTerrainHeight(x, z);
  let bestH = terrainY;
  let surface: AABB['surface'] = terrainY < 0.05 ? 'water' : terrainY < 2.2 ? 'sand' : terrainY > 11.5 ? 'rock' : 'grass';

  for (const p of platforms) {
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
      const ph = p.heightAt(x, z);
      // Allow stepping up onto platform smoothly (max step-up 1.35m from feet, or always on ground when Infinity)
      if (ph >= bestH && (currentFeetY === Infinity || ph <= currentFeetY + 1.35)) {
        bestH = ph;
        surface = p.surface;
      }
    }
  }
  return { height: bestH, surface };
}
