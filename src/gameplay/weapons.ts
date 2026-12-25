import * as THREE from 'three';
import { WEAPON_SPECS } from '../core/constants.ts';
import { damp } from '../core/math.ts';
import type { WeaponId } from '../core/types.ts';
import type { PBRTextureLibrary } from '../graphics/pbrTextures.ts';

export interface WeaponAmmoState {
  mag: number;
  reserve: number;
}

/**
 * Dual-pass sculpted 3D viewmodels:
 * - [1] Shadow 9mm (suppressed pistol, reciprocating slide, green iron-sight dots)
 * - [2] AK-Jungle (receiver, gas tube, curved magazine, wooden handguard/stock, muzzle flash)
 * - [3] Rook Recurve (curved laminated TubeGeometry bow, animated bowstring & feathered arrow)
 */
export class WeaponViewmodels {
  public readonly root = new THREE.Group();
  public activeWeapon: WeaponId = 'pistol';
  public readonly ammo: Record<WeaponId, WeaponAmmoState>;

  public fireCooldown = 0;
  public reloadTimer = 0;
  public bowDraw = 0; // 0..1
  public isDrawingBow = false;

  private readonly pistolGroup = new THREE.Group();
  private readonly pistolSlide: THREE.Mesh;
  private readonly pistolFlash: THREE.Group;

  private readonly rifleGroup = new THREE.Group();
  private readonly rifleFlash: THREE.Group;

  private readonly bowGroup = new THREE.Group();
  private readonly bowString: THREE.Line;
  private readonly bowArrow: THREE.Group;

  private kickBack = 0;
  private slideBack = 0;
  private flashTimer = 0;
  private swayX = 0;
  private swayY = 0;
  private adsBlend = 0;
  private equipDrop = 0;

  private readonly gunMat: THREE.MeshStandardMaterial;
  private readonly polymerMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly sightGreenMat: THREE.MeshBasicMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;

