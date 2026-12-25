import { QUALITY_ORDER, QUALITY_PRESETS, WEAPON_SPECS } from '../core/constants.ts';
import { radToDeg } from '../core/math.ts';
import type {
  ControlMode,
  GameMode,
  MissionResult,
  QualityPreset,
  SettingsData,
  TagMarkerScreen,
  WeaponId,
} from '../core/types.ts';
import type { KillFeedItem } from '../gameplay/missionManager.ts';
import type { ContextPrompt, WeatherState } from '../core/types.ts';
import type { WeaponAmmoState } from '../gameplay/weapons.ts';

export interface HUDCallbacks {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onQualityChange: (q: QualityPreset) => void;
  onControlModeChange: (m: ControlMode) => void;
  onSensitivityChange: (v: number) => void;
  onVolumeChange: (v: number) => void;
}

export class HUDController {
  private readonly hudRoot: HTMLElement;
  private readonly modalRoot: HTMLElement;
  private readonly cb: HUDCallbacks;

  private readonly hudLayer: HTMLDivElement;
  private readonly vDamage: HTMLDivElement;
  private readonly vHeal: HTMLDivElement;
  private readonly vStealth: HTMLDivElement;
  private readonly binoOverlay: HTMLDivElement;
  private readonly binoRange: HTMLSpanElement;
  private readonly compassHeading: HTMLDivElement;
  private readonly phasePill: HTMLDivElement;
  private readonly corePill: HTMLDivElement;
  private readonly extractPill: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly hitMarker: HTMLDivElement;
  private readonly stealthArc: HTMLDivElement;
  private readonly contextBox: HTMLDivElement;
  private readonly contextText: HTMLSpanElement;
  private readonly contextFill: HTMLDivElement;
  private readonly hpVal: HTMLSpanElement;
  private readonly hpFill: HTMLDivElement;
  private readonly syringeRow: HTMLDivElement;
  private readonly wpnName: HTMLDivElement;
  private readonly wpnAmmo: HTMLDivElement;
  private readonly wpnSlots: HTMLDivElement;
  private readonly killFeed: HTMLDivElement;
  private readonly tagMarkers: HTMLDivElement;
  private readonly fpsChip: HTMLDivElement;

  private readonly portraitBanner: HTMLDivElement;
  private portraitDismissed = false;
  private lastMode: GameMode | null = null;
  private settings: SettingsData;

