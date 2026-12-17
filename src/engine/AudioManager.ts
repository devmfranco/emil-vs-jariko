import { GameModeId } from '../shared/types';

export interface AudioSettings {
  master: number; // 0..1
  sfx: number;    // 0..1
  music: number;  // 0..1
  muted: boolean;
}

const AUDIO_STORAGE_KEY = 'emil_vs_jariko_audio_v2';

const SAMPLE_FILES = [
  'punch_light_1', 'punch_light_2', 'punch_light_3',
  'punch_heavy_1', 'punch_heavy_2',
  'whoosh_1', 'whoosh_2',
  'wheelchair_crash_1', 'wheelchair_crash_2',
  'jump', 'double_jump', 'land', 'dash',
  'special', 'lava_burn', 'ko_bell', 'taunt_horn',
  'combo', 'victory', 'ui_click'
] as const;

type SampleKey = (typeof SAMPLE_FILES)[number];

/**
 * Pro video game audio engine following `audio-design` & `claude-code-game-studios`:
 * - Bus graph: [SFX / UI / Music -> MusicDuck] -> Master -> Limiter -> Speakers
 * - Squared slider-to-gain mapping (true silence at 0)
 * - Preloaded layered .wav SFX with round-robin variation, pitch jitter & stereo pan
 * - Adaptive beat-sequenced music per game mode with automatic ducking on K.O./Specials
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;

  private buffers = new Map<SampleKey, AudioBuffer>();
  private loadingStarted = false;
  private lastPlayed = new Map<string, number>();
  private rrIndex = new Map<string, number>();

  public settings: AudioSettings;

  // Adaptive music sequencer state
  private musicTimer: number | null = null;
  private musicStep = 0;
  private currentMusicMode: GameModeId | 'menu' | 'beast' | null = null;

  constructor() {
    this.settings = this.loadSettings();
    const unlock = () => {
      this.ensure();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private loadSettings(): AudioSettings {
    try {
      const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          master: typeof p.master === 'number' ? p.master : 0.85,
          sfx: typeof p.sfx === 'number' ? p.sfx : 0.9,
          music: typeof p.music === 'number' ? p.music : 0.5,
          muted: !!p.muted
        };
      }
    } catch {
      // ignore
    }
    return { master: 0.85, sfx: 0.9, music: 0.5, muted: false };
  }

  public saveSettings() {
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
  }

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      // Master -> Limiter (prevents clipping with 8 players!) -> Destination
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.uiGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.musicDuckGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.uiGain.connect(this.masterGain);
      this.musicGain.connect(this.musicDuckGain);
      this.musicDuckGain.connect(this.masterGain);
      this.masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);

      this.applyBusVolumes();
      this.preloadSamples();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private async preloadSamples() {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;
    const ctx = this.ctx;
    await Promise.all(
      SAMPLE_FILES.map(async (key) => {
        try {
          const res = await fetch(`/audio/${key}.wav`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
        } catch {
          // ignore decode error
        }
      })
    );
  }

  /** Squared slider-to-gain curve (per audio-design skill) */
  private sliderToGain(val: number): number {
    const v = Math.max(0, Math.min(1, val));
    return v <= 0.001 ? 0 : v * v;
  }

  public applyBusVolumes() {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.uiGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const m = this.settings.muted ? 0 : this.sliderToGain(this.settings.master);
    this.masterGain.gain.setTargetAtTime(m, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.sliderToGain(this.settings.sfx), now, 0.02);
    this.uiGain.gain.setTargetAtTime(this.sliderToGain(this.settings.sfx) * 0.75, now, 0.02);
    this.musicGain.gain.setTargetAtTime(this.sliderToGain(this.settings.music) * 0.42, now, 0.04);
  }

  public setVolume(bus: 'master' | 'sfx' | 'music', val01: number) {
    this.settings[bus] = Math.max(0, Math.min(1, val01));
    this.saveSettings();
    this.ensure();
    this.applyBusVolumes();
  }

  public isMuted(): boolean {
    return this.settings.muted;
  }

  public toggleMute(): boolean {
    this.settings.muted = !this.settings.muted;
    this.saveSettings();
    this.ensure();
    this.applyBusVolumes();
    return this.settings.muted;
  }

  /** Duck music briefly under big impacts, specials, or K.O.s */
  public duckMusic(durationSec = 0.65, depth = 0.32) {
    if (!this.ctx || !this.musicDuckGain) return;
    const now = this.ctx.currentTime;
    this.musicDuckGain.gain.cancelScheduledValues(now);
    this.musicDuckGain.gain.setTargetAtTime(depth, now, 0.02);
    this.musicDuckGain.gain.setTargetAtTime(1.0, now + durationSec, 0.22);
  }

  private playBuffer(
    key: SampleKey,
    opts: { vol?: number; pitchSpread?: number; pan?: number; bus?: 'sfx' | 'ui'; cooldownMs?: number } = {}
  ) {
    if (this.settings.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;

    const nowMs = performance.now();
    const cd = opts.cooldownMs ?? 28;
    const prev = this.lastPlayed.get(key) || 0;
    if (nowMs - prev < cd) return;
    this.lastPlayed.set(key, nowMs);

    const buf = this.buffers.get(key);
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const spread = opts.pitchSpread ?? 0.06;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;

    const gain = ctx.createGain();
    const volJitter = 1 + (Math.random() * 2 - 1) * 0.08;
    gain.gain.value = (opts.vol ?? 0.9) * volJitter;

    const targetBus = opts.bus === 'ui' ? this.uiGain! : this.sfxGain!;

    if (typeof ctx.createStereoPanner === 'function' && opts.pan !== undefined) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, opts.pan));
      src.connect(gain);
      gain.connect(panner);
      panner.connect(targetBus);
    } else {
      src.connect(gain);
      gain.connect(targetBus);
    }
    src.start();
  }

  private playPool(poolName: string, keys: SampleKey[], opts: { vol?: number; pan?: number; pitchSpread?: number } = {}) {
    const idx = (this.rrIndex.get(poolName) || 0) % keys.length;
    this.rrIndex.set(poolName, idx + 1);
    this.playBuffer(keys[idx], opts);
  }

  private xToPan(x?: number): number {
    if (x === undefined) return 0;
    return Math.max(-0.8, Math.min(0.8, x / 13.5));
  }

  // =========================================================================
  // GAMEPLAY SFX TRIGGERS
  // =========================================================================
  uiClick() { this.playBuffer('ui_click', { bus: 'ui', vol: 0.6, pitchSpread: 0.04, cooldownMs: 40 }); }
  jump(x?: number, isDouble = false) {
    this.playBuffer(isDouble ? 'double_jump' : 'jump', { vol: 0.65, pan: this.xToPan(x), pitchSpread: 0.07 });
  }
  land(x?: number) { this.playBuffer('land', { vol: 0.55, pan: this.xToPan(x), pitchSpread: 0.1, cooldownMs: 60 }); }
  dash(x?: number) { this.playBuffer('dash', { vol: 0.72, pan: this.xToPan(x), pitchSpread: 0.08 }); }
  swing(x?: number) { this.playPool('whoosh', ['whoosh_1', 'whoosh_2'], { vol: 0.6, pan: this.xToPan(x), pitchSpread: 0.1 }); }
  hitFast(x?: number) {
    this.playPool('punch_l', ['punch_light_1', 'punch_light_2', 'punch_light_3'], { vol: 0.92, pan: this.xToPan(x), pitchSpread: 0.08 });
  }
  hitHeavy(x?: number) {
    this.playPool('punch_h', ['punch_heavy_1', 'punch_heavy_2'], { vol: 1.0, pan: this.xToPan(x), pitchSpread: 0.07 });
    this.duckMusic(0.25, 0.55);
  }
  combo() { this.playBuffer('combo', { vol: 0.75, pitchSpread: 0.05 }); }
  special(x?: number) {
    this.playBuffer('special', { vol: 0.95, pan: this.xToPan(x), pitchSpread: 0.05 });
    this.duckMusic(0.55, 0.38);
  }
  wheelchairCrash(x?: number) {
    this.playPool('wc', ['wheelchair_crash_1', 'wheelchair_crash_2'], { vol: 0.95, pan: this.xToPan(x), pitchSpread: 0.1 });
  }
  lavaBurn(x?: number) { this.playBuffer('lava_burn', { vol: 0.85, pan: this.xToPan(x), pitchSpread: 0.08, cooldownMs: 120 }); }
  taunt(x?: number) { this.playBuffer('taunt_horn', { vol: 0.82, pan: this.xToPan(x), pitchSpread: 0.04, cooldownMs: 250 }); }
  ko() {
    this.playBuffer('ko_bell', { vol: 1.0, pitchSpread: 0.02, cooldownMs: 200 });
    this.duckMusic(0.9, 0.2);
  }
  win() {
    this.stopMusic();
    this.playBuffer('victory', { vol: 1.0, pitchSpread: 0.0 });
  }

  // =========================================================================
  // ADAPTIVE MODE-SPECIFIC MUSIC SEQUENCER
  // =========================================================================
  public startMusic(mode: GameModeId | 'menu' | 'beast') {
    if (this.currentMusicMode === mode && this.musicTimer !== null) return;
    this.stopMusic();
    this.currentMusicMode = mode;
    this.musicStep = 0;

    const bpm =
      mode === 'beast' ? 156 :
      mode === 'infierno' ? 142 :
      mode === 'invalidos' ? 128 :
      mode === 'rey_patio' ? 132 :
      mode === 'menu' ? 106 : 118; // Dominican dembow-arcade groove

    const stepMs = (60 / bpm / 4) * 1000; // 16th-note grid

    this.musicTimer = window.setInterval(() => {
      if (this.settings.muted || this.settings.music <= 0.01 || !this.ctx || this.ctx.state !== 'running') return;
      this.playMusicStep(mode, this.musicStep);
      this.musicStep = (this.musicStep + 1) % 16;
    }, stepMs);
  }

  public stopMusic() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.currentMusicMode = null;
  }

  private playMusicStep(mode: GameModeId | 'menu' | 'beast', step: number) {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;

    const kick = (gainVal = 0.55) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(g);
      g.connect(this.musicGain!);
      osc.start(now);
      osc.stop(now + 0.14);
    };

    const snare = (gainVal = 0.32) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(g);
      g.connect(this.musicGain!);
      osc.start(now);
      osc.stop(now + 0.1);
    };

    const note = (freq: number, dur: number, type: OscillatorType, vol: number) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.musicGain!);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    };

    if (mode === 'beast') {
      // EPIC MYTHOLOGICAL BEAST EVOLUTION BOSS ANTHEM!
      if (step % 2 === 0) kick(0.65);
      if (step === 4 || step === 12 || step === 14) snare(0.45);
      const bossBass = [110, 110, 130.8, 110, 146.8, 146.8, 164.8, 146.8, 110, 110, 130.8, 146.8, 164.8, 196, 174.6, 164.8];
      note(bossBass[step], 0.11, 'sawtooth', 0.28);
      const epicLead = [440, 0, 523.3, 587.3, 659.3, 0, 587.3, 659.3, 880, 0, 784, 659.3, 587.3, 659.3, 784, 880];
      if (epicLead[step] > 0) note(epicLead[step], 0.14, 'square', 0.18);
      if (step % 4 === 0) note(bossBass[step] * 2, 0.22, 'sawtooth', 0.15);
    } else if (mode === 'infierno') {
      // Heavy metal/boss synth pattern
      if (step % 2 === 0) kick(0.58);
      if (step === 4 || step === 12) snare(0.38);
      const bass = [82.4, 82.4, 98, 82.4, 110, 82.4, 123.5, 98, 82.4, 82.4, 98, 110, 130.8, 123.5, 110, 98];
      note(bass[step], 0.12, 'sawtooth', 0.24);
      const lead = [329.6, 0, 392, 0, 440, 0, 392, 329.6, 493.9, 0, 440, 0, 392, 329.6, 293.7, 0];
      if (lead[step] > 0) note(lead[step], 0.14, 'square', 0.14);
    } else if (mode === 'invalidos') {
      // Goofy cartoon circus chase groove!
      if (step % 4 === 0) kick(0.45);
      if (step % 4 === 2) snare(0.28);
      const tuba = [130.8, 0, 196, 0, 146.8, 0, 196, 0, 130.8, 0, 164.8, 0, 196, 0, 146.8, 0];
      if (tuba[step] > 0) note(tuba[step], 0.16, 'triangle', 0.34);
      const xylo = [523.3, 587.3, 659.3, 523.3, 698.5, 0, 659.3, 587.3, 523.3, 659.3, 784, 659.3, 587.3, 0, 493.9, 0];
      if (xylo[step] > 0) note(xylo[step], 0.09, 'sine', 0.22);
    } else if (mode === 'rey_patio') {
      // High-energy arcade synthwave
      if (step % 4 === 0) kick(0.55);
      if (step === 4 || step === 12) snare(0.32);
      const arp = [220, 261.6, 329.6, 392, 440, 392, 329.6, 261.6, 196, 246.9, 293.7, 392, 329.6, 293.7, 246.9, 196];
      note(arp[step], 0.11, 'sawtooth', 0.14);
      if (step % 4 === 0) note(arp[step] * 0.5, 0.2, 'triangle', 0.3);
    } else {
      // Dominican Patio Dembow-Arcade Groove (clasico, equipos, menu)
      // Iconic dembow rhythm: kick on 0, 4, 8, 12; syncopated snare on 3, 6, 11, 14!
      if (step % 4 === 0) kick(mode === 'menu' ? 0.35 : 0.55);
      if (step === 3 || step === 6 || step === 11 || step === 14) snare(mode === 'menu' ? 0.2 : 0.36);
      const bass = [110, 0, 0, 110, 0, 0, 130.8, 0, 146.8, 0, 0, 130.8, 0, 0, 98, 0];
      if (bass[step] > 0) note(bass[step], 0.18, 'triangle', 0.34);
      if (mode !== 'menu') {
        const lead = [440, 0, 523.3, 0, 587.3, 523.3, 440, 0, 659.3, 0, 587.3, 0, 523.3, 440, 392, 0];
        if (lead[step] > 0) note(lead[step], 0.13, 'square', 0.12);
      }
    }
  }
}
