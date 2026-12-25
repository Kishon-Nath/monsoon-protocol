import {
  BARREL_BLAST_RADIUS,
  BARREL_MAX_DAMAGE,
  BARREL_MIN_DAMAGE,
  GRASS_PATCHES,
  GUARD_CROUCH_MULT,
  GUARD_DETECT_BASE_RATE,
  GUARD_GRASS_CROUCH_MULT,
  GUARD_SIGHT_STORM,
  GUARD_SIGHT_SUNNY,
} from './constants.ts';
import { clamp, lerp } from './math.ts';
import type {
  MissionRank,
  PlayerStats,
  PlaystyleTitle,
  WeatherPhaseId,
  WeatherState,
} from './types.ts';

export function getWeatherPhaseLabel(phase: WeatherPhaseId): string {
  switch (phase) {
    case 0:
      return 'GOLDEN HOUR';
    case 1:
      return 'SUNSET HUNT';
    case 2:
      return 'MONSOON STORM';
    case 3:
      return 'EXTRACTION';
  }
}

export function createInitialWeatherState(): WeatherState {
  return {
    phase: 0,
    targetPhase: 0,
    blend: 0,
    label: getWeatherPhaseLabel(0),
    sunElevationDeg: 24,
    sunAzimuthDeg: 38,
    sunIntensity: 2.95,
    windStrength: 1.0,
    waveIntensity: 1.0,
    rainIntensity: 0.0,
    stormFactor: 0.0,
    lightningFlash: 0.0,
    nextLightningIn: 9.0,
    pendingThunderIn: -1,
    guardSightRange: GUARD_SIGHT_SUNNY,
  };
}

export function getWeatherPhaseForCores(extractedCores: number): WeatherPhaseId {
  if (extractedCores <= 0) return 0;
  if (extractedCores === 1) return 1;
  if (extractedCores === 2) return 2;
  return 3;
}

/** Smoothly interpolates weather visuals & gameplay multipliers over 6.0s per core phase. */
export function updateWeatherState(
  weather: WeatherState,
  extractedCores: number,
  dt: number,
  rand: () => number,
): { lightningTriggered: boolean; thunderTriggered: boolean } {
  const target = getWeatherPhaseForCores(extractedCores);
  weather.targetPhase = target;
  weather.phase = target;
  weather.label = getWeatherPhaseLabel(target);

  // Morph smoothly at 1 phase per 6.0 seconds
  const morphSpeed = 1 / 6.0;
  if (weather.blend < target) {
    weather.blend = Math.min(target, weather.blend + morphSpeed * dt);
  } else if (weather.blend > target) {
    weather.blend = Math.max(target, weather.blend - morphSpeed * dt);
  }

  const b = weather.blend;
  const sunsetT = clamp(b, 0, 1);
  const stormT = clamp(b - 1, 0, 1);
  const extractT = clamp(b - 2, 0, 1);

  weather.sunElevationDeg = lerp(lerp(24, 10, sunsetT), 14, stormT);
  weather.sunAzimuthDeg = lerp(lerp(38, 62, sunsetT), 78, stormT);
  weather.sunIntensity = lerp(lerp(2.95, 2.55, sunsetT), 1.35, stormT) + extractT * 0.1;
  weather.windStrength = lerp(lerp(1.0, 2.0, sunsetT), 3.2, stormT);
  weather.waveIntensity = lerp(lerp(1.0, 1.6, sunsetT), 2.4, stormT);
  weather.rainIntensity = stormT;
  weather.stormFactor = stormT;
  weather.guardSightRange = lerp(GUARD_SIGHT_SUNNY, GUARD_SIGHT_STORM, stormT);

  let lightningTriggered = false;
  let thunderTriggered = false;

  if (weather.lightningFlash > 0) {
    weather.lightningFlash = Math.max(0, weather.lightningFlash - dt / 0.18);
  }

  if (weather.pendingThunderIn > 0) {
    weather.pendingThunderIn -= dt;
    if (weather.pendingThunderIn <= 0) {
      thunderTriggered = true;
      weather.pendingThunderIn = -1;
    }
  }

  if (stormT > 0.35) {
    weather.nextLightningIn -= dt;
    if (weather.nextLightningIn <= 0) {
      weather.lightningFlash = 1.0;
      weather.pendingThunderIn = 0.8 + rand() * 1.0;
      weather.nextLightningIn = 7.0 + rand() * 6.0;
      lightningTriggered = true;
    }
  }

  return { lightningTriggered, thunderTriggered };
}

export function isPointInTallGrass(x: number, z: number): boolean {
  for (const patch of GRASS_PATCHES) {
    if (Math.hypot(x - patch.x, z - patch.z) <= patch.radius) {
      return true;
    }
  }
  return false;
}

export function computeStealthMultiplier(crouching: boolean, inTallGrass: boolean): number {
  if (crouching && inTallGrass) return GUARD_GRASS_CROUCH_MULT;
  if (crouching) return GUARD_CROUCH_MULT;
  return 1.0;
}

export function computeDetectionRate(
  distance: number,
  sightRange: number,
  crouching: boolean,
  inTallGrass: boolean,
): number {
  if (distance >= sightRange) return 0;
  const distFactor = clamp(15 / Math.max(distance, 3.0), 0.35, 2.2);
  return GUARD_DETECT_BASE_RATE * distFactor * computeStealthMultiplier(crouching, inTallGrass);
}

export function computeWeaponDamage(
  baseDamage: number,
  headshotMult: number,
  isHeadshot: boolean,
): number {
  return Math.round(isHeadshot ? baseDamage * headshotMult : baseDamage);
}

export function computeBarrelSplashDamage(distance: number): number {
  if (distance >= BARREL_BLAST_RADIUS) return 0;
  const t = clamp(distance / BARREL_BLAST_RADIUS, 0, 1);
  return Math.round(lerp(BARREL_MAX_DAMAGE, BARREL_MIN_DAMAGE, t));
}

export function computeMissionRank(stats: PlayerStats): {
  playstyle: PlaystyleTitle;
  rank: MissionRank;
  accuracyPct: number;
} {
  const accuracyPct =
    stats.shotsFired > 0 ? Math.round((stats.shotsHit / stats.shotsFired) * 100) : 0;

  let playstyle: PlaystyleTitle;
  if (stats.combatAlertsBeforeExtract === 0) {
    playstyle = 'GHOST';
  } else if (stats.combatAlertsBeforeExtract < 3) {
    playstyle = 'SHADOW';
  } else {
    playstyle = 'STORMBREAKER';
  }

  let rank: MissionRank;
  if (
    playstyle === 'GHOST' ||
    (playstyle === 'SHADOW' && stats.elapsedTime < 270 && accuracyPct >= 38)
  ) {
    rank = 'S';
  } else if (
    playstyle === 'SHADOW' ||
    (playstyle === 'STORMBREAKER' && stats.elapsedTime < 270)
  ) {
    rank = 'A';
  } else if (stats.deaths === 0) {
    rank = 'B';
  } else {
    rank = 'C';
  }

  return { playstyle, rank, accuracyPct };
}
