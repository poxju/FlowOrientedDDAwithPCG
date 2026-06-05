/**
 * Rolling-window tracker for player performance signals.
 * The DifficultyManager reads this to compute the performance score P ∈ [0,1].
 */

import type { ObstacleType } from '../pcg/TrackSegment';

/** Coarse tag for terminal / analytics — which obstacle family ended the run */
export type DeathCause = 'full_barrier' | 'half_barrier' | 'hurdle' | 'spikes' | 'unknown';

interface TimeStampedEvent {
  time: number; // seconds since run start
}

interface ObstacleEvent extends TimeStampedEvent {
  hit: boolean; // true = player was hit, false = safely passed
  type?: ObstacleType;
  /**
   * Seconds from “threat visible” (obstacle enters forward Z window)
   * until a safe pass — a coarse resolve-time proxy for segment-aware RL.
   */
  reactionResolveSec?: number;
  nearMiss?: boolean;
  deathCause?: DeathCause;
}

interface CoinEvent extends TimeStampedEvent {
  collected: boolean; // true = picked up, false = missed
}

export class PlayerMetrics {
  /** Rolling window duration in seconds */
  static readonly WINDOW = 10;

  private obstacleEvents: ObstacleEvent[] = [];
  private coinEvents:     CoinEvent[]     = [];
  private runTime = 0; // seconds alive this run

  // Counters for total-run statistics
  private totalHits    = 0;
  private totalCoins   = 0;
  /** Safe passes logged with `nearMiss: true` this run */
  private totalNearMisses = 0;
  private bestSpeed    = 0;
  /** Last fatal hit classification (cleared on reset) */
  private _lastDeathCause: DeathCause | null = null;

  reset(): void {
    this.obstacleEvents = [];
    this.coinEvents     = [];
    this.runTime        = 0;
    this.totalHits      = 0;
    this.totalCoins     = 0;
    this.totalNearMisses = 0;
    this.bestSpeed      = 0;
    this._lastDeathCause = null;
  }

  tick(dt: number): void {
    this.runTime += dt;
  }

  /**
   * @param hit Pass/fail for this obstacle interaction
   * @param type Obstacle family (for telemetry / RL state)
   * @param extra Optional resolve-time proxy, near-miss on safe pass, or death tag on hit
   */
  recordObstacle(
    hit: boolean,
    type?: ObstacleType,
    extra?: { reactionResolveSec?: number; nearMiss?: boolean; deathCause?: DeathCause },
  ): void {
    const ev: ObstacleEvent = { time: this.runTime, hit };
    if (type !== undefined) ev.type = type;
    if (extra?.reactionResolveSec !== undefined) ev.reactionResolveSec = extra.reactionResolveSec;
    if (extra?.nearMiss !== undefined) ev.nearMiss = extra.nearMiss;
    if (hit && extra?.deathCause !== undefined) {
      ev.deathCause = extra.deathCause;
      this._lastDeathCause = extra.deathCause;
    }
    if (!hit && extra?.nearMiss === true) this.totalNearMisses++;
    this.obstacleEvents.push(ev);
    if (hit) this.totalHits++;
  }

  recordCoin(collected: boolean): void {
    this.coinEvents.push({ time: this.runTime, collected });
    if (collected) this.totalCoins++;
  }

  trackSpeed(speed: number): void {
    if (speed > this.bestSpeed) this.bestSpeed = speed;
  }

  /** Fraction of obstacles the player was hit by in the rolling window */
  get hitRate(): number {
    const events = this.windowedObstacles();
    if (events.length === 0) return 0;
    const hits = events.filter(e => e.hit).length;
    return hits / events.length;
  }

  /** Fraction of coins collected in the rolling window */
  get coinRate(): number {
    const events = this.windowedCoins();
    if (events.length === 0) return 0.25; // no coins seen → below average
    const collected = events.filter(e => e.collected).length;
    return collected / events.length;
  }

  get survivalTime(): number { return this.runTime; }
  /** Count of safe passes recorded as spatial near-misses this run */
  get nearMissCount(): number {
    return this.totalNearMisses;
  }
  get totalHitsCount(): number { return this.totalHits; }
  get totalCoinsCount(): number { return this.totalCoins; }
  get peakSpeed(): number { return this.bestSpeed; }
  get lastDeathCause(): DeathCause | null { return this._lastDeathCause; }

  /**
   * Mean resolve-time proxy (seconds) for safe passes in the rolling window.
   * Returns a default when there is no data so RL bins stay stable.
   */
  get meanReactionResolveSec(): number {
    const events = this.windowedObstacles().filter(e => !e.hit && e.reactionResolveSec !== undefined);
    if (events.length === 0) return 0.55;
    const sum = events.reduce((s, e) => s + (e.reactionResolveSec as number), 0);
    return sum / events.length;
  }

  /** Fraction of safe passes in the window that were logged as near-misses */
  get nearMissRate(): number {
    const passes = this.windowedObstacles().filter(e => !e.hit);
    if (passes.length === 0) return 0;
    const nm = passes.filter(e => e.nearMiss).length;
    return nm / passes.length;
  }

  private windowedObstacles(): ObstacleEvent[] {
    const cutoff = this.runTime - PlayerMetrics.WINDOW;
    return this.obstacleEvents.filter(e => e.time >= cutoff);
  }

  private windowedCoins(): CoinEvent[] {
    const cutoff = this.runTime - PlayerMetrics.WINDOW;
    return this.coinEvents.filter(e => e.time >= cutoff);
  }

  /** Prune old events to keep memory bounded */
  pruneOld(): void {
    const cutoff = this.runTime - PlayerMetrics.WINDOW * 2;
    this.obstacleEvents = this.obstacleEvents.filter(e => e.time >= cutoff);
    this.coinEvents     = this.coinEvents.filter(e => e.time >= cutoff);
  }
}
