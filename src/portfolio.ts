import type { Spell } from './rules.ts';

export const trialGoals = [
  { label: 'Buka dinding sasaran', hint: 'Tebas dinding di belakang pintu bangunan tengah.' },
  { label: 'Jatuhkan atap menara', hint: 'Runtuhkan penyangga menara di kiri.' },
  { label: 'Buat kawah tepat sasaran', hint: 'Hantam lingkaran biru di sisi kanan lapangan.' },
] as const;

export class RuneTrial {
  remaining = 75000;
  manaSpent = 0;
  readonly done = [false, false, false];
  result?: 'success' | 'timeout' | 'defeated';

  get completedCount() { return this.done.filter(Boolean).length; }

  get score() {
    const bonus = this.result === 'success' ? Math.floor(this.remaining / 1000) * 10 + Math.max(0, 250 - this.manaSpent) : 0;
    return 1000 * this.completedCount + bonus;
  }

  spend(mana: number) {
    if (!this.result) this.manaSpent += mana;
  }

  update(elapsed: number, achieved: readonly boolean[]) {
    if (this.result) return;
    this.remaining = Math.max(0, this.remaining - elapsed);
    if (this.remaining === 0) {
      this.result = 'timeout';
      return;
    }
    this.done.forEach((goal, index) => { this.done[index] = goal || Boolean(achieved[index]); });
    if (this.completedCount === this.done.length) this.result = 'success';
  }
}

export const angleBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const defaultSlashThreshold = Math.PI / 5;
export const slashThresholdRange = [Math.PI * 23 / 180, Math.PI * 42 / 180] as const;

export class SlashCalibration {
  stage: 'fist' | 'tilt' | 'palm' | 'complete' = 'fist';
  tilt = 0;
  private baseline?: number;
  private heldSince?: number;
  private tiltSign?: number;
  private selection = defaultSlashThreshold;

  update(pose: string, angle: number | undefined, now: number) {
    if (this.stage === 'fist') {
      if (pose !== 'Closed_Fist' || angle === undefined) {
        this.heldSince = undefined;
      } else if (this.heldSince === undefined || Math.abs(angleBetween(this.baseline!, angle)) > 0.14) {
        this.heldSince = now;
        this.baseline = angle;
      } else if (now - this.heldSince >= 170) {
        this.stage = 'tilt';
        this.heldSince = undefined;
      }
    } else if (this.stage === 'tilt') {
      const difference = pose === 'Closed_Fist' && angle !== undefined ? angleBetween(this.baseline!, angle) : 0;
      this.tilt = Math.abs(difference);
      if (this.tilt < 0.49) {
        this.heldSince = undefined;
      } else if (this.heldSince === undefined || Math.sign(difference) !== this.tiltSign) {
        this.heldSince = now;
        this.tiltSign = Math.sign(difference);
      } else if (now - this.heldSince >= 115) {
        const [min, max] = slashThresholdRange;
        this.selection = Math.min(max, Math.max(min, this.tilt * 0.76));
        this.stage = 'palm';
        this.heldSince = undefined;
      }
    } else if (this.stage === 'palm') {
      if (pose !== 'Open_Palm') this.heldSince = undefined;
      else if (this.heldSince === undefined) this.heldSince = now;
      else if (now - this.heldSince >= 140) {
        this.stage = 'complete';
        return this.selection;
      }
    }
  }
}

export type PlaytestEvent = {
  type: 'attempt' | 'detected' | 'cast_start' | 'cast_release' | 'impact';
  ms: number;
  expected: string;
  spell?: Spell;
  source?: 'webcam' | 'keyboard';
  castId?: number;
};

type MarkedFrame = { ms: number; expected: string };

export function summarizePlaytest(events: readonly PlaytestEvent[], frames: readonly MarkedFrame[]) {
  const attemptsBySpell: Record<string, { attempts: number; correct: number }> = {};
  const detections = events.filter((event) => event.type === 'detected');
  const attempts = events.filter((event) => event.type === 'attempt');
  let detectionIndex = 0;
  for (const [index, attempt] of attempts.entries()) {
    if (attempt.expected === 'idle') continue;
    const row = attemptsBySpell[attempt.expected] ??= { attempts: 0, correct: 0 };
    row.attempts++;
    while (detections[detectionIndex]?.ms < attempt.ms) detectionIndex++;
    const found = detections[detectionIndex];
    const deadline = Math.min(attempt.ms + 2500, attempts[index + 1]?.ms ?? Infinity);
    if (found && found.ms < deadline && found.spell === attempt.expected) row.correct++;
  }
  let idleMs = 0;
  for (let index = 1; index < frames.length; index++) {
    if (frames[index - 1].expected === 'idle' && frames[index].expected === 'idle') {
      idleMs += frames[index].ms - frames[index - 1].ms;
    }
  }
  const falseDetections = detections.filter((event) => event.expected === 'idle').length;
  const starts = new Map<number, number>();
  const durations: number[] = [];
  for (const event of events) {
    if (event.source !== 'webcam' || event.castId === undefined) continue;
    if (event.type === 'cast_start') starts.set(event.castId, event.ms);
    if (event.type === 'cast_release' && starts.has(event.castId)) {
      durations.push(event.ms - starts.get(event.castId)!);
    }
  }
  durations.sort((a, b) => a - b);
  return {
    attemptsBySpell, idleMs, falseDetections,
    unintendedDetectionsPerMinute: idleMs > 0 ? Math.round(falseDetections * 600000 / idleMs) / 10 : null,
    webcamCastWindupP95Ms: durations[Math.ceil(durations.length * 0.95) - 1] ?? null,
  };
}
