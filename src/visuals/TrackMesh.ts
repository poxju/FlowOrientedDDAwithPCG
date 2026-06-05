import * as THREE from 'three';
import { SEGMENT_LENGTH, TRACK_WIDTH, GROUND_Y } from '../pcg/TrackSegment';
import { box, simpleMat } from './materials';

const matRoad = simpleMat(0x2a2a32);
const matLine = simpleMat(0x888890);

/** Segment subdivisions along Z — more verts = smoother Subway-style bend on long planes. */
const ROAD_Z_SEGMENTS = 24;

/** One flat track segment with simple lane markings. */
export function buildTrackSegment(): THREE.Group {
  const group = new THREE.Group();
  const half = SEGMENT_LENGTH / 2;

  const floor = new THREE.Mesh(
    box(TRACK_WIDTH, 0.12, SEGMENT_LENGTH, 1, 1, ROAD_Z_SEGMENTS),
    matRoad,
  );
  floor.position.set(0, GROUND_Y - 0.06, -half);
  group.add(floor);

  const centerLine = new THREE.Mesh(
    box(0.04, 0.02, SEGMENT_LENGTH - 2, 1, 1, ROAD_Z_SEGMENTS),
    matLine,
  );
  centerLine.position.set(0, GROUND_Y + 0.01, -half);
  group.add(centerLine);

  for (const laneX of [-1, 1]) {
    const laneLine = new THREE.Mesh(
      box(0.04, 0.02, SEGMENT_LENGTH - 2, 1, 1, ROAD_Z_SEGMENTS),
      matLine,
    );
    laneLine.position.set(laneX, GROUND_Y + 0.01, -half);
    group.add(laneLine);
  }

  return group;
}
