/** Mulberry32. The complete generator state fits in one unsigned 32-bit integer. */
export class SeededRandom {
  private state: number;

  constructor(seed = 42) {
    if (!Number.isFinite(seed)) throw new Error('Seed must be finite');
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  int(max: number): number {
    if (!Number.isInteger(max) || max < 1) throw new Error('Random integer bound must be a positive integer');
    return Math.floor(this.next() * max);
  }

  gaussian(): number {
    // No cached second sample: restoring state always restores the entire sequence.
    const u = 1 - this.next();
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  getState(): number { return this.state; }
  setState(state: number): void {
    if (!Number.isInteger(state) || state < 0 || state > 0xffffffff) throw new Error('Invalid PRNG state');
    this.state = state >>> 0;
  }
}
