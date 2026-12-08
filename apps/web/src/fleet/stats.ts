/** Percentiles over the most recent N values (e.g. message latency). */
export class RollingStats {
  private values: number[] = [];
  private readonly size: number;

  constructor(size = 300) {
    this.size = size;
  }

  add(v: number): void {
    this.values.push(v);
    if (this.values.length > this.size) this.values.shift();
  }

  get count(): number {
    return this.values.length;
  }

  /** p in [0, 100]; NaN when empty. Nearest-rank method. */
  percentile(p: number): number {
    if (!this.values.length) return NaN;
    const sorted = [...this.values].sort((a, b) => a - b);
    const rank = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[rank]!;
  }
}
