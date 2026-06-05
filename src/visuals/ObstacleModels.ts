import * as THREE from 'three';
import {
  ObstacleType,
  LANE_X,
  FULL_BARRIER_WIDTH,
  FULL_BARRIER_HEIGHT,
  FULL_BARRIER_DEPTH,
  HALF_BARRIER_WIDTH,
  HALF_BARRIER_HEIGHT,
  HALF_BARRIER_DEPTH,
  HURDLE_CLEARANCE_Y,
  HURDLE_BAR_HEIGHT,
  HURDLE_BAR_WIDTH,
  HURDLE_BAR_DEPTH,
  HURDLE_POST_WIDTH,
  SPIKE_COLLISION_HALF_X,
  SPIKE_COLLISION_HALF_Z,
  SPIKE_COLLISION_TOP_Y,
} from '../pcg/TrackSegment';
import { box, simpleMat } from './materials';

const matFull   = simpleMat(0xff4444);
const matHalf   = simpleMat(0xff8844);
const matHurdle = simpleMat(0xffffff);
const matPost   = simpleMat(0xcc2244);
const matSpike  = simpleMat(0xf0f0f0);
const matCoin   = simpleMat(0xffcc33);

function boxMesh(w: number, h: number, d: number, mat: THREE.Material, y = h / 2): THREE.Mesh {
  const mesh = new THREE.Mesh(box(w, h, d), mat);
  mesh.position.y = y;
  return mesh;
}

export function createFullBarrierGroup(lane: 0 | 1 | 2): THREE.Group {
  const group = new THREE.Group();
  group.add(boxMesh(FULL_BARRIER_WIDTH, FULL_BARRIER_HEIGHT, FULL_BARRIER_DEPTH, matFull));
  group.position.set(LANE_X[lane], 0, 0);
  return group;
}

export function createHalfBarrierGroup(lane: 0 | 1 | 2): THREE.Group {
  const group = new THREE.Group();
  group.add(boxMesh(HALF_BARRIER_WIDTH, HALF_BARRIER_HEIGHT, HALF_BARRIER_DEPTH, matHalf));
  group.position.set(LANE_X[lane], 0, 0);
  return group;
}

export function createHurdleGroup(lane: 0 | 1 | 2): THREE.Group {
  const group = new THREE.Group();
  const laneX = LANE_X[lane];
  const postX = HURDLE_BAR_WIDTH / 2 - HURDLE_POST_WIDTH / 2;

  for (const side of [-1, 1]) {
    const post = boxMesh(HURDLE_POST_WIDTH, HURDLE_CLEARANCE_Y, HURDLE_BAR_DEPTH, matPost);
    post.position.set(laneX + side * postX, 0, 0);
    group.add(post);
  }

  const bar = boxMesh(HURDLE_BAR_WIDTH, HURDLE_BAR_HEIGHT, HURDLE_BAR_DEPTH, matHurdle);
  bar.position.set(laneX, HURDLE_CLEARANCE_Y + HURDLE_BAR_HEIGHT / 2, 0);
  group.add(bar);

  return group;
}

export function createSpikesGroup(lane: 0 | 1 | 2): THREE.Group {
  const group = new THREE.Group();
  const laneX = LANE_X[lane];
  const w = SPIKE_COLLISION_HALF_X * 2;
  const h = SPIKE_COLLISION_TOP_Y;
  const d = SPIKE_COLLISION_HALF_Z * 2;

  const strip = boxMesh(w, h, d, matSpike);
  strip.position.set(laneX, 0, 0);
  group.add(strip);

  return group;
}

export function createObstacleGroup(type: ObstacleType, lane: 0 | 1 | 2): THREE.Group {
  switch (type) {
    case ObstacleType.FULL_BARRIER:
      return createFullBarrierGroup(lane);
    case ObstacleType.HALF_BARRIER:
      return createHalfBarrierGroup(lane);
    case ObstacleType.HURDLE:
      return createHurdleGroup(lane);
    case ObstacleType.SPIKES:
      return createSpikesGroup(lane);
  }
}

export function createCoinMesh(): THREE.Group {
  const group = new THREE.Group();
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), matCoin);
  coin.rotation.x = Math.PI / 2;
  group.add(coin);
  return group;
}
