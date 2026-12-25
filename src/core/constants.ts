import type {
  GrassPatchData,
  QualityPreset,
  QualitySpec,
  Vec2,
  WeaponId,
  WeaponSpec,
} from './types.ts';

export const WORLD_SIZE = 280;
export const WORLD_HALF = WORLD_SIZE / 2; // 140m
export const TERRAIN_SEED = 2026;
export const WATER_LEVEL = 0.0;
export const MAX_WADE_DEPTH = 1.15; // blocks wading deeper than y = -1.15m

export const NAV_GRID_SIZE = 140;
export const NAV_CELL_SIZE = WORLD_SIZE / NAV_GRID_SIZE; // 2.0m

// Player physics
export const PLAYER_EYE_STAND = 1.75;
export const PLAYER_EYE_CROUCH = 1.05;
export const PLAYER_RADIUS = 0.42;
export const PLAYER_GRAVITY = -18.5;
export const PLAYER_JUMP_VEL = 6.8;
export const PLAYER_SPEED_WALK = 5.4;
export const PLAYER_SPEED_SPRINT = 8.4;
export const PLAYER_SPEED_CROUCH = 2.9;
export const PLAYER_SPEED_ADS = 3.3;
export const PLAYER_WATER_MULT = 0.65;

export const PLAYER_MAX_HP = 100;
export const PLAYER_REGEN_CAP = 35;
export const PLAYER_REGEN_DELAY = 5.0;
export const PLAYER_REGEN_RATE = 6.0;
export const PLAYER_START_SYRINGES = 3;
export const PLAYER_MAX_SYRINGES = 5;
export const SYRINGE_HEAL_AMOUNT = 65;
export const SYRINGE_USE_TIME = 0.85;

export const BASE_FOV = 75;
export const ADS_FOV = 54;
export const BINOCULARS_FOV = 23;

// Locked Kora Atoll coordinates
export const SPAWN_POINT: Vec2 = { x: -76, z: 56 };
export const SPAWN_PAD_RADIUS = 8;
export const SPAWN_PAD_HEIGHT = 13.5;
export const SPAWN_LOOK_AT: Vec2 = { x: 10, z: -10 };

export const ZONE_DEFS = [
  {
    id: 0,
    name: 'Shipwreck',
    label: 'CARGO WRECK',
    center: { x: -14, z: 48 },
    padRadius: 22,
    padHeight: 1.6,
    pedestalOffset: { x: 2, y: 0.8, z: -2 }, // (-12, 2.4, 46)
  },
  {
    id: 1,
    name: 'Ruins',
    label: 'JUNGLE RUINS',
    center: { x: -34, z: -36 },
    padRadius: 22,
    padHeight: 6.2,
    pedestalOffset: { x: 0, y: 0.0, z: 0 }, // (-34, 6.2, -36)
  },
  {
    id: 2,
    name: 'Radar',
    label: 'RADAR TOWER',
    center: { x: 48, z: -34 },
    padRadius: 24,
    padHeight: 14.0,
    pedestalOffset: { x: 1, y: 0.0, z: 0 }, // (49, 14.0, -34)
  },
] as const;

export const PIER_START: Vec2 = { x: 32, z: 46 };
export const PIER_END: Vec2 = { x: 32, z: 76 };
export const PIER_HALF_WIDTH = 2.5;
export const PIER_HEIGHT = 1.45;
export const EXTRACTION_TRIGGER: Vec2 = { x: 32, z: 72 };
export const EXTRACTION_TRIGGER_RADIUS = 5.5;
export const EXTRACTION_COUNTDOWN = 60.0;

export const CORE_EXTRACT_RANGE = 2.6;
export const CORE_EXTRACT_TIME = 2.2;
export const TAKEDOWN_RANGE = 2.8;
export const RESUPPLY_RANGE = 2.6;
export const RESUPPLY_COOLDOWN = 20.0;

export const BARREL_COORDS: ReadonlyArray<{ id: string; x: number; z: number; zoneId: number }> = [
  { id: 'barrel-wreck-1', x: -20, z: 44, zoneId: 0 },
  { id: 'barrel-wreck-2', x: -6, z: 50, zoneId: 0 },
  { id: 'barrel-ruins-1', x: -26, z: -30, zoneId: 1 },
  { id: 'barrel-ruins-2', x: -40, z: -40, zoneId: 1 },
  { id: 'barrel-radar-1', x: 42, z: -28, zoneId: 2 },
  { id: 'barrel-radar-2', x: 52, z: -38, zoneId: 2 },
];

export const BARREL_HP = 45;
export const BARREL_BLAST_RADIUS = 10.0;
export const BARREL_MAX_DAMAGE = 180;
export const BARREL_MIN_DAMAGE = 30;
export const BARREL_CHAIN_DELAY = 0.18;

export const SUPPLY_CRATE_COORDS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'crate-trail', x: -46, z: 38 },
  { id: 'crate-ruins', x: -22, z: -22 },
  { id: 'crate-radar', x: 30, z: -24 },
];

export const GRASS_PATCHES: ReadonlyArray<GrassPatchData> = [
  { x: -54, z: 48, radius: 6.0 },
  { x: -30, z: 44, radius: 6.0 },
  { x: -8, z: 28, radius: 6.0 },
  { x: -48, z: -12, radius: 6.0 },
  { x: -16, z: -34, radius: 6.0 },
  { x: 14, z: -18, radius: 6.0 },
  { x: 28, z: -42, radius: 6.0 },
];

