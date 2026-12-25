/** SHA-256 of what comes in pieces, which the browser's own can't do: it wants all of it in memory at once. */

const K = new Uint32Array(64);
const START = new Uint32Array(8);
{
  // The first bits after the point of the cube and square roots of the first primes (FIPS 180-4, 4.2.2 and 5.3.3).
  const bits = (x: number) => Math.floor((x - Math.floor(x)) * 2 ** 32);
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (i < 8) START[i] = bits(Math.sqrt(n));
    K[i++] = bits(Math.cbrt(n));
  }
}

export class Sha256 {
  private readonly h = START.slice();
  private readonly w = new Uint32Array(64);
  /** What came after the last whole block. */
  private readonly rest = new Uint8Array(64);
  private held = 0;
  private size = 0;

  add(bytes: Uint8Array): this {
    this.size += bytes.length;
    let at = 0;
    if (this.held > 0) {
      at = Math.min(64 - this.held, bytes.length);
      this.rest.set(bytes.subarray(0, at), this.held);
      this.held += at;
      if (this.held < 64) return this;
      this.blocks(this.rest, 0, 64);
      this.held = 0;
    }
    const end = bytes.length - ((bytes.length - at) % 64);
    this.blocks(bytes, at, end);
    this.rest.set(bytes.subarray(end));
    this.held = bytes.length - end;
    return this;
  }

  /** Nothing can be added after this. */
  hex(): string {
    const { size } = this;
    const end = new Uint8Array(this.held < 56 ? 64 - this.held : 128 - this.held);
    end[0] = 0x80;
    const v = new DataView(end.buffer);
    v.setUint32(end.length - 8, Math.floor(size / 2 ** 29));
    v.setUint32(end.length - 4, (size % 2 ** 29) * 8);
    this.add(end);
    return [...this.h].map((x) => x.toString(16).padStart(8, "0")).join("");
  }

  private blocks(b: Uint8Array, from: number, to: number): void {
    const { h, w } = this;
    let [h0, h1, h2, h3, h4, h5, h6, h7] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let at = from; at < to; at += 64) {
      for (let i = 0, j = at; i < 16; i++, j += 4) w[i] = ((b[j] ?? 0) << 24) | ((b[j + 1] ?? 0) << 16) | ((b[j + 2] ?? 0) << 8) | (b[j + 3] ?? 0);
      for (let i = 16; i < 64; i++) {
        const x = (w[i - 15] ?? 0);
        const y = (w[i - 2] ?? 0);
        w[i] = (w[i - 16] ?? 0) + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (w[i - 7] ?? 0) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10));
      }
      let [a, c, d, e, f, g, k, l] = [h0, h1, h2, h3, h4, h5, h6, h7];
      for (let i = 0; i < 64; i++) {
        const t = (l + (((f >>> 6) | (f << 26)) ^ ((f >>> 11) | (f << 21)) ^ ((f >>> 25) | (f << 7))) + ((f & g) ^ (~f & k)) + (K[i] ?? 0) + (w[i] ?? 0)) | 0;
        const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
        l = k;
        k = g;
        g = f;
        f = (e + t) | 0;
        e = d;
        d = c;
        c = a;
        a = (t + u) | 0;
      }
      h0 = (h0 + a) | 0;
      h1 = (h1 + c) | 0;
      h2 = (h2 + d) | 0;
      h3 = (h3 + e) | 0;
      h4 = (h4 + f) | 0;
      h5 = (h5 + g) | 0;
      h6 = (h6 + k) | 0;
      h7 = (h7 + l) | 0;
    }
    h.set([h0, h1, h2, h3, h4, h5, h6, h7]);
  }
}
