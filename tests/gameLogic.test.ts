import { describe, expect, it } from 'vitest';
import {
  computeBarrelSplashDamage,
  computeDetectionRate,
  computeMissionRank,
  computeStealthMultiplier,
  computeWeaponDamage,
  createInitialWeatherState,
  getWeatherPhaseForCores,
  isPointInTallGrass,
  updateWeatherState,
} from '../src/core/logic.ts';
import { getTerrainHeight, mulberry32 } from '../src/core/math.ts';
import { createWorldLayout } from '../src/world/levelBlueprint.ts';
import { NavGrid } from '../src/world/navGrid.ts';

describe('Kora Atoll Terrain Blueprint', () => {
  it('matches exact locked heights for Spawn, Zones 1-3, and South-East Bay', () => {
    const spawnY = getTerrainHeight(-76, 56);
    const zone1Y = getTerrainHeight(-14, 48);
    const zone2Y = getTerrainHeight(-34, -36);
    const zone3Y = getTerrainHeight(48, -34);
    const bayY = getTerrainHeight(70, 95);

    expect(spawnY).toBeGreaterThanOrEqual(12.5);
    expect(zone1Y).toBeGreaterThanOrEqual(1.4);
    expect(zone1Y).toBeLessThanOrEqual(1.8);
    expect(zone2Y).toBeGreaterThanOrEqual(6.0);
    expect(zone2Y).toBeLessThanOrEqual(6.4);
    expect(zone3Y).toBeGreaterThanOrEqual(13.8);
    expect(zone3Y).toBeLessThanOrEqual(14.2);
    expect(bayY).toBeLessThan(-2.0);
  });

  it('keeps zone pads flat across inner radius', () => {
    expect(Math.abs(getTerrainHeight(-14 + 12, 48) - 1.6)).toBeLessThan(0.2);
    expect(Math.abs(getTerrainHeight(-34 - 10, -36 + 10) - 6.2)).toBeLessThan(0.2);
    expect(Math.abs(getTerrainHeight(48 + 10, -34 - 8) - 14.0)).toBeLessThan(0.2);
  });
});

describe('A* Navigation Grid Proof', () => {
  it('routes cleanly around a solid obstacle wall without intersecting any blocked cell', () => {
    const nav = new NavGrid();
    // Place a solid vertical wall across x = 0 from z = -16 to z = +16
    const wallCells = new Set<string>();
    for (let z = -16; z <= 16; z += 2) {
      const { cx, cz } = nav.worldToCell(0, z);
      nav.setCellWalkable(cx, cz, false);
      wallCells.add(`${cx},${cz}`);
    }

    const path = nav.findPath({ x: -10, z: 0 }, { x: 10, z: 0 });
    expect(path.length).toBeGreaterThan(8);

    // Every waypoint must be walkable and none may sit on a wall cell
    for (const pt of path) {
      const { cx, cz } = nav.worldToCell(pt.x, pt.z);
      expect(nav.isCellWalkable(cx, cz)).toBe(true);
      expect(wallCells.has(`${cx},${cz}`)).toBe(false);
    }

    // Must reach near the target
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - 10, last.z)).toBeLessThan(3.0);
  });

  it('bakes full island world layout cleanly with walkable zone cores and pier', () => {
    const layout = createWorldLayout();
    const nav = new NavGrid();
    nav.bakeFromWorld(layout.colliders, layout.platforms);

    const pierCell = nav.worldToCell(32, 70);
    expect(nav.isCellWalkable(pierCell.cx, pierCell.cz)).toBe(true);

    const deepBayCell = nav.worldToCell(70, 95);
    expect(nav.isCellWalkable(deepBayCell.cx, deepBayCell.cz)).toBe(false);
  });
});

