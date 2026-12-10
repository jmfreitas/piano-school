/*
 * A small piano-like synthesizer (Web Audio, no sound files).
 * Plays a list of steps at an even pace: a note (MIDI number) or a rest (null).
 * The song format has no note lengths, so every note gets the same time.
 */

export interface PlayOptions {
  /** Seconds per step. */
  step?: number;
  /** Called when each step starts (index), and with null at the end or on stop. */
  onStep?: (index: number | null) => void;
}

const DEFAULT_STEP = 0.5;

export class NotePlayer {
  private ctx: AudioContext | null = null;
  private timers: number[] = [];
  private onStep: ((index: number | null) => void) | undefined;

  get playing(): boolean {
    return this.ctx !== null;
  }

  play(steps: Array<number | null>, options: PlayOptions = {}): void {
    this.stop();
    const step = options.step ?? DEFAULT_STEP;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.onStep = options.onStep;

    const out = ctx.createDynamicsCompressor();
    const master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(out).connect(ctx.destination);

    const start = ctx.currentTime + 0.08;
    steps.forEach((midi, i) => {
      const t = start + i * step;
      if (midi !== null) tone(ctx, master, midi, t, step);
      this.timers.push(window.setTimeout(() => this.onStep?.(i), (t - ctx.currentTime) * 1000));
    });
    const end = (start - ctx.currentTime + steps.length * step + 0.3) * 1000;
    this.timers.push(window.setTimeout(() => this.stop(), end));
  }

  /** A single note, e.g. when tapping a key. */
  playNote(midi: number): void {
    this.play([midi], { step: 0.9 });
  }

  stop(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      const cb = this.onStep;
      this.onStep = undefined;
      cb?.(null);
    }
  }
}

/** One piano-ish note: a few harmonics with a sharp attack and a long decay. */
function tone(ctx: AudioContext, dest: AudioNode, midi: number, t: number, step: number): void {
  const freq = 440 * 2 ** ((midi - 69) / 12);
  const env = ctx.createGain();
  const length = Math.max(0.9, step * 2.2);
  // Lower notes ring a little louder and longer, like a real piano.
  const peak = 0.32 * Math.min(1.3, Math.max(0.7, 1.15 - (midi - 60) / 48));
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(peak, t + 0.006);
  env.gain.exponentialRampToValueAtTime(peak * 0.35, t + 0.25);
  env.gain.exponentialRampToValueAtTime(0.0008, t + length);
  env.connect(dest);

  const partials: Array<[number, number, OscillatorType]> = [
    [1, 1, 'triangle'],
    [2, 0.35, 'sine'],
    [3, 0.14, 'sine'],
    [4, 0.06, 'sine'],
  ];
  for (const [k, gain, type] of partials) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq * k * (1 + 0.0004 * k * k);
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(env);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }
}

/** Steps for one part: notes and rests (a rest is one silent step). */
export function partSteps(items: ReadonlyArray<{ kind: 'note'; midi: number } | { kind: 'rest' }>): Array<number | null> {
  return items.map((i) => (i.kind === 'note' ? i.midi : null));
}
