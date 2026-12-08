import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, freqToMidi, centsOff, NoteStabilizer } from '../app/js/pitch.js';

const SR = 48000;
const N = 2048;

const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);

/** A rough piano-like tone: fundamental plus decaying, slightly stretched harmonics. */
function pianoTone(freq, { harmonics = [1, 0.6, 0.45, 0.3, 0.2, 0.12], weakFundamental = false, amp = 0.3, phase = 0 } = {}) {
  const buf = new Float32Array(N);
  harmonics.forEach((h, i) => {
    const k = i + 1;
    const a = (weakFundamental && k === 1 ? 0.25 : h) * amp;
    const f = freq * k * (1 + 0.0004 * k * k); // piano inharmonicity
    for (let t = 0; t < N; t++) buf[t] += a * Math.sin(2 * Math.PI * f * (t / SR) + phase * k);
  });
  return buf;
}

test('detects the notes the songs use (G3 to F5)', () => {
  for (const midi of [55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77]) {
    const p = detectPitch(pianoTone(midiToFreq(midi)), SR);
    assert.ok(p, `no pitch for MIDI ${midi}`);
    assert.equal(freqToMidi(p.freq), midi, `MIDI ${midi} heard as ${freqToMidi(p.freq)}`);
  }
});

test('does not jump an octave when the fundamental is weak', () => {
  for (const midi of [55, 60, 64, 69]) {
    const p = detectPitch(pianoTone(midiToFreq(midi), { weakFundamental: true }), SR);
    assert.ok(p);
    assert.equal(freqToMidi(p.freq), midi);
  }
});

test('silence and noise give no note', () => {
  assert.equal(detectPitch(new Float32Array(N), SR), null);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const noise = Float32Array.from({ length: N }, () => rand() * 0.3);
  assert.equal(detectPitch(noise, SR), null);
});

test('cents and MIDI conversion', () => {
  assert.equal(freqToMidi(440), 69);
  assert.equal(freqToMidi(261.63), 60);
  assert.equal(centsOff(440), 0);
  assert.equal(centsOff(440 * 2 ** (20 / 1200)), 20);
});

test('stabilizer needs two frames and releases after a pause', () => {
  const s = new NoteStabilizer(2, 300);
  assert.equal(s.push(60, 0), null);
  assert.equal(s.push(60, 50), 60);
  assert.equal(s.push(62, 100), 60, 'one odd frame does not change the note');
  assert.equal(s.push(null, 200), 60);
  assert.equal(s.push(null, 349), 60, 'kept for 300 ms after it was last heard (t=50)');
  assert.equal(s.push(null, 351), null);
});
