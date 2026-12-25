import type { SurfaceType } from '../core/types.ts';

/**
 * Procedural Web Audio API soundscape synthesizing all 13 dynamic & weather-reactive sounds.
 * Zero external audio assets; unlocks cleanly on first user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private surfGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private extractHumOsc: OscillatorNode | null = null;
  private extractHumGain: GainNode | null = null;

  private volume = 0.75;
  private unlocked = false;
  private birdCooldown = 3.5;

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Shared white-noise buffer (2 seconds)
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 2, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      this.initAmbientBeds();
      this.unlocked = true;
    } catch {
      // Ignore audio errors in restricted headless environments
    }
  }

  private initAmbientBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // 1. Rolling ocean surf LFO bed
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuffer;
    surfSrc.loop = true;
    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 340;
    const surfLfo = this.ctx.createOscillator();
    surfLfo.frequency.value = 0.14;
    const surfLfoGain = this.ctx.createGain();
    surfLfoGain.gain.value = 180;
    surfLfo.connect(surfLfoGain).connect(surfFilter.frequency);
    surfLfo.start();

    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0.08;
    surfSrc.connect(surfFilter).connect(this.surfGain).connect(this.masterGain);
    surfSrc.start();

    // 3. Continuous monsoon rain noise bed
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1850;
    rainFilter.Q.value = 0.65;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.masterGain);
    rainSrc.start();

    // 10. Core extraction rising electronic hum
    this.extractHumOsc = this.ctx.createOscillator();
    this.extractHumOsc.type = 'sawtooth';
    this.extractHumOsc.frequency.value = 160;
    const humFilter = this.ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 600;
    this.extractHumGain = this.ctx.createGain();
    this.extractHumGain.gain.value = 0.0;
    this.extractHumOsc.connect(humFilter).connect(this.extractHumGain).connect(this.masterGain);
    this.extractHumOsc.start();
  }

  public updateAmbience(
    dt: number,
    stormFactor: number,
    rainIntensity: number,
    extractProgress: number,
  ): void {
    if (!this.ctx || !this.unlocked) return;
    const now = this.ctx.currentTime;

    if (this.surfGain) {
      this.surfGain.gain.setTargetAtTime(0.08 + stormFactor * 0.14, now, 0.25);
    }
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(rainIntensity * 0.22, now, 0.25);
    }
    if (this.extractHumGain && this.extractHumOsc) {
      if (extractProgress > 0.01) {
        this.extractHumGain.gain.setTargetAtTime(0.11, now, 0.05);
        this.extractHumOsc.frequency.setTargetAtTime(160 + extractProgress * 440, now, 0.05);
      } else {
        this.extractHumGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // 2. Distant tropical birds (fade out as sunset/storm arrives)
    if (stormFactor < 0.35) {
      this.birdCooldown -= dt;
      if (this.birdCooldown <= 0) {
        this.playBirdChirp(1 - stormFactor * 2.5);
        this.birdCooldown = 4.2 + Math.random() * 5.0;
      }
    }
  }

  private playBirdChirp(level: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 1900 + Math.random() * 900;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(base * 0.9, now + 0.19);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.022 * Math.max(0, level), now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  // 4. Rolling thunder rumble
  public playThunder(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 2.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    src.connect(lp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 3.4);
  }

  // 5. Surface-aware footsteps
  public playFootstep(surface: SurfaceType, sprint: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = surface === 'metal' || surface === 'wood' ? 'bandpass' : 'lowpass';
    f.frequency.value =
      surface === 'metal'
        ? 980
        : surface === 'wood'
          ? 420
          : surface === 'stone'
            ? 740
            : surface === 'water'
              ? 1250
              : surface === 'grass'
                ? 620
                : 310;
    const g = this.ctx.createGain();
    const vol = sprint ? 0.13 : 0.075;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(f).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  // 6. Shadow 9mm suppressed pfft-click
  public playPistolShot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.1);

    // Subtle mechanical slide click
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.05);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.14, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // 7. AK-Jungle punchy crack + island echo
  public playRifleShot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.setValueAtTime(3600, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.22);

    // Island echo tail
    const echo = this.ctx.createBufferSource();
    echo.buffer = this.noiseBuffer;
    const ebp = this.ctx.createBiquadFilter();
    ebp.type = 'lowpass';
    ebp.frequency.value = 680;
    const eg = this.ctx.createGain();
    eg.gain.setValueAtTime(0.001, now);
    eg.gain.linearRampToValueAtTime(0.09, now + 0.22);
    eg.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    echo.connect(ebp).connect(eg).connect(this.masterGain);
    echo.start(now + 0.12);
    echo.stop(now + 0.7);
  }

  public playEnemyShot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1150;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(f).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  // 8. Recurve Bow draw creak + arrow thwip
  public playBowDraw(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.linearRampToValueAtTime(175, now + 0.18);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(f).connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playBowRelease(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2400;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.12, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(f).connect(ng).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.1);
  }

  // 9. Headshot metallic dink + binocular tag chirp
  public playHeadshotDink(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(2420, now + 0.05);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playTagChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.setValueAtTime(1580, now + 0.045);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(f).connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  // 10b. Core extracted unlock chime
  public playCoreUnlockChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      const t = now + i * 0.085;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }

  // 11. Drone alert siren chirp
  public playDroneAlert(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.linearRampToValueAtTime(1180, now + 0.18);
    osc.frequency.linearRampToValueAtTime(620, now + 0.36);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  // 12. Deep sub-bass barrel / drone explosion boom
  public playExplosion(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Sub bass drop
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.75);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.55, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.0);

    // Debris crack noise
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(95, now + 1.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    src.connect(lp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.4);
  }

  // 13. Deep extraction boat foghorn + victorious synth swell
  public playFoghorn(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [73.4, 110.0, 146.8]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.35);
      g.gain.setValueAtTime(0.12, now + 1.9);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
      osc.connect(lp).connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 3.3);
    }
  }

  public playVictorySwell(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [261.63, 329.63, 392.0, 523.25]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 3.0);
    }
  }

  public playHitConfirm(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playHeal(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.35);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public dispose(): void {
    try {
      void this.ctx?.close();
    } catch {
      // Ignore close error
    }
    this.ctx = null;
  }
}
