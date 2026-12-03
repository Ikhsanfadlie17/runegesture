import type { Spell } from './rules.ts';

const pitch: Record<Spell, number> = { ember: 260, wave: 127, shield: 420, slash: 350, stone: 116, rain: 175, frost: 520 };

export class RuneAudio {
  private context?: AudioContext;
  muted = false;

  unlock() {
    if (this.muted || typeof AudioContext === 'undefined') return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch {
      // The silent game remains playable when audio is unavailable.
    }
  }

  play(stage: 'charge' | 'release' | 'impact', spell: Spell) {
    const context = this.context;
    if (this.muted || context?.state !== 'running') return;
    const at = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const duration = stage === 'charge' ? 0.22 : stage === 'impact' ? 0.25 : 0.16;
    oscillator.type = stage === 'impact' ? 'triangle' : stage === 'release' && spell === 'slash' ? 'sawtooth' : 'sine';
    oscillator.frequency.setValueAtTime(pitch[spell] * (stage === 'impact' ? 0.52 : stage === 'charge' ? 0.8 : 1.24), at);
    oscillator.frequency.exponentialRampToValueAtTime(pitch[spell] * (stage === 'charge' ? 1.32 : stage === 'impact' ? 0.22 : 0.6), at + duration);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.exponentialRampToValueAtTime(stage === 'charge' ? 0.055 : 0.11, at + 0.027);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(at);
    oscillator.stop(at + duration);
  }
}