export const GUARD_SIGHT_SUNNY = 44.0;
export const GUARD_SIGHT_STORM = 32.0;
export const GUARD_VISION_HALF_ANGLE_RAD = (95 * Math.PI) / 180 / 2;
export const GUARD_DETECT_BASE_RATE = 65.0; // % per sec at 15m
export const GUARD_CROUCH_MULT = 0.5;
export const GUARD_GRASS_CROUCH_MULT = 0.18;
export const GUARD_SHOUT_RADIUS = 26.0;
export const GUARD_SEPARATION_RADIUS = 1.4;
export const GUARD_REPLAN_INTERVAL = 0.65;
export const GUARD_BULLET_DAMAGE = 10;

export const DRONE_HP = 55;
export const DRONE_SPOT_TIME = 1.2;
export const DRONE_ALERT_RADIUS = 40.0;
export const DRONE_SPOT_RADIUS = 8.5;

export const QUALITY_PRESETS: Record<QualityPreset, QualitySpec> = {
  low: {
    id: 'low',
    label: 'LOW',
    subtitle: 'Max FPS / Budget Mobile',
    maxPixelRatio: 1.0,
    textureSize: 256,
    shadowMapSize: 1024,
    bloomEnabled: false,
    bloomStrength: 0.0,
    bloomThreshold: 1.0,
    bloomRadius: 0.0,
    oceanOctaves: 2,
    grassCount: 350,
    palmCount: 50,
    fernCount: 70,
    rainCount: 600,
    splashMist: false,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    subtitle: 'Balanced Desktop Default',
    maxPixelRatio: 1.35,
    textureSize: 512,
    shadowMapSize: 1536,
    bloomEnabled: true,
    bloomStrength: 0.24,
    bloomThreshold: 0.9,
    bloomRadius: 0.35,
    oceanOctaves: 4,
    grassCount: 800,
    palmCount: 70,
    fernCount: 120,
    rainCount: 1400,
    splashMist: false,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    subtitle: 'Crisp Tropical Fidelity',
    maxPixelRatio: 1.75,
    textureSize: 512,
    shadowMapSize: 2048,
    bloomEnabled: true,
    bloomStrength: 0.3,
    bloomThreshold: 0.85,
    bloomRadius: 0.42,
    oceanOctaves: 5,
    grassCount: 1500,
    palmCount: 90,
    fernCount: 160,
    rainCount: 2400,
    splashMist: false,
  },
  ultra: {
    id: 'ultra',
    label: 'ULTRA',
    subtitle: 'Showcase / High-End GPU',
    maxPixelRatio: 2.0,
    textureSize: 1024,
    shadowMapSize: 4096,
    bloomEnabled: true,
    bloomStrength: 0.36,
    bloomThreshold: 0.82,
    bloomRadius: 0.5,
    oceanOctaves: 6,
    grassCount: 2400,
    palmCount: 110,
    fernCount: 220,
    rainCount: 3600,
    splashMist: true,
  },
};

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    slot: 1,
    name: 'SHADOW 9MM',
    shortName: '9mm',
    bodyDamage: 35,
    headshotMult: 2.5,
    fireInterval: 0.25,
    automatic: false,
    magSize: 12,
    startReserve: 48,
    maxReserve: 72,
    reloadTime: 1.3,
    alertRadius: 6,
    spreadHipDeg: 1.1,
    spreadAdsDeg: 0.25,
    recoilPitch: 0.022,
    recoilYaw: 0.008,
    adsFov: 56,
    silenced: true,
  },
  rifle: {
    id: 'rifle',
    slot: 2,
    name: 'AK-JUNGLE',
    shortName: 'AK',
    bodyDamage: 28,
    headshotMult: 2.2,
    fireInterval: 0.11,
    automatic: true,
    magSize: 30,
    startReserve: 120,
    maxReserve: 180,
    reloadTime: 2.0,
    alertRadius: 68,
    spreadHipDeg: 2.6,
    spreadAdsDeg: 0.8,
    recoilPitch: 0.028,
    recoilYaw: 0.015,
    adsFov: 52,
    silenced: false,
  },
  bow: {
    id: 'bow',
    slot: 3,
    name: 'ROOK RECURVE',
    shortName: 'Bow',
    bodyDamage: 115,
    tapDamage: 45,
    headshotMult: 2.0,
    fireInterval: 0.35,
    drawTime: 0.52,
    automatic: false,
    magSize: 1,
    startReserve: 18,
    maxReserve: 24,
    reloadTime: 0.6,
    alertRadius: 0,
    spreadHipDeg: 0.2,
    spreadAdsDeg: 0.1,
    projectileSpeed: 70,
    projectileGravity: -7.5,
    recoilPitch: 0.012,
    recoilYaw: 0.004,
    adsFov: 50,
    silenced: true,
  },
};

export const WEAPON_ORDER: ReadonlyArray<WeaponId> = ['pistol', 'rifle', 'bow'];
export const QUALITY_ORDER: ReadonlyArray<QualityPreset> = ['low', 'medium', 'high', 'ultra'];

export const STORAGE_SETTINGS_KEY = 'monsoon_protocol_settings_v1';
export const STORAGE_BEST_TIME_KEY = 'monsoon_protocol_best_time_v1';
