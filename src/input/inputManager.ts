import { resolveUseTouch } from '../core/settings.ts';
import type { ContextPrompt, ControlMode, InputState, WeaponId } from '../core/types.ts';
import { TouchControls } from './touchControls.ts';

export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  public readonly touch: TouchControls;
  private controlMode: ControlMode = 'auto';
  private useTouch = false;
  private active = false;
  private onUnlockAudio: () => void;

  private keys = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private mouseFireHeld = false;
  private mouseFireJustPressed = false;
  private mouseFireJustReleased = false;
  private mouseAdsHeld = false;
  private wheelDelta = 0;

  private crouchTogglePressed = false;
  private jumpPressed = false;
  private reloadPressed = false;
  private healPressed = false;
  private interactJustPressed = false;
  private binocularsTogglePressed = false;
  private pausePressed = false;
  private weaponSwitch: WeaponId | null = null;
  private dragFallbackActive = false;
  private dragLastX = 0;
  private dragLastY = 0;

  constructor(
    canvas: HTMLCanvasElement,
    touchRoot: HTMLElement,
    controlMode: ControlMode,
    onUnlockAudio: () => void,
  ) {
    this.canvas = canvas;
    this.onUnlockAudio = onUnlockAudio;
    this.touch = new TouchControls(touchRoot, onUnlockAudio);
    this.setControlMode(controlMode);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
  }

  public setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    this.useTouch = resolveUseTouch(mode);
    this.touch.setVisible(this.active && this.useTouch);
  }

  public isUsingTouch(): boolean {
    return this.useTouch;
  }

  public setGameplayActive(active: boolean): void {
    this.active = active;
    this.useTouch = resolveUseTouch(this.controlMode);
    this.touch.setVisible(active && this.useTouch);
    if (!active) {
      this.keys.clear();
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.dragFallbackActive = false;
      this.touch.resetState();
      if (document.pointerLockElement === this.canvas) {
        try {
          document.exitPointerLock();
        } catch {
          // Ignore exitPointerLock restriction
        }
      }
    }
  }

  public requestPointerLock(): void {
    if (this.useTouch) return;
    try {
      const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Pointer lock may be blocked in embedded previews; drag fallback stays active
        });
      }
    } catch {
      // Ignore pointer lock restriction
    }
  }

  public syncTouchHUD(
    activeWeapon: WeaponId,
    syringes: number,
    crouching: boolean,
    binoculars: boolean,
    prompt: ContextPrompt,
  ): void {
    if (this.useTouch) {
      this.touch.syncHUD(activeWeapon, syringes, crouching, binoculars, prompt);
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.onUnlockAudio();
    if (e.code === 'Escape') {
      this.pausePressed = true;
      return;
    }
    if (!this.active) return;

    const repeat = e.repeat;
    this.keys.add(e.code);

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!repeat) {
      if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
        this.crouchTogglePressed = true;
      }
      if (e.code === 'Space') this.jumpPressed = true;
      if (e.code === 'KeyR') this.reloadPressed = true;
      if (e.code === 'KeyH') this.healPressed = true;
      if (e.code === 'KeyF') this.interactJustPressed = true;
      if (e.code === 'KeyB') this.binocularsTogglePressed = true;
      if (e.code === 'Digit1') this.weaponSwitch = 'pistol';
      if (e.code === 'Digit2') this.weaponSwitch = 'rifle';
      if (e.code === 'Digit3') this.weaponSwitch = 'bow';
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.active || this.useTouch) return;
    if (document.pointerLockElement === this.canvas) {
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    } else if (this.dragFallbackActive) {
      this.mouseDX += (e.clientX - this.dragLastX) * 1.1;
      this.mouseDY += (e.clientY - this.dragLastY) * 1.1;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    this.onUnlockAudio();
    if (!this.active || this.useTouch) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, select, .modal-card')) return;

    if (e.button === 0) {
      if (document.pointerLockElement !== this.canvas) {
        this.requestPointerLock();
        this.dragFallbackActive = true;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
      }
      this.mouseFireHeld = true;
      this.mouseFireJustPressed = true;
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseFireHeld = false;
      this.mouseFireJustReleased = true;
      this.dragFallbackActive = false;
    } else if (e.button === 2) {
      this.mouseAdsHeld = false;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.active || this.useTouch) return;
    this.wheelDelta += Math.sign(e.deltaY);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.active) e.preventDefault();
  };

  public poll(): InputState {
    const t = this.touch.consume();

    let moveX = 0;
    let moveZ = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;

    if (Math.abs(t.moveX) > 0.02 || Math.abs(t.moveZ) > 0.02) {
      moveX = t.moveX;
      moveZ = t.moveZ;
    }

    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    const state: InputState = {
      moveX,
      moveZ,
      lookDeltaX: this.mouseDX + t.lookDeltaX,
      lookDeltaY: this.mouseDY + t.lookDeltaY,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || t.sprint,
      crouch: false,
      crouchTogglePressed: this.crouchTogglePressed || t.crouchTogglePressed,
      jumpPressed: this.jumpPressed || t.jumpPressed,
      fireHeld: this.mouseFireHeld || t.fireHeld,
      fireJustPressed: this.mouseFireJustPressed || t.fireJustPressed,
      fireJustReleased: this.mouseFireJustReleased || t.fireJustReleased,
      adsHeld: this.mouseAdsHeld || t.adsHeld,
      reloadPressed: this.reloadPressed || t.reloadPressed,
      healPressed: this.healPressed || t.healPressed,
      interactHeld: this.keys.has('KeyF') || t.interactHeld,
      interactJustPressed: this.interactJustPressed || t.interactJustPressed,
      binocularsTogglePressed: this.binocularsTogglePressed || t.binocularsTogglePressed,
      pausePressed: this.pausePressed || t.pausePressed,
      weaponSwitch: this.weaponSwitch ?? t.weaponSwitch,
      weaponScrollDelta: this.wheelDelta,
      usingTouch: this.useTouch,
    };

    // Reset one-shot latches
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mouseFireJustPressed = false;
    this.mouseFireJustReleased = false;
    this.wheelDelta = 0;
    this.crouchTogglePressed = false;
    this.jumpPressed = false;
    this.reloadPressed = false;
    this.healPressed = false;
    this.interactJustPressed = false;
    this.binocularsTogglePressed = false;
    this.pausePressed = false;
    this.weaponSwitch = null;

    return state;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    this.touch.dispose();
  }
}
