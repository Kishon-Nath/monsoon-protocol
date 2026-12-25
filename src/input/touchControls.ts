import type { ContextPrompt, WeaponId } from '../core/types.ts';

export interface TouchOutput {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  fireHeld: boolean;
  fireJustPressed: boolean;
  fireJustReleased: boolean;
  adsHeld: boolean;
  crouchTogglePressed: boolean;
  jumpPressed: boolean;
  reloadPressed: boolean;
  healPressed: boolean;
  binocularsTogglePressed: boolean;
  pausePressed: boolean;
  interactHeld: boolean;
  interactJustPressed: boolean;
  weaponSwitch: WeaponId | null;
}

const JOY_RADIUS = 58; // 116px ring diameter

/**
 * Multi-touch controls with strict pointerId isolation:
 * - Left 45%: dynamic virtual joystick (auto-sprint past 85%)
 * - Right 55%: smooth look zone
 * - FIRE button supports drag-while-firing!
 * - Ergonomic thumb arc: ADS, Crouch, Jump, Reload, Binoculars, Heal, Pause
 * - Bottom-center weapon pills: [9mm] [AK] [Bow]
 * - Contextual press-and-hold EXTRACT / TAKEDOWN / RESUPPLY button
 */
export class TouchControls {
  private readonly root: HTMLElement;
  private readonly container: HTMLDivElement;
  private readonly joyRing: HTMLDivElement;
  private readonly joyNub: HTMLDivElement;
  private readonly contextBtn: HTMLButtonElement;
  private readonly contextRing: SVGCircleElement;
  private readonly contextLabel: HTMLSpanElement;
  private readonly weaponBtns = new Map<WeaponId, HTMLButtonElement>();
  private readonly adsBtn: HTMLButtonElement;
  private readonly binoBtn: HTMLButtonElement;
  private readonly crouchBtn: HTMLButtonElement;
  private readonly syringeBadge: HTMLSpanElement;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private firePointerId: number | null = null;
  private fireLastX = 0;
  private fireLastY = 0;
  private interactPointerId: number | null = null;

  private moveX = 0;
  private moveZ = 0;
  private sprint = false;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private fireHeld = false;
  private fireJustPressed = false;
  private fireJustReleased = false;
  private adsHeld = false;
  private crouchTogglePressed = false;
  private jumpPressed = false;
  private reloadPressed = false;
  private healPressed = false;
  private binocularsTogglePressed = false;
  private pausePressed = false;
  private interactHeld = false;
  private interactJustPressed = false;
  private weaponSwitch: WeaponId | null = null;
  private onUnlockAudio: () => void;

