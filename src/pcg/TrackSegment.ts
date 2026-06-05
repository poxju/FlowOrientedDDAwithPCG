// ── World constants ──────────────────────────────────────────────────────────
export const SEGMENT_LENGTH   = 24;        // Z-length of one track chunk
export const LANE_X           = [-2, 0, 2] as const;
export const TRACK_WIDTH      = 8;         // visual width of the track floor
export const GROUND_Y         = 0;

// ── Obstacle physical dimensions ─────────────────────────────────────────────
/** Full-path barrier — spans the lane cross-section; too tall to jump or slide through */
export const FULL_BARRIER_WIDTH   = 2.05;
export const FULL_BARRIER_HEIGHT  = 3.85;
export const FULL_BARRIER_DEPTH   = 0.45;

/** Half-wall — jump over */
export const HALF_BARRIER_HEIGHT  = 1.5;
export const HALF_BARRIER_WIDTH   = 0.85;
export const HALF_BARRIER_DEPTH   = 0.45;

/** Sprint hurdle — horizontal bar; slide under or jump over */
export const HURDLE_CLEARANCE_Y   = 0.92;
export const HURDLE_BAR_HEIGHT    = 0.14;
export const HURDLE_BAR_WIDTH     = 0.95;
export const HURDLE_BAR_DEPTH     = 0.42;
export const HURDLE_POST_WIDTH    = 0.1;

/** Ground spike strip — shallow but wide; cleared by jumping (feet lift), not lane change alone */
export const SPIKE_COLLISION_HALF_X = 0.44;
export const SPIKE_COLLISION_TOP_Y  = 0.46;
export const SPIKE_COLLISION_HALF_Z = 0.23;

// ── Player physical dimensions ────────────────────────────────────────────────
export const PLAYER_HEIGHT        = 1.9;   // full standing height
export const PLAYER_WIDTH         = 0.65;
export const PLAYER_DEPTH         = 0.5;
export const PLAYER_SLIDE_HEIGHT  = 0.85;  // must fit under HURDLE bar (see HURDLE_CLEARANCE_Y)
export const PLAYER_JUMP_HEIGHT   = 1.85;  // max feet-from-ground at jump peak

// ── Enumerations ─────────────────────────────────────────────────────────────
export enum ObstacleType {
  /** Tall wall covering the full lane path — dodge by lane change only */
  FULL_BARRIER = 'FULL_BARRIER',
  /** Waist-high wall — jump to clear */
  HALF_BARRIER = 'HALF_BARRIER',
  /** Sprint hurdle — jump over or slide under the bar */
  HURDLE = 'HURDLE',
  /** Spike strip on the track — jump to clear */
  SPIKES = 'SPIKES',
}

export type SegmentTemplate =
  | 'sparse'
  | 'mixed'
  | 'gauntlet'
  | 'coin_run'
  | 'recovery';

// ── Data interfaces ───────────────────────────────────────────────────────────
export interface ObstaclePlacement {
  lane:    0 | 1 | 2;
  type:    ObstacleType;
}

export interface ObstacleRow {
  placements: ObstaclePlacement[];
  zOffset:    number;   // position within chunk local space [2 … SEGMENT_LENGTH-2]
}

export interface CoinTrail {
  lane:    0 | 1 | 2;
  zStart:  number;
  count:   number;
  spacing: number;
}

export interface SegmentConfig {
  id:             number;
  template:       SegmentTemplate;
  /** Rotation around X (rad): positive = road rises toward -Z */
  roadPitchRad:   number;
  /** Last cadence tag used when building rows (for metrics / debug) */
  lastCadenceTag?: string;
  obstacleRows:   ObstacleRow[];
  coinTrails:     CoinTrail[];
}
