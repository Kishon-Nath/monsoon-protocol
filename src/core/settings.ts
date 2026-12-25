import { QUALITY_ORDER, STORAGE_BEST_TIME_KEY, STORAGE_SETTINGS_KEY } from './constants.ts';
import type { ControlMode, QualityPreset, SettingsData } from './types.ts';

export function detectIsTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  return coarse || maxTouch || 'ontouchstart' in window;
}

export function detectDefaultQuality(): QualityPreset {
  if (typeof window === 'undefined') return 'medium';
  const touch = detectIsTouchDevice();
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 620;
  if (touch || smallScreen) return 'low';
  return 'medium';
}

export function getDefaultSettings(): SettingsData {
  return {
    quality: detectDefaultQuality(),
    controlMode: 'auto',
    sensitivity: 1.0,
    volume: 0.75,
    invertY: false,
  };
}

export function loadSettings(): SettingsData {
  const defaults = getDefaultSettings();
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SettingsData>;
    const quality: QualityPreset =
      parsed.quality && QUALITY_ORDER.includes(parsed.quality)
        ? parsed.quality
        : defaults.quality;
    const controlMode: ControlMode =
      parsed.controlMode === 'auto' ||
      parsed.controlMode === 'desktop' ||
      parsed.controlMode === 'touch'
        ? parsed.controlMode
        : 'auto';
    const sensitivity =
      typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity)
        ? Math.min(2.5, Math.max(0.35, parsed.sensitivity))
        : defaults.sensitivity;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1.0, Math.max(0.0, parsed.volume))
        : defaults.volume;
    return {
      quality,
      controlMode,
      sensitivity,
      volume,
      invertY: Boolean(parsed.invertY),
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: SettingsData): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

export function loadBestTime(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_BEST_TIME_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function saveBestTime(seconds: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_BEST_TIME_KEY, seconds.toFixed(2));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveUseTouch(controlMode: ControlMode): boolean {
  if (controlMode === 'touch') return true;
  if (controlMode === 'desktop') return false;
  return detectIsTouchDevice();
}
