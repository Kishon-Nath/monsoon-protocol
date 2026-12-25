import * as THREE from 'three';
import {
  EXTRACTION_TRIGGER,
  PIER_END,
  PIER_HALF_WIDTH,
  PIER_HEIGHT,
  PIER_START,
  ZONE_DEFS,
} from '../core/constants.ts';
import { getTerrainHeight } from '../core/math.ts';
import type { PBRTextureLibrary } from '../graphics/pbrTextures.ts';
import type { CoreZoneData, FuelBarrelData, SupplyCrateData } from '../core/types.ts';
import type { WorldLayoutData } from './levelBlueprint.ts';

export interface CorePedestalVisual {
  id: number;
  group: THREE.Group;
  crystal: THREE.Mesh;
  ring: THREE.Mesh;
  light: THREE.PointLight;
}

export interface LandmarkVisuals {
  group: THREE.Group;
  radarDish: THREE.Group;
  radarBeacon: THREE.Mesh;
  boatGroup: THREE.Group;
  boatHeadlights: THREE.PointLight[];
  coreVisuals: CorePedestalVisual[];
  barrelMeshes: Map<string, THREE.Mesh>;
  crateMeshes: Map<string, THREE.Group>;
  extractZoneRing: THREE.Mesh;
  update: (
    dt: number,
    elapsed: number,
    cores: ReadonlyArray<CoreZoneData>,
    barrels: ReadonlyArray<FuelBarrelData>,
    crates: ReadonlyArray<SupplyCrateData>,
    extractActive: boolean,
    extractTimer: number,
    extractingCinematic: boolean,
    cinematicT: number,
  ) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Constructs all multi-part tropical landmarks matching levelBlueprint.ts exactly:
 * - Zone 1: Beached split Cargo Shipwreck + shipping containers
 * - Zone 2: Overgrown Jungle Ruins + 4 carved archways + elevated terrace + staircase
 * - Zone 3: Cliffside Radar Tower + lattice steel + ramp + rotating dish + beacon + radio room
 * - Extraction Wooden Pier + sculpted Speedboat with twin headlights
 * - 3 Data Core Pedestals, 6 Fuel Barrels, 3 Resupply Crates
 * (Zero PointLight shadows anywhere!)
 */
export function buildLandmarks(
  scene: THREE.Scene,
  textures: PBRTextureLibrary,
  layout: WorldLayoutData,
): LandmarkVisuals {
  const group = new THREE.Group();
  scene.add(group);

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.rustedHull.map,
    normalMap: textures.rustedHull.normalMap,
    roughnessMap: textures.rustedHull.roughnessMap,
    roughness: 0.78,
    metalness: 0.42,
  });
  const ruinMat = new THREE.MeshStandardMaterial({
    map: textures.ruinStone.map,
    normalMap: textures.ruinStone.normalMap,
    roughnessMap: textures.ruinStone.roughnessMap,
    roughness: 0.9,
    metalness: 0.05,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlanks.map,
    normalMap: textures.woodPlanks.normalMap,
    roughnessMap: textures.woodPlanks.roughnessMap,
    roughness: 0.85,
    metalness: 0.04,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.corrugatedMetal.map,
    normalMap: textures.corrugatedMetal.normalMap,
    roughnessMap: textures.corrugatedMetal.roughnessMap,
    roughness: 0.65,
    metalness: 0.55,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x39414a,
    roughness: 0.55,
    metalness: 0.72,
  });
  const sandbagMat = new THREE.MeshStandardMaterial({
    map: textures.sandbag.map,
    normalMap: textures.sandbag.normalMap,
    roughnessMap: textures.sandbag.roughnessMap,
    roughness: 0.95,
    metalness: 0.0,
  });
  const barrelMat = new THREE.MeshStandardMaterial({
    map: textures.fuelBarrel.map,
    normalMap: textures.fuelBarrel.normalMap,
    roughnessMap: textures.fuelBarrel.roughnessMap,
    roughness: 0.5,
    metalness: 0.45,
  });

  const addBoxMesh = (
    cx: number,
    minY: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
    rotZ = 0,
    rotY = 0,
    rotX = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, minY + sy / 2, cz);
    mesh.rotation.set(rotX, rotY, rotZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // ==========================================================
  // ZONE 1: BEACHED CARGO SHIPWRECK (-14, 48, pad y=1.6)
  // ==========================================================
  const z1y = ZONE_DEFS[0].padHeight;
  // Steel hold floor deck matching ship-hold-deck platform
  addBoxMesh(-13.5, z1y - 0.1, 46.8, 18.0, 0.75, 8.2, darkSteelMat);
  // Port & Starboard split hull walls
  addBoxMesh(-21.5, z1y, 43.2, 10.5, 3.6, 0.9, hullMat);
  addBoxMesh(-21.5, z1y, 50.4, 10.5, 3.6, 0.9, hullMat);
  addBoxMesh(-6.8, z1y, 43.2, 9.0, 3.4, 0.9, hullMat);
  addBoxMesh(-6.8, z1y, 50.4, 9.0, 3.4, 0.9, hullMat);
  // Angled pointed ship bow jutting toward sea
  const bowGeo = new THREE.CylinderGeometry(0.4, 4.6, 7.2, 4);
  bowGeo.rotateY(Math.PI / 4);
  bowGeo.rotateZ(-Math.PI / 2);
  const bowMesh = new THREE.Mesh(bowGeo, hullMat);
  bowMesh.position.set(0.5, z1y + 2.4, 46.8);
  bowMesh.scale.set(1.2, 0.85, 0.95);
  bowMesh.castShadow = true;
  bowMesh.receiveShadow = true;
  group.add(bowMesh);

  // Broken leaning ship mast at 22 degrees
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 12.5, 8), darkSteelMat);
  mast.position.set(-19.5, z1y + 6.4, 46.8);
  mast.rotation.z = -0.38; // ~22 deg lean
  mast.castShadow = true;
  group.add(mast);
  const yardarm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.2, 6), darkSteelMat);
  yardarm.position.set(-20.8, z1y + 9.2, 46.8);
  yardarm.rotation.x = Math.PI / 2;
  yardarm.castShadow = true;
  group.add(yardarm);

  // Shipping containers matching collision boxes
  const containerRed = new THREE.MeshStandardMaterial({
    color: 0xa33224,
    normalMap: textures.corrugatedMetal.normalMap,
    roughness: 0.72,
    metalness: 0.35,
  });
  const containerTeal = new THREE.MeshStandardMaterial({
    color: 0x1e6b72,
    normalMap: textures.corrugatedMetal.normalMap,
    roughness: 0.72,
    metalness: 0.35,
  });
  const containerYellow = new THREE.MeshStandardMaterial({
    color: 0xc29225,
    normalMap: textures.corrugatedMetal.normalMap,
    roughness: 0.72,
    metalness: 0.35,
  });
  addBoxMesh(-24.5, z1y, 54.0, 5.8, 2.5, 2.4, containerRed);
  addBoxMesh(-10.5, z1y, 37.6, 5.8, 2.5, 2.4, containerTeal);
  addBoxMesh(-2.5, z1y, 56.2, 5.2, 2.4, 2.4, containerYellow);
  addBoxMesh(-17.5, z1y, 38.4, 2.6, 1.4, 2.4, woodMat);

  // ==========================================================
  // ZONE 2: OVERGROWN JUNGLE RUINS (-34, -36, pad y=6.2)
  // ==========================================================
  const z2x = ZONE_DEFS[1].center.x;
  const z2z = ZONE_DEFS[1].center.z;
  const z2y = ZONE_DEFS[1].padHeight;
  // Courtyard stone paving slabs
  addBoxMesh(z2x, z2y - 0.16, z2z, 22, 0.24, 22, ruinMat);
  // Elevated north lookout terrace (y + 3.2m)
  addBoxMesh(z2x, z2y, z2z - 11.0, 14.0, 3.2, 5.0, ruinMat);
  // Terrace low carved parapet blocks
  addBoxMesh(z2x - 4.5, z2y + 3.2, z2z - 8.8, 4.2, 0.9, 0.65, ruinMat);
  addBoxMesh(z2x + 4.5, z2y + 3.2, z2z - 8.8, 4.2, 0.9, 0.65, ruinMat);
  // Stepped stone staircase rising from courtyard to terrace
  for (let i = 0; i < 8; i++) {
    const t = (i + 1) / 8;
    const stepH = t * 3.2;
    const sx = z2x + 12.6 - i * 0.75;
    addBoxMesh(sx, z2y, z2z - 10.9, 0.85, stepH, 3.4, ruinMat);
  }
  // 4 carved stone archways (pillars + beveled lintel overhead)
  const archOffset = 9.2;
  const pillarHalfSpan = 3.2;
  const buildArch = (cx: number, cz: number, rotated: boolean): void => {
    if (!rotated) {
      addBoxMesh(cx - pillarHalfSpan, z2y, cz, 1.5, 5.2, 1.5, ruinMat);
      addBoxMesh(cx + pillarHalfSpan, z2y, cz, 1.5, 5.2, 1.5, ruinMat);
      addBoxMesh(cx, z2y + 5.2, cz, pillarHalfSpan * 2 + 2.4, 1.1, 1.9, ruinMat);
      addBoxMesh(cx, z2y + 6.3, cz, pillarHalfSpan * 2 + 1.1, 0.55, 1.4, ruinMat);
    } else {
      addBoxMesh(cx, z2y, cz - pillarHalfSpan, 1.5, 5.2, 1.5, ruinMat);
      addBoxMesh(cx, z2y, cz + pillarHalfSpan, 1.5, 5.2, 1.5, ruinMat);
      addBoxMesh(cx, z2y + 5.2, cz, 1.9, 1.1, pillarHalfSpan * 2 + 2.4, ruinMat);
      addBoxMesh(cx, z2y + 6.3, cz, 1.4, 0.55, pillarHalfSpan * 2 + 1.1, ruinMat);
    }
  };
  buildArch(z2x, z2z + archOffset, false);
  buildArch(z2x, z2z - archOffset + 2.0, false);
  buildArch(z2x - archOffset, z2z, true);
  buildArch(z2x + archOffset, z2z, true);
  // Low mossy ruin cover walls
  addBoxMesh(z2x - 7.8, z2y, z2z + 8.5, 5.4, 1.9, 1.2, ruinMat);
  addBoxMesh(z2x + 7.8, z2y, z2z + 8.5, 5.4, 1.9, 1.2, ruinMat);
  addBoxMesh(z2x - 9.0, z2y, z2z - 7.5, 1.2, 2.2, 5.0, ruinMat);
  addBoxMesh(z2x + 9.0, z2y, z2z + 5.5, 1.2, 1.8, 3.8, ruinMat);
  // Hanging jungle vines on archways
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x2f5f24, roughness: 0.9 });
  for (let i = 0; i < 12; i++) {
    const vLen = 1.6 + (i % 3) * 0.9;
    const vine = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.03, vLen, 5), vineMat);
    const side = i % 4;
    vine.position.set(
      z2x + (side < 2 ? -2.2 + (i % 3) * 2.2 : side === 2 ? -archOffset : archOffset),
      z2y + 5.2 - vLen / 2,
      z2z + (side === 0 ? archOffset : side === 1 ? -archOffset + 2 : -2.2 + (i % 3) * 2.2),
    );
    group.add(vine);
  }

  // ==========================================================
  // ZONE 3: CLIFFSIDE RADAR TOWER (48, -34, pad y=14.0)
  // ==========================================================
  const z3x = ZONE_DEFS[2].center.x;
  const z3z = ZONE_DEFS[2].center.z;
  const z3y = ZONE_DEFS[2].padHeight;
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x7b7f7c,
    roughness: 0.92,
    metalness: 0.05,
  });
  // Concrete foundation deck
  addBoxMesh(z3x, z3y - 0.15, z3z, 17.0, 0.5, 15.0, concreteMat);
  // Radio room corrugated steel structure (open east doorway)
  addBoxMesh(z3x - 4.2, z3y + 0.35, z3z - 4.2, 6.2, 3.2, 0.45, metalMat);
  addBoxMesh(z3x - 4.2, z3y + 0.35, z3z + 1.8, 6.2, 3.2, 0.45, metalMat);
  addBoxMesh(z3x - 7.1, z3y + 0.35, z3z - 1.2, 0.45, 3.2, 6.4, metalMat);
  addBoxMesh(z3x - 1.2, z3y + 0.35, z3z - 3.3, 0.45, 3.2, 2.0, metalMat);
  addBoxMesh(z3x - 1.2, z3y + 0.35, z3z + 0.9, 0.45, 3.2, 2.0, metalMat);
  // Corrugated roof slightly sloped
  addBoxMesh(z3x - 4.2, z3y + 3.5, z3z - 1.2, 7.0, 0.25, 7.2, metalMat, 0, 0, 0.05);
  // Sandbag barricades
  addBoxMesh(z3x - 6.0, z3y, z3z + 8.8, 4.4, 1.15, 1.0, sandbagMat);
  addBoxMesh(z3x + 2.5, z3y, z3z + 8.8, 4.2, 1.15, 1.0, sandbagMat);
  addBoxMesh(z3x - 10.2, z3y, z3z + 2.0, 1.0, 1.15, 4.4, sandbagMat);

  // 12m Steel Lattice Radar Tower
  const tx = z3x + 5.7;
  const tz = z3z - 4.1;
  const legOff = 2.3;
  const legs = [
    [tx - legOff, tz - legOff],
    [tx + legOff, tz - legOff],
    [tx - legOff, tz + legOff],
    [tx + legOff, tz + legOff],
  ];
  for (const [lx, lz] of legs) {
    addBoxMesh(lx, z3y + 0.35, lz, 0.48, 12.0, 0.48, darkSteelMat);
  }
  // Cross-bracing horizontal beams at 3 tiers
  for (const tierY of [4.2, 8.2, 12.1]) {
    addBoxMesh(tx, z3y + tierY, tz - legOff, legOff * 2, 0.24, 0.24, darkSteelMat);
    addBoxMesh(tx, z3y + tierY, tz + legOff, legOff * 2, 0.24, 0.24, darkSteelMat);
    addBoxMesh(tx - legOff, z3y + tierY, tz, 0.24, 0.24, legOff * 2, darkSteelMat);
    addBoxMesh(tx + legOff, z3y + tierY, tz, 0.24, 0.24, legOff * 2, darkSteelMat);
  }
  // Diagonal cross-braces
  for (let t = 0; t < 2; t++) {
    const baseY = z3y + 0.5 + t * 4.0;
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.9, 0.18), darkSteelMat);
    brace.position.set(tx, baseY + 2.0, tz + legOff);
    brace.rotation.z = 0.72;
    group.add(brace);
    const brace2 = brace.clone();
    brace2.rotation.z = -0.72;
    group.add(brace2);
  }
  // Walkable mid-deck & metal ramp
  addBoxMesh(tx, z3y + 4.15, tz, 5.4, 0.24, 5.6, darkSteelMat);
  const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.24, 7.8), darkSteelMat);
  rampMesh.position.set(tx, z3y + 2.35, z3z + 2.2);
  rampMesh.rotation.x = Math.atan2(4.0, 6.8);
  rampMesh.receiveShadow = true;
  rampMesh.castShadow = true;
  group.add(rampMesh);

  // Rotating Radar Dish + Blinking Red Aviation Beacon
  const radarDish = new THREE.Group();
  radarDish.position.set(tx, z3y + 12.6, tz);
  const dishGeo = new THREE.SphereGeometry(3.1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee4,
    roughness: 0.45,
    metalness: 0.6,
    side: THREE.DoubleSide,
  });
  const dishMesh = new THREE.Mesh(dishGeo, dishMat);
  dishMesh.rotation.x = Math.PI * 0.68;
  dishMesh.castShadow = true;
  const feedArm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.2, 6), darkSteelMat);
  feedArm.rotation.x = Math.PI * 0.68;
  feedArm.position.set(0, 0.9, 1.4);
  radarDish.add(dishMesh, feedArm);
  group.add(radarDish);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
  const radarBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), beaconMat);
  radarBeacon.position.set(tx, z3y + 15.2, tz);
  group.add(radarBeacon);

  // ==========================================================
  // EXTRACTION WOODEN PIER & SCULPTED SPEEDBOAT
  // ==========================================================
  const pierLen = PIER_END.z - PIER_START.z;
  const pierCenterZ = (PIER_START.z + PIER_END.z) / 2;
  addBoxMesh(PIER_START.x, PIER_HEIGHT - 0.25, pierCenterZ, PIER_HALF_WIDTH * 2, 0.28, pierLen, woodMat);
  // Sloped beachhead ramp onto pier
  const pierRamp = new THREE.Mesh(new THREE.BoxGeometry(PIER_HALF_WIDTH * 2, 0.22, 3.0), woodMat);
  const beachY = getTerrainHeight(PIER_START.x, PIER_START.z - 2.6);
  pierRamp.position.set(PIER_START.x, (beachY + PIER_HEIGHT) / 2, PIER_START.z - 1.3);
  pierRamp.rotation.x = Math.atan2(beachY - PIER_HEIGHT, 2.6);
  pierRamp.receiveShadow = true;
  group.add(pierRamp);
  // Barnacled pilings extending into deep water
  for (let pz = PIER_START.z + 1; pz <= PIER_END.z; pz += 5.0) {
    for (const side of [-1, 1]) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 8.2, 8), woodMat);
      piling.position.set(PIER_START.x + side * (PIER_HALF_WIDTH - 0.35), PIER_HEIGHT - 3.6, pz);
      piling.castShadow = true;
      piling.receiveShadow = true;
      group.add(piling);
    }
  }
  // Glowing Emerald Extraction Trigger Zone Ring
  const extractZoneRing = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.15, 32),
    new THREE.MeshBasicMaterial({
      color: 0x10f58a,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
    }),
  );
  extractZoneRing.rotation.x = -Math.PI / 2;
  extractZoneRing.position.set(EXTRACTION_TRIGGER.x, PIER_HEIGHT + 0.08, EXTRACTION_TRIGGER.z);
  group.add(extractZoneRing);

  // Sculpted Extraction Speedboat (arrives from (32, 130) -> (32, 76))
  const boatGroup = new THREE.Group();
  const boatWhite = new THREE.MeshStandardMaterial({ color: 0xeaf0f4, roughness: 0.36, metalness: 0.15 });
  const boatStripe = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45, metalness: 0.25 });
  const boatHull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.15, 6.8), boatWhite);
  boatHull.position.y = 0.55;
  boatHull.castShadow = true;
  const boatBow = new THREE.Mesh(new THREE.ConeGeometry(2.25, 3.4, 4), boatWhite);
  boatBow.rotation.x = -Math.PI / 2;
  boatBow.rotation.y = Math.PI / 4;
  boatBow.scale.set(1.0, 1.0, 0.52);
  boatBow.position.set(0, 0.65, -4.9);
  const boatCabin = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.1, 2.8), boatStripe);
  boatCabin.position.set(0, 1.45, -0.4);
  const boatGlass = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.65, 1.4),
    new THREE.MeshStandardMaterial({ color: 0x143045, roughness: 0.15, metalness: 0.85 }),
  );
  boatGlass.position.set(0, 1.65, -1.5);
  // Twin outboard motors
  for (const sx of [-0.75, 0.75]) {
    const motor = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.9, 0.65), darkSteelMat);
    motor.position.set(sx, 0.72, 3.55);
    boatGroup.add(motor);
  }
  // Twin glowing white headlights (no shadows!)
  const boatHeadlights: THREE.PointLight[] = [];
  const headMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff });
  for (const sx of [-0.95, 0.95]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), headMat);
    bulb.position.set(sx, 1.55, -1.85);
    boatGroup.add(bulb);
    const hl = new THREE.PointLight(0xdff5ff, 0, 26);
    hl.position.set(sx, 1.9, -2.5);
    boatGroup.add(hl);
    boatHeadlights.push(hl);
  }
  boatGroup.add(boatHull, boatBow, boatCabin, boatGlass);
  boatGroup.position.set(32, 0.25, 130);
  boatGroup.visible = false;
  group.add(boatGroup);

  // ==========================================================
  // 3 GLOWING CYAN DATA CORE PEDESTALS
  // ==========================================================
  const coreVisuals: CorePedestalVisual[] = [];
  for (const core of layout.cores) {
    const cg = new THREE.Group();
    cg.position.set(core.pedestalPos.x, core.pedestalPos.y, core.pedestalPos.z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.1, 0.9, 8), darkSteelMat);
    base.position.y = 0.45;
    base.castShadow = true;
    base.receiveShadow = true;

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0x00e5ff,
        emissive: 0x00b8d4,
        emissiveIntensity: 2.2,
        roughness: 0.15,
        metalness: 0.4,
      }),
    );
    crystal.position.y = 1.65;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x22f0ff, transparent: true, opacity: 0.8 }),
    );
    ring.position.y = 1.65;

    const light = new THREE.PointLight(0x00e5ff, 4.5, 14);
    light.position.y = 2.0;

    cg.add(base, crystal, ring, light);
    group.add(cg);
    coreVisuals.push({ id: core.id, group: cg, crystal, ring, light });
  }

  // ==========================================================
  // 6 RED EXPLOSIVE FUEL BARRELS
  // ==========================================================
  const barrelMeshes = new Map<string, THREE.Mesh>();
  const barrelGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.18, 14);
  for (const b of layout.barrels) {
    const bm = new THREE.Mesh(barrelGeo, barrelMat);
    bm.position.set(b.x, b.y + 0.59, b.z);
    bm.castShadow = true;
    bm.receiveShadow = true;
    group.add(bm);
    barrelMeshes.set(b.id, bm);
  }

  // ==========================================================
  // 3 AMMO & SYRINGE RESUPPLY CRATES
  // ==========================================================
  const crateMeshes = new Map<string, THREE.Group>();
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x3b5f3a,
    roughness: 0.72,
    metalness: 0.2,
  });
  const crateCrossMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
  for (const c of layout.crates) {
    const cg = new THREE.Group();
    cg.position.set(c.x, c.y, c.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 0.82), crateMat);
    body.position.y = 0.36;
    body.castShadow = true;
    body.receiveShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.14, 0.22), crateCrossMat);
    band.position.y = 0.74;
    cg.add(body, band);
    group.add(cg);
    crateMeshes.set(c.id, cg);
  }

  let boatZ = 130;

  return {
    group,
    radarDish,
    radarBeacon,
    boatGroup,
    boatHeadlights,
    coreVisuals,
    barrelMeshes,
    crateMeshes,
    extractZoneRing,
    reset: () => {
      boatZ = 130;
      boatGroup.position.set(32, 0.25, 130);
      boatGroup.rotation.set(0, 0, 0);
      boatGroup.visible = false;
      for (const bm of barrelMeshes.values()) bm.visible = true;
      for (const cv of coreVisuals) {
        cv.crystal.visible = true;
        cv.ring.visible = true;
        cv.light.intensity = 4.5;
      }
      for (const hl of boatHeadlights) hl.intensity = 0;
    },
    update: (
      dt,
      elapsed,
      cores,
      barrels,
      crates,
      extractActive,
      _extractTimer,
      extractingCinematic,
      cinematicT,
    ) => {
      // Rotate cliffside radar dish & blink red beacon
      radarDish.rotation.y += dt * 0.65;
      const blink = Math.sin(elapsed * 4.5) > 0.25;
      (radarBeacon.material as THREE.MeshBasicMaterial).color.setHex(blink ? 0xff2222 : 0x440505);

      // Animate Data Cores
      for (const cv of coreVisuals) {
        const data = cores[cv.id];
        if (!data) continue;
        cv.crystal.visible = !data.extracted;
        cv.ring.visible = !data.extracted;
        if (!data.extracted) {
          cv.crystal.rotation.y = elapsed * 1.4 + cv.id;
          cv.crystal.position.y = 1.65 + Math.sin(elapsed * 2.6 + cv.id) * 0.14;
          cv.ring.rotation.x = elapsed * 1.1;
          cv.ring.rotation.y = -elapsed * 0.8;
          cv.light.intensity = 4.5 + data.progress * 8.0 + Math.sin(elapsed * 4.0) * 0.8;
        } else {
          cv.light.intensity = 0;
        }
      }

      // Sync Fuel Barrels visibility
      for (const b of barrels) {
        const mesh = barrelMeshes.get(b.id);
        if (mesh) mesh.visible = !b.exploded;
      }

      // Sync Resupply Crates pulsing glow when ready
      for (const c of crates) {
        const cg = crateMeshes.get(c.id);
        if (cg) {
          const band = cg.children[1] as THREE.Mesh;
          (band.material as THREE.MeshBasicMaterial).color.setHex(
            c.cooldown > 0 ? 0x334155 : 0x4ade80,
          );
        }
      }

      // Extraction Pier Ring & Speedboat arrival
      const ringMat = extractZoneRing.material as THREE.MeshBasicMaterial;
      if (extractActive || extractingCinematic) {
        ringMat.opacity = 0.65 + Math.sin(elapsed * 6.0) * 0.25;
        extractZoneRing.scale.setScalar(1.0 + Math.sin(elapsed * 4.0) * 0.08);
        boatGroup.visible = true;
        for (const hl of boatHeadlights) hl.intensity = 9.0;

        if (!extractingCinematic) {
          boatZ = Math.max(76.5, boatZ - dt * 6.5);
          boatGroup.position.set(32, 0.28 + Math.sin(elapsed * 2.4) * 0.18, boatZ);
          boatGroup.rotation.z = Math.sin(elapsed * 1.8) * 0.04;
        } else {
          const departZ = 76.5 + cinematicT * cinematicT * 52;
          boatGroup.position.set(32 + cinematicT * 6, 0.35 + Math.sin(elapsed * 4.2) * 0.22, departZ);
          boatGroup.rotation.y = Math.PI - 0.15;
          boatGroup.rotation.x = -0.06;
        }
      } else {
        ringMat.opacity = 0.18;
        extractZoneRing.scale.setScalar(1.0);
        boatGroup.visible = false;
      }
    },
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      hullMat.dispose();
      ruinMat.dispose();
      woodMat.dispose();
      metalMat.dispose();
      darkSteelMat.dispose();
      sandbagMat.dispose();
      barrelMat.dispose();
      containerRed.dispose();
      containerTeal.dispose();
      containerYellow.dispose();
      vineMat.dispose();
      concreteMat.dispose();
      crateMat.dispose();
      crateCrossMat.dispose();
      group.parent?.remove(group);
    },
  };
}
