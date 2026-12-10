import { NoteStabilizer, detectPitch, freqToMidi } from './pitch.js';

/** Why listening could not start, in words for the person using the app. */
export class ListenError extends Error {}

const FRAME = 2048;
const INTERVAL_MS = 50;

/**
 * Listens to the microphone and reports the note being played (MIDI number),
 * or null when nothing clear is heard. All audio stays on the device.
 */
export class PianoListener {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private timer: number | null = null;
  private readonly stabilizer = new NoteStabilizer(2, 350);
  private last: number | null = null;
  /** While true, the microphone is ignored (e.g. while the app itself is playing notes). */
  muted = false;

  constructor(private readonly onNote: (midi: number | null) => void) {}

  get active(): boolean {
    return this.ctx !== null;
  }

  async start(): Promise<void> {
    if (this.ctx) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new ListenError('Este navegador não deixa usar o microfone aqui. Abre a app pelo endereço https.');
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          // Music, not speech: keep the raw sound.
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new ListenError('Sem autorização para usar o microfone. Permite o microfone nas definições do navegador.');
      }
      if (name === 'NotFoundError') throw new ListenError('Não encontrei nenhum microfone.');
      throw new ListenError('Não consegui ligar o microfone.');
    }

    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FRAME;
    source.connect(analyser);
    const buf = new Float32Array(FRAME);

    this.ctx = ctx;
    this.stream = stream;
    this.stabilizer.reset();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const pitch = this.muted ? null : detectPitch(buf, ctx.sampleRate);
      const note = this.stabilizer.push(pitch ? freqToMidi(pitch.freq) : null, performance.now());
      if (note !== this.last) {
        this.last = note;
        this.onNote(note);
      }
    }, INTERVAL_MS);
  }

  /** Browsers may start audio suspended until the page is touched. */
  resume(): void {
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    if (this.last !== null) {
      this.last = null;
      this.onNote(null);
    }
  }
}

const PREF_KEY = 'piano-school:listen';

export function listenPreferred(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setListenPreferred(on: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, String(on));
  } catch {
    // Not saved: listening just won't turn on by itself next time.
  }
}
