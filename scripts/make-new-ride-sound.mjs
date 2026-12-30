/**
 * Makes Roam Driver's new-ride sound (apps/driver/src/assets/new-ride.wav): two rising bell pairs.
 * It is our own sound, made from plain tones here, so no outside licence applies.
 *   node scripts/make-new-ride-sound.mjs
 */
import { writeFileSync } from 'node:fs';

const RATE = 22_050;
const SECONDS = 1.4;
/** [starts at, pitch in Hz] */
const NOTES = [[0, 880], [0.16, 1318.5], [0.6, 880], [0.76, 1318.5]];

const samples = new Float64Array(Math.round(RATE * SECONDS));
for (const [start, pitch] of NOTES) {
  for (let i = Math.round(start * RATE); i < samples.length; i += 1) {
    const t = i / RATE - start;
    const loud = Math.min(1, t / 0.005) * Math.exp(-t * 7);
    samples[i] += loud * (Math.sin(2 * Math.PI * pitch * t) + 0.35 * Math.sin(4 * Math.PI * pitch * t));
  }
}
const peak = samples.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
const fade = 0.05 * RATE; // ends in silence, so no click

const wav = Buffer.alloc(44 + samples.length * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // plain PCM
wav.writeUInt16LE(1, 22); // mono
wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.length * 2, 40);
samples.forEach((s, i) => {
  const end = Math.min(1, (samples.length - 1 - i) / fade);
  wav.writeInt16LE(Math.round((s / peak) * end * 0.9 * 32_767), 44 + i * 2);
});
writeFileSync(new URL('../apps/driver/src/assets/new-ride.wav', import.meta.url), wav);
