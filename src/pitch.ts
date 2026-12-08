/*
 * Monophonic pitch detection with the McLeod Pitch Method (MPM / NSDF).
 * Pure functions, no browser APIs, so they can be unit-tested in Node.
 *
 * McLeod & Wyvill, "A smarter way to find pitch" (2005).
 */

export interface PitchOptions {
  /** Lowest frequency to look for, in Hz. */
  minFreq?: number;
  /** Highest frequency to look for, in Hz. */
  maxFreq?: number;
  /** Peaks above this fraction of the highest NSDF peak are candidates (MPM "k"). */
  peakThreshold?: number;
  /** Minimum clarity (0–1) for a result to count. */
  minClarity?: number;
  /** Minimum RMS level; quieter frames are treated as silence. */
  minRms?: number;
}

export interface Pitch {
  /** Fundamental frequency in Hz. */
  freq: number;
  /** How periodic the signal is (0–1); real notes are usually above 0.9. */
  clarity: number;
  /** Signal level (root mean square). */
  rms: number;
}

const DEFAULTS: Required<PitchOptions> = {
  minFreq: 60,
  maxFreq: 1400,
  peakThreshold: 0.9,
  minClarity: 0.85,
  minRms: 0.01,
};

export function rms(buf: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
  return Math.sqrt(sum / buf.length);
}

/** Detect the fundamental frequency of one frame, or `null` for silence/noise. */
export function detectPitch(buf: ArrayLike<number>, sampleRate: number, options: PitchOptions = {}): Pitch | null {
  const o = { ...DEFAULTS, ...options };
  const level = rms(buf);
  if (level < o.minRms) return null;

  const n = buf.length;
  const minLag = Math.max(2, Math.floor(sampleRate / o.maxFreq));
  const maxLag = Math.min(n - 2, Math.ceil(sampleRate / o.minFreq));
  if (maxLag <= minLag) return null;

  // Normalised square difference function, nsdf[tau] in [-1, 1].
  const nsdf = new Float64Array(maxLag + 2);
  for (let tau = 0; tau <= maxLag + 1; tau++) {
    let acf = 0;
    let m = 0;
    for (let i = 0; i < n - tau; i++) {
      const a = buf[i]!;
      const b = buf[i + tau]!;
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
  }

  // Key maxima: the highest point of each positive region after the first zero crossing.
  const peaks: number[] = [];
  let tau = 1;
  while (tau <= maxLag && nsdf[tau]! > 0) tau++; // skip the lobe around lag 0
  while (tau <= maxLag) {
    while (tau <= maxLag && nsdf[tau]! <= 0) tau++;
    let best = -1;
    while (tau <= maxLag && nsdf[tau]! > 0) {
      if (best < 0 || nsdf[tau]! > nsdf[best]!) best = tau;
      tau++;
    }
    if (best >= minLag) peaks.push(best);
  }
  if (peaks.length === 0) return null;

  const highest = Math.max(...peaks.map((p) => nsdf[p]!));
  const chosen = peaks.find((p) => nsdf[p]! >= o.peakThreshold * highest)!;

  // Parabolic interpolation around the chosen peak for sub-sample accuracy.
  const y0 = nsdf[chosen - 1]!;
  const y1 = nsdf[chosen]!;
  const y2 = nsdf[chosen + 1]!;
  const denom = y0 - 2 * y1 + y2;
  const shift = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
  const period = chosen + shift;
  const clarity = y1 - 0.25 * (y0 - y2) * shift;

  if (clarity < o.minClarity || period <= 0) return null;
  const freq = sampleRate / period;
  if (freq < o.minFreq || freq > o.maxFreq) return null;
  return { freq, clarity, rms: level };
}

/** Nearest MIDI note number (A4 = 440 Hz = 69). */
export function freqToMidi(freq: number): number {
  return Math.round(69 + 12 * Math.log2(freq / 440));
}

/** Distance in cents from the nearest note (−50…50). */
export function centsOff(freq: number): number {
  const exact = 69 + 12 * Math.log2(freq / 440);
  return Math.round((exact - Math.round(exact)) * 100);
}

/**
 * Turns frame-by-frame detections into a steady "note being heard":
 * a note must appear in `confirmFrames` consecutive frames to be reported,
 * and is cleared after `releaseMs` without a confident detection.
 */
export class NoteStabilizer {
  private candidate: number | null = null;
  private count = 0;
  private current: number | null = null;
  private lastSeen = 0;

  constructor(private readonly confirmFrames = 2, private readonly releaseMs = 350) {}

  /** Feed one detection (MIDI number or null); returns the steady note or null. */
  push(midi: number | null, now: number): number | null {
    if (midi === null) {
      this.candidate = null;
      this.count = 0;
      if (this.current !== null && now - this.lastSeen > this.releaseMs) this.current = null;
      return this.current;
    }
    if (midi === this.candidate) this.count++;
    else {
      this.candidate = midi;
      this.count = 1;
    }
    if (this.count >= this.confirmFrames) {
      this.current = midi;
      this.lastSeen = now;
    } else if (midi === this.current) {
      this.lastSeen = now;
    }
    return this.current;
  }

  reset(): void {
    this.candidate = null;
    this.count = 0;
    this.current = null;
  }
}
