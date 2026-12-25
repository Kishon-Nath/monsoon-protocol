import * as THREE from 'three';
import { fbm2D, mulberry32 } from '../core/math.ts';

export interface PBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface PBRTextureLibrary {
  size: number;
  sand: PBRSet;
  soil: PBRSet;
  basalt: PBRSet;
  palmBark: PBRSet;
  palmFrond: PBRSet;
  woodPlanks: PBRSet;
  rustedHull: PBRSet;
  ruinStone: PBRSet;
  corrugatedMetal: PBRSet;
  sandbag: PBRSet;
  fuelBarrel: PBRSet;
  gunmetal: PBRSet;
  dispose: () => void;
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not acquire 2D canvas context for procedural PBR texture');
  return [canvas, ctx];
}

function buildNormalFromHeight(
  heightData: Float32Array,
  size: number,
  strength: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel filter
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;

      const invLen = 1 / Math.hypot(dX, dY, dZ);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dZ * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function finalizePBR(
  albedoCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  heightData: Float32Array,
  size: number,
  normalStrength: number,
  repeat = true,
): PBRSet {
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  const normalMap = buildNormalFromHeight(heightData, size, normalStrength);

  if (repeat) {
    for (const tex of [map, roughnessMap, normalMap]) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
  }

  map.anisotropy = 4;
  roughnessMap.anisotropy = 2;
  normalMap.anisotropy = 2;
  map.needsUpdate = true;
  roughnessMap.needsUpdate = true;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

function buildNoiseMaterial(
  size: number,
  seed: number,
  normalStrength: number,
  evalPixel: (
    u: number,
    v: number,
    x: number,
    y: number,
    rand: number,
  ) => { r: number; g: number; b: number; a?: number; rough: number; height: number },
  repeat = true,
): PBRSet {
  const [ac, actx] = createCanvas(size);
  const [rc, rctx] = createCanvas(size);
  const aImg = actx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rng = mulberry32(seed);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const p = evalPixel(u, v, x, y, rng());
      const i = y * size + x;
      const idx = i * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(p.r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(p.g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(p.b)));
      aImg.data[idx + 3] = Math.max(0, Math.min(255, Math.round((p.a ?? 1) * 255)));

      const rv = Math.max(0, Math.min(255, Math.round(p.rough * 255)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[i] = p.height;
    }
  }

  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return finalizePBR(ac, rc, height, size, normalStrength, repeat);
}

/** Synthesizes all 12 procedural PBR material sets (strictly offline, zero external assets). */
export function createPBRTextureLibrary(requestedSize: number): PBRTextureLibrary {
  const size = requestedSize;

  // 1. Golden rippled beach sand
  const sand = buildNoiseMaterial(size, 101, 1.4, (u, v, _x, _y, rnd) => {
    const ripple = Math.sin((u * 10 + fbm2D(u * 4, v * 4, 2, 11) * 0.8) * Math.PI * 2) * 0.5 + 0.5;
    const grain = (rnd - 0.5) * 14 + fbm2D(u * 18, v * 18, 2, 12) * 18;
    const h = ripple * 0.65 + rnd * 0.12;
    return {
      r: 224 + ripple * 16 + grain * 0.6,
      g: 196 + ripple * 15 + grain * 0.55,
      b: 144 + ripple * 12 + grain * 0.45,
      rough: 0.84 + (1 - ripple) * 0.12,
      height: h,
    };
  });

  // 2. Mossy dark jungle soil & leaf litter
  const soil = buildNoiseMaterial(size, 102, 2.2, (u, v, _x, _y, rnd) => {
    const n = fbm2D(u * 8, v * 8, 3, 21) * 0.5 + 0.5;
    const moss = Math.max(0, fbm2D(u * 14 + 5, v * 14 - 3, 2, 22));
    const leaf = fbm2D(u * 28, v * 28, 2, 23) > 0.35 ? 1 : 0;
    return {
      r: 58 + n * 28 - moss * 14 + leaf * 24 + (rnd - 0.5) * 10,
      g: 52 + n * 26 + moss * 34 + leaf * 14 + (rnd - 0.5) * 10,
      b: 34 + n * 16 + moss * 6 + (rnd - 0.5) * 8,
      rough: 0.9 - moss * 0.08,
      height: n * 0.6 + leaf * 0.25 + rnd * 0.15,
    };
  });

  // 3. Layered volcanic cliff basalt rock
  const basalt = buildNoiseMaterial(size, 103, 3.6, (u, v, _x, _y, rnd) => {
    const strata = Math.sin((v * 9 + fbm2D(u * 5, v * 3, 2, 31) * 0.65) * Math.PI * 2) * 0.5 + 0.5;
    const crag = fbm2D(u * 12, v * 12, 4, 32) * 0.5 + 0.5;
    const mossPatch = Math.max(0, fbm2D(u * 6 + 3, v * 6 + 1, 2, 33) - 0.22);
    const base = 62 + strata * 26 + crag * 34 + (rnd - 0.5) * 8;
    return {
      r: base * (1 - mossPatch * 0.45),
      g: base * 1.02 + mossPatch * 42,
      b: base * 1.04 - mossPatch * 12,
      rough: 0.88,
      height: strata * 0.45 + crag * 0.55,
    };
  });

  // 4. Ringed coconut palm trunk bark
  const palmBark = buildNoiseMaterial(size, 104, 3.4, (u, v, _x, _y, rnd) => {
    const ringWave = Math.sin((v * 20 + fbm2D(u * 3, v * 3, 2, 41) * 0.35) * Math.PI * 2);
    const ridge = Math.pow(ringWave * 0.5 + 0.5, 2.2);
    const fiber = fbm2D(u * 24, v * 6, 2, 42) * 14;
    return {
      r: 102 + ridge * 32 + fiber + (rnd - 0.5) * 10,
      g: 84 + ridge * 26 + fiber * 0.8 + (rnd - 0.5) * 8,
      b: 64 + ridge * 18 + fiber * 0.6 + (rnd - 0.5) * 8,
      rough: 0.92,
      height: ridge * 0.75 + (rnd - 0.5) * 0.12,
    };
  });

  // 5. Alpha-cutout serrated tropical palm frond leaf
  const palmFrond = buildNoiseMaterial(
    size,
    105,
    2.0,
    (u, v) => {
      const distFromSpine = Math.abs(u - 0.5) * 2; // 0 center, 1 edge
      const taper = Math.sin(Math.pow(v, 0.72) * Math.PI);
      const bladeWidth = taper * 0.95;
      const leafletFreq = 26;
      const leafletCoord = (v * leafletFreq + distFromSpine * 1.9) % 1;
      const inSpine = distFromSpine < 0.065;
      const inLeaflet =
        distFromSpine < bladeWidth &&
        (leafletCoord > 0.16 && leafletCoord < 0.86 || distFromSpine < bladeWidth * 0.3);
      const alpha = inSpine || inLeaflet ? 1 : 0;
      const sunTip = Math.pow(distFromSpine, 1.4) * 24 + Math.sin(v * 24) * 8;
      return {
        r: inSpine ? 88 : 42 + sunTip + (1 - v) * 16,
        g: inSpine ? 106 : 114 + sunTip * 1.2 + (1 - distFromSpine) * 22,
        b: inSpine ? 42 : 34 + distFromSpine * 10,
        a: alpha,
        rough: inSpine ? 0.65 : 0.42,
        height: inSpine ? 0.9 : 0.3 + Math.sin(leafletCoord * Math.PI) * 0.4,
      };
    },
    false,
  );

  // 6. Sun-bleached wooden dock planks (nail seams + grain)
  const woodPlanks = buildNoiseMaterial(size, 106, 2.8, (u, v, _x, _y, rnd) => {
    const planks = 6;
    const pIdx = Math.floor(v * planks);
    const pv = (v * planks) % 1;
    const seam = pv < 0.05 || pv > 0.95;
    const grain = fbm2D(u * 6 + pIdx * 3.1, v * 48, 3, 61) * 0.5 + 0.5;
    const bleach = ((pIdx * 17) % 5) * 6;
    const nail =
      (Math.abs(u - 0.08) < 0.015 || Math.abs(u - 0.92) < 0.015) &&
      (Math.abs(pv - 0.25) < 0.06 || Math.abs(pv - 0.75) < 0.06);
    if (nail) {
      return { r: 54, g: 52, b: 50, rough: 0.65, height: 0.2 };
    }
    const factor = seam ? 0.42 : 1.0;
    return {
      r: (132 + grain * 36 + bleach + (rnd - 0.5) * 8) * factor,
      g: (106 + grain * 28 + bleach + (rnd - 0.5) * 8) * factor,
      b: (78 + grain * 20 + bleach + (rnd - 0.5) * 6) * factor,
      rough: seam ? 0.96 : 0.8 + grain * 0.14,
      height: seam ? 0.05 : 0.55 + grain * 0.3,
    };
  });

  // 7. Rusted ship-hull steel plates (rivets, peeling maritime red/teal paint, rust streaks)
  const rustedHull = buildNoiseMaterial(size, 107, 3.0, (u, v, _x, _y, rnd) => {
    const px = (u * 3) % 1;
    const py = (v * 4) % 1;
    const seam = px < 0.03 || py < 0.035;
    const rust = Math.max(0, fbm2D(u * 8 + 1.4, v * 12, 3, 71) + (v - 0.3) * 0.22);
    const isRust = rust > 0.22;
    const streak = fbm2D(u * 26, v * 4, 2, 72) > 0.25 ? 1 : 0;
    const paintR = isRust || streak ? 124 + rust * 40 : 122;
    const paintG = isRust || streak ? 54 + rust * 18 : 44;
    const paintB = isRust || streak ? 32 : 42;
    const rivet =
      (px > 0.055 && px < 0.085 || px > 0.92 && px < 0.95) &&
      ((v * 24) % 1 > 0.35 && (v * 24) % 1 < 0.65);
    const dim = seam ? 0.45 : rivet ? 1.15 : 1.0;
    return {
      r: (paintR + (rnd - 0.5) * 12) * dim,
      g: (paintG + (rnd - 0.5) * 10) * dim,
      b: (paintB + (rnd - 0.5) * 10) * dim,
      rough: isRust ? 0.92 : 0.62,
      height: seam ? 0.1 : rivet ? 0.92 : isRust ? 0.42 : 0.6,
    };
  });

  // 8. Ancient carved mossy jungle stone blocks
  const ruinStone = buildNoiseMaterial(size, 108, 3.8, (u, v, _x, _y, rnd) => {
    const rows = 4;
    const row = Math.floor(v * rows);
    const cols = 3;
    const shift = (row % 2) * 0.5;
    const bu = (u * cols + shift) % 1;
    const bv = (v * rows) % 1;
    const mortar = bu < 0.045 || bv < 0.06;
    const n = fbm2D(u * 12, v * 12, 3, 81) * 0.5 + 0.5;
    const moss = Math.max(0, fbm2D(u * 8 + 9, v * 8, 2, 82) - 0.1 + (mortar ? 0.35 : 0));
    const base = 118 + n * 42 + (rnd - 0.5) * 12;
    const dim = mortar ? 0.48 : 1.0;
    return {
      r: (base * (1 - moss * 0.5)) * dim,
      g: (base * 1.01 + moss * 48) * dim,
      b: (base * 0.9 - moss * 20) * dim,
      rough: mortar ? 0.96 : 0.86,
      height: mortar ? 0.12 : 0.55 + n * 0.38,
    };
  });

  // 9. Corrugated rusted outpost sheet metal
  const corrugatedMetal = buildNoiseMaterial(size, 109, 3.5, (u, v, _x, _y, rnd) => {
    const ridge = Math.sin(u * 16 * Math.PI * 2) * 0.5 + 0.5;
    const rust = Math.max(0, fbm2D(u * 7, v * 9, 3, 91) - 0.15);
    const base = 112 + ridge * 38;
    return {
      r: base + rust * 54 + (rnd - 0.5) * 10,
      g: base * 1.02 - rust * 24 + (rnd - 0.5) * 8,
      b: base * 1.05 - rust * 48 + (rnd - 0.5) * 8,
      rough: 0.52 + rust * 0.38,
      height: ridge * 0.85 + rust * 0.1,
    };
  });

  // 10. Burlap sandbags & camo tarp fabric
  const sandbag = buildNoiseMaterial(size, 110, 2.2, (u, v, _x, _y, rnd) => {
    const weave =
      (Math.sin(u * 40 * Math.PI * 2) * Math.sin(v * 40 * Math.PI * 2)) * 0.5 + 0.5;
    const shade = fbm2D(u * 8, v * 8, 2, 111) * 18;
    return {
      r: 158 + weave * 20 + shade + (rnd - 0.5) * 10,
      g: 138 + weave * 16 + shade + (rnd - 0.5) * 10,
      b: 98 + weave * 12 + shade * 0.7 + (rnd - 0.5) * 8,
      rough: 0.94,
      height: 0.4 + weave * 0.45,
    };
  });

  // 11. Red explosive fuel barrel steel (#B91C1C + hazard band #FACC15)
  const fuelBarrel = buildNoiseMaterial(
    size,
    111,
    2.4,
    (u, v, _x, _y, rnd) => {
      const band = v > 0.42 && v < 0.58;
      const rib = Math.abs(v - 0.31) < 0.028 || Math.abs(v - 0.69) < 0.028;
      const scuff = fbm2D(u * 14, v * 14, 3, 121) > 0.38 ? 0.25 : 0;
      const stripe = band && ((u * 10 + v * 6) % 1) < 0.18;
      let r = band ? (stripe ? 30 : 250) : 185;
      let g = band ? (stripe ? 28 : 204) : 28;
      let b = band ? (stripe ? 28 : 21) : 28;
      if (scuff > 0) {
        r = r * 0.6 + 85 * 0.4;
        g = g * 0.6 + 85 * 0.4;
        b = b * 0.6 + 88 * 0.4;
      }
      return {
        r: r + (rnd - 0.5) * 10,
        g: g + (rnd - 0.5) * 8,
        b: b + (rnd - 0.5) * 8,
        rough: scuff > 0 ? 0.78 : 0.42,
        height: rib ? 0.92 : 0.5 + (scuff > 0 ? -0.1 : 0),
      };
    },
    false,
  );

  // 12. Brushed gunmetal + matte polymer weapon finish
  const gunmetal = buildNoiseMaterial(size, 112, 1.5, (u, v, _x, _y, rnd) => {
    const brush = fbm2D(u * 6, v * 48, 2, 131) * 12;
    return {
      r: 58 + brush + (rnd - 0.5) * 6,
      g: 62 + brush + (rnd - 0.5) * 6,
      b: 68 + brush + (rnd - 0.5) * 6,
      rough: 0.34 + Math.abs(brush) * 0.012,
      height: 0.5 + brush * 0.015,
    };
  });

  const all: PBRSet[] = [
    sand,
    soil,
    basalt,
    palmBark,
    palmFrond,
    woodPlanks,
    rustedHull,
    ruinStone,
    corrugatedMetal,
    sandbag,
    fuelBarrel,
    gunmetal,
  ];

  return {
    size,
    sand,
    soil,
    basalt,
    palmBark,
    palmFrond,
    woodPlanks,
    rustedHull,
    ruinStone,
    corrugatedMetal,
    sandbag,
    fuelBarrel,
    gunmetal,
    dispose: () => {
      for (const s of all) s.dispose();
    },
  };
}
