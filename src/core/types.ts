export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';

export type ControlMode = 'auto' | 'desktop' | 'touch';

export type WeatherPhaseId = 0 | 1 | 2 | 3;

export type WeaponId = 'pistol' | 'rifle' | 'bow';

export type GuardRole = 'patrol' | 'heavy' | 'sniper' | 'commander' | 'pursuer';

export type GuardState = 'unaware' | 'suspicious' | 'combat' | 'dead';

export type GameMode = 'menu' | 'playing' | 'paused' | 'extracting_cinematic' | 'victory' | 'defeat';

export type SurfaceType = 'sand' | 'grass' | 'rock' | 'wood' | 'metal' | 'stone' | 'water';

export type PlaystyleTitle = 'GHOST' | 'SHADOW' | 'STORMBREAKER';

export type MissionRank = 'S' | 'A' | 'B' | 'C';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  blocksSight: boolean;
  blocksNav: boolean;
  surface: SurfaceType;
}

export interface WalkablePlatform {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  heightAt: (x: number, z: number) => number;
  surface: SurfaceType;
}

export interface QualitySpec {
  id: QualityPreset;
  label: string;
  subtitle: string;
  maxPixelRatio: number;
  textureSize: number;
  shadowMapSize: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  oceanOctaves: number;
  grassCount: number;
  palmCount: number;
  fernCount: number;
  rainCount: number;
  splashMist: boolean;
}

export interface WeaponSpec {
  id: WeaponId;
  slot: 1 | 2 | 3;
  name: string;
  shortName: string;
  bodyDamage: number;
  tapDamage?: number;
  headshotMult: number;
  fireInterval: number;
  drawTime?: number;
  automatic: boolean;
  magSize: number;
  startReserve: number;
  maxReserve: number;
  reloadTime: number;
  alertRadius: number;
  spreadHipDeg: number;
  spreadAdsDeg: number;
  projectileSpeed?: number;
  projectileGravity?: number;
  recoilPitch: number;
  recoilYaw: number;
  adsFov: number;
  silenced: boolean;
}

export interface WeatherState {
  phase: WeatherPhaseId;
  targetPhase: WeatherPhaseId;
  blend: number; // 0..3 continuous weather morph factor
  label: string;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  sunIntensity: number;
  windStrength: number; // 1.0 sunny, 2.0 sunset, 3.2 monsoon
  waveIntensity: number; // 1.0 sunny, 1.6 sunset, 2.4 monsoon
  rainIntensity: number; // 0..1
  stormFactor: number; // 0..1
  lightningFlash: number; // 0..1 spike
  nextLightningIn: number;
  pendingThunderIn: number;
  guardSightRange: number;
}

export interface InputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1 (forward positive)
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
  crouch: boolean;
  crouchTogglePressed: boolean;
  jumpPressed: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  fireJustReleased: boolean;
  adsHeld: boolean;
  reloadPressed: boolean;
  healPressed: boolean;
  interactHeld: boolean;
  interactJustPressed: boolean;
  binocularsTogglePressed: boolean;
  pausePressed: boolean;
  weaponSwitch: WeaponId | null;
  weaponScrollDelta: number;
  usingTouch: boolean;
}

export interface CoreZoneData {
  id: number;
  name: string;
  label: string;
  center: Vec2;
  padRadius: number;
  padHeight: number;
  pedestalPos: Vec3;
  extracted: boolean;
  progress: number; // 0..1
  tagged: boolean;
}

export interface FuelBarrelData {
  id: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  exploded: boolean;
  detonateTimer: number; // >0 means chain reaction pending
  tagged: boolean;
}

export interface SupplyCrateData {
  id: string;
  x: number;
  y: number;
  z: number;
  cooldown: number;
}

export interface GrassPatchData {
  x: number;
  z: number;
  radius: number;
}

export interface GuardData {
  id: string;
  zoneId: number;
  role: GuardRole;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: GuardState;
  awareness: number; // 0..100
  patrolPoints: Vec2[];
  patrolIndex: number;
  patrolWait: number;
  investigateTarget: Vec2 | null;
  path: Vec2[];
  pathIndex: number;
  replanTimer: number;
  fireCooldown: number;
  burstRemaining: number;
  burstTimer: number;
  sniperCharge: number;
  hitFlinchTimer: number;
  deathTimer: number;
  walkCycle: number;
  tagged: boolean;
  flashlightOn: boolean;
  alertShouted: boolean;
  lastSeenPlayerPos: Vec3 | null;
}

export interface ReconDroneData {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  orbitCenter: Vec2;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  altitudeOffset: number;
  spotTimer: number; // 0..1.2s
  alerted: boolean;
  tagged: boolean;
  hitFlinchTimer: number;
  rotorAngle: number;
  sweepPhase: number;
}

export interface ArrowProjectile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  headshotMult: number;
  life: number;
}

export interface PlayerStats {
  shotsFired: number;
  shotsHit: number;
  headshots: number;
  kills: number;
  stealthTakedowns: number;
  dronesDestroyed: number;
  combatAlertsBeforeExtract: number;
  elapsedTime: number;
  deaths: number;
}

export interface MissionResult {
  victory: boolean;
  reason: string;
  playstyle: PlaystyleTitle;
  rank: MissionRank;
  clearTime: number;
  accuracyPct: number;
  headshots: number;
  kills: number;
  stealthTakedowns: number;
  dronesDestroyed: number;
  bestTime: number | null;
  isNewBest: boolean;
}

export interface ContextPrompt {
  kind: 'none' | 'extract' | 'takedown' | 'resupply';
  label: string;
  targetId: string;
  progress: number; // 0..1 for hold-extract
}

export interface SettingsData {
  quality: QualityPreset;
  controlMode: ControlMode;
  sensitivity: number;
  volume: number;
  invertY: boolean;
}

export interface TagMarkerScreen {
  id: string;
  kind: 'guard' | 'drone' | 'barrel' | 'core' | 'extract';
  x: number;
  y: number;
  distance: number;
  alerted: boolean;
  inView: boolean;
}
