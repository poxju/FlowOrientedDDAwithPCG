/** Deterministic PRNG (mulberry32) for reproducible sim batches. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Combine base seed with bot / run indices for independent streams. */
export function seedForRun(baseSeed: number, botIndex: number, runIndex: number): number {
  return (baseSeed * 1009 + botIndex * 97 + runIndex) >>> 0;
}