  constructor(viewmodelScene: THREE.Scene, textures: PBRTextureLibrary) {
    this.ammo = {
      pistol: { mag: WEAPON_SPECS.pistol.magSize, reserve: WEAPON_SPECS.pistol.startReserve },
      rifle: { mag: WEAPON_SPECS.rifle.magSize, reserve: WEAPON_SPECS.rifle.startReserve },
      bow: { mag: WEAPON_SPECS.bow.magSize, reserve: WEAPON_SPECS.bow.startReserve },
    };

    this.gunMat = new THREE.MeshStandardMaterial({
      map: textures.gunmetal.map,
      normalMap: textures.gunmetal.normalMap,
      roughnessMap: textures.gunmetal.roughnessMap,
      roughness: 0.36,
      metalness: 0.82,
    });
    this.polymerMat = new THREE.MeshStandardMaterial({
      color: 0x22262c,
      roughness: 0.72,
      metalness: 0.15,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlanks.map,
      color: 0xb67b46,
      roughness: 0.68,
      metalness: 0.05,
    });
    this.sightGreenMat = new THREE.MeshBasicMaterial({ color: 0x22ff88 });
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // -------- [1] SHADOW 9MM (Suppressed) --------
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.052, 0.22), this.polymerMat);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.125, 0.058), this.polymerMat);
    grip.position.set(0, -0.075, 0.075);
    grip.rotation.x = 0.2;
    this.pistolSlide = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.225), this.gunMat);
    this.pistolSlide.position.set(0, 0.036, 0);
    // Cylindrical suppressor
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.18, 12), this.gunMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.032, -0.2);
    // Glowing green tritium iron-sight dots
    const dotL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.005, 0.005), this.sightGreenMat);
    dotL.position.set(-0.012, 0.06, 0.105);
    const dotR = dotL.clone();
    dotR.position.x = 0.012;
    const dotF = dotL.clone();
    dotF.position.set(0, 0.06, -0.105);
    this.pistolFlash = this.makeMuzzleFlash(0.055);
    this.pistolFlash.position.set(0, 0.032, -0.31);
    this.pistolGroup.add(frame, grip, this.pistolSlide, suppressor, dotL, dotR, dotF, this.pistolFlash);

    // -------- [2] AK-JUNGLE (Assault Rifle) --------
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.088, 0.34), this.gunMat);
    const dustCover = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.03, 0.28), this.polymerMat);
    dustCover.position.set(0, 0.05, 0.02);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.072, 0.22), this.woodMat);
    handguard.position.set(0, 0.01, -0.26);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.014, 0.38, 10), this.gunMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -0.46);
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.26, 8), this.gunMat);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, 0.048, -0.32);
    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.018), this.gunMat);
    frontSight.position.set(0, 0.048, -0.58);
    // Curved banana magazine
    const magCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.04, -0.06),
      new THREE.Vector3(0, -0.14, -0.08),
      new THREE.Vector3(0, -0.24, -0.13),
    ]);
    const mag = new THREE.Mesh(new THREE.TubeGeometry(magCurve, 8, 0.024, 6, false), this.polymerMat);
    mag.scale.set(0.68, 1, 1.35);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.085, 0.25), this.woodMat);
    stock.position.set(0, -0.015, 0.29);
    stock.rotation.x = -0.12;
    const akGrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), this.polymerMat);
    akGrip.position.set(0, -0.085, 0.11);
    akGrip.rotation.x = 0.24;
    this.rifleFlash = this.makeMuzzleFlash(0.14);
    this.rifleFlash.position.set(0, 0.018, -0.68);
    this.rifleGroup.add(
      receiver,
      dustCover,
      handguard,
      barrel,
      gasTube,
      frontSight,
      mag,
      stock,
      akGrip,
      this.rifleFlash,
    );

    // -------- [3] ROOK RECURVE (Bow) --------
    const bowCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.44, 0.04),
      new THREE.Vector3(0, 0.28, -0.07),
      new THREE.Vector3(0, 0.08, -0.02),
      new THREE.Vector3(0, -0.08, -0.02),
      new THREE.Vector3(0, -0.28, -0.07),
      new THREE.Vector3(0, -0.44, 0.04),
    ]);
    const bowLimbs = new THREE.Mesh(
      new THREE.TubeGeometry(bowCurve, 24, 0.017, 8, false),
      this.woodMat,
    );
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.045), this.polymerMat);
    riser.position.set(0, 0, -0.02);
    // Animated bowstring
    const strGeo = new THREE.BufferGeometry();
    strGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0.44, 0.04, 0, 0, 0.04, 0, -0.44, 0.04], 3),
    );
    this.bowString = new THREE.Line(
      strGeo,
      new THREE.LineBasicMaterial({ color: 0xe2e8f0 }),
    );
    // Feathered arrow
    this.bowArrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.62, 6), this.woodMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.24;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.055, 4), this.gunMat);
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.56;
    const fletchMat = new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide });
    const fletch1 = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.068), fletchMat);
    fletch1.rotation.y = Math.PI / 2;
    fletch1.position.set(0, 0.011, 0.02);
    const fletch2 = fletch1.clone();
    fletch2.rotation.z = Math.PI / 2;
    fletch2.position.set(0.011, 0, 0.02);
    this.bowArrow.add(shaft, tip, fletch1, fletch2);
    this.bowGroup.add(bowLimbs, riser, this.bowString, this.bowArrow);

    this.root.add(this.pistolGroup, this.rifleGroup, this.bowGroup);
    viewmodelScene.add(this.root);
    this.syncVisibility();
  }

  private makeMuzzleFlash(scale: number): THREE.Group {
    const g = new THREE.Group();
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(scale * 2.1, scale * 0.9), this.flashMat);
    const p2 = p1.clone();
    p2.rotation.z = Math.PI / 2;
    const p3 = new THREE.Mesh(new THREE.PlaneGeometry(scale * 1.4, scale * 1.4), this.flashMat);
    p3.rotation.y = Math.PI / 2;
    g.add(p1, p2, p3);
    g.visible = false;
    return g;
  }

  private syncVisibility(): void {
    this.pistolGroup.visible = this.activeWeapon === 'pistol';
    this.rifleGroup.visible = this.activeWeapon === 'rifle';
    this.bowGroup.visible = this.activeWeapon === 'bow';
  }

  public switchWeapon(id: WeaponId): boolean {
    if (this.activeWeapon === id) return false;
    this.activeWeapon = id;
    this.reloadTimer = 0;
    this.fireCooldown = 0.22;
    this.bowDraw = 0;
    this.isDrawingBow = false;
    this.equipDrop = 0.22;
    this.syncVisibility();
    return true;
  }

  public startReload(): boolean {
    const spec = WEAPON_SPECS[this.activeWeapon];
    const st = this.ammo[this.activeWeapon];
    if (this.reloadTimer > 0 || st.mag >= spec.magSize || st.reserve <= 0) return false;
    this.reloadTimer = spec.reloadTime;
    return true;
  }

  public refillAll(): void {
    for (const id of ['pistol', 'rifle', 'bow'] as WeaponId[]) {
      const spec = WEAPON_SPECS[id];
      this.ammo[id].reserve = spec.maxReserve;
      if (this.ammo[id].mag === 0) {
        const take = Math.min(spec.magSize, this.ammo[id].reserve);
        this.ammo[id].mag = take;
        this.ammo[id].reserve -= take;
      }
    }
  }

  public triggerFireVisual(): void {
    this.kickBack = this.activeWeapon === 'rifle' ? 0.068 : 0.055;
    if (this.activeWeapon === 'pistol') {
      this.slideBack = 0.048;
      this.flashTimer = 0.045;
    } else if (this.activeWeapon === 'rifle') {
      this.flashTimer = 0.055;
    }
  }

  public reset(): void {
    this.activeWeapon = 'pistol';
    this.ammo.pistol = { mag: WEAPON_SPECS.pistol.magSize, reserve: WEAPON_SPECS.pistol.startReserve };
    this.ammo.rifle = { mag: WEAPON_SPECS.rifle.magSize, reserve: WEAPON_SPECS.rifle.startReserve };
    this.ammo.bow = { mag: WEAPON_SPECS.bow.magSize, reserve: WEAPON_SPECS.bow.startReserve };
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.bowDraw = 0;
    this.isDrawingBow = false;
    this.kickBack = 0;
    this.slideBack = 0;
    this.flashTimer = 0;
    this.syncVisibility();
  }

  public update(
    dt: number,
    elapsed: number,
    adsHeld: boolean,
    moveSpeed: number,
    lookDeltaX: number,
    lookDeltaY: number,
    hiddenForBino: boolean,
  ): void {
    this.root.visible = !hiddenForBino;
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const spec = WEAPON_SPECS[this.activeWeapon];
        const st = this.ammo[this.activeWeapon];
        const need = spec.magSize - st.mag;
        const take = Math.min(need, st.reserve);
        st.mag += take;
        st.reserve -= take;
        this.reloadTimer = 0;
      }
    }

    this.kickBack = damp(this.kickBack, 0, 18, dt);
    this.slideBack = damp(this.slideBack, 0, 22, dt);
    this.equipDrop = damp(this.equipDrop, 0, 12, dt);
    this.adsBlend = damp(this.adsBlend, adsHeld ? 1 : 0, 14, dt);
    this.swayX = damp(this.swayX, Math.max(-0.025, Math.min(0.025, -lookDeltaX * 0.0005)), 12, dt);
    this.swayY = damp(this.swayY, Math.max(-0.02, Math.min(0.02, lookDeltaY * 0.0005)), 12, dt);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.pistolFlash.visible = this.activeWeapon === 'pistol' && this.flashTimer > 0;
      this.rifleFlash.visible = this.activeWeapon === 'rifle' && this.flashTimer > 0;
      this.pistolFlash.rotation.z += dt * 40;
      this.rifleFlash.rotation.z += dt * 50;
    } else {
      this.pistolFlash.visible = false;
      this.rifleFlash.visible = false;
    }

    const walkBob = Math.min(1, moveSpeed / 6) * 0.012;
    const bobX = Math.cos(elapsed * 8.5) * walkBob;
    const bobY = Math.abs(Math.sin(elapsed * 8.5)) * walkBob;
    const reloadTilt = this.reloadTimer > 0 ? Math.sin(this.reloadTimer * 7) * 0.25 + 0.35 : 0;

    // Position weapon smoothly between Hip & ADS
    if (this.activeWeapon === 'pistol') {
      const hipX = 0.22;
      const hipY = -0.19;
      const hipZ = -0.39;
      this.root.position.set(
        hipX * (1 - this.adsBlend) + bobX * (1 - this.adsBlend * 0.7) + this.swayX,
        hipY * (1 - this.adsBlend) - 0.062 * this.adsBlend - bobY - this.equipDrop - reloadTilt * 0.28,
        hipZ + this.adsBlend * 0.07 + this.kickBack,
      );
      this.root.rotation.set(this.kickBack * 1.4 - reloadTilt * 0.5, this.swayX * 1.4, -reloadTilt * 0.3);
      this.pistolSlide.position.z = this.slideBack;
    } else if (this.activeWeapon === 'rifle') {
      const hipX = 0.24;
      const hipY = -0.21;
      const hipZ = -0.45;
      this.root.position.set(
        hipX * (1 - this.adsBlend) + bobX * (1 - this.adsBlend * 0.7) + this.swayX,
        hipY * (1 - this.adsBlend) - 0.075 * this.adsBlend - bobY - this.equipDrop - reloadTilt * 0.32,
        hipZ + this.adsBlend * 0.1 + this.kickBack,
      );
      this.root.rotation.set(this.kickBack * 1.15 - reloadTilt * 0.4, this.swayX * 1.2, -reloadTilt * 0.25);
    } else {
      // Recurve Bow angled slightly in hip, upright & pulled in ADS / draw
      const pull = this.bowDraw * 0.24;
      this.root.position.set(
        0.24 * (1 - this.adsBlend * 0.4) + bobX + this.swayX,
        -0.11 - bobY - this.equipDrop,
        -0.48 + this.kickBack * 0.6,
      );
      this.root.rotation.set(0, this.swayX * 1.2, -0.28 * (1 - Math.max(this.adsBlend, this.bowDraw)));
      const strPos = this.bowString.geometry.attributes.position as THREE.BufferAttribute;
      strPos.setZ(1, 0.04 + pull);
      strPos.needsUpdate = true;
      this.bowArrow.position.z = pull;
      this.bowArrow.visible = this.ammo.bow.mag > 0 || this.ammo.bow.reserve > 0;
    }
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
      }
    });
    this.gunMat.dispose();
    this.polymerMat.dispose();
    this.woodMat.dispose();
    this.sightGreenMat.dispose();
    this.flashMat.dispose();
    this.root.parent?.remove(this.root);
  }
}
