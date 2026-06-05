import * as THREE from 'three';
import {
  ObstacleType,
  LANE_X,
  FULL_BARRIER_WIDTH, FULL_BARRIER_HEIGHT, FULL_BARRIER_DEPTH,
  HALF_BARRIER_WIDTH, HALF_BARRIER_HEIGHT, HALF_BARRIER_DEPTH,
  HURDLE_BAR_WIDTH, HURDLE_BAR_HEIGHT, HURDLE_BAR_DEPTH, HURDLE_CLEARANCE_Y,
  SPIKE_COLLISION_HALF_X,
  SPIKE_COLLISION_TOP_Y,
  SPIKE_COLLISION_HALF_Z,
} from '../pcg/TrackSegment';

const SPAWN_MORPH_DURATION = 0.42;
const SPAWN_RISE_FROM_Y = -0.25;
const SPAWN_SCALE_START = 0.85;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

const _MIN = new THREE.Vector3();
const _MAX = new THREE.Vector3();
const _CORNER = new THREE.Vector3();

/**
 * Tight world-space AABB for the collision volume. We transform 8 corners of the *local*
 * hitbox by `matrixWorld` so sloped / parented roads do not inflate an axis hull like
 * `Box3.setFromObject` does for rotated meshes.
 */
function aabbFromLocalCorners(group: THREE.Group, localMin: THREE.Vector3, localMax: THREE.Vector3, out: THREE.Box3): void {
  out.makeEmpty();
  const m = group.matrixWorld;
  const xs = [localMin.x, localMax.x];
  const ys = [localMin.y, localMax.y];
  const zs = [localMin.z, localMax.z];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        _CORNER.set(x, y, z).applyMatrix4(m);
        out.expandByPoint(_CORNER);
      }
    }
  }
}

/**
 * Runtime obstacle — holds the Three.js mesh group and provides world-space
 * AABB queries so the game loop can perform collision detection.
 */
export class ObstacleEntity {
  readonly group: THREE.Group;
  readonly type: ObstacleType;
  readonly lane: 0 | 1 | 2;

  /** False while spawn morph runs — collisions disabled so layout swaps never cheap-shot */
  active = true;
  /** True once this obstacle has been recorded as a safe-pass for DDA */
  passedByPlayer = false;

  private morphElapsed = SPAWN_MORPH_DURATION;
  private baseY = 0;
  private readonly _box = new THREE.Box3();

  constructor(group: THREE.Group, type: ObstacleType, lane: 0 | 1 | 2) {
    this.group = group;
    this.type  = type;
    this.lane  = lane;
  }

  /** Pop-in animation after chunk refresh — call after adding to scene */
  beginSpawnMorph(): void {
    this.morphElapsed = 0;
    this.active       = false;
    this.passedByPlayer = false;
    this.baseY = this.group.position.y;
    this.group.position.y = this.baseY + SPAWN_RISE_FROM_Y;
    this.group.scale.setScalar(SPAWN_SCALE_START);
  }

  updateSpawnMorph(dt: number): void {
    if (this.morphElapsed >= SPAWN_MORPH_DURATION) return;
    this.morphElapsed += dt;
    const t = Math.min(1, this.morphElapsed / SPAWN_MORPH_DURATION);
    const u = easeOutCubic(t);
    const s = SPAWN_SCALE_START + u * (1 - SPAWN_SCALE_START);
    this.group.scale.setScalar(s);
    this.group.position.y = this.baseY + SPAWN_RISE_FROM_Y * (1 - u);
    if (t >= 1) {
      this.group.scale.setScalar(1);
      this.group.position.y = this.baseY;
      this.active = true;
    }
  }

  getAABB(): THREE.Box3 {
    this.group.updateMatrixWorld(true);

    switch (this.type) {
      case ObstacleType.FULL_BARRIER: {
        const lx = LANE_X[this.lane];
        const hx = FULL_BARRIER_WIDTH / 2;
        const hz = FULL_BARRIER_DEPTH / 2;
        _MIN.set(lx - hx, 0, -hz);
        _MAX.set(lx + hx, FULL_BARRIER_HEIGHT, hz);
        break;
      }
      case ObstacleType.HALF_BARRIER: {
        const lx = LANE_X[this.lane];
        const hx = HALF_BARRIER_WIDTH / 2;
        const hz = HALF_BARRIER_DEPTH / 2;
        _MIN.set(lx - hx, 0, -hz);
        _MAX.set(lx + hx, HALF_BARRIER_HEIGHT, hz);
        break;
      }
      case ObstacleType.SPIKES: {
        const lx = LANE_X[this.lane];
        _MIN.set(lx - SPIKE_COLLISION_HALF_X, 0, -SPIKE_COLLISION_HALF_Z);
        _MAX.set(lx + SPIKE_COLLISION_HALF_X, SPIKE_COLLISION_TOP_Y, SPIKE_COLLISION_HALF_Z);
        break;
      }
      case ObstacleType.HURDLE: {
        const laneX       = LANE_X[this.lane];
        const beamCenterY = HURDLE_CLEARANCE_Y + HURDLE_BAR_HEIGHT / 2;
        const hx          = HURDLE_BAR_WIDTH / 2;
        const hy          = HURDLE_BAR_HEIGHT / 2;
        const hz          = HURDLE_BAR_DEPTH / 2;
        _MIN.set(laneX - hx, beamCenterY - hy, -hz);
        _MAX.set(laneX + hx, beamCenterY + hy, hz);
        break;
      }
    }

    aabbFromLocalCorners(this.group, _MIN, _MAX, this._box);
    return this._box;
  }
}
