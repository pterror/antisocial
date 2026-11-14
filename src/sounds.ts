/**
 * The seed's sounds, made here: voice messages as a hum rising and falling in syllables, as 16-bit
 * mono WAV, with how loud they are along their length as a voice message declares it. Nothing is
 * anyone's recording.
 */

const RATE = 8000;

/** `syllables`: each [seconds, pitch in Hz]; a short pause after each. */
export function voice(syllables: readonly (readonly [number, number])[]): { base64: string; duration: number; waveform: string; size: number } {
  const gap = 0.12;
  const total = syllables.reduce((s, [d]) => s + d + gap, 0);
  const samples = new Int16Array(Math.ceil(total * RATE));
  let at = 0;
  for (const [k, [seconds, pitch]] of syllables.entries()) {
    const loud = 0.45 + 0.55 * (((k * 5) % 7) / 6);
    const n = Math.floor(seconds * RATE);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const envelope = Math.sin((Math.PI * i) / n) ** 0.6;
      const wobble = pitch * (1 + 0.06 * Math.sin(2 * Math.PI * 5 * t));
      const v = 0.55 * Math.sin(2 * Math.PI * wobble * t) + 0.25 * Math.sin(4 * Math.PI * wobble * t) + 0.1 * Math.sin(6 * Math.PI * wobble * t);
      samples[at + i] = Math.round(loud * envelope * v * 0.8 * 32767);
    }
    at += n + Math.floor(gap * RATE);
  }
  const bytes = wav(samples);
  return { base64: Buffer.from(bytes).toString("base64"), duration: Math.round(total * 100) / 100, waveform: waveformOf(samples, 64), size: bytes.length };
}

function wav(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return out;
}

/** The loudest sample in each of `steps` stretches, the loudest of all at 255, in base64. */
function waveformOf(samples: Int16Array, steps: number): string {
  const peaks = Array.from({ length: steps }, (_, i) => {
    let peak = 0;
    for (let j = Math.floor((i * samples.length) / steps); j < Math.floor(((i + 1) * samples.length) / steps); j++) peak = Math.max(peak, Math.abs(samples[j] ?? 0));
    return peak;
  });
  const top = Math.max(...peaks, 1);
  return Buffer.from(peaks.map((p) => Math.round((p / top) * 255))).toString("base64");
}