describe('Stealth, Weather, Combat & Rank Math', () => {
  it('applies exact stealth tall-grass concealment multiplier (0.18x)', () => {
    expect(isPointInTallGrass(-54, 48)).toBe(true);
    expect(isPointInTallGrass(0, 0)).toBe(false);
    expect(computeStealthMultiplier(false, false)).toBe(1.0);
    expect(computeStealthMultiplier(true, false)).toBe(0.5);
    expect(computeStealthMultiplier(true, true)).toBe(0.18);

    const rateOpen = computeDetectionRate(15, 44, false, false);
    const rateHidden = computeDetectionRate(15, 44, true, true);
    expect(rateHidden / rateOpen).toBeCloseTo(0.18, 4);
  });

  it('transitions weather phases across 0 -> 1 -> 2 -> 3 extracted cores', () => {
    expect(getWeatherPhaseForCores(0)).toBe(0);
    expect(getWeatherPhaseForCores(1)).toBe(1);
    expect(getWeatherPhaseForCores(2)).toBe(2);
    expect(getWeatherPhaseForCores(3)).toBe(3);

    const weather = createInitialWeatherState();
    const rand = mulberry32(42);
    for (let i = 0; i < 65; i++) {
      updateWeatherState(weather, 2, 0.25, rand);
    }
    expect(weather.phase).toBe(2);
    expect(weather.blend).toBeCloseTo(2.0, 2);
    expect(weather.windStrength).toBeCloseTo(3.2, 2);
    expect(weather.waveIntensity).toBeCloseTo(2.4, 2);
    expect(weather.rainIntensity).toBeCloseTo(1.0, 2);
    expect(weather.guardSightRange).toBeCloseTo(32.0, 1);
  });

  it('calculates 2.5x headshots and linear barrel splash falloff', () => {
    expect(computeWeaponDamage(35, 2.5, true)).toBe(88);
    expect(computeWeaponDamage(35, 2.5, false)).toBe(35);

    expect(computeBarrelSplashDamage(0)).toBe(180);
    expect(computeBarrelSplashDamage(5)).toBe(105);
    expect(computeBarrelSplashDamage(9.99)).toBeGreaterThanOrEqual(30);
    expect(computeBarrelSplashDamage(10.0)).toBe(0);
  });

  it('computes accurate S / A / B / C mission ranks and playstyles', () => {
    const ghost = computeMissionRank({
      shotsFired: 10,
      shotsHit: 8,
      headshots: 6,
      kills: 6,
      stealthTakedowns: 3,
      dronesDestroyed: 1,
      combatAlertsBeforeExtract: 0,
      elapsedTime: 300,
      deaths: 0,
    });
    expect(ghost.playstyle).toBe('GHOST');
    expect(ghost.rank).toBe('S');

    const shadowFast = computeMissionRank({
      shotsFired: 20,
      shotsHit: 10,
      headshots: 4,
      kills: 8,
      stealthTakedowns: 1,
      dronesDestroyed: 2,
      combatAlertsBeforeExtract: 2,
      elapsedTime: 220,
      deaths: 0,
    });
    expect(shadowFast.playstyle).toBe('SHADOW');
    expect(shadowFast.rank).toBe('S');

    const loudFast = computeMissionRank({
      shotsFired: 100,
      shotsHit: 30,
      headshots: 3,
      kills: 10,
      stealthTakedowns: 0,
      dronesDestroyed: 2,
      combatAlertsBeforeExtract: 4,
      elapsedTime: 240,
      deaths: 0,
    });
    expect(loudFast.playstyle).toBe('STORMBREAKER');
    expect(loudFast.rank).toBe('A');

    const loudSlow = computeMissionRank({
      shotsFired: 100,
      shotsHit: 20,
      headshots: 1,
      kills: 10,
      stealthTakedowns: 0,
      dronesDestroyed: 0,
      combatAlertsBeforeExtract: 5,
      elapsedTime: 350,
      deaths: 0,
    });
    expect(loudSlow.rank).toBe('B');

    const withDeath = computeMissionRank({
      shotsFired: 100,
      shotsHit: 20,
      headshots: 1,
      kills: 10,
      stealthTakedowns: 0,
      dronesDestroyed: 0,
      combatAlertsBeforeExtract: 5,
      elapsedTime: 350,
      deaths: 1,
    });
    expect(withDeath.rank).toBe('C');
  });
});