  constructor(
    hudRoot: HTMLElement,
    modalRoot: HTMLElement,
    initialSettings: SettingsData,
    cb: HUDCallbacks,
  ) {
    this.hudRoot = hudRoot;
    this.modalRoot = modalRoot;
    this.settings = initialSettings;
    this.cb = cb;

    this.hudLayer = document.createElement('div');
    this.hudLayer.className = 'hud-layer hidden';
    this.hudLayer.innerHTML = `
      <div class="hud-vignette vignette-damage"></div>
      <div class="hud-vignette vignette-heal"></div>
      <div class="hud-vignette vignette-stealth"></div>
      <div class="bino-overlay hidden">
        <div class="bino-reticle"><span class="bino-range">-- m</span></div>
      </div>
      <div class="tag-markers"></div>
      <div class="hud-top">
        <div class="compass-bar">
          <div class="compass-heading">N 000°</div>
          <div class="compass-tick-center"></div>
        </div>
        <div class="hud-top-pills">
          <div class="hud-pill phase">GOLDEN HOUR</div>
          <div class="hud-pill cores">CORES 0/3</div>
          <div class="hud-pill extract hidden">EVAC 60.0s</div>
        </div>
      </div>
      <div class="hud-banner hidden"></div>
      <div class="hud-fps">-- FPS</div>
      <div class="hud-killfeed"></div>
      <div class="crosshair">
        <div class="xh-line xh-t"></div>
        <div class="xh-line xh-b"></div>
        <div class="xh-line xh-l"></div>
        <div class="xh-line xh-r"></div>
        <div class="xh-dot"></div>
      </div>
      <div class="hit-marker"></div>
      <div class="stealth-arc hidden"></div>
      <div class="hud-context hidden">
        <span class="ctx-txt"></span>
        <div class="hud-context-bar"><div class="hud-context-fill"></div></div>
      </div>
      <div class="hud-bottom-left">
        <div class="hp-row"><span>ARMOR/HP</span><span class="hp-val">100</span></div>
        <div class="hp-bar"><div class="hp-fill"></div></div>
        <div class="syringe-row">[H] SYRINGES: 3</div>
      </div>
      <div class="hud-bottom-right">
        <div class="wpn-name">SHADOW 9MM</div>
        <div class="wpn-ammo">12 <span>/ 48</span></div>
        <div class="wpn-slots"></div>
      </div>
    `;

    this.vDamage = this.hudLayer.querySelector('.vignette-damage') as HTMLDivElement;
    this.vHeal = this.hudLayer.querySelector('.vignette-heal') as HTMLDivElement;
    this.vStealth = this.hudLayer.querySelector('.vignette-stealth') as HTMLDivElement;
    this.binoOverlay = this.hudLayer.querySelector('.bino-overlay') as HTMLDivElement;
    this.binoRange = this.hudLayer.querySelector('.bino-range') as HTMLSpanElement;
    this.compassHeading = this.hudLayer.querySelector('.compass-heading') as HTMLDivElement;
    this.phasePill = this.hudLayer.querySelector('.hud-pill.phase') as HTMLDivElement;
    this.corePill = this.hudLayer.querySelector('.hud-pill.cores') as HTMLDivElement;
    this.extractPill = this.hudLayer.querySelector('.hud-pill.extract') as HTMLDivElement;
    this.banner = this.hudLayer.querySelector('.hud-banner') as HTMLDivElement;
    this.hitMarker = this.hudLayer.querySelector('.hit-marker') as HTMLDivElement;
    this.stealthArc = this.hudLayer.querySelector('.stealth-arc') as HTMLDivElement;
    this.contextBox = this.hudLayer.querySelector('.hud-context') as HTMLDivElement;
    this.contextText = this.hudLayer.querySelector('.ctx-txt') as HTMLSpanElement;
    this.contextFill = this.hudLayer.querySelector('.hud-context-fill') as HTMLDivElement;
    this.hpVal = this.hudLayer.querySelector('.hp-val') as HTMLSpanElement;
    this.hpFill = this.hudLayer.querySelector('.hp-fill') as HTMLDivElement;
    this.syringeRow = this.hudLayer.querySelector('.syringe-row') as HTMLDivElement;
    this.wpnName = this.hudLayer.querySelector('.wpn-name') as HTMLDivElement;
    this.wpnAmmo = this.hudLayer.querySelector('.wpn-ammo') as HTMLDivElement;
    this.wpnSlots = this.hudLayer.querySelector('.wpn-slots') as HTMLDivElement;
    this.killFeed = this.hudLayer.querySelector('.hud-killfeed') as HTMLDivElement;
    this.tagMarkers = this.hudLayer.querySelector('.tag-markers') as HTMLDivElement;
    this.fpsChip = this.hudLayer.querySelector('.hud-fps') as HTMLDivElement;

    this.hudRoot.appendChild(this.hudLayer);

    // Dismissible portrait orientation banner for touch devices
    this.portraitBanner = document.createElement('div');
    this.portraitBanner.className = 'portrait-banner hidden';
    this.portraitBanner.innerHTML = `
      <span class="portrait-banner-text">Rotate to Landscape for Best Controls</span>
      <button type="button" id="btn-play-portrait">Play in Portrait</button>
    `;
    this.portraitBanner.querySelector('#btn-play-portrait')?.addEventListener('click', (e) => {
      this.portraitDismissed = true;
      this.portraitBanner.classList.add('hidden');
      (e.currentTarget as HTMLButtonElement).blur();
    });
    this.modalRoot.appendChild(this.portraitBanner);
  }

  public updateSettings(settings: SettingsData): void {
    this.settings = settings;
    this.syncSettingsButtons();
  }

  public updatePortraitBanner(isTouch: boolean): void {
    const isPortrait = window.innerHeight > window.innerWidth;
    const show = isTouch && isPortrait && !this.portraitDismissed;
    this.portraitBanner.classList.toggle('hidden', !show);
  }

