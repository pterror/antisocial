/**
 * Rate limits as token buckets per key (an IP, an address, an account). `take` answers whether one
 * more attempt is allowed now and spends it if so. A node with many processes needs the buckets in
 * a store they share; this one is one process's memory.
 */
export interface Bucket {
  /** Attempts allowed at once. */
  burst: number;
  /** Milliseconds for one attempt to come back. */
  every: number;
}

export interface Limiter {
  take(key: string, now: number): boolean;
}

/** At most `max` keys are tracked; past that the least recently touched is dropped, which only ever gives that key a full bucket. */
export function memoryLimiter(bucket: Bucket, max = 100_000): Limiter {
  const left = new Map<string, { tokens: number; at: number }>();
  return {
    take(key, now) {
      const b = left.get(key) ?? { tokens: bucket.burst, at: now };
      left.delete(key);
      const tokens = Math.min(bucket.burst, b.tokens + (now - b.at) / bucket.every);
      const allowed = tokens >= 1;
      left.set(key, { tokens: allowed ? tokens - 1 : tokens, at: now });
      if (left.size > max) {
        const oldest = left.keys().next();
        if (oldest.done !== true) left.delete(oldest.value);
      }
      return allowed;
    },
  };
}