  constructor(root: HTMLElement, onUnlockAudio: () => void) {
    this.root = root;
    this.onUnlockAudio = onUnlockAudio;

    this.container = document.createElement('div');
    this.container.className = 'touch-layer hidden';

    // Left move & right look invisible touch surfaces
    const leftZone = document.createElement('div');
    leftZone.className = 'touch-zone-left';
    const rightZone = document.createElement('div');
    rightZone.className = 'touch-zone-right';
    this.container.append(leftZone, rightZone);

    // Dynamic virtual joystick
    this.joyRing = document.createElement('div');
    this.joyRing.className = 'touch-joy-ring hidden';
    this.joyNub = document.createElement('div');
    this.joyNub.className = 'touch-joy-nub';
    this.joyRing.appendChild(this.joyNub);
    this.container.appendChild(this.joyRing);

    // Top-right pause button (40x40px)
    const pauseBtn = this.makeIconBtn(
      'touch-btn touch-pause',
      'Pause',
      `<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
    );
    pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.pausePressed = true;
      pauseBtn.blur();
    });

    // Outer left/upper tactical utilities: Binoculars & Heal
    this.binoBtn = this.makeIconBtn(
      'touch-btn touch-bino',
      'Binoculars',
      `<svg viewBox="0 0 24 24"><circle cx="7" cy="14" r="4"/><circle cx="17" cy="14" r="4"/><path d="M9 10l1.5-4h3L15 10"/><path d="M11 14h2"/></svg>`,
    );
    this.binoBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.binocularsTogglePressed = true;
      this.binoBtn.blur();
    });

    const healBtn = this.makeIconBtn(
      'touch-btn touch-heal',
      'Heal',
      `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke-width="3"/></svg>`,
    );
    this.syringeBadge = document.createElement('span');
    this.syringeBadge.className = 'touch-badge';
    this.syringeBadge.textContent = '3';
    healBtn.appendChild(this.syringeBadge);
    healBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.healPressed = true;
      healBtn.blur();
    });

    // Right thumb arc action buttons
    const fireBtn = this.makeIconBtn(
      'touch-btn touch-fire',
      'Fire',
      `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5"/></svg>`,
    );
    fireBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      if (this.firePointerId !== null) return;
      this.firePointerId = e.pointerId;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.fireHeld = true;
      this.fireJustPressed = true;
      fireBtn.classList.add('active');
      fireBtn.setPointerCapture(e.pointerId);
    });
    fireBtn.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      // Drag-While-Firing camera rotation!
      this.lookDeltaX += (e.clientX - this.fireLastX) * 1.15;
      this.lookDeltaY += (e.clientY - this.fireLastY) * 1.15;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
    });
    const endFire = (e: PointerEvent) => {
      if (e.pointerId !== this.firePointerId) return;
      this.firePointerId = null;
      this.fireHeld = false;
      this.fireJustReleased = true;
      fireBtn.classList.remove('active');
    };
    fireBtn.addEventListener('pointerup', endFire);
    fireBtn.addEventListener('pointercancel', endFire);

    this.adsBtn = this.makeIconBtn(
      'touch-btn touch-ads',
      'Aim Down Sights',
      `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="none"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/></svg>`,
    );
    this.adsBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.adsHeld = !this.adsHeld;
      this.adsBtn.classList.toggle('active', this.adsHeld);
      this.adsBtn.blur();
    });

    const jumpBtn = this.makeIconBtn(
      'touch-btn touch-jump',
      'Jump',
      `<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>`,
    );
    jumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.jumpPressed = true;
      jumpBtn.blur();
    });

    this.crouchBtn = this.makeIconBtn(
      'touch-btn touch-crouch',
      'Crouch',
      `<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>`,
    );
    this.crouchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.crouchTogglePressed = true;
      this.crouchBtn.blur();
    });

    const reloadBtn = this.makeIconBtn(
      'touch-btn touch-reload',
      'Reload',
      `<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6L20 9"/><path d="M20 4v5h-5"/></svg>`,
    );
    reloadBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.reloadPressed = true;
      reloadBtn.blur();
    });

    // Dynamic contextual action button (EXTRACT / TAKEDOWN / RESUPPLY)
    this.contextBtn = document.createElement('button');
    this.contextBtn.type = 'button';
    this.contextBtn.className = 'touch-context-btn hidden';
    this.contextBtn.innerHTML = `
      <svg class="ctx-ring-svg" viewBox="0 0 64 64">
        <circle class="ctx-ring-bg" cx="32" cy="32" r="28"/>
        <circle class="ctx-ring-fg" cx="32" cy="32" r="28"/>
      </svg>
      <span class="ctx-label">EXTRACT</span>
    `;
    this.contextRing = this.contextBtn.querySelector('.ctx-ring-fg') as SVGCircleElement;
    this.contextLabel = this.contextBtn.querySelector('.ctx-label') as HTMLSpanElement;
    this.contextBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUnlockAudio();
      this.interactPointerId = e.pointerId;
      this.interactHeld = true;
      this.interactJustPressed = true;
      this.contextBtn.classList.add('active');
      this.contextBtn.setPointerCapture(e.pointerId);
    });
    const endInteract = (e: PointerEvent) => {
      if (e.pointerId !== this.interactPointerId) return;
      this.interactPointerId = null;
      this.interactHeld = false;
      this.contextBtn.classList.remove('active');
    };
    this.contextBtn.addEventListener('pointerup', endInteract);
    this.contextBtn.addEventListener('pointercancel', endInteract);

    // Bottom-center compact weapon pills
    const pills = document.createElement('div');
    pills.className = 'touch-weapon-pills';
    const items: Array<{ id: WeaponId; label: string }> = [
      { id: 'pistol', label: '9mm' },
      { id: 'rifle', label: 'AK' },
      { id: 'bow', label: 'Bow' },
    ];
    for (const item of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'touch-pill';
      b.textContent = item.label;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onUnlockAudio();
        this.weaponSwitch = item.id;
        b.blur();
      });
      this.weaponBtns.set(item.id, b);
      pills.appendChild(b);
    }

    // Left virtual joystick zone handlers
    leftZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onUnlockAudio();
      if (this.joyPointerId !== null) return;
      this.joyPointerId = e.pointerId;
      const rect = this.container.getBoundingClientRect();
      this.joyOriginX = e.clientX - rect.left;
      this.joyOriginY = e.clientY - rect.top;
      this.joyRing.style.left = `${this.joyOriginX}px`;
      this.joyRing.style.top = `${this.joyOriginY}px`;
      this.joyNub.style.transform = 'translate(-50%, -50%)';
      this.joyRing.classList.remove('hidden', 'sprint');
      leftZone.setPointerCapture(e.pointerId);
    });
    leftZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      const rect = this.container.getBoundingClientRect();
      const dx = e.clientX - rect.left - this.joyOriginX;
      const dy = e.clientY - rect.top - this.joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(JOY_RADIUS, dist);
      const ang = Math.atan2(dy, dx);
      const nx = Math.cos(ang) * clamped;
      const ny = Math.sin(ang) * clamped;
      this.joyNub.style.transform = `translate(calc(-50% + ${nx}px), calc(-50% + ${ny}px))`;
      this.moveX = nx / JOY_RADIUS;
      this.moveZ = -ny / JOY_RADIUS;
      // Forward > 85% auto-engages sprint
      this.sprint = this.moveZ > 0.85;
      this.joyRing.classList.toggle('sprint', this.sprint);
    });
    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.moveX = 0;
      this.moveZ = 0;
      this.sprint = false;
      this.joyRing.classList.add('hidden');
      this.joyRing.classList.remove('sprint');
    };
    leftZone.addEventListener('pointerup', endJoy);
    leftZone.addEventListener('pointercancel', endJoy);

    // Right smooth look zone handlers
    rightZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onUnlockAudio();
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      rightZone.setPointerCapture(e.pointerId);
    });
    rightZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      this.lookDeltaX += e.clientX - this.lookLastX;
      this.lookDeltaY += e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
    });
    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    rightZone.addEventListener('pointerup', endLook);
    rightZone.addEventListener('pointercancel', endLook);

    this.container.append(
      pauseBtn,
      this.binoBtn,
      healBtn,
      fireBtn,
      this.adsBtn,
      jumpBtn,
      this.crouchBtn,
      reloadBtn,
      this.contextBtn,
      pills,
    );
    this.root.appendChild(this.container);
  }

  private makeIconBtn(cls: string, label: string, svgInner: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = svgInner;
    return btn;
  }

  public setVisible(visible: boolean): void {
    this.container.classList.toggle('hidden', !visible);
    if (!visible) this.resetState();
  }

  public resetState(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.interactPointerId = null;
    this.moveX = 0;
    this.moveZ = 0;
    this.sprint = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.fireHeld = false;
    this.fireJustPressed = false;
    this.fireJustReleased = false;
    this.adsHeld = false;
    this.interactHeld = false;
    this.joyRing.classList.add('hidden');
    this.adsBtn.classList.remove('active');
  }

  public syncHUD(
    activeWeapon: WeaponId,
    syringes: number,
    crouching: boolean,
    binoculars: boolean,
    prompt: ContextPrompt,
  ): void {
    for (const [id, btn] of this.weaponBtns) {
      btn.classList.toggle('active', id === activeWeapon);
    }
    this.syringeBadge.textContent = String(syringes);
    this.crouchBtn.classList.toggle('active', crouching);
    this.binoBtn.classList.toggle('active', binoculars);

    if (prompt.kind === 'none') {
      this.contextBtn.classList.add('hidden');
    } else {
      this.contextBtn.classList.remove('hidden');
      this.contextLabel.textContent =
        prompt.kind === 'extract'
          ? 'HOLD EXTRACT'
          : prompt.kind === 'takedown'
            ? 'TAKEDOWN'
            : 'RESUPPLY';
      const circ = 2 * Math.PI * 28;
      this.contextRing.style.strokeDasharray = `${circ}`;
      this.contextRing.style.strokeDashoffset = `${circ * (1 - prompt.progress)}`;
    }
  }

  public consume(): TouchOutput {
    const out: TouchOutput = {
      moveX: this.moveX,
      moveZ: this.moveZ,
      sprint: this.sprint,
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
      fireHeld: this.fireHeld,
      fireJustPressed: this.fireJustPressed,
      fireJustReleased: this.fireJustReleased,
      adsHeld: this.adsHeld,
      crouchTogglePressed: this.crouchTogglePressed,
      jumpPressed: this.jumpPressed,
      reloadPressed: this.reloadPressed,
      healPressed: this.healPressed,
      binocularsTogglePressed: this.binocularsTogglePressed,
      pausePressed: this.pausePressed,
      interactHeld: this.interactHeld,
      interactJustPressed: this.interactJustPressed,
      weaponSwitch: this.weaponSwitch,
    };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.fireJustPressed = false;
    this.fireJustReleased = false;
    this.crouchTogglePressed = false;
    this.jumpPressed = false;
    this.reloadPressed = false;
    this.healPressed = false;
    this.binocularsTogglePressed = false;
    this.pausePressed = false;
    this.interactJustPressed = false;
    this.weaponSwitch = null;
    return out;
  }

  public dispose(): void {
    this.container.remove();
  }
}