  public renderMode(mode: GameMode, result: MissionResult | null, isTouch: boolean): void {
    this.hudLayer.classList.toggle('hidden', mode !== 'playing');
    document.body.classList.toggle('touch-mode', isTouch);
    this.updatePortraitBanner(isTouch);

    if (mode === this.lastMode && mode !== 'victory' && mode !== 'defeat') return;
    this.lastMode = mode;

    // Clear previous modal backdrop while preserving portraitBanner
    this.modalRoot.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());

    if (mode === 'menu') {
      this.showStartModal();
    } else if (mode === 'paused') {
      this.showPauseModal();
    } else if ((mode === 'victory' || mode === 'defeat') && result) {
      this.showResultModal(result);
    }
  }

  private buildSettingsControlsHTML(): string {
    const qBtns = QUALITY_ORDER.map(
      (q) =>
        `<button type="button" class="preset-btn ${this.settings.quality === q ? 'active' : ''}" data-quality="${q}">${QUALITY_PRESETS[q].label}</button>`,
    ).join('');
    const modes: Array<{ id: ControlMode; label: string }> = [
      { id: 'auto', label: 'AUTO' },
      { id: 'desktop', label: 'DESKTOP' },
      { id: 'touch', label: 'TOUCH' },
    ];
    const mBtns = modes
      .map(
        (m) =>
          `<button type="button" class="seg-btn ${this.settings.controlMode === m.id ? 'active' : ''}" data-cmode="${m.id}">${m.label}</button>`,
      )
      .join('');

    return `
      <div class="section-label">GRAPHICS QUALITY (ALL TIERS UNLOCKED)</div>
      <div class="preset-grid">${qBtns}</div>
      <div class="section-label">CONTROLS</div>
      <div class="seg-row">${mBtns}</div>
      <div class="slider-row">
        <span>SENSITIVITY</span>
        <input type="range" min="0.35" max="2.5" step="0.05" value="${this.settings.sensitivity.toFixed(2)}" data-slider="sens" />
        <span data-label="sens">${this.settings.sensitivity.toFixed(2)}x</span>
      </div>
      <div class="slider-row">
        <span>VOLUME</span>
        <input type="range" min="0" max="1" step="0.05" value="${this.settings.volume.toFixed(2)}" data-slider="vol" />
        <span data-label="vol">${Math.round(this.settings.volume * 100)}%</span>
      </div>
    `;
  }

  private wireSettingsEvents(root: HTMLElement): void {
    root.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as QualityPreset;
        this.cb.onQualityChange(q);
        btn.blur();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-cmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.cmode as ControlMode;
        this.cb.onControlModeChange(m);
        btn.blur();
      });
    });
    const sens = root.querySelector<HTMLInputElement>('[data-slider="sens"]');
    sens?.addEventListener('input', () => {
      const v = Number(sens.value);
      const lbl = root.querySelector('[data-label="sens"]');
      if (lbl) lbl.textContent = `${v.toFixed(2)}x`;
      this.cb.onSensitivityChange(v);
    });
    const vol = root.querySelector<HTMLInputElement>('[data-slider="vol"]');
    vol?.addEventListener('input', () => {
      const v = Number(vol.value);
      const lbl = root.querySelector('[data-label="vol"]');
      if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      this.cb.onVolumeChange(v);
    });
  }

  private syncSettingsButtons(): void {
    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === this.settings.quality);
    });
    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-cmode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cmode === this.settings.controlMode);
    });
  }

  private showStartModal(): void {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = `
      <div class="modal-card">
        <div class="brand-eyebrow">KORA ATOLL // EXTRACTION FPS</div>
        <h1 class="brand-title">MONSOON PROTOCOL</h1>
        <p class="brand-sub">Extract 3 Storm-Encrypted Data Cores in any order as paradise shifts into sunset recon and full monsoon cyclone. Reach the pier flare before lockdown.</p>
        ${this.buildSettingsControlsHTML()}
        <button type="button" class="btn-primary" id="btn-deploy">DEPLOY TO KORA ATOLL</button>
        <div class="controls-mini">
          <span>WASD / ARROWS — Move</span>
          <span>SHIFT — Sprint | C — Crouch</span>
          <span>LMB — Fire | RMB — ADS</span>
          <span>1 / 2 / 3 — 9mm / AK / Bow</span>
          <span>B — Binoculars & Tagging</span>
          <span>F — Hold Extract / Takedown</span>
          <span>R — Reload | H — Syringe</span>
          <span>ESC — Pause & Settings</span>
        </div>
      </div>
    `;
    this.wireSettingsEvents(bd);
    bd.querySelector('#btn-deploy')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.cb.onStart();
    });
    this.modalRoot.appendChild(bd);
  }

  private showPauseModal(): void {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = `
      <div class="modal-card">
        <div class="brand-eyebrow">MISSION SUSPENDED</div>
        <h2 class="brand-title">PAUSED</h2>
        ${this.buildSettingsControlsHTML()}
        <button type="button" class="btn-primary" id="btn-resume">RESUME OPERATION</button>
        <button type="button" class="btn-secondary" id="btn-restart">RESTART MISSION</button>
      </div>
    `;
    this.wireSettingsEvents(bd);
    bd.querySelector('#btn-resume')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.cb.onResume();
    });
    bd.querySelector('#btn-restart')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.cb.onRestart();
    });
    this.modalRoot.appendChild(bd);
  }

  private showResultModal(res: MissionResult): void {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    const title = res.victory ? 'OPERATION COMPLETE' : 'OPERATION FAILED';
    const bestLabel = res.bestTime !== null ? `${res.bestTime.toFixed(1)}s` : '--';
    bd.innerHTML = `
      <div class="modal-card">
        <div class="rank-badge">${res.rank}</div>
        <div class="brand-eyebrow">${res.reason}</div>
        <h2 class="brand-title">${title}</h2>
        <p class="brand-sub">Playstyle: <strong>${res.playstyle}</strong>${res.isNewBest ? ' — NEW BEST TIME' : ''}</p>
        <div class="result-grid">
          <div class="stat-tile"><div class="k">CLEAR TIME</div><div class="v">${res.clearTime.toFixed(1)}s</div></div>
          <div class="stat-tile"><div class="k">BEST TIME</div><div class="v">${bestLabel}</div></div>
          <div class="stat-tile"><div class="k">ACCURACY</div><div class="v">${res.accuracyPct}%</div></div>
          <div class="stat-tile"><div class="k">HEADSHOTS</div><div class="v">${res.headshots}</div></div>
          <div class="stat-tile"><div class="k">STEALTH TAKEDOWNS</div><div class="v">${res.stealthTakedowns}</div></div>
          <div class="stat-tile"><div class="k">DRONES DESTROYED</div><div class="v">${res.dronesDestroyed}</div></div>
        </div>
        <button type="button" class="btn-primary" id="btn-play-again">${res.victory ? 'PLAY AGAIN' : 'RETRY OPERATION'}</button>
      </div>
    `;
    bd.querySelector('#btn-play-again')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.cb.onRestart();
    });
    this.modalRoot.appendChild(bd);
  }

  public updateGameplayHUD(params: {
    yaw: number;
    weather: WeatherState;
    extractedCores: number;
    extractActive: boolean;
    extractTimer: number;
    bannerText: string;
    bannerTimer: number;
    hp: number;
    syringes: number;
    crouching: boolean;
    inTallGrass: boolean;
    binoculars: boolean;
    rangefinderDist: number | null;
    maxAwareness: number;
    hitMarkerTimer: number;
    hitMarkerHeadshot: boolean;
    damageFlash: number;
    healFlash: number;
    activeWeapon: WeaponId;
    ammo: Record<WeaponId, WeaponAmmoState>;
    reloading: boolean;
    contextPrompt: ContextPrompt;
    killFeed: ReadonlyArray<KillFeedItem>;
    markers: ReadonlyArray<TagMarkerScreen>;
    fps: number;
    drawCalls: number;
  }): void {
    // Heading compass (0 = North = -Z)
    let deg = Math.round((-radToDeg(params.yaw)) % 360);
    if (deg < 0) deg += 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const cardinal = dirs[Math.round(deg / 45) % 8];
    this.compassHeading.textContent = `${cardinal} ${String(deg).padStart(3, '0')}°`;

    this.phasePill.textContent = params.weather.label;
    this.corePill.textContent = `CORES ${params.extractedCores}/3`;
    if (params.extractActive) {
      this.extractPill.classList.remove('hidden');
      this.extractPill.textContent = `EVAC ${params.extractTimer.toFixed(1)}s`;
    } else {
      this.extractPill.classList.add('hidden');
    }

    if (params.bannerTimer > 0 && params.bannerText) {
      this.banner.classList.remove('hidden');
      this.banner.textContent = params.bannerText;
    } else {
      this.banner.classList.add('hidden');
    }

    // Vignettes
    this.vDamage.style.opacity = String(params.damageFlash.toFixed(2));
    this.vHeal.style.opacity = String(params.healFlash.toFixed(2));
    this.vStealth.style.opacity = params.crouching && params.inTallGrass ? '0.92' : '0';

    // Binoculars overlay
    this.binoOverlay.classList.toggle('hidden', !params.binoculars);
    if (params.binoculars) {
      this.binoRange.textContent = params.rangefinderDist !== null ? `${params.rangefinderDist}m` : '-- m';
    }

    // Hit marker
    this.hitMarker.style.opacity = params.hitMarkerTimer > 0 ? '1' : '0';
    this.hitMarker.classList.toggle('headshot', params.hitMarkerHeadshot);

    // Stealth awareness pill
    if (params.maxAwareness >= 30) {
      this.stealthArc.classList.remove('hidden');
      const alert = params.maxAwareness >= 95;
      this.stealthArc.textContent = alert ? 'DETECTED' : `ALERT ${Math.round(params.maxAwareness)}%`;
      this.stealthArc.style.color = alert ? '#ff4757' : '#f5b942';
    } else if (params.crouching && params.inTallGrass) {
      this.stealthArc.classList.remove('hidden');
      this.stealthArc.textContent = 'CONCEALED';
      this.stealthArc.style.color = '#10f58a';
    } else {
      this.stealthArc.classList.add('hidden');
    }

    // Desktop context bar
    if (params.contextPrompt.kind !== 'none') {
      this.contextBox.classList.remove('hidden');
      this.contextText.textContent = params.contextPrompt.label;
      this.contextFill.style.width = `${Math.round(params.contextPrompt.progress * 100)}%`;
    } else {
      this.contextBox.classList.add('hidden');
    }

    // Health & Syringes
    const hpInt = Math.ceil(params.hp);
    this.hpVal.textContent = String(hpInt);
    this.hpFill.style.width = `${Math.max(0, Math.min(100, params.hp))}%`;
    this.hpFill.classList.toggle('low', params.hp <= 30);
    this.syringeRow.textContent = `[H] SYRINGES: ${params.syringes}`;

    // Weapon readout
    const spec = WEAPON_SPECS[params.activeWeapon];
    const st = params.ammo[params.activeWeapon];
    this.wpnName.textContent = params.reloading ? `RELOADING ${spec.name}...` : spec.name;
    this.wpnAmmo.innerHTML = `${st.mag} <span>/ ${st.reserve}</span>`;
    this.wpnSlots.innerHTML = (['pistol', 'rifle', 'bow'] as WeaponId[])
      .map(
        (id) =>
          `<div class="wpn-slot ${id === params.activeWeapon ? 'active' : ''}">${WEAPON_SPECS[id].slot} ${WEAPON_SPECS[id].shortName}</div>`,
      )
      .join('');

    // Killfeed
    this.killFeed.innerHTML = params.killFeed
      .map((f) => `<div class="feed-item ${f.accent}">${f.text}</div>`)
      .join('');

    // Screen-space objective & binocular-tagged markers
    this.tagMarkers.innerHTML = params.markers
      .filter((m) => m.inView)
      .map(
        (m) => `
          <div class="tag-marker ${m.kind}" style="left:${m.x.toFixed(1)}px;top:${m.y.toFixed(1)}px">
            <div class="tag-diamond"></div>
            <span>${m.kind === 'core' ? 'CORE' : m.kind === 'extract' ? 'EVAC' : ''} ${m.distance}m</span>
          </div>`,
      )
      .join('');

    this.fpsChip.textContent = `${params.fps} FPS · ${params.drawCalls} DC`;
  }

  public dispose(): void {
    this.hudLayer.remove();
    this.portraitBanner.remove();
  }
}
